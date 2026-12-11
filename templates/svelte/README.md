# Mudara Svelte template

A small "new task" screen built with Mudara's Svelte components, plus a broken variant.

```sh
npm install
npm run audit          # builds, then audits dist/index.html: passes
npm run audit:broken   # audits dist/broken.html: fails on purpose
npm run dev            # open / and /broken.html
```

- `src/App.svelte` is the clean screen. It uses `Field`, `TextInput`, `Select` and `Button` from `mudara/svelte`, so labels,
  tap targets and the select chevron are handled for you.
- `src/Broken.svelte` is the same screen written the way generated code often is: placeholder as a label, a 24px button with
  no focus outline, a select with no room for its arrow, an image with no alt text, a skipped heading level, and a
  one-off font size. The audit reports each one.
- The audit reads the rendered page, so it works the same for any framework. See
  [docs/frameworks.md](../../docs/frameworks.md) for what is an adapter and what is still roadmap.

`vite.config.js` points at the local Mudara build when this folder sits inside the Mudara checkout. In your own
project, delete that block and run `npm install mudara`.
