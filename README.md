# Mudara

[![CI](https://github.com/utachicodes/mudara/actions/workflows/ci.yml/badge.svg)](https://github.com/utachicodes/mudara/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/utachicodes/mudara)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org)
[![Node](https://img.shields.io/badge/Node-%3E%3D22-green)](https://nodejs.org)

Make AI-generated web interfaces hold up.

Mudara is a guardrail layer for AI-generated UI. It combines plain mutable state, guarded components, design tokens, and a UX audit that flags the mistakes generated interfaces repeat.

## Who Mudara helps

- Developers using coding agents to build dashboards, forms, internal tools, and widgets.
- Small teams that need interactive browser UI without designing every control from scratch.
- End users, indirectly, through clearer labels, visible focus, readable type, and reliable controls.

## Positioning

Mudara is not a bundler, CSS engine, JavaScript runtime, or full-stack framework. Those tools compile, process, serve, and render applications. Mudara focuses on the generated interface itself: consistent components, measurable UX rules, and audit feedback that a developer or coding agent can act on.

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
npm install
npm run dev
```

Open the playground:

```text
http://localhost:5173/playground/
```

If port 5173 is taken, choose another port:

```sh
PORT=5199 npm run dev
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

Each issue includes a stable code, severity, message, and CSS selector. Current checks:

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

Mudara is moving from a single runtime toward a cross-framework guardrail layer:

1. Publish a public corpus of generated-UI failures and benchmarks.
2. Add safe autofixes for common audit issues.
3. Add a CLI with stable JSON output for CI and coding agents.
4. Add Vite and ESLint integrations.
5. Add React, Vue, and Svelte source adapters.
6. Add SSR and hydration to the runtime.

## Status and limitations

Version 0.1 is a browser-only client runtime. It is not published to npm yet.

Current limitations:

- No SSR or hydration yet.
- Primitive values live in a reactive object, such as `ui.count`.
- The compiler transform for bare local variables is planned.
- Contrast checks run when computed colors are available in the browser.
- Cross-framework source adapters, CLI, and autofixes are on the roadmap, not shipped yet.

## Development

```sh
npm run build
npm test
npm run dev
```

MIT licensed.
