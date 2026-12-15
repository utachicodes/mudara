# Mudara

[![CI](https://github.com/utachicodes/mudara/actions/workflows/ci.yml/badge.svg)](https://github.com/utachicodes/mudara/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/utachicodes/mudara)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org)
[![Node](https://img.shields.io/badge/Node-%3E%3D22-green)](https://nodejs.org)

Make AI-generated web interfaces hold up.

Mudara is a guardrail layer for AI-generated UI. It combines plain mutable state, guarded components, design tokens, and a UX audit that flags the mistakes generated interfaces repeat.

The goal is a closed loop: an agent generates a screen, renders it, audits it, fixes the reported issues, and reruns until it passes. Mudara's browser runtime is the reference implementation today. The audit is designed to travel into terminals, editors, CI, and other frameworks.

## Who Mudara helps

- Developers using coding agents to build dashboards, forms, internal tools, and widgets.
- Small teams that need interactive browser UI without designing every control from scratch.
- End users, indirectly, through clearer labels, visible focus, readable type, and reliable controls.

## Positioning

Mudara is not a bundler, CSS engine, JavaScript runtime, or full-stack framework. Those tools compile, process, serve, and render applications. Mudara focuses on the generated interface itself: consistent components, measurable UX rules, and audit feedback that a developer or coding agent can act on.

## The agent loop

1. Generate a screen with guarded primitives and design tokens.
2. Render it in a real browser.
3. Audit the rendered result.
4. Fix reported issues from structured evidence.
5. Rerun the audit until it passes.

The runtime, primitives, in-browser audit, `mudara audit` CLI, `mudara fix`, MCP server, agent skill, `mudara init`, and the React, Vue and Svelte adapters exist today. See the sections below and [docs/agents.md](docs/agents.md).

## What ships today

| Area | Current state |
| --- | --- |
| Runtime | Browser runtime with deep reactive state, effects, computed values, conditional rendering, keyed lists, and form bindings |
| Components | Guarded primitives for buttons, inputs, selects, checkboxes, fields, cards, badges, stacks, text, headings, loading, and empty states |
| Design tokens | One font stack, one spacing scale, one type scale, light and dark surfaces, and visible focus styles |
| Audit | `auditUI()` inspects rendered DOM in the browser and returns stable issue codes |

The runtime uses plain TypeScript objects. There is no `.value`, no new file extension, and no framework-specific syntax to learn.

## Why generated UI needs guardrails

AI-generated interfaces often look plausible and fail in details:

- Dropdown text runs under the chevron, or the arrow overlaps the border.
- Every element uses a different font size or font family.
- Placeholder text is used as the only label.
- Buttons and inputs are too small to tap reliably.
- Focus indicators are removed.
- Heading levels are skipped.
- Text has low contrast or overflows its container.
- UI copy contains em dashes.

Mudara prevents many of these problems in its primitives and tokens. The audit catches problems in raw rendered markup.

## Quick start

Mudara is not published to npm yet. Clone the repository and run the playground locally:

```sh
git clone https://github.com/utachicodes/mudara.git
cd mudara
bun install
bun run dev
```

Open the playground:

```text
http://localhost:5173/playground/
```

If port 5173 is taken, choose another port:

```sh
PORT=5199 bun run dev
```

## Example

```js
import { h, mount, state } from "mudara";

const ui = state({ count: 0 });

mount(document.getElementById("app"), () =>
  h(
    "button",
    { onClick: () => ui.count++ },
    "Count: ",
    () => ui.count,
  ),
);
```

State is deeply reactive. Mutate nested values directly:

```js
const ui = state({ user: { name: "Ada" }, todos: [] });

ui.user.name = "Grace";
ui.todos.push({ id: 1, text: "Ship it", done: false });
ui.todos[0].done = true;
```

## Guarded dropdowns

```js
import { Field, Select } from "mudara";

Field(
  { label: "Priority for new tasks", htmlFor: "priority" },
  Select({
    id: "priority",
    value: () => ui.priority,
    onChange: (event) => {
      ui.priority = event.target.value;
    },
    options: [
      { value: "low", label: "Low priority" },
      { value: "normal", label: "Normal priority" },
      { value: "high", label: "High priority, needs review soon" },
    ],
  }),
);
```

The select reserves 44px on the right. The chevron is decorative, centered inside the border, and pointer-transparent, so selected text never collides with it.

## UX rules built in

| Area | Mudara rule |
| --- | --- |
| Typography | One sans stack, one mono stack, and one type scale from 12px to 30px |
| Dropdowns | 44px reserved for the chevron |
| Labels | Visible labels are required; placeholders never act as labels |
| Targets | Controls are at least 40px tall; primitives use 44px |
| Focus | Focus indicators stay visible |
| Headings | Heading levels must not skip |
| Copy | UI copy avoids em dashes |
| Contrast | Text is checked against WCAG contrast thresholds |

## Audit generated UI

```js
import { auditUI } from "mudara";

const issues = auditUI(document.getElementById("app"));
```

Each issue includes a stable code, severity, message, and selector, plus the evidence a person or coding agent needs to repair it without guessing:

| Field | Type | Meaning |
| --- | --- | --- |
| `code` | `string` | Stable rule code from `AUDIT_RULES`. Match on this. |
| `severity` | `"error" \| "warning"` | How serious the issue is. |
| `message` | `string` | Human-readable explanation. The wording may change. |
| `selector` | `string?` | A short description of the element, such as `select#status`. |
| `expected` | `string?` | What the rule requires, such as `"16px"`, `"h2"`, or `">= 4.5:1"`. |
| `observed` | `string?` | What the audit found, such as `"15px"`, `"h4"`, or `"2.85:1 (...)"`. |
| `box` | `{ x, y, width, height }?` | The element's rendered box in CSS pixels, relative to the viewport. Omitted when there is no layout, as in happy-dom or jsdom. |
| `fix` | `string?` | A concrete repair, such as `Set font-size to var(--md-text-sm) (14px).` |

Every rule fills in `expected`, `observed`, and `fix`. Example output from a real browser:

```json
{
  "code": "select-chevron-space",
  "severity": "error",
  "message": "select#status has only 4px of right padding, so text can collide with the dropdown arrow or border. Reserve at least 36px.",
  "selector": "select#status",
  "expected": "padding-right >= 36px",
  "observed": "padding-right: 4px",
  "box": { "x": 67.1, "y": 24, "width": 302, "height": 44 },
  "fix": "Set padding-right to at least 36px, or use Mudara's Select, which reserves 44px for the chevron."
}
```

`box` uses the same coordinates as a browser screenshot of the viewport, so a tool that captures one can crop or annotate the issue. With Playwright, for example, `page.screenshot({ clip: issue.box })` saves just the offending element.

The new fields are optional and additive. Code that reads only `code`, `severity`, `message`, and `selector` keeps working unchanged.

Current checks:

- `no-em-dash`
- `font-size-off-scale`
- `font-family-off-scale`
- `select-chevron-space`
- `control-label`
- `control-name`
- `touch-target-size`
- `heading-order`
- `focus-outline-removed`
- `img-alt`
- `duplicate-id`
- `text-contrast`
- `layout-overflow`
- `text-clipped`
- `layout-overlap`
- `select-text-collision`

The codes are exported as `AUDIT_RULES`. Every rule is exercised by the broken-UI corpus in [`fixtures/`](fixtures/README.md); run it with `bun run fixtures`, or `bun run fixtures:browser` to include the layout rules.

### Contrast

`text-contrast` composites translucent backgrounds, and semi-transparent text, over what is behind them before it measures the ratio. When nothing up the tree sets a background, it assumes the browser's white canvas, unless the page opts into a dark `color-scheme`, where the canvas is unknown and the element is skipped. Text over a background image or gradient is skipped too, because its color cannot be known.

### Typography and focus from stylesheets

`font-size-off-scale`, `font-family-off-scale`, and `focus-outline-removed` read inline styles and the page's own stylesheet rules. They judge only what the author wrote, never browser defaults, so a default `h1` size is not a violation.

| Rule | Flags | Leaves alone |
| --- | --- | --- |
| `font-size-off-scale` | A plain length in a rule whose computed size is off the scale (12, 13, 14, 16, 18, 20, 24, 30, 36px) | `var()` tokens, `em` and `%` (relative to the parent), `clamp()`, `calc()`, `min()`, `max()` and viewport units (fluid type), and sizes above 36px (display type) |
| `font-family-off-scale` | A literal family list that differs from the page's dominant family and is not `--md-font-sans` or `--md-font-mono` | `var()` tokens, `inherit`, and a stack set once for the whole page |
| `focus-outline-removed` | `outline: none` or `0` on `:focus` or `:focus-visible` when no indicator wins the cascade | A replacement in the same rule (`box-shadow`, border, background, text-decoration), a visible outline on a more specific or later focus rule, and `:focus:not(:focus-visible)` |

Limitations:

- Inline `font-size` and `font-family` are still checked strictly, with no display-size exemption.
- Cross-origin stylesheets cannot be read and are skipped. Rules inside `@container` blocks, and rules nested inside other rules, are skipped. `@media`, `@supports` and `@layer` rules are read when they apply.
- `!important` is not modelled. Specificity and source order are approximated, so an unusual cascade can be misjudged in either direction.
- A font written only through `var()` is trusted to be a token, even if the variable holds an off-scale value.
- A page that mixes two literal families on purpose is reported for the less common one. The rule is a warning.

### Layout rules

The last four rules read rendered geometry, so they need a real browser. Under happy-dom or jsdom every box is empty and they stay silent.

| Rule | Flags | Threshold |
| --- | --- | --- |
| `layout-overflow` | An in-flow child wider or taller than its container, or text running past its block's edge, where the overflow is visible | More than 1px. Vertical text needs more than half a line, so glyph overhang from a tight `line-height` does not count. |
| `text-clipped` | Text cut off by an `overflow: hidden` or `clip` container | More than 1px horizontally, more than half a line vertically. `text-overflow: ellipsis` and `line-clamp` count as deliberate. |
| `layout-overlap` | Sibling elements with text or controls overlapping each other, and fixed or sticky elements covering content | At least 4px on both axes |
| `select-text-collision` | A select's selected text running under an element layered over it, such as a custom chevron | At least 2px, measured with canvas text metrics |

Limitations:

- The rules check the page as it is when `auditUI` runs: the current viewport size, scroll position, and open or closed states. Audit at the widths you support.
- Fixed and sticky overlap is only checked before the page is scrolled, because a sticky header is meant to cover content once you scroll.
- Overlap is compared between siblings and between fixed or sticky elements and other content. Overlap between distant cousins is not reported.
- Decorative elements (`aria-hidden="true"`, `pointer-events: none`, `opacity: 0`, or hidden) are ignored, and so are overlaps involving only images or media, which are usually intentional.
- Transforms are treated as visual effects: a child moved out of its container by `transform` is not reported, so entrance animations do not trigger false alarms.
- Overflow inside a scroll container (`overflow: auto` or `scroll`) is reachable and not reported.
- `select-text-collision` finds chevrons that are separate elements. A chevron drawn as a `background-image` is not measured; `select-chevron-space` still checks its padding.

### Accuracy

How the runtime compares with Solid, Ripple, and React on bundle size, startup, update latency, and memory is in [docs/benchmarks/runtime.md](docs/benchmarks/runtime.md), with the method, raw data, and caveats. Rerun it with `bun run bench:runtime`.

How well the audit finds seeded defects, and how often it is wrong on clean pages, is measured by a benchmark you can rerun with `bun run benchmark`. The latest results, the method, and the known gaps are in [docs/benchmark](docs/benchmark/README.md).


## Lint source with ESLint

Catch the same mistakes in source, before anything renders:

```js
// eslint.config.js
import mudara from "mudara/eslint";

export default [mudara.configs.recommended];
```

Six rules cover arbitrary font sizes and families, placeholder-only labels, clickable divs, removed focus outlines, and em dashes in UI copy. They read JSX and Mudara's `h()` calls, map to audit codes where there is one, and autofix only the cases with one right answer. See [docs/eslint.md](docs/eslint.md) for every rule with valid and invalid examples and its limitations.

## Command line

Audit a rendered page, a URL, or a saved HTML file from a terminal or CI:

```sh
npx mudara audit ./dist/index.html
npx mudara audit https://staging.example.com --format json --fail-on warning
```

It exits 0 when clean, 1 when issues are at or above `--fail-on`, and 2 on a usage or
runtime error. The JSON report has a versioned schema. See [docs/cli.md](docs/cli.md). To gate pull requests, use the GitHub Action in [docs/ci.md](docs/ci.md).

Apply the fixes that have one right answer, and get a list of what needs a person:

```sh
npx mudara fix ./page.html            # dry run, writes nothing
npx mudara fix ./page.html --write    # apply, only if a rerun confirms it worked
```

It fixes four things in inline styles (off-scale sizes, select padding, removed focus outlines, short touch targets) and reports the rest as hints. See [docs/fix.md](docs/fix.md).

For coding agents that speak MCP, `mudara-mcp` exposes the audit, a dry-run fix, an apply-fix, and the rule docs as tools and resources. See [docs/mcp.md](docs/mcp.md).

## Examples

The [gallery](https://mudara.utachi.website/gallery/) has a form, a settings screen, a table, a dashboard and an internal tool. Each one is rendered and audited live in your browser, links its source, and explains the patterns it uses. Two are broken on purpose, to show what a rule catches. Run it locally with `bun run dev` and open `/gallery/`.

## UI specs

A model can describe a screen as a small JSON spec instead of writing markup. Mudara validates it, with errors that say how to fix each problem, and renders it with the guarded primitives, so a valid spec passes the audit.

```sh
npx mudara spec validate screens/*.json
npx mudara spec audit screens/*.json
```

Four screens: form, settings, table, dashboard. See [docs/spec.md](docs/spec.md) and [examples/specs](examples/specs).

## React, Vue and Svelte

```js
import { Field, Select, Button } from "mudara/react"; // or mudara/vue, mudara/svelte
import "mudara/styles.css";
```

Guarded primitives with the same markup as the core ones, plus one audited template per framework in
[templates/](templates), each with a seeded broken variant the audit catches. The audit itself reads the
rendered page, so it works on any framework. [docs/frameworks.md](docs/frameworks.md) says what is an adapter
and what is still roadmap.

## Set up a project

```sh
npx mudara init
```

Creates a starter config, an example screen that passes the audit, an `AGENTS.md` block that
teaches coding agents the audit loop, and, in a project that already has a `package.json`, an
`audit:ui` script. It asks before writing and
never replaces your files without confirmation. See [docs/init.md](docs/init.md).

## Team config

Teams can set their own fonts, type scale, thresholds, banned copy, required patterns, and
custom rules in `mudara.config.mjs`. With no file the audit is unchanged.

```js
import { defineConfig } from "mudara/config";

export default defineConfig({
  typeScale: [14, 16, 20, 32],
  fontFamilies: ["Inter"],
  bannedCopy: ["lorem ipsum"],
  rules: { "no-em-dash": "off" },
});
```

The CLI, the MCP server and the Vite plugin all read it. Errors list every problem at once.
See [docs/config.md](docs/config.md).

## Feedback while you develop (Vite)

```js
// vite.config.js
import mudara from "mudara/vite";

export default { plugins: [mudara()] };
```

The plugin audits the page in your own browser tab, reruns it as you edit, and reports in
the terminal and a small overlay. Dev server only; production builds are untouched. See
[docs/vite.md](docs/vite.md) for options and troubleshooting.

## Inspect state and audit results (devtools)

```js
import { installDevtools } from "mudara/devtools";

installDevtools({ states: { ui } }).open();
```

An in-page panel with a live state tree and the audit issues. Selecting an issue
highlights its element on the page. It is a separate entry point, so apps that never
import it ship none of it. It is not a browser extension. See [docs/devtools.md](docs/devtools.md).

## Server rendering and hydration

```js
import { prerender } from "mudara/server";   // Node: markup (and optional state) as a string
import { hydrate, readState } from "mudara/hydrate"; // browser: attach to that markup

hydrate(document.getElementById("app"), () => App(readState()));
```

`prerender` renders the app to HTML in Node with no DOM library. `hydrate` keeps the server's
elements, binds props, listeners and effects to them, and throws a `HydrationError` with the
expected and found node, a DOM path and a hint when the two disagree. Both are separate entry
points, so a client-only bundle contains none of this code. Streaming, async data and partial
hydration are not supported. See [docs/ssr.md](docs/ssr.md) and [examples/ssr](examples/ssr).

## API

Reactivity:

- `state` and `reactive`: deep reactive proxies for plain objects and arrays
- `computed`: cached derived values
- `effect`, `batch`, `untrack`, `onCleanup`, `createOwner`

Rendering:

- `h`: create elements and components
- `mount`: render into a DOM target and return cleanup
- `when`: reactive conditional branches
- `each`: keyed reactive lists
- `bindValue`, `bindChecked`: two-way form bindings

Primitives:

- `Button`, `TextInput`, `Textarea`, `Select`, `Checkbox`, `Field`
- `Card`, `Badge`, `Stack`, `Text`, `Heading`
- `Spinner`, `Skeleton`, `EmptyState`

Import `mudara/styles.css` once to load the tokens and primitive styles.

## Roadmap

Most items first listed here have shipped. They are documented in the sections above and in `docs/`. Two items remain open: publish to npm (#7) and a compiler spike (#18). Each item is tracked as a GitHub issue.

### Shipped

- Publish a broken generated-UI fixture corpus (#1)
- Benchmark audit precision and recall (#2)
- Add layout geometry checks for overlap, clipping, and overflow (#3)
- Enrich issues with expected values, observed values, bounding boxes, and fix hints (#4)
- Add safe autofixes for common audit issues (#5)
- Add a `mudara audit` CLI with JSON and Markdown reports (#6)
- Ship an agent skill and setup guide (#8)
- Add an MCP server for audit and fix tools (#9)
- Add `mudara init` scaffolding (#10)
- Add CI reporting for Mudara audits (#13)
- Add a Vite plugin (#11)
- Add an ESLint plugin for generated UI source rules (#12)
- Add React, Vue, and Svelte adapters and templates (#14)
- Define a constrained UI spec format for generated screens (#15)
- Support team custom rules and design token configuration (#16)
- Add SSR and hydration (#19)
- Add a browser DevTools panel (#20)
- Build an example gallery with one-click audited templates (#21)
- Add contributor, RFC, and community health foundations (#22)

### Still planned

- Publish Mudara to npm and verify the install path (#7)
- Spike a compiler transform for bare local reactivity (#18)

## Status and limitations

Version 0.1 is a client runtime, with server rendering and hydration as optional entry points. It is not published to npm yet.

Current limitations:

- Server rendering and hydration are supported for synchronous renders; streaming, async data and partial hydration are not. See [docs/ssr.md](docs/ssr.md).
- Primitive values live in a reactive object, such as `ui.count`.
- The compiler transform for bare local variables is planned.
- Contrast checks run when computed colors are available in the browser.
- Layout rules need a real browser; see [Layout rules](#layout-rules).
- React, Vue and Svelte adapters ship, but they hold no state. There is no bridge to framework state, and other frameworks have no adapter. See [docs/frameworks.md](docs/frameworks.md).

## Development

```sh
bun run build
bun run test
bun run fixtures
bun run test:browser
bun run benchmark
bun run dev
```

To contribute, read [CONTRIBUTING.md](CONTRIBUTING.md). Larger changes go through the [RFC process](docs/rfcs/README.md), and decisions are described in [GOVERNANCE.md](GOVERNANCE.md).

MIT licensed.
