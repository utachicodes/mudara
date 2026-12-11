# Server rendering and hydration

Render a Mudara app to HTML in Node, then attach it in the browser without rebuilding it.
The server sends real markup, the client keeps those exact DOM nodes, and from then on
the app is live.

Two separate entry points, so an app that renders only in the browser pays for neither:

| Entry | Runs in | Exports |
| --- | --- | --- |
| `mudara/server` | Node | `renderToString`, `prerender`, `serializeState` |
| `mudara/hydrate` | the browser | `hydrate`, `readState`, `HydrationError` |

Neither is re-exported from `mudara`. The server entry needs no DOM library: it carries a
small DOM of its own that implements the part of the DOM `h()` and the guarded primitives use.

A complete example is in [examples/ssr](../examples/ssr): a todo app with `state`, `when`,
`each`, input binding and the guarded primitives, prerendered to a static `index.html`.

## Usage

Write the app as a function of its starting state, and share it between server and client:

```js
// app.js
import { h, state, text } from "mudara";

export function App(initial) {
  const app = state(initial);
  return h("main", { id: "todo-app" }, h("button", { onClick: () => app.count++ }, "Add"), text(() => `Count: ${app.count}`));
}
```

On the server, at build time or per request:

```js
import { prerender } from "mudara/server";
import { App } from "./app.js";

const initial = { count: 3 };
const body = prerender(() => App(initial), { state: initial });
const page = `<!doctype html><html lang="en"><body><div id="app">${body}</div><script type="module" src="/client.js"></script></body></html>`;
```

In the browser:

```js
import { hydrate, readState } from "mudara/hydrate";
import { App } from "./app.js";

hydrate(document.getElementById("app"), () => App(readState()));
```

`hydrate` returns a dispose function, like `mount`. Disposing stops the effects and clears the target.

`renderToString(render)` returns the markup only. `prerender(render, { state })` returns the
markup followed by `<script type="application/json" id="mudara-state">` with the state, so
the client can start from the same values. The JSON is escaped so it cannot close the script
element (`<`, `>`, `&`, U+2028 and U+2029 are written as `\u` escapes). `readState(id)` reads it
back and returns `undefined` when there is none. State must be JSON serializable.

## How it works

Mudara builds the tree bottom up: `h("div", props, h("span"))` creates the `span` before the
`div`, and `when()` and `each()` create nodes inside effects. A cursor that walks the server
DOM in document order cannot follow that. Instead:

1. The render function is deterministic, so the order in which nodes are created is the same
   on the server and the client for the same code and state. The server numbers every element
   and text node as it is created.
2. Elements are written with `data-mh="N"`. Text nodes are written with a comment before them,
   `<!--mh:N-->`, so neighbouring text nodes do not merge when the browser parses them. An empty
   text node (the anchor `when` and `each` use) is written as just its comment.
3. `hydrate` indexes those markers, then runs your render function with a host that hands out the
   existing node with the same number instead of creating a new one. It checks the tag, or the text,
   of each node it claims. Props, listeners and effects bind to the existing nodes. Nodes that are
   already in place are not moved, because moving a node can reset focus, media and iframes.
4. When the render finishes, `hydrate` checks that every server node was used, removes the
   `data-mh` attributes and the marker comments, and returns.

Server rendering is synchronous. The server renderer disposes every effect before it returns, so
nothing keeps running on the server, and it restores its state even if your render throws. It does not
touch `document`, `window` or any other global.

The hooks in the core renderer are five small functions that go to the browser DOM unless a
host is installed. In a client-only bundle (Vite, production, minified, gzip) a hello world
app is 1454 bytes against 1394 before this feature, and a small form app is 2972 against 2924.
The server code, the serializer and all hydration code are in separate files that a client-only
app never imports; a test builds one and checks the output contains none of it.

## What gets matched

Hydration compares the structure and the text. It does not compare attributes. After hydrating,
the client has applied its own props to the server's elements, so an attribute that differed is
replaced with the client's value without an error.

## Mismatch errors

When the client does not produce what the server sent, `hydrate` throws a `HydrationError`. It
has these fields, and its message prints them:

