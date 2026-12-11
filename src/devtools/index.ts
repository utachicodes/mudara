import { auditWithElements, type AuditOptions, type AuditSeverity, type LocatedIssue } from "../audit.js";
import { effect, toRaw, type Dispose } from "../reactivity.js";
import { buildTree, moreLabel, type TreeNode } from "./tree.js";

export { buildTree, moreLabel } from "./tree.js";
export type { TreeKind, TreeNode, TreeOptions } from "./tree.js";

export type DevtoolsPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export interface DevtoolsOptions {
  /** The element whose subtree is audited. Default `document.body`. */
  root?: Element;
  /** States to inspect from the start. More can be added later with `track`. */
  states?: Record<string, object>;
  /** Which corner the panel sits in. Default `bottom-right`. */
  position?: DevtoolsPosition;
  /** Options passed to the audit, for example a team config. */
  audit?: AuditOptions;
  /** Quiet time in milliseconds before a DOM change reruns the audit. Default 300. */
  delay?: number;
  /** Called after the panel closes, including when the person closes it from inside the panel. */
  onClose?: () => void;
}

export interface Devtools {
  /** Start inspecting a state under a name. Pass the object returned by `state()`. */
  track(name: string, state: object): void;
  untrack(name: string): void;
  /** Redraw the state tree and rerun the audit now. */
  refresh(): void;
  open(): void;
  close(): void;
  /** Remove the panel, its listeners and its observers. */
  destroy(): void;
}

type Filter = "all" | AuditSeverity;
type Tab = "state" | "audit";

const MAX_ISSUES = 200;
const SUBSCRIBE_ITEMS = 100;
const SUBSCRIBE_NODES = 2000;
const SUBSCRIBE_DEPTH = 8;
const HOST_ATTRIBUTE = "data-mudara-devtools";

