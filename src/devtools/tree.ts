import { toRaw } from "../reactivity.js";

export type TreeKind =
  | "object"
  | "array"
  | "map"
  | "set"
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "undefined"
  | "function"
  | "symbol"
  | "bigint"
  | "date"
  | "cycle"
  | "getter"
  | "error"
  | "deep";

export interface TreeNode {
  /** Property name, array index, or the tracked state's name. */
  key: string;
  /** Stable id built from the keys above this node, used to remember what is expanded. */
  path: string;
  kind: TreeKind;
  /** One-line text: the value for leaves, a summary such as `Array(3)` for containers. */
  preview: string;
  /** Present for containers. Truncated to `maxItems`. */
  children?: TreeNode[];
  /** How many entries were left out of `children`. */
  more: number;
}

export interface TreeOptions {
  /** Most children shown for one container. Default 100. */
  maxItems?: number;
  /** Deepest level that is walked. Default 8. */
  maxDepth?: number;
  /** Most nodes built in one call, so a huge or highly shared graph cannot hang the page. Default 2000. */
  maxNodes?: number;
  /** Longest string shown. Default 80. */
  maxString?: number;
}

const DEFAULTS = { maxItems: 100, maxDepth: 8, maxNodes: 2000, maxString: 80 };

interface Budget {
  maxItems: number;
  maxDepth: number;
  maxNodes: number;
  maxString: number;
  nodes: number;
}

function leaf(key: string, path: string, kind: TreeKind, preview: string): TreeNode {
  return { key, path, kind, preview, more: 0 };
}

function quote(text: string, max: number): string {
  const clipped = text.length > max ? `${text.slice(0, max)}...` : text;
  return JSON.stringify(clipped);
}

/** Read a property without running a getter, and without going through a reactive proxy. */
function read(object: object, key: string | number): { ok: true; value: unknown } | { ok: false; kind: "getter" | "error" } {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor) return { ok: true, value: undefined };
    if ("value" in descriptor) return { ok: true, value: descriptor.value };
    return { ok: false, kind: "getter" };
  } catch {
    return { ok: false, kind: "error" };
  }
}

function build(key: string, path: string, input: unknown, depth: number, ancestors: object[], budget: Budget): TreeNode {
  budget.nodes += 1;
  switch (typeof input) {
    case "string":
      return leaf(key, path, "string", quote(input, budget.maxString));
    case "number":
      return leaf(key, path, "number", String(input));
    case "boolean":
      return leaf(key, path, "boolean", String(input));
    case "undefined":
      return leaf(key, path, "undefined", "undefined");
    case "bigint":
      return leaf(key, path, "bigint", `${input}n`);
    case "symbol":
      return leaf(key, path, "symbol", String(input));
    case "function":
      return leaf(key, path, "function", `function ${(input as { name?: string }).name || "(anonymous)"}()`);
    default:
      break;
  }
  if (input === null) return leaf(key, path, "null", "null");

  // Always work on the raw object: reading it never registers a dependency and never touches the proxy traps.
  const value = toRaw(input as object);
  if (ancestors.includes(value)) return leaf(key, path, "cycle", "[circular reference]");
  if (value instanceof Date) {
    return leaf(key, path, "date", Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString());
  }

  const isArray = Array.isArray(value);
  const isMap = value instanceof Map;
  const isSet = value instanceof Set;
  const kind: TreeKind = isArray ? "array" : isMap ? "map" : isSet ? "set" : "object";

  let entries: Array<[string, unknown, boolean]>; // key, value, readable
  let total: number;
  let summary: string;
  if (isArray) {
    total = value.length;
    summary = `Array(${total})`;
  } else if (isMap) {
    total = value.size;
    summary = `Map(${total})`;
  } else if (isSet) {
    total = value.size;
    summary = `Set(${total})`;
  } else {
    const keys = Object.keys(value);
    total = keys.length;
    const name = (Object.getPrototypeOf(value) as { constructor?: { name?: string } } | null)?.constructor?.name;
    summary = `${name && name !== "Object" ? `${name} ` : ""}{${total} ${total === 1 ? "key" : "keys"}}`;
  }

  if (depth >= budget.maxDepth) {
    return { key, path, kind, preview: `${summary} (too deep to show)`, more: total };
  }

  const shown = Math.min(total, budget.maxItems);
  entries = [];
  if (isArray) {
    for (let index = 0; index < shown; index++) {
      const result = read(value, index);
      entries.push([String(index), result.ok ? result.value : result.kind, result.ok]);
    }
  } else if (isMap) {
    let index = 0;
    for (const [mapKey, mapValue] of value) {
      if (index++ >= shown) break;
      entries.push([typeof mapKey === "string" ? mapKey : String(mapKey), mapValue, true]);
    }
  } else if (isSet) {
    let index = 0;
    for (const item of value) {
      if (index++ >= shown) break;
      entries.push([String(index - 1), item, true]);
    }
  } else {
    for (const name of Object.keys(value).slice(0, shown)) {
      const result = read(value, name);
      entries.push([name, result.ok ? result.value : result.kind, result.ok]);
    }
  }

  const children: TreeNode[] = [];
  const next = [...ancestors, value];
  let used = 0;
  for (const [childKey, childValue, readable] of entries) {
    if (budget.nodes >= budget.maxNodes) break;
    used += 1;
    const childPath = `${path}/${childKey}`;
    if (!readable) {
      budget.nodes += 1;
      children.push(leaf(childKey, childPath, childValue as "getter" | "error", childValue === "getter" ? "[getter, not run]" : "[unreadable]"));
    } else {
      children.push(build(childKey, childPath, childValue, depth + 1, next, budget));
    }
  }
  return { key, path, kind, preview: summary, children, more: total - used };
}

/**
 * Turn any value into a plain tree the panel can draw. Pure: it never writes to the value, never runs
 * getters, and reads through `toRaw` so it creates no reactive dependencies. Cycles become a leaf,
 * long containers are cut at `maxItems`, and `maxNodes` bounds the total work.
 */
export function buildTree(name: string, value: unknown, options: TreeOptions = {}): TreeNode {
  const budget: Budget = { ...DEFAULTS, ...options, nodes: 0 };
  return build(name, name, value, 0, [], budget);
}

/** Text for the "and N more" row. */
export function moreLabel(count: number): string {
  return `and ${count} more`;
}