| Field | Meaning |
| --- | --- |
| `kind` | `tag`, `text`, `extra-client-node`, `unclaimed-server-node`, `structure`, or `no-server-markup` |
| `index` | Creation index of the node (`-1` when there is none) |
| `expected` | What the client wanted: a tag or a text |
| `found` | What the server sent |
| `path` | DOM path from the hydration root, such as `main#app > section:nth-child(2) > p` |
| `snippet` | A short piece of the server HTML, with the markers removed |
| `hint` | The usual causes |

```
Hydration mismatch at node #7 (text)
  path:     div#root > p > #text
  expected: text "count 2"
  found:    text "count 1"
  server html: <p>count 1</p>
  hint: The usual causes: a value that differs between server and client (Date.now(), ...
```

The usual causes: values that differ between server and client (`Date.now()`, `Math.random()`,
locale or time zone formatting), reading `window`, `document` or `localStorage` while rendering,
state that changed between prerender and hydrate, and HTML the browser rewrites while parsing, such
as a `<tr>` directly inside a `<table>` (the parser adds a `<tbody>`) or a block element inside a
`<p>`. A `structure` error means a node is under a different parent in the server markup than the
client put it.

Because nodes are matched by creation order, a node added or removed earlier on one side shifts every
later node. A list item that exists only on the client shows up as a `tag` mismatch on the node after
it. Fix the first error, not the last.

When hydration fails, the server markup stays on the page and any text the attempt touched is put back,
so the page still reads correctly. Listeners that were already attached during the attempt stay
attached, so treat a failed hydration as a bug to fix, not a state to continue in.

The other kinds: `no-server-markup` when the target contains no markers at all (use `mount()`
for a page without server markup), `extra-client-node` when the client created a node the server
did not send, and `unclaimed-server-node` when the server sent nodes the client never created.

## What is not supported

- Streaming. See below.
- Async data. Rendering is synchronous. Load data first and pass it in as state.
- Partial or lazy hydration. `hydrate` attaches the whole subtree under one element.
- Several `hydrate` roots nested inside each other.
- Children of `<script>`, `<style>`, `<textarea>`, `<title>`, `<iframe>` and the other raw-text
  elements. The server throws an error that says so, because the parser reads that content as text and
  the markers would become part of it. A `textarea` takes its content from the `value` prop.
- Nodes created during a render but never attached to the tree. The server throws, because the
  numbering would drift.
- Input typed before hydration. The client sets each input to the state's value, so text typed
  before the script ran is replaced. Focus and the identity of the element are kept.
- Inline handler attributes. The server never writes any attribute that starts with `on`.

## Streaming assessment

Streaming is not implemented. Prerender is the recommended path.

In-order streaming means sending the head of the page while the rest renders. In Mudara the
tree is built bottom up, and the root does not exist until every argument to every `h()` call has
been evaluated, so nothing can be written until the whole render has finished. There is also
nothing to wait on: rendering is synchronous, and the runtime has no async components, no Suspense
and no loading boundaries. Streaming the output of a render that has already completed would add
protocol complexity and gain nothing over sending one string.

Out-of-order streaming sends the shell first and the slow parts later, each with a script that
moves it into place. That needs a primitive that does not exist. A future boundary primitive would
need to:

- Take a render function and a fallback, and render the fallback into the shell.
- Accept a promise or an async function for its data, and keep the render that follows it synchronous.
- Reserve a range of creation indices for its content, so numbering stays stable whatever order the
  chunks arrive in. Today a single counter runs across the whole tree.
- Carry the boundary's state with its chunk, so the client can hydrate that subtree on its own.
- Let `hydrate` hydrate subtrees one at a time and say what to do when a chunk has not arrived yet.
- Define what happens to errors in a boundary after the shell has been sent.

Until that exists, the supported pattern is to load data first, render the whole page with
`prerender`, and serve it as a static file or a single response.

## Security notes

Text and attribute values are escaped, event handler attributes are never written, tag and
attribute names are validated, and the embedded state is escaped so it cannot end the script element.
Attribute values such as `href` are not filtered: a `javascript:` URL from untrusted input is as
dangerous here as it is with `mount()`.
