import { mount, type Child, type Dispose } from "./dom.js";
import { setHost, type Host } from "./host.js";

export type HydrationErrorKind =
  | "no-server-markup"
  | "tag"
  | "text"
  | "extra-client-node"
  | "unclaimed-server-node"
  | "structure";

export interface HydrationErrorDetails {
  kind: HydrationErrorKind;
  /** Creation index of the node, or -1 when there is none. */
  index: number;
  expected: string;
  found: string;
  /** Path from the hydration root, such as `main#app > section:nth-child(2) > p`. */
  path: string;
  /** A short piece of the server HTML near the problem. */
  snippet: string;
  hint: string;
}

const CAUSES =
  "The usual causes: a value that differs between server and client (Date.now(), Math.random(), toLocaleString, time zones), " +
  "reading window, document or localStorage during render, state that changed between prerender and hydrate " +
  "(start the client from the same state, see readState), or HTML the browser rewrote while parsing " +
  "(for example a <tr> without a <tbody>, or a <div> inside a <p>).";

/** Thrown by `hydrate()` when the client render does not match the server markup. */
export class HydrationError extends Error implements HydrationErrorDetails {
  readonly kind: HydrationErrorKind;
  readonly index: number;
  readonly expected: string;
  readonly found: string;
  readonly path: string;
  readonly snippet: string;
  readonly hint: string;

  constructor(details: HydrationErrorDetails) {
    const where = details.index >= 0 ? ` at node #${details.index}` : "";
    super(
      `Hydration mismatch${where} (${details.kind})\n` +
        `  path:     ${details.path}\n` +
        `  expected: ${details.expected}\n` +
        `  found:    ${details.found}\n` +
        `  server html: ${details.snippet}\n` +
        `  hint: ${details.hint}`,
    );
    this.name = "HydrationError";
    this.kind = details.kind;
    this.index = details.index;
    this.expected = details.expected;
    this.found = details.found;
    this.path = details.path;
    this.snippet = details.snippet;
    this.hint = details.hint;
  }
}

const MARKER = /^mh:(\d+)$/;

function label(element: Element): string {
  const tag = element.localName;
  return element.id ? `${tag}#${element.id}` : tag;
}

function pathTo(node: Node | null, root: Element): string {
  const parts: string[] = [];
  let current: Node | null = node;
  if (current && current.nodeType !== 1) {
    parts.push(current.nodeType === 3 ? "#text" : "#comment");
    current = current.parentNode;
  }
  while (current && current !== root && current.nodeType === 1) {
    const element = current as Element;
    const siblings = element.parentElement?.children.length ?? 1;
    const position = element.parentElement ? Array.prototype.indexOf.call(element.parentElement.children, element) + 1 : 1;
    parts.push(siblings > 1 ? `${element.localName}:nth-child(${position})` : element.localName);
    current = current.parentNode;
  }
  parts.push(label(root));
  return parts.reverse().join(" > ");
}

function clean(html: string, limit = 140): string {
  const text = html
    .replace(/ data-mh="\d+"/g, "")
    .replace(/<!--mh:\d+-->/g, "")
    .replace(/\s+/g, " ");
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}

function snippetOf(node: Node | null): string {
  if (!node) return "(nothing)";
  if (node.nodeType === 1) return clean((node as Element).outerHTML);
  const parent = node.parentElement;
  return parent ? clean(parent.outerHTML) : clean(node.textContent ?? "");
}

