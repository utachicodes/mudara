import { mount, type Child } from "./dom.js";
import { setHost, type Host } from "./host.js";

/**
 * Server rendering. Runs in plain Node with no DOM library: a tiny server DOM
 * implements the subset of the DOM that `h()` and the guarded primitives use.
 *
 * Every element and text node gets a creation index. Elements are written with
 * `data-mh="N"`, text nodes are preceded by a `<!--mh:N-->` comment. The browser
 * claims nodes by that index, see `mudara/hydrate`.
 */

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr",
]);
/** Elements whose content the HTML parser reads as raw text, so marker comments cannot live inside. */
const RAW_TEXT = new Set([
  "script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "plaintext",
]);
const TAG_NAME = /^[a-zA-Z][a-zA-Z0-9-]*$/;
const ATTR_NAME = /^[^\s"'<>/=\u0000-\u001f]+$/;

class SNode {
  parentNode: SNode | null = null;
  childNodes: SNode[] = [];
  /** Creation index, assigned by the server host. Fragments have none. */
  mh = -1;
  constructor(readonly nodeType: number) {}

  insertBefore(child: SNode, ref: SNode | null): SNode {
    const moving = child.nodeType === 11 ? child.childNodes.splice(0) : [child];
    for (const node of moving) {
      node.parentNode?.removeChild(node);
      const at = ref ? this.childNodes.indexOf(ref) : -1;
      if (at < 0) this.childNodes.push(node);
      else this.childNodes.splice(at, 0, node);
      node.parentNode = this;
    }
    return child;
  }

  appendChild(child: SNode): SNode {
    return this.insertBefore(child, null);
  }

  removeChild(child: SNode): SNode {
    const at = this.childNodes.indexOf(child);
    if (at >= 0) this.childNodes.splice(at, 1);
    child.parentNode = null;
    return child;
  }

  before(...nodes: unknown[]): void {
    for (const node of nodes) {
      if (node instanceof SNode) this.parentNode?.insertBefore(node, this);
    }
  }

  replaceChildren(): void {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
  }
}

class SText extends SNode {
  constructor(public data: string) {
    super(3);
  }
}

class SFragment extends SNode {
  constructor() {
    super(11);
  }
}

type Writable = "value" | "checked" | "selected";
const PROPS: Record<string, Writable[]> = {
  input: ["value", "checked"],
  textarea: ["value"],
  select: ["value"],
  option: ["selected", "value"],
};

const kebab = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

class SElement extends SNode {
  readonly localName: string;
  attrs = new Map<string, string>();
  props = new Map<Writable, string | boolean>();
  styles = new Map<string, string>();
  readonly style: Record<string, unknown>;
  readonly dataset: Record<string, unknown>;

  constructor(tag: string) {
    super(1);
    if (!TAG_NAME.test(tag)) throw new Error(`mudara/server: "${tag}" is not a valid tag name.`);
    this.localName = tag.toLowerCase();
    for (const name of PROPS[this.localName] ?? []) {
      Object.defineProperty(this, name, {
        enumerable: true,
        get: () => this.props.get(name),
        set: (value: unknown) => {
          this.props.set(name, name === "value" ? String(value ?? "") : Boolean(value));
        },
      });
    }
    this.style = new Proxy(
      {},
      {
        set: (_target, key, value) => {
          if (typeof key === "string") this.styles.set(kebab(key), String(value));
          return true;
        },
        get: (_target, key) => {
          if (key === "setProperty") return (name: string, value: string) => this.styles.set(name, String(value));
          return typeof key === "string" ? this.styles.get(kebab(key)) : undefined;
        },
      },
    );
    this.dataset = new Proxy(
      {},
      {
        set: (_target, key, value) => {
          if (typeof key === "string") this.attrs.set(`data-${kebab(key)}`, String(value));
          return true;
        },
      },
    );
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  /** Event handlers are never serialized, so there is nothing to record. */
  addEventListener(): void {}
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#13;");
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

function describe(node: SNode): string {
  return node instanceof SElement ? `<${node.localName}>` : "a text node";
}

function textOf(node: SNode): string {
  if (node instanceof SText) return node.data;
  return node.childNodes.map(textOf).join("");
}

function attributeList(element: SElement): Array<[string, string | true]> {
  const out = new Map<string, string | true>();
  for (const [name, value] of element.attrs) out.set(name, value);
  const { props, localName } = element;
  if (props.has("value") && localName !== "textarea" && localName !== "select") {
    out.set("value", props.get("value") as string);
  }
  if (props.get("checked") === true) out.set("checked", true);
  if (props.get("selected") === true) out.set("selected", true);
  if (element.styles.size > 0) {
    const own = out.get("style");
    const declarations = [...element.styles].map(([key, value]) => `${key}: ${value}`).join("; ");
    out.set("style", `${typeof own === "string" && own ? `${own.replace(/;?\s*$/, "; ")}` : ""}${declarations};`);
  }
  return [...out];
}

function serialize(node: SNode, attached: Set<number>): string {
  if (node instanceof SText) {
    attached.add(node.mh);
    return `<!--mh:${node.mh}-->${escapeText(node.data)}`;
  }
  const element = node as SElement;
  const tag = element.localName;
  attached.add(element.mh);
  let open = `<${tag} data-mh="${element.mh}"`;
  for (const [name, value] of attributeList(element)) {
    if (!ATTR_NAME.test(name)) throw new Error(`mudara/server: "${name}" is not a valid attribute name on <${tag}>.`);
    // Inline handler attributes are never serialized. Handlers are bound by the client.
    if (/^on/i.test(name)) continue;
    if (name === "data-mh") throw new Error(`mudara/server: data-mh is reserved on <${tag}>; remove it.`);
    open += value === true ? ` ${name}` : ` ${name}="${escapeAttr(value)}"`;
  }
  open += ">";
  if (VOID.has(tag)) {
    if (element.childNodes.length > 0) throw new Error(`mudara/server: <${tag}> is a void element and cannot have children.`);
    return open;
  }
  if (RAW_TEXT.has(tag)) {
    if (element.childNodes.length > 0) {
      throw new Error(
        `mudara/server: <${tag}> children are not supported in server rendering, because the HTML parser reads its content as raw text. ` +
          (tag === "textarea" ? "Use the value prop." : "Load it from a file or set it after hydration."),
      );
    }
    const raw = tag === "textarea" ? ((element.props.get("value") as string | undefined) ?? "") : "";
    return `${open}${raw.startsWith("\n") ? "\n" : ""}${escapeText(raw)}</${tag}>`;
  }
  let inner = "";
  const selected = tag === "select" ? (element.props.get("value") as string | undefined) : undefined;
  for (const child of element.childNodes) {
    if (selected !== undefined && child instanceof SElement && child.localName === "option") {
      const value = (child.props.get("value") as string | undefined) ?? child.attrs.get("value") ?? textOf(child);
      if (value === selected) child.props.set("selected", true);
    }
    inner += serialize(child, attached);
  }
  return `${open}${inner}</${tag}>`;
}

class ServerHost implements Host {
  created: SNode[] = [];

  private register<T extends SNode>(node: T): T {
    node.mh = this.created.length;
    this.created.push(node);
    return node;
  }

  element(tag: string): Element {
    return this.register(new SElement(tag)) as unknown as Element;
  }

  text(data: string): Text {
    return this.register(new SText(data)) as unknown as Text;
  }

  fragment(): DocumentFragment {
    return new SFragment() as unknown as DocumentFragment;
  }

  append(parent: Node, child: Node): void {
    (parent as unknown as SNode).appendChild(child as unknown as SNode);
  }

  before(anchor: ChildNode, node: Node): void {
    (anchor as unknown as SNode).before(node);
  }
}

/**
 * Render to an HTML string. Put the string inside the element you later pass to
 * `hydrate()`. Rendering is synchronous. Effects created by the render are
 * disposed before this returns, so nothing keeps running on the server.
 */
export function renderToString(render: () => Child): string {
  const host = new ServerHost();
  const root = new SElement("div");
  setHost(host);
  let dispose: (() => void) | undefined;
  try {
    dispose = mount(root as unknown as Element, render);
  } finally {
    setHost(undefined);
  }
  try {
    const attached = new Set<number>();
    const html = root.childNodes.map((child) => serialize(child, attached)).join("");
    const lost = host.created.find((node) => !attached.has(node.mh));
    if (lost) {
      throw new Error(
        `mudara/server: ${describe(lost)} (node #${lost.mh}) was created during the render but never attached to the tree. ` +
          "Hydration matches nodes by creation order, so every node a render creates must end up in the output.",
      );
    }
    return html;
  } finally {
    dispose?.();
  }
}

export interface PrerenderOptions {
  /** Initial state to embed as JSON so the client can start from the same values. */
  state?: unknown;
  /** Id of the state script. Default: "mudara-state". Read it with `readState(id)`. */
  stateId?: string;
}

/** Make JSON safe inside a `<script>` element. */
export function serializeState(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error("mudara/server: the state is not JSON serializable.");
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(new RegExp("\\u2028", "g"), "\\u2028")
    .replace(new RegExp("\\u2029", "g"), "\\u2029");
}

/**
 * Render for a static page. Returns the markup, followed by a
 * `<script type="application/json">` carrying `options.state` when given.
 */
export function prerender(render: () => Child, options: PrerenderOptions = {}): string {
  const html = renderToString(render);
  if (options.state === undefined) return html;
  const id = options.stateId ?? "mudara-state";
  if (!/^[A-Za-z][\w:.-]*$/.test(id)) throw new Error(`mudara/server: "${id}" is not a safe id for the state script.`);
  return `${html}<script type="application/json" id="${id}">${serializeState(options.state)}</script>`;
}