const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; min-width: 0; }
  .panel { position: fixed; z-index: 2147483647; display: flex; flex-direction: column; width: min(440px, calc(100vw - 16px)); max-height: min(72vh, 600px); background: #ffffff; color: #1f2933; border: 1px solid #1f2933; border-radius: 12px; box-shadow: 0 8px 32px rgba(0,0,0,.3); font: 14px/1.4 system-ui, sans-serif; overflow: hidden; }
  .panel[hidden], [hidden] { display: none !important; }
  .bottom-right { right: 8px; bottom: 8px; } .bottom-left { left: 8px; bottom: 8px; }
  .top-right { right: 8px; top: 8px; } .top-left { left: 8px; top: 8px; }
  button { font: inherit; color: inherit; cursor: pointer; min-height: 44px; }
  button:focus-visible { outline: 3px solid #1d4ed8; outline-offset: -3px; }
  .head { display: flex; align-items: center; gap: 4px; padding: 0 4px 0 12px; border-bottom: 1px solid #d9dee5; }
  .title { font-weight: 700; flex: 1; }
  .tabs { display: flex; }
  .tab, .close { border: 0; background: transparent; padding: 0 12px; min-width: 44px; border-bottom: 3px solid transparent; }
  .tab[aria-selected="true"] { border-bottom-color: #1d4ed8; font-weight: 700; }
  .body { overflow: auto; overflow-x: hidden; flex: 1; }
  .section { padding: 8px 12px 12px; }
  .note { margin: 0; padding: 12px; color: #3e4c59; overflow-wrap: anywhere; }
  .state-name { margin: 8px 0 0; font-size: 14px; font-weight: 700; }
  ul { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: transparent; text-align: left; padding-right: 8px; }
  .row:hover { background: #f1f5f9; }
  .caret { width: 12px; flex: none; color: #3e4c59; }
  .leaf { display: flex; gap: 8px; min-height: 28px; padding: 2px 8px 2px 0; align-items: baseline; }
  .k { font: 600 13px ui-monospace, monospace; color: #1f2933; overflow-wrap: anywhere; }
  .v { font: 13px ui-monospace, monospace; overflow-wrap: anywhere; color: #3e4c59; }
  .v.string { color: #166534; } .v.number, .v.bigint { color: #1d4ed8; } .v.boolean, .v.null, .v.undefined { color: #6b21a8; }
  .v.cycle, .v.getter, .v.error, .v.deep { color: #b91c1c; }
  .more { color: #3e4c59; font-size: 13px; padding: 4px 8px 4px 0; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 12px; border-bottom: 1px solid #eef1f5; }
  .chip { border: 1px solid #1f2933; background: #fff; border-radius: 22px; padding: 0 14px; }
  .chip[aria-pressed="true"] { background: #1f2933; color: #fff; }
  .rerun { border: 1px solid #1f2933; background: #fff; border-radius: 8px; padding: 0 14px; margin-left: auto; }
  .issues li { border-bottom: 1px solid #eef1f5; }
  .issue { display: block; width: 100%; border: 0; background: transparent; text-align: left; padding: 10px 12px; }
  .issue:hover { background: #f1f5f9; }
  .issue[aria-pressed="true"] { background: #e0e7ff; }
  .static { padding: 10px 12px; }
  .sev { display: inline-block; margin-right: 6px; padding: 0 6px; border-radius: 4px; font-size: 12px; color: #fff; background: #b45309; }
  .sev.error { background: #b91c1c; }
  .code { font: 600 12px ui-monospace, monospace; }
  .msg { margin-top: 2px; overflow-wrap: anywhere; }
  .where { margin-top: 2px; color: #3e4c59; font: 12px ui-monospace, monospace; overflow-wrap: anywhere; }
  .fix { margin-top: 2px; color: #3e4c59; overflow-wrap: anywhere; }
  .hint { margin-top: 4px; color: #3e4c59; font-size: 12px; }
  .highlight { position: fixed; z-index: 2147483646; pointer-events: none; border: 3px solid #1d4ed8; background: rgba(29,78,216,.14); box-shadow: 0 0 0 2px #fff; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;

type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, unknown>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name === "className") node.className = String(value);
    else if (name === "textContent") node.textContent = String(value);
    else node.setAttribute(name, String(value));
  }
  node.append(...children);
  return node;
}

/** Read the whole value through its reactive proxy so a change anywhere in it reruns the calling effect. */
function subscribe(value: unknown): void {
  const seen = new Set<object>();
  let budget = SUBSCRIBE_NODES;
  const visit = (current: unknown, depth: number): void => {
    if (typeof current !== "object" || current === null || budget <= 0 || depth > SUBSCRIBE_DEPTH) return;
    const raw = toRaw(current);
    if (seen.has(raw)) return;
    if (!Array.isArray(raw)) {
      const proto = Object.getPrototypeOf(raw) as unknown;
      if (proto !== Object.prototype && proto !== null) return;
    }
    seen.add(raw);
    const record = current as Record<string, unknown>;
    // Object.keys on a proxy registers the key-set dependency; each read below registers the property.
    for (const key of Object.keys(record).slice(0, SUBSCRIBE_ITEMS)) {
      budget -= 1;
      let child: unknown;
      try {
        child = record[key];
      } catch {
        continue;
      }
      visit(child, depth + 1);
    }
  };
  visit(value, 0);
}

function issueKey(located: LocatedIssue): string {
  const { issue } = located;
  return `${issue.code}|${issue.selector ?? ""}|${issue.message}`;
}

/**
 * One key per issue. Two elements can have the same code, selector and message (a row of
 * identical buttons, say), so the second and later ones get a #2, #3 suffix. Without it,
 * selecting the second would highlight the first.
 */
function assignKeys(list: LocatedIssue[]): Map<LocatedIssue, string> {
  const seen = new Map<string, number>();
  const keys = new Map<LocatedIssue, string>();
  for (const item of list) {
    const base = issueKey(item);
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    keys.set(item, count === 1 ? base : `${base}#${count}`);
  }
  return keys;
}

export function installDevtools(options: DevtoolsOptions = {}): Devtools {
  // A second install, for example after a hot reload, replaces the first instead of stacking panels.
  for (const old of document.documentElement.querySelectorAll(`[${HOST_ATTRIBUTE}]`)) {
    (old as HTMLElement & { destroyDevtools?: () => void }).destroyDevtools?.();
    old.remove();
  }

  const host = document.createElement("div");
  host.setAttribute(HOST_ATTRIBUTE, "");
  const shadow = host.attachShadow({ mode: "open" });

  const tracked = new Map<string, object>();
  const subscriptions = new Map<string, Dispose>();
  const expanded = new Set<string>();
  const delay = options.delay ?? 300;

  let isOpen = false;
  let destroyed = false;
  let tab: Tab = "state";
  let filter: Filter = "all";
  let located: LocatedIssue[] = [];
  let keys = new Map<LocatedIssue, string>();
  const keyOf = (item: LocatedIssue): string => keys.get(item) ?? issueKey(item);
  let selected: string | undefined;
  let selectedElement: Element | undefined;
  let drawTimer: ReturnType<typeof setTimeout> | undefined;
  let auditTimer: ReturnType<typeof setTimeout> | undefined;
  let observer: MutationObserver | undefined;
  let returnFocus: Element | null = null;

  // ---- Static structure, built once.
  const title = el("span", { className: "title", textContent: "Mudara devtools" });
  const stateTab = el("button", { className: "tab", type: "button", role: "tab", id: "tab-state", "aria-controls": "view-state", textContent: "State" });
  const auditTab = el("button", { className: "tab", type: "button", role: "tab", id: "tab-audit", "aria-controls": "view-audit", textContent: "Audit" });
  const tabs = el("div", { className: "tabs", role: "tablist", "aria-label": "Devtools views" }, stateTab, auditTab);
  const closeButton = el("button", { className: "close", type: "button", "aria-label": "Close Mudara devtools", textContent: "Close" });
  const head = el("div", { className: "head" }, title, tabs, closeButton);
  const stateView = el("div", { className: "section", role: "tabpanel", id: "view-state", "aria-labelledby": "tab-state" });
  const auditView = el("div", { role: "tabpanel", id: "view-audit", "aria-labelledby": "tab-audit" });
  const body = el("div", { className: "body" }, stateView, auditView);
  const status = el("div", { className: "sr", role: "status" });
  const panel = el("div", { className: `panel ${options.position ?? "bottom-right"}`, role: "region", "aria-label": "Mudara devtools", hidden: "" }, head, body);
  const highlight = el("div", { className: "highlight", "aria-hidden": "true", hidden: "" });
  shadow.append(el("style", { textContent: STYLE }), panel, highlight, status);

  // ---- Highlight, which follows the element until it is deselected.
  // Scroll and resize are not the only things that move an element: a late font or image
  // can shift the layout, and an animation can move it. While something is selected the
  // box therefore re-reads the element on every frame. It writes styles only when the box
  // changed, and the loop stops the moment nothing is selected.
  let followFrame = 0;
  let lastBox = "";
  function placeHighlight(): void {
    const target = selectedElement;
    if (!target || !target.isConnected) {
      highlight.hidden = true;
      lastBox = "";
      return;
    }
    const box = target.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) {
      highlight.hidden = true;
      lastBox = "";
      return;
    }
    const next = `${box.left}|${box.top}|${box.width}|${box.height}`;
    if (next === lastBox && !highlight.hidden) return;
    lastBox = next;
    highlight.hidden = false;
    highlight.style.left = `${box.left}px`;
    highlight.style.top = `${box.top}px`;
    highlight.style.width = `${box.width}px`;
    highlight.style.height = `${box.height}px`;
  }
  function follow(): void {
    followFrame = 0;
    if (!selectedElement || destroyed || !isOpen) return;
    placeHighlight();
    followFrame = requestAnimationFrame(follow);
  }
  function stopFollowing(): void {
    if (followFrame) cancelAnimationFrame(followFrame);
    followFrame = 0;
  }

  function select(key: string | undefined): void {
    const next = key === undefined ? undefined : located.find((item) => keyOf(item) === key);
    selected = next ? key : undefined;
    selectedElement = next?.element;
    if (selectedElement) {
      selectedElement.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      say(`Highlighting ${next?.issue.selector ?? "the element"}`);
    } else if (next) {
      say("This issue has no element to highlight");
    } else {
      say("Highlight cleared");
    }
    placeHighlight();
    stopFollowing();
    if (selectedElement) followFrame = requestAnimationFrame(follow);
    drawAudit();
  }

  function say(text: string): void {
    status.textContent = text;
  }

  // ---- State tab.
  function treeRow(node: TreeNode, depth: number, restore: { path?: string }): HTMLElement {
    const indent = `${depth * 16 + 4}px`;
    if (!node.children) {
      const row = el("li", { className: "leaf" }, el("span", { className: "k", textContent: `${node.key}:` }), el("span", { className: `v ${node.kind}`, textContent: node.preview }));
      row.style.paddingLeft = indent;
      return row;
    }
    const isExpanded = expanded.has(node.path);
    const toggle = el(
      "button",
      { className: "row", type: "button", "aria-expanded": String(isExpanded), "data-path": node.path },
      el("span", { className: "caret", "aria-hidden": "true", textContent: isExpanded ? "▾" : "▸" }),
      el("span", { className: "k", textContent: `${node.key}:` }),
      el("span", { className: "v", textContent: node.preview }),
    );
    toggle.style.paddingLeft = indent;
    toggle.addEventListener("click", () => {
      if (expanded.has(node.path)) expanded.delete(node.path);
      else expanded.add(node.path);
      restore.path = node.path;
      drawState();
    });
    const item = el("li", {}, toggle);
    if (isExpanded) {
      const list = el("ul", { role: "group" });
      for (const child of node.children) list.append(treeRow(child, depth + 1, restore));
      if (node.more > 0) {
        const more = el("li", { className: "more", textContent: moreLabel(node.more) });
        more.style.paddingLeft = `${(depth + 1) * 16 + 4}px`;
        list.append(more);
      }
      item.append(list);
    }
    return item;
  }

  function drawState(): void {
    drawTimer = undefined;
    if (destroyed) return;
    const focusPath = (shadow.activeElement as HTMLElement | null)?.dataset?.path;
    const restore: { path?: string } = { path: focusPath };
    const parts: Node[] = [];
    if (tracked.size === 0) {
      parts.push(el("p", { className: "note", textContent: "No state is tracked yet. Pass states to installDevtools, or call track(name, state)." }));
    }
    for (const [name, value] of tracked) {
      const tree = buildTree(name, value);
      if (!expanded.has(tree.path) && !seenRoots.has(tree.path)) {
        expanded.add(tree.path);
        seenRoots.add(tree.path);
      }
      const list = el("ul", { role: "tree", "aria-label": `State ${name}` });
      list.append(treeRow(tree, 0, restore));
      parts.push(list);
    }
    stateView.replaceChildren(...parts);
    if (restore.path) {
      for (const candidate of stateView.querySelectorAll<HTMLElement>("[data-path]")) {
        if (candidate.dataset.path === restore.path) {
          candidate.focus();
          break;
        }
      }
    }
  }
  const seenRoots = new Set<string>();

  function scheduleDraw(): void {
    if (destroyed || !isOpen || drawTimer !== undefined) return;
    drawTimer = setTimeout(drawState, 30);
  }

  function subscribeState(name: string, value: object): void {
    subscriptions.get(name)?.();
    subscriptions.set(
      name,
      effect(() => {
        subscribe(value);
        scheduleDraw();
      }),
    );
  }

  // ---- Audit tab.
  function runAudit(): void {
    auditTimer = undefined;
    if (destroyed || !isOpen) return;
    const root = options.root ?? document.body;
    try {
      located = auditWithElements(root, options.audit).filter((item) => !(item.element && host.contains(item.element)));
    } catch (error) {
      located = [];
      keys = new Map();
      say(`The audit threw: ${error instanceof Error ? error.message : String(error)}`);
    }
    keys = assignKeys(located);
    if (selected !== undefined) {
      const still = located.find((item) => keyOf(item) === selected);
      selectedElement = still?.element;
      if (!still) selected = undefined;
    }
    placeHighlight();
    drawAudit();
  }

  function scheduleAudit(): void {
    if (destroyed || !isOpen) return;
    if (auditTimer !== undefined) clearTimeout(auditTimer);
    auditTimer = setTimeout(() => {
      if (document.hidden) {
        auditTimer = undefined;
        return;
      }
      runAudit();
    }, delay);
  }

  function drawAudit(): void {
    if (destroyed) return;
    const focusKey = (shadow.activeElement as HTMLElement | null)?.dataset?.key;
    const count = (severity?: AuditSeverity): number => located.filter((item) => !severity || item.issue.severity === severity).length;
    auditTab.textContent = `Audit (${count()})`;

    const chip = (value: Filter, label: string, n: number): HTMLElement => {
      const button = el("button", { className: "chip", type: "button", "aria-pressed": String(filter === value), "data-key": `filter-${value}`, textContent: `${label} ${n}` });
      button.addEventListener("click", () => {
        filter = value;
        drawAudit();
      });
      return button;
    };
    const rerun = el("button", { className: "rerun", type: "button", "data-key": "rerun", textContent: "Re-run audit" });
    rerun.addEventListener("click", () => runAudit());
    const toolbar = el("div", { className: "toolbar", role: "group", "aria-label": "Filter by severity" }, chip("all", "All", count()), chip("error", "Errors", count("error")), chip("warning", "Warnings", count("warning")), rerun);

    const visible = located.filter((item) => filter === "all" || item.issue.severity === filter);
    const list = el("ul", { className: "issues", "aria-label": "Audit issues" });
    for (const item of visible.slice(0, MAX_ISSUES)) {
      const { issue } = item;
      const key = keyOf(item);
      const content: Node[] = [
        el("div", {}, el("span", { className: `sev ${issue.severity}`, textContent: issue.severity }), el("span", { className: "code", textContent: issue.code })),
        el("div", { className: "msg", textContent: issue.message }),
      ];
      if (issue.selector) content.push(el("div", { className: "where", textContent: issue.selector }));
      if (issue.fix) content.push(el("div", { className: "fix", textContent: `Fix: ${issue.fix}` }));
      if (item.element) {
        const button = el("button", { className: "issue", type: "button", "aria-pressed": String(selected === key), "data-key": key });
        button.append(...content);
        button.append(el("div", { className: "hint", textContent: selected === key ? "Highlighted. Select again to clear." : "Select to highlight this element." }));
        button.addEventListener("click", () => select(selected === key ? undefined : key));
        list.append(el("li", {}, button));
      } else {
        const block = el("div", { className: "static" });
        block.append(...content);
        block.append(el("div", { className: "hint", textContent: "No element to highlight: this issue is about the page as a whole." }));
        list.append(el("li", {}, block));
      }
    }
    if (visible.length > MAX_ISSUES) list.append(el("li", { className: "static", textContent: moreLabel(visible.length - MAX_ISSUES) }));
    const empty = located.length === 0 ? "The audit found nothing." : visible.length === 0 ? "No issues match this filter." : "";
    auditView.replaceChildren(toolbar, ...(empty ? [el("p", { className: "note", textContent: empty })] : []), list);
    if (focusKey) {
      for (const candidate of auditView.querySelectorAll<HTMLElement>("[data-key]")) {
        if (candidate.dataset.key === focusKey) {
          candidate.focus();
          break;
        }
      }
    }
  }

  // ---- Tabs, open and close.
  function showTab(next: Tab, focus = false): void {
    tab = next;
    for (const [name, button, view] of [["state", stateTab, stateView], ["audit", auditTab, auditView]] as const) {
      const active = name === tab;
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
      view.hidden = !active;
    }
    if (focus) (tab === "state" ? stateTab : auditTab).focus();
  }
  stateTab.addEventListener("click", () => showTab("state"));
  auditTab.addEventListener("click", () => showTab("audit"));
  tabs.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      showTab(event.key === "ArrowRight" || event.key === "End" ? "audit" : "state", true);
    }
  });
  closeButton.addEventListener("click", () => api.close());
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (selected !== undefined) select(undefined);
    else api.close();
  });

  const onViewportChange = (): void => placeHighlight();

  const api: Devtools = {
    track(name, value) {
      if (destroyed) return;
      tracked.set(name, value);
      if (isOpen) {
        subscribeState(name, value);
        scheduleDraw();
      }
    },
    untrack(name) {
      if (destroyed) return;
      tracked.delete(name);
      subscriptions.get(name)?.();
      subscriptions.delete(name);
      seenRoots.delete(name);
      for (const path of [...expanded]) if (path === name || path.startsWith(`${name}/`)) expanded.delete(path);
      if (isOpen) scheduleDraw();
    },
    refresh() {
      if (destroyed || !isOpen) return;
      drawState();
      runAudit();
    },
    open() {
      if (destroyed || isOpen) return;
      isOpen = true;
      returnFocus = document.activeElement;
      panel.hidden = false;
      for (const [name, value] of tracked) subscribeState(name, value);
      showTab(tab);
      drawState();
      runAudit();
      observer = new MutationObserver((mutations) => {
        if (mutations.some((mutation) => !host.contains(mutation.target))) scheduleAudit();
      });
      observer.observe(options.root ?? document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      addEventListener("scroll", onViewportChange, { capture: true, passive: true });
      addEventListener("resize", onViewportChange, { passive: true });
      addEventListener("resize", scheduleAudit, { passive: true });
      (tab === "state" ? stateTab : auditTab).focus();
    },
    close() {
      if (destroyed || !isOpen) return;
      isOpen = false;
      panel.hidden = true;
      highlight.hidden = true;
      selected = undefined;
      selectedElement = undefined;
      stopFollowing();
      stopWatching();
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus();
      returnFocus = null;
      options.onClose?.();
    },
    destroy() {
      if (destroyed) return;
      api.close();
      destroyed = true;
      tracked.clear();
      host.remove();
    },
  };

  function stopWatching(): void {
    for (const dispose of subscriptions.values()) dispose();
    subscriptions.clear();
    observer?.disconnect();
    observer = undefined;
    if (drawTimer !== undefined) clearTimeout(drawTimer);
    if (auditTimer !== undefined) clearTimeout(auditTimer);
    drawTimer = auditTimer = undefined;
    removeEventListener("scroll", onViewportChange, { capture: true });
    removeEventListener("resize", onViewportChange);
    removeEventListener("resize", scheduleAudit);
  }

  (host as HTMLElement & { destroyDevtools?: () => void }).destroyDevtools = () => api.destroy();
  document.documentElement.append(host);
  showTab(tab);
  for (const [name, value] of Object.entries(options.states ?? {})) tracked.set(name, value);
  return api;
}
