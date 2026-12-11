# React, Vue and Svelte

Mudara's audit reads the rendered page, so it works on any framework's output. On top of that, Mudara
ships guarded primitives for React, Vue and Svelte, and one template per framework.

## What is shipped

| | React | Vue 3 | Svelte 5 |
| --- | --- | --- | --- |
| Import | `mudara/react` | `mudara/vue` | `mudara/svelte` |
| What it is | Function components | Render-function components (no compiler needed) | `.svelte` sources, compiled by your bundler |
| Components | Stack, Text, Heading, Button, Card, Badge, Field, TextInput, Textarea, Select, Checkbox, EmptyState | same | same |
| Inputs | Controlled: `value` and `onChange` | `v-model` | `bind:value`, `bind:checked` |
| Peer dependency | `react` 18 or newer | `vue` 3.3 or newer | `svelte` 5 or newer |
| Template | [templates/react](../templates/react) | [templates/vue](../templates/vue) | [templates/svelte](../templates/svelte) |

All of them also need the stylesheet: `import "mudara/styles.css";`.

The adapters are the **same markup** as the primitives in `mudara`: the same `md-*` classes, the same label and
`aria-describedby` wiring, the same select with room for its chevron. They hold no state and use no framework
tricks. They are small on purpose, so that a change to a primitive is a change to one markup contract in four
places, not a fork. A browser test renders each template and compares its tree (tags, classes, ARIA attributes,
text) to the core primitives', so drift fails the build.

## Templates

Each template is a "new task" screen and a broken variant of it, built with Vite:

```sh
cd templates/react          # or vue, or svelte
npm install
npm run audit               # builds, then audits dist/index.html: passes
npm run audit:broken        # audits dist/broken.html: fails on purpose
```

The broken variant is the same screen written the way generated code often is. The audit catches all eight
problems in all three frameworks: `control-label` (placeholder as a label), `touch-target-size` and
`focus-outline-removed` (a 24px button with its outline removed), `select-chevron-space`, `img-alt`,
`heading-order` (h1 to h3), `font-size-off-scale` and `no-em-dash`.

When a template sits inside this repository its `vite.config.js` points at the local build. In your own project,
delete that block and install `mudara`.

## Auditing a framework app

Build it, then audit the result. Nothing here is framework specific:

```sh
vite build
npx mudara audit dist/index.html --fail-on warning
```

The same works for a dev server URL, in CI with the [GitHub Action](ci.md), and through the
[MCP server](mcp.md). `mudara fix` only edits static `.html` files, so it does not rewrite component source.

## What is adapter work, and what is roadmap

Shipped and tested:

- Guarded primitives for React, Vue 3 and Svelte 5, matching the core markup.
- One audited template per framework, each with a seeded broken variant.
- Auditing the rendered DOM of any of them with the CLI, the Action and the MCP server.

Not done:

- **Reactivity and state.** `state()`, `h()` and `mount()` stay Mudara's own. Use your framework's state
  with the adapters; there is no bridge.
- **Other frameworks.** Solid, Angular, Preact, Qwik and others have no adapter. The rendered-DOM audit works on
  them. Preact's compatibility layer may run the React adapters, but that is untested here.
- **Linting source.** The [ESLint plugin](eslint.md) reads JSX, so it covers React and Solid style JSX. Vue
  templates and Svelte markup are not linted.
- **Server rendering.** There is no SSR or hydration support in Mudara itself (issue 19).
- **Types.** The `.d.ts` files are deliberately loose (`Record<string, unknown>` for extra props). They are not
  checked against a framework's own prop types.
- **The Vite plugin** audits the live DOM and should work in these templates in development, but it is not
  covered by a framework test.
- **Svelte 4 and Vue 2** are not supported.
