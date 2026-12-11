/**
 * The one seam between the renderer and its environment. Client-only apps never
 * set a host, so `h()` talks to the browser DOM directly. `mudara/server` and
 * `mudara/hydrate` install a host for the duration of one synchronous render.
 * Nothing here is exported from the package root.
 */
export interface Host {
  element(tag: string): Element;
  text(data: string): Text;
  fragment(): DocumentFragment;
  append(parent: Node, child: Node): void;
  before(anchor: ChildNode, node: Node): void;
}

export let host: Host | undefined;

export function setHost(next: Host | undefined): void {
  host = next;
}
