import {
  createOwner,
  effect,
  onCleanup,
  onDispose,
  untrack,
  type Dispose,
} from "./reactivity.js";
import { host } from "./host.js";

export type { Dispose } from "./reactivity.js";
export {
  reactive,
  state,
  computed,
  batch,
  effect,
  untrack,
  onCleanup,
  onDispose,
  createOwner,
  toRaw,
  isReactive,
  type Computed,
} from "./reactivity.js";

export type Child =
  | Node
  | string
  | number
  | boolean
  | null
  | undefined
  | (() => unknown)
  | Child[];

export type Props = Record<string, unknown>;

export type Component<P extends Props = Props> = (
  props: P,
  children: Child[],
) => Child;

const newElement = (tag: string): Element =>
  host ? host.element(tag) : document.createElement(tag);
const newText = (data: string): Text =>
  host ? host.text(data) : document.createTextNode(data);
const newFragment = (): DocumentFragment =>
  host ? host.fragment() : document.createDocumentFragment();
const place = (parent: Node, child: Node): void => {
  if (host) host.append(parent, child);
  else parent.appendChild(child);
};
const insertBefore = (anchor: ChildNode, node: Node): void => {
  if (host) host.before(anchor, node);
  else anchor.before(node);
};
const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && typeof (value as Node).nodeType === "number";

function toText(value: unknown): string {
  if (value === null || value === undefined || typeof value === "boolean") return "";
  return String(value);
}

function isTextValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

function appendChild(parent: Node, child: Child): void {
  if (child === null || child === undefined || typeof child === "boolean") return;
  if (Array.isArray(child)) {
    for (const nested of child) appendChild(parent, nested);
    return;
  }
  if (typeof child === "function") {
    place(parent, dynamicChild(child as () => unknown));
    return;
  }
  if (isNode(child)) {
    place(parent, child);
    return;
  }
  place(parent, newText(String(child)));
}

function normalizeNode(value: unknown): Node {
  if (isNode(value)) return value;
  if (typeof value === "function") return normalizeNode((value as () => unknown)());
  if (Array.isArray(value)) {
    const fragment = newFragment();
    appendChild(fragment, value as Child);
    return fragment;
  }
  return newText(toText(value));
}

function normalizeSingle(value: unknown): Node {
  const node = normalizeNode(value);
  if (node.nodeType === 11) {
    const wrapper = newElement("span") as HTMLElement;
    wrapper.style.display = "contents";
    place(wrapper, node);
    return wrapper;
  }
  return node;
}

function dynamicChild(fn: () => unknown): Node {
  const anchor = newText("");
  const holder = newFragment();
  place(holder, anchor);

  let current: Node | undefined;
  let currentText: Text | undefined;
  let disposeBranch: Dispose | undefined;

  effect(() => {
    onCleanup(() => {
      disposeBranch?.();
      disposeBranch = undefined;
      current?.parentNode?.removeChild(current);
      current = undefined;
      currentText = undefined;
    });

    const value = fn();
    if (currentText && isTextValue(value)) {
      currentText.data = toText(value);
      return;
    }

    const created = createOwner(() => untrack(() => normalizeSingle(value)));
    disposeBranch = created.dispose;
    const node = created.result;
    currentText = isTextValue(value) && node.nodeType === 3 ? (node as Text) : undefined;
    if (isTextValue(value) && currentText) currentText.data = toText(value);
    insertBefore(anchor, node);
    current = node;
  });

  return holder;
}

export function Fragment(_props: Props, children: Child[]): Node {
  const fragment = newFragment();
  for (const child of children) appendChild(fragment, child);
  return fragment;
}