const show = (text: string): string => JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}...` : text);

interface Index {
  elements: Map<number, Element>;
  markers: Map<number, Comment>;
}

function indexServerNodes(root: Element): Index {
  const elements = new Map<number, Element>();
  const markers = new Map<number, Comment>();
  const walk = (parent: Node): void => {
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 1) {
        const id = (node as Element).getAttribute("data-mh");
        if (id !== null) elements.set(Number(id), node as Element);
        walk(node);
      } else if (node.nodeType === 8) {
        const match = MARKER.exec((node as Comment).data);
        if (match) markers.set(Number(match[1]), node as Comment);
      }
    }
  };
  walk(root);
  return { elements, markers };
}

class Session implements Host {
  private counter = 0;
  private claimed = new Set<number>();
  private lastClaimed: Node | null = null;
  private texts: Array<{ index: number; node: Text; server: string }> = [];
  /** Nodes appended to a fragment that has no real contents (fragments are virtual here). */
  private virtual = new WeakMap<Node, Node[]>();
  hydrating = true;

  constructor(
    private root: Element,
    private server: Index,
  ) {}

  /** The stand-in `mount()` writes the top-level nodes into. */
  readonly proxy = {
    nodeType: 1,
    replaceChildren: () => {
      if (!this.hydrating) this.root.replaceChildren();
    },
  } as unknown as Element;

  private fail(details: Omit<HydrationErrorDetails, "path" | "hint"> & { at?: Node | null; hint?: string }): never {
    const { at, hint, ...rest } = details;
    const anchor = at ?? this.lastClaimed ?? this.root;
    throw new HydrationError({ ...rest, path: pathTo(anchor, this.root), hint: hint ?? CAUSES });
  }

  private missing(index: number, expected: string): never {
    const total = this.server.elements.size + this.server.markers.size;
    return this.fail({
      kind: "extra-client-node",
      index,
      expected,
      found: `nothing: the server markup has no node #${index} (it sent ${total} nodes in total)`,
      snippet: snippetOf(this.lastClaimed?.parentNode ?? this.root),
      hint:
        "The client created more nodes than the server rendered. The path is the last node that matched. " +
        "Check for a condition (when, each, an if) that is true on the client but was false on the server. " +
        CAUSES,
    });
  }

  element(tag: string): Element {
    const index = this.counter++;
    const element = this.server.elements.get(index);
    if (!element) return this.missing(index, `<${tag.toLowerCase()}>`);
    if (element.localName !== tag.toLowerCase()) {
      return this.fail({
        kind: "tag",
        index,
        at: element,
        expected: `<${tag.toLowerCase()}>`,
        found: `<${element.localName}>`,
        snippet: snippetOf(element),
        hint:
          "Nodes are matched in creation order, so a node added or removed earlier on one side " +
          "(a list item, a branch of when) shifts every later node and shows up as a tag mismatch here. " +
          CAUSES,
      });
    }
    this.claimed.add(index);
    this.lastClaimed = element;
    return element;
  }

  text(data: string): Text {
    const index = this.counter++;
    const marker = this.server.markers.get(index);
    if (!marker) return this.missing(index, `text ${show(data)}`);
    let node = marker.nextSibling;
    if (!node || node.nodeType !== 3) {
      node = marker.ownerDocument.createTextNode("");
      marker.after(node);
    }
    const text = node as Text;
    const server = text.data;
    if (data !== "" && data !== server) {
      return this.fail({
        kind: "text",
        index,
        at: text,
        expected: `text ${show(data)}`,
        found: server === "" ? "no text (an empty node)" : `text ${show(server)}`,
        snippet: snippetOf(text),
      });
    }
    // Dynamic text starts empty and is filled by its effect. Clear it now and compare at the end.
    if (data === "") text.data = "";
    this.texts.push({ index, node: text, server });
    this.claimed.add(index);
    this.lastClaimed = text;
    return text;
  }

  fragment(): DocumentFragment {
    const fragment = this.root.ownerDocument.createDocumentFragment();
    this.virtual.set(fragment, []);
    return fragment;
  }

  /** Make sure `node` (or the nodes a virtual fragment stands for) already lives in `parent`. */
  private within(parent: Node, node: Node): void {
    const kids = this.virtual.get(node);
    if (kids) {
      for (const kid of kids) this.within(parent, kid);
      return;
    }
    if (node.parentNode === parent) return;
    if (node.parentNode === null) {
      parent.appendChild(node);
      return;
    }
    const index = this.indexOf(node);
    this.fail({
      kind: "structure",
      index,
      at: node,
      expected: `${describeNode(node)} inside ${parent === this.root ? label(this.root) : describeNode(parent)}`,
      found: `${describeNode(node)} inside ${describeNode(node.parentNode)} in the server markup`,
      snippet: snippetOf(node.parentNode),
      hint:
        "The client placed this node under a different parent than the server markup has. " +
        "If the HTML looks right, the browser may have rewritten it while parsing (a <tr> without a <tbody>, a block element inside a <p>). " +
        CAUSES,
    });
  }

  private indexOf(node: Node): number {
    for (const [index, element] of this.server.elements) if (element === node) return index;
    for (const { index, node: text } of this.texts) if (text === node) return index;
    return -1;
  }

  append(parent: Node, child: Node): void {
    const kids = this.virtual.get(parent);
    if (kids) {
      const nested = this.virtual.get(child);
      kids.push(...(nested ?? [child]));
      return;
    }
    this.within(parent === (this.proxy as unknown as Node) ? this.root : parent, child);
  }

  before(anchor: ChildNode, node: Node): void {
    if (anchor.parentNode) this.within(anchor.parentNode, node);
    else anchor.before(node);
  }

  /** Compare dynamic text, then make sure the client used every node the server sent. */
  verify(): void {
    for (const { index, node, server } of this.texts) {
      if (node.data !== server) {
        this.fail({
          kind: "text",
          index,
          at: node,
          expected: `text ${show(node.data)}`,
          found: server === "" ? "no text (an empty node)" : `text ${show(server)}`,
          snippet: snippetOf(node),
        });
      }
    }
    const left: Array<{ index: number; node: Node }> = [];
    for (const [index, element] of this.server.elements) if (!this.claimed.has(index)) left.push({ index, node: element });
    for (const [index, marker] of this.server.markers) if (!this.claimed.has(index)) left.push({ index, node: marker });
    if (left.length > 0) {
      left.sort((a, b) => a.index - b.index);
      const first = left[0];
      const what =
        first.node.nodeType === 1 ? describeNode(first.node) : `text ${show(first.node.nextSibling?.textContent ?? "")}`;
      this.fail({
        kind: "unclaimed-server-node",
        index: first.index,
        at: first.node,
        expected: "nothing: the client never created this node",
        found: `${what} (${left.length} server node${left.length === 1 ? "" : "s"} unused, first is #${first.index})`,
        snippet: snippetOf(first.node),
        hint:
          "The server rendered more nodes than the client created. " +
          "Check for a condition that is true on the server but false on the client. " +
          CAUSES,
      });
    }
  }

  /** Remove the markers. Anchors stay as the empty text nodes the client would have made. */
  finish(): void {
    this.hydrating = false;
    for (const element of this.server.elements.values()) element.removeAttribute("data-mh");
    for (const marker of this.server.markers.values()) marker.remove();
  }

  /** After a failure: put the server text back so the page stays readable. */
  restore(): void {
    for (const { node, server } of this.texts) node.data = server;
  }
}

