# Mudara

[![CI](https://github.com/utachicodes/mudara/actions/workflows/ci.yml/badge.svg)](https://github.com/utachicodes/mudara/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/utachicodes/mudara)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org)
[![Node](https://img.shields.io/badge/Node-%3E%3D22-green)](https://nodejs.org)

Plain mutation UI for AI-generated interfaces. No `.value`. No new file extension.

Mudara is a small TypeScript runtime with three parts:

1. Deep reactive state you mutate directly.
2. Guarded UI primitives and design tokens that prevent common layout mistakes.
3. A UX audit that flags problems AI-generated interfaces repeat.

## Why Mudara

AI-generated UI often looks plausible at first glance and fails in details:

- Dropdown text runs under the chevron, or the arrow overlaps the border.
- Every element uses a different font size or font family.
- Placeholder text is used as the only label.
- Buttons are too small to tap reliably.
- Focus indicators are removed.
- Heading levels are skipped.
- UI copy contains em dashes.

Mudara fixes these problems in the primitives and tokens, then catches raw markup mistakes with `auditUI()`.

## Quick start

```sh
npm install
npm run build
npm run dev
```

Open the playground (the dev server serves `/playground/` and falls back to its `index.html`):

```text
http://localhost:5173/playground/
```

If port 5173 is taken by another project, pick another one:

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

## Status

Version 0.1 is a browser-only client runtime.

Current limitations:

- No SSR or hydration yet.
- Primitive values live in a reactive object, such as `ui.count`.
- A compiler transform for bare local variables is planned.
- Contrast checks run when computed colors are available in the browser.

## Roadmap

1. Compiler transform for bare local reactivity.
2. SSR and hydration.
3. A declarative spec format for model output.
4. CLI scaffolding and a component registry.

## Development

```sh
npm run build
npm test
npm run dev
```

MIT licensed.
