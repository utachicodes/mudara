# Vite plugin

Audit feedback while you develop. The plugin runs the Mudara audit in your own browser tab,
reruns it as the page changes, and reports in the terminal and in a small overlay. It does
nothing in production builds.

```js
// vite.config.js
import mudara from "mudara/vite";

export default { plugins: [mudara()] };
```

That is the whole setup. Start `vite`, open the page, and look at the terminal or the
badge in the bottom corner of the page. A runnable example lives in
[examples/vite-app](../examples/vite-app); run it with `npm run example:vite`.

## What you see

- **Terminal:** one compact block per page the first time it is audited, and again whenever
  the set of issues changes. A clean page prints one line. Output is capped at `maxIssues`.
- **Overlay:** a badge reading `Mudara: 3 issues` or `Mudara: no issues`. Click it for the
  list: severity, rule code, message, selector, and the suggested fix. Escape closes it.
- **Endpoint:** `GET /__mudara/report` returns the latest report per page as JSON, for
  scripts and agents that want the same data without a browser.

The audit runs in your real tab, so it sees client-rendered state, real layout, and real
fonts. That is also why the layout rules (overflow, overlap, clipping) work here.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `enabled` | `true` | Set `false` to remove the plugin's hooks entirely. |
| `root` | `"body"` | CSS selector for the subtree to audit. |
| `ignore` | `[]` | Rule codes to skip, such as `["no-em-dash"]`. |
| `delay` | `400` | Milliseconds to wait after a change before rerunning. |
| `overlay` | `true` | Show the in-page badge and panel. |
| `terminal` | `true` | Print reports to the dev server terminal. |
| `maxIssues` | `10` | Most issues printed per page in the terminal. |
| `config` | unset | Path to a [team config](config.md). Unset looks for `mudara.config.*` in the Vite root; `false` ignores config files. |

An unknown option throws on startup, so a typo fails loudly instead of silently doing
nothing. Set `MUDARA_DISABLE=1` to turn the plugin off without editing the config.

## When it reruns

On DOM changes, on window resize, when the tab becomes visible again, and after a Vite hot
update. Reruns are debounced by `delay`, run at most every 500 ms, and are forced after 3
seconds of continuous change, so a busy page is still audited.

## Troubleshooting

- **No badge appears.** Check the page loads at all, that the plugin is in `plugins`, and
  that `MUDARA_DISABLE` is not set. Pages that do not go through Vite's HTML pipeline, such
  as a server-rendered page that only proxies assets, do not get the script injected.
- **`Failed to resolve import "mudara"`.** The client imports `mudara`, so it must be
  installed in your project. The example aliases it only because it lives inside this
  repository.
- **Layout issues look wrong in a tiny window.** The layout rules measure what is drawn.
  Resize to a realistic width and they rerun.
- **A rule is noisy for your app.** Add its code to `ignore`. Prefer fixing the page; the
  [rule list](../README.md#audit-generated-ui) says what each one checks.
- **I want this in CI.** The plugin is dev-only. Use `mudara audit` ([docs/cli.md](cli.md))
  or the GitHub Action ([docs/ci.md](ci.md)).

## Limits

- Dev server only. `vite build` output contains nothing from the plugin, and a test checks it.
- It audits what your tab renders. Pages you have not opened are not audited.
- `ignore` works on rule codes. There is no per-element exclude.
- Needs Vite 5 or newer.