function describeNode(node: Node): string {
  return node.nodeType === 1 ? `<${(node as Element).localName}>` : node.nodeType === 3 ? "a text node" : "a node";
}

/**
 * Attach the app to server-rendered markup. The nodes the server sent are kept:
 * props, listeners and effects bind to them, and nothing is rebuilt or duplicated.
 * `render` must produce the same nodes, in the same order, as the server render did.
 * Throws a `HydrationError` that says where and why the two differ.
 */
export function hydrate(target: Element, render: () => Child): Dispose {
  const server = indexServerNodes(target);
  if (server.elements.size + server.markers.size === 0) {
    throw new HydrationError({
      kind: "no-server-markup",
      index: -1,
      expected: "server markup produced by mudara/server",
      found: `${label(target)} has no data-mh or <!--mh:N--> markers`,
      path: label(target),
      snippet: snippetOf(target),
      hint:
        "Render the HTML with renderToString() or prerender() from mudara/server and put it inside this element. " +
        "For a page that has no server markup, use mount() instead.",
    });
  }
  const session = new Session(target, server);
  let dispose: Dispose | undefined;
  setHost(session);
  try {
    dispose = mount(session.proxy, render);
    session.verify();
    session.finish();
  } catch (error) {
    session.restore();
    dispose?.();
    throw error;
  } finally {
    setHost(undefined);
  }
  return dispose;
}

/** Read the state written by `prerender(render, { state })`. Returns undefined when there is none. */
export function readState<T = unknown>(id = "mudara-state"): T | undefined {
  const script = document.getElementById(id);
  if (!script || script.textContent === null) return undefined;
  return JSON.parse(script.textContent) as T;
}
