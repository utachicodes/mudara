// Runs in the developer's own browser tab, injected by mudara/vite in dev only.
// The plugin prepends `const config = {...}` (see vite-plugin/index.mjs).
/* global config */
import { auditUI } from "mudara";

const hot = import.meta.hot;
const MIN_INTERVAL = 500;
const MAX_WAIT = 3000;

// Team config arrives as data; custom rules come as source text and become functions here.
const auditOptions = config.audit && {
  ...config.audit,
  customRules: config.audit.customRules?.map(({ code, severity, checkSource }) => ({
    code,
    severity,
    check: new Function(`return (${checkSource});`)(),
  })),
};

let timer = 0;
let firstScheduledAt = 0;
let lastRunAt = 0;
let lastKey = "";
let open = false;
let host;
let view;

function run() {
  timer = 0;
  firstScheduledAt = 0;
  if (document.hidden) return; // audit when the tab is visible again
  lastRunAt = Date.now();
  const root = document.querySelector(config.root) ?? document.body;
  let issues;
  try {
    issues = auditUI(root, auditOptions).filter((issue) => !config.ignore.includes(issue.code));
  } catch (error) {
    console.warn("[mudara] the audit threw:", error);
    return;
  }
  const key = JSON.stringify(issues.map((issue) => [issue.code, issue.selector, issue.message]));
  if (key === lastKey) return;
  lastKey = key;
  if (config.overlay) render(issues);
  const summary = { error: 0, warning: 0 };
  for (const issue of issues) summary[issue.severity] += 1;
  hot?.send("mudara:report", {
    page: location.pathname,
    width: window.innerWidth,
    summary,
    issues: issues.slice(0, 50).map(({ code, severity, message, selector, fix }) => ({ code, severity, message, selector, fix })),
  });
}

/** Run after `delay` ms of quiet, but never wait longer than MAX_WAIT, so constant change still gets audited. */
function schedule(delay = config.delay) {
  const now = Date.now();
  if (!firstScheduledAt) firstScheduledAt = now;
  clearTimeout(timer);
  const wait = Math.max(delay, MIN_INTERVAL - (now - lastRunAt), 0);
  timer = setTimeout(run, Math.min(wait, Math.max(firstScheduledAt + MAX_WAIT - now, 0)));
}

// ---- Overlay, in a shadow root so the page's CSS cannot reach it and the audit cannot see it.

const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .wrap { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; font: 14px/1.4 system-ui, sans-serif; color: #1f2933; }
  button { font: inherit; cursor: pointer; }
  .badge { min-height: 44px; padding: 0 16px; border-radius: 22px; border: 1px solid #1f2933; background: #fff; color: #1f2933; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.2); }
  .badge:focus-visible, .close:focus-visible { outline: 2px solid #1d4ed8; outline-offset: 2px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #15803d; }
  .error .dot { background: #b91c1c; } .warning .dot { background: #b45309; }
  .panel { width: min(420px, calc(100vw - 32px)); max-height: min(60vh, 480px); overflow: auto; margin-bottom: 8px; background: #fff; border: 1px solid #1f2933; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,.25); }
  .head { display: flex; align-items: center; justify-content: space-between; padding: 8px 8px 8px 16px; border-bottom: 1px solid #d9dee5; font-weight: 600; }
  .close { min-height: 44px; min-width: 44px; border: 0; background: transparent; font-size: 20px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 12px 16px; border-bottom: 1px solid #eef1f5; }
  li:last-child { border-bottom: 0; }
  .code { font: 600 12px ui-monospace, monospace; }
  .sev { display: inline-block; margin-right: 6px; padding: 0 6px; border-radius: 4px; font-size: 12px; color: #fff; background: #b45309; }
  .sev.error { background: #b91c1c; }
  .where { color: #52606d; font-size: 12px; }
  .fix { margin-top: 4px; color: #3e4c59; }
  .clean { padding: 16px; }
`;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

function render(issues) {
  if (!host) {
    host = document.createElement("div");
    host.setAttribute("data-mudara-overlay", "");
    view = host.attachShadow({ mode: "open" });
    document.documentElement.append(host);
  }
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const level = errors > 0 ? "error" : issues.length > 0 ? "warning" : "";
  const label = issues.length === 0 ? "Mudara: no issues" : `Mudara: ${issues.length} issue${issues.length === 1 ? "" : "s"}`;

  const badge = el("button", { className: `badge ${level}`, type: "button", title: "Show the Mudara audit" }, el("span", { className: "dot" }), label);
  badge.setAttribute("aria-expanded", String(open));
  badge.setAttribute("aria-label", `${label}. ${open ? "Hide" : "Show"} details`);
  badge.addEventListener("click", () => {
    open = !open;
    render(issues);
    view.querySelector(open ? ".close" : ".badge")?.focus();
  });

  const wrap = el("div", { className: "wrap" });
  if (open) {
    const list = el("ul");
    for (const issue of issues.slice(0, config.maxIssues)) {
      list.append(
        el(
          "li",
          {},
          el("div", {}, el("span", { className: `sev ${issue.severity}` }, issue.severity), el("span", { className: "code" }, issue.code)),
          el("div", {}, issue.message),
          ...(issue.selector ? [el("div", { className: "where" }, issue.selector)] : []),
          ...(issue.fix ? [el("div", { className: "fix" }, `Fix: ${issue.fix}`)] : []),
        ),
      );
    }
    if (issues.length > config.maxIssues) list.append(el("li", {}, `and ${issues.length - config.maxIssues} more`));
    const close = el("button", { className: "close", type: "button", textContent: "×" });
    close.setAttribute("aria-label", "Close the Mudara audit");
    close.addEventListener("click", () => {
      open = false;
      render(issues);
      view.querySelector(".badge")?.focus();
    });
    wrap.append(
      el("div", { className: "panel", role: "region" }, el("div", { className: "head" }, el("span", {}, label), close), issues.length === 0 ? el("div", { className: "clean" }, "The audit found nothing.") : list),
    );
    wrap.firstChild.setAttribute("aria-label", "Mudara audit results");
  }
  wrap.append(badge);
  const status = el("div", { role: "status" });
  status.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)";
  status.textContent = label;
  view.replaceChildren(el("style", { textContent: STYLE }), wrap, status);
  if (open) view.querySelector(".panel").addEventListener("keydown", (event) => event.key === "Escape" && view.querySelector(".close").click());
}

function start() {
  new MutationObserver((mutations) => {
    if (mutations.some((m) => !host || !host.contains(m.target))) schedule();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener("resize", () => schedule(), { passive: true });
  document.addEventListener("visibilitychange", () => !document.hidden && schedule(0));
  hot?.on("vite:afterUpdate", () => schedule());
  schedule();
}

if (document.readyState === "complete") start();
else addEventListener("load", start, { once: true });