function isPropsObject(value: unknown): value is Props {
  if (typeof value !== "object" || value === null) return false;
  if (isNode(value) || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function attributeName(name: string): string {
  if (name === "className") return "class";
  if (name === "htmlFor") return "for";
  return name;
}

function applyProp(element: Element, name: string, value: unknown): void {
  const attr = attributeName(name);
  if (attr === "style" && typeof value === "object" && value !== null && !isNode(value)) {
    const style = (element as HTMLElement).style;
    for (const [key, styleValue] of Object.entries(value as Record<string, unknown>)) {
      if (styleValue === null || styleValue === undefined) continue;
      style.setProperty(
        key.startsWith("--") ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
        String(styleValue),
      );
    }
    return;
  }
  if (attr === "dataset" && typeof value === "object" && value !== null) {
    const dataset = (element as HTMLElement).dataset;
    for (const [key, datasetValue] of Object.entries(value as Record<string, unknown>)) {
      dataset[key] = String(datasetValue ?? "");
    }
    return;
  }
  if (
    (attr === "value" || attr === "checked" || attr === "selected") &&
    attr in element
  ) {
    try {
      (element as unknown as Record<string, unknown>)[attr] = value ?? "";
      return;
    } catch {
      // Fall through to attribute handling.
    }
  }
  if (value === null || value === undefined || value === false) {
    element.removeAttribute(attr);
  } else if (value === true) {
    element.setAttribute(attr, "");
  } else {
    element.setAttribute(attr, String(value));
  }
}

function applyProps(element: Element, props: Props): void {
  for (const [rawName, value] of Object.entries(props)) {
    if (rawName === "key") continue;
    const eventMatch = /^on([A-Za-z]+)$/.exec(rawName);
    if (eventMatch && typeof value === "function") {
      element.addEventListener(
        eventMatch[1].toLowerCase(),
        value as EventListener,
      );
      continue;
    }
    if (typeof value === "function") {
      const getter = value as () => unknown;
      effect(() => {
        applyProp(element, rawName, getter());
      });
      continue;
    }
    applyProp(element, rawName, value);
  }
}

export function h(
  tag: string | Component,
  propsOrChild?: Props | Child | null,
  ...restChildren: Child[]
): Node {
  let props: Props | undefined;
  const children: Child[] = [...restChildren];
  if (isPropsObject(propsOrChild)) {
    props = propsOrChild;
  } else if (propsOrChild !== undefined && propsOrChild !== null) {
    children.unshift(propsOrChild as Child);
  }

  if (typeof tag === "function") {
    const result = (tag as Component)(props ?? {}, children);
    return normalizeNode(result);
  }

  const element = newElement(tag);
  if (props) applyProps(element, props);
  for (const child of children) appendChild(element, child);
  return element;
}

/** Dynamic text node. The getter is tracked; only the text changes. */
export function text(value: unknown): Text {
  if (typeof value === "function") {
    const node = newText("");
    effect(() => {
      node.data = toText((value as () => unknown)());
    });
    return node;
  }
  return newText(toText(value));
}

/**
 * Render `render()` when the condition is truthy, otherwise `fallback()`.
 * The condition is tracked; each branch owns (and disposes) its effects.
 */
export function when(
  condition: () => unknown,
  render: () => Child,
  fallback?: () => Child,
): Node {
  return dynamicChild(() =>
    condition() ? render : fallback ? fallback : null,
  );
}

interface EachEntry {
  key: unknown;
  item: unknown;
  index: number;
  node: Node;
  dispose: Dispose;
}

/**
 * Keyed list rendering. A row is reused, and moved if needed, while its key and item
 * reference are stable. It is rebuilt only when its item changes, or when its index changes and
 * the render function declares an index parameter. Removed or replaced items retire first and
 * dispose at the next microtask, so a same-task swap can still revive them.
 * A key that appears more than once renders once per occurrence.
 */
export function each<T>(
  items: () => Iterable<T> | null | undefined,
  renderItem: (item: T, index: number) => Child,
  keyFn?: (item: T, index: number) => unknown,
): Node {
  const anchor = newText("");
  const holder = newFragment();
  place(holder, anchor);
  // Entries per key, one slot per occurrence, so a key that appears twice renders twice.
  let entries = new Map<unknown, EachEntry[]>();
  // Rows are reused across updates only if they live outside the effect's per-run cleanup.
  const usesIndex = renderItem.length >= 2;

  const removeEntry = (entry: EachEntry): void => {
    entry.dispose();
    entry.node.parentNode?.removeChild(entry.node);
  };

  // Removed rows retire instead of disposing at once. Disposal waits for
  // a microtask, so writes in the same synchronous task (an unbatched
  // swap) can revive the entry and move its node instead of rebuilding
  // it. The node detaches immediately; only branch disposal is deferred.
  let retired: EachEntry[] = [];
  let flushScheduled = false;
  const flushRetired = (): void => {
    flushScheduled = false;
    const pending = retired;
    retired = [];
    for (const entry of pending) removeEntry(entry);
  };
  const retireEntry = (entry: EachEntry): void => {
    entry.node.parentNode?.removeChild(entry.node);
    if (!retired.includes(entry)) retired.push(entry);
    if (!flushScheduled) {
      flushScheduled = true;
      queueMicrotask(flushRetired);
    }
  };
  const reviveEntry = (key: unknown, item: T, index: number): EachEntry | undefined => {
    const at = retired.findIndex(
      (entry) => entry.key === key && entry.item === item && (!usesIndex || entry.index === index),
    );
    if (at < 0) return undefined;
    const [entry] = retired.splice(at, 1);
    return entry;
  };

  onDispose(() => {
    flushRetired();
    for (const slot of entries.values()) for (const entry of slot) removeEntry(entry);
    entries.clear();
  });

  effect(() => {
    const list = Array.from(items() ?? []);
    const next = new Map<unknown, EachEntry[]>();
    const ordered: EachEntry[] = [];

    list.forEach((item, index) => {
      const key = keyFn ? keyFn(item, index) : typeof item === "object" && item !== null ? item : index;
      let slot = next.get(key);
      if (!slot) next.set(key, (slot = []));
      let entry = entries.get(key)?.[slot.length];
      // A row is rebuilt when its item changes. Its index only matters if the render function reads it.
      if (entry && (entry.item !== item || (usesIndex && entry.index !== index))) {
        retireEntry(entry);
        entry = undefined;
      }
      if (!entry) entry = reviveEntry(key, item, index);
      if (!entry) {
        const created = createOwner(() =>
          untrack(() => normalizeSingle(renderItem(item, index))),
        );
        entry = { key, item, index, node: created.result, dispose: created.dispose };
      } else {
        entry.index = index;
      }
      slot.push(entry);
      ordered.push(entry);
    });

    const kept = new Set(ordered);
    for (const slot of entries.values()) {
      for (const entry of slot) if (!kept.has(entry)) retireEntry(entry);
    }
    entries = next;

    // Place rows back to front, and leave a row alone if it is already in the right spot.
    let reference: ChildNode = anchor;
    for (let i = ordered.length - 1; i >= 0; i--) {
      const node = ordered[i].node;
      if (host || node.nextSibling !== reference || node.parentNode !== reference.parentNode) {
        insertBefore(reference, node);
      }
      reference = node as ChildNode;
    }
  });

  return holder;
}

/** Two-way binding for text-like inputs: `bindValue(state, "name")`. */
export function bindValue<T extends object, K extends keyof T>(
  target: T,
  key: K,
): Props {
  return {
    value: () => target[key],
    onInput: (event: Event) => {
      (target as Record<K, unknown>)[key] = (event.target as HTMLInputElement).value;
    },
    onChange: (event: Event) => {
      (target as Record<K, unknown>)[key] = (event.target as HTMLInputElement).value;
    },
  };
}

/** Two-way binding for checkboxes: `bindChecked(state, "done")`. */
export function bindChecked<T extends object, K extends keyof T>(
  target: T,
  key: K,
): Props {
  return {
    checked: () => Boolean(target[key]),
    onChange: (event: Event) => {
      (target as Record<K, unknown>)[key] = (event.target as HTMLInputElement).checked;
    },
  };
}

export function mount(
  target: Element,
  render: () => Child,
): Dispose {
  target.replaceChildren();
  const created = createOwner(() => {
    appendChild(target, untrack(render));
  });
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    created.dispose();
    target.replaceChildren();
  };
}
