# Devtools panel

An in-page panel for looking at your app while it runs: the reactive state, and the audit
issues, each linked to the element it came from.

It is a panel that lives inside your page, drawn in a Shadow DOM. It is not a Chrome
extension and does not add a tab to the browser's developer tools. It needs no install
beyond the package, and it works in any browser the runtime works in.

Apps that never import `mudara/devtools` get none of this code. It is a separate entry
point, the core bundle does not reference it, and it adds nothing to `window`.

## Install

```js
import { state } from "mudara";
import { installDevtools } from "mudara/devtools";

const ui = state({ count: 0, todos: [] });

const devtools = installDevtools({ states: { ui } });
devtools.open();
```

Most apps open it only in development, for example behind `import.meta.env.DEV` or a
`?devtools` query parameter. The playground in this repository does the second: add
`?devtools` to its URL, or use the "Open devtools panel" button in the footer. It loads the
panel on demand, so visitors who never open it never download it.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `root` | `document.body` | The element whose subtree is audited. |
| `states` | none | Named states to inspect from the start. |
| `position` | `"bottom-right"` | `"bottom-right"`, `"bottom-left"`, `"top-right"` or `"top-left"`. |
| `audit` | none | Options for the audit, such as the object `mudara/config` builds from your team config. |
| `delay` | `300` | Quiet time in milliseconds before a change to the page reruns the audit. |
| `onClose` | none | Called after the panel closes, including when someone closes it from inside. |

`installDevtools` returns:

- `track(name, state)` and `untrack(name)`: add or remove a state.
- `refresh()`: redraw the tree and rerun the audit now.
- `open()` and `close()`: show or hide the panel. While it is closed it does no work: no
  subscriptions, no observers, no audits.
- `destroy()`: remove the panel, its listeners and its observers. Calls after `destroy()` do nothing.

Installing a second time replaces the first panel, so a hot reload does not stack panels.

## The State tab

A collapsible tree for each tracked state. Objects, arrays, nested values, `Map`, `Set` and
`Date` are shown. The tree updates when the state changes, and the branches you opened stay open.

- Pass the object returned by `state()`. The panel subscribes with `effect`, so a change
  anywhere in it redraws the tree. A plain object that is not reactive is shown once and
  redrawn only on `refresh()`.
- Inspection never writes to your state, never runs getters (they show as `[getter, not
  run]`), and reads through `toRaw`, so it creates no dependency in your app's own effects.
- A circular reference shows as `[circular reference]` and is not followed.
- Long containers show the first 100 entries and then `and N more`. The tree stops at 8
  levels and 2000 nodes, so a huge or heavily shared state cannot freeze the page.
- Change tracking covers the first 100 entries at each level, to the same depth. The
  length of an array is always tracked, so pushing to a long array is seen.

## The Audit tab

Runs the audit on `root`, skipping the panel itself, and lists each issue with its severity,
rule code, message, selector and fix.

- Filter by **All**, **Errors** or **Warnings**. Each shows its count.
- **Re-run audit** runs it now. It also runs by itself, after a short quiet period, when the
  page changes or the window is resized.
- Select an issue to scroll its element into view and draw an outline over it. The outline
  follows the element on scroll and resize until you select the issue again, press Escape,
  or close the panel.
- Some issues have no element, such as a required pattern that is missing. They are listed
  and say that there is nothing to highlight.
- At most 200 issues are drawn; the rest are summarised as `and N more`.

## Keyboard and accessibility

The tabs follow the usual pattern: arrow keys move between them. Every control is a real
button at least 44px tall with a visible focus ring. Escape clears the highlight, and
pressed again closes the panel and returns focus to where it was. The panel passes
Mudara's own audit at 1280px and 390px wide, and the test suite checks that.

## Privacy

Everything runs in your tab. The panel makes no network requests and sends nothing
anywhere. It stores nothing, not even in `localStorage`.

## Limits

- Tracking is explicit. The panel only knows about states you pass it, because the core
  runtime keeps no registry of states and is not changed by this feature.
- It is an in-page panel, not a browser extension, so it cannot inspect pages that do not load it.
- It reads the DOM and state of the page it is in. It does not time effects or show which
  effect depends on which key.
- Audit results are those of the current layout, so open the panel at the width you care about.
