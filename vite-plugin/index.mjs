// Vite plugin: audit feedback while you develop.
//
//   // vite.config.js
//   import mudara from "mudara/vite";
//   export default { plugins: [mudara()] };
//
// Dev server only. It injects a small script that runs the Mudara audit in your own
// browser tab (so it sees the real rendered state, client-rendered apps included),
// reruns it when the DOM changes or a module hot-updates, and reports results in the
// terminal and in an overlay. Production builds are untouched.

import { readFileSync } from "node:fs";

import { serializeOptions } from "../config/index.mjs";
import { loadConfig } from "../cli/config.mjs";

const VIRTUAL_ID = "virtual:mudara-client";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const clientSource = readFileSync(new URL("./client.js", import.meta.url), "utf8");

const DEFAULTS = {
  enabled: true,
  root: "body",
  ignore: [],
  delay: 400,
  overlay: true,
  terminal: true,
  maxIssues: 10,
  config: undefined, // a path to a team config, false to ignore config files, or unset to look for one
};

export function resolveOptions(options = {}) {
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new TypeError("mudara(): options must be an object");
  }
  for (const key of Object.keys(options)) {
    if (!(key in DEFAULTS)) throw new TypeError(`mudara(): unknown option "${key}". Known options: ${Object.keys(DEFAULTS).join(", ")}`);
  }
  const resolved = { ...DEFAULTS, ...options };
  for (const key of ["enabled", "overlay", "terminal"]) {
    if (typeof resolved[key] !== "boolean") throw new TypeError(`mudara(): ${key} must be true or false`);
  }
  if (typeof resolved.root !== "string" || resolved.root === "") throw new TypeError("mudara(): root must be a CSS selector");
  if (resolved.config !== undefined && resolved.config !== false && typeof resolved.config !== "string") {
    throw new TypeError("mudara(): config must be a file path, or false to ignore config files");
  }
  if (!Array.isArray(resolved.ignore) || resolved.ignore.some((code) => typeof code !== "string")) {
    throw new TypeError("mudara(): ignore must be an array of rule codes");
  }
  for (const [key, min, max] of [["delay", 0, 10000], ["maxIssues", 1, 200]]) {
    if (!Number.isInteger(resolved[key]) || resolved[key] < min || resolved[key] > max) {
      throw new TypeError(`mudara(): ${key} must be a whole number from ${min} to ${max}`);
    }
  }
  if (process.env.MUDARA_DISABLE === "1") resolved.enabled = false;
  return resolved;
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function formatReport(report, maxIssues) {
  const { summary, issues } = report;
  const head = `[mudara] ${report.page}: ${
    issues.length === 0 ? "clean" : `${plural(summary.error, "error")}, ${plural(summary.warning, "warning")}`
  } (${report.width}px)`;
  const lines = [head];
  for (const issue of issues.slice(0, maxIssues)) {
    lines.push(`  ${issue.severity.padEnd(7)} ${issue.code}${issue.selector ? ` on ${issue.selector}` : ""}`);
    if (issue.fix) lines.push(`          ${issue.fix}`);
  }
  if (issues.length > maxIssues) lines.push(`  and ${issues.length - maxIssues} more`);
  return lines.join("\n");
}

export default function mudara(options = {}) {
  const resolved = resolveOptions(options);
  // Disabled: a plugin with no hooks, so nothing is injected and nothing runs.
  if (!resolved.enabled) return { name: "mudara", apply: "serve" };

  const clientConfig = { root: resolved.root, ignore: resolved.ignore, delay: resolved.delay, overlay: resolved.overlay, maxIssues: resolved.maxIssues };
  const latest = new Map();
  const printed = new Map();
  let projectRoot = process.cwd();

  return {
    name: "mudara",
    apply: "serve",

    configResolved(viteConfig) {
      projectRoot = viteConfig.root;
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined;
    },
    async load(id) {
      if (id !== RESOLVED_ID) return undefined;
      // The team config (mudara.config.mjs) is read here, in Node, and sent to the page as data.
      // A broken config throws, so Vite shows the problem instead of auditing by the wrong rules.
      const { options: team } = await loadConfig({ cwd: projectRoot, path: resolved.config || undefined, disabled: resolved.config === false });
      return `const config = ${JSON.stringify({ ...clientConfig, audit: serializeOptions(team) })};\n${clientSource}`;
    },
    transformIndexHtml() {
      // Vite serves a virtual module whose id starts with \0 at /@id/__x00__<id>. A bare import in an
      // inline script would not be rewritten, so load it by that URL.
      return [{ tag: "script", attrs: { type: "module", src: `/@id/__x00__${VIRTUAL_ID}` }, injectTo: "body" }];
    },

    configureServer(server) {
      server.ws.on("mudara:report", (data) => {
        if (!data || typeof data.page !== "string" || !Array.isArray(data.issues)) return;
        latest.set(data.page, { ...data, updatedAt: new Date().toISOString() });
        const key = JSON.stringify(data.issues.map((issue) => [issue.code, issue.selector, issue.message]));
        if (printed.get(data.page) === key) return;
        printed.set(data.page, key);
        if (!resolved.terminal) return;
        const text = formatReport(data, resolved.maxIssues);
        (data.summary?.error > 0 ? server.config.logger.warn : server.config.logger.info)(text, { timestamp: true });
      });

      // Latest results as JSON, for scripts and coding agents: curl <dev server>/__mudara/report
      server.middlewares.use("/__mudara/report", (_request, response) => {
        response.setHeader("content-type", "application/json");
        response.setHeader("cache-control", "no-store");
        response.end(JSON.stringify({ pages: Object.fromEntries(latest) }, null, 2));
      });
    },
  };
}
