# Team config

The default audit is the same for everyone. A config file lets a team encode its own
standards: its fonts, its type scale, its copy rules, and rules of its own. With no file, nothing
changes. The playground, the fixtures, and every example in this repository run with no config.

```js
// mudara.config.mjs
import { defineConfig } from "mudara/config";

export default defineConfig({
  typeScale: [14, 16, 20, 32],
  fontFamilies: ["Inter", "JetBrains Mono"],
  minTargetHeight: 48,
  bannedCopy: ["lorem ipsum"],
  rules: { "no-em-dash": "off" },
});
```

A complete example, with a page it changes predictably, is in
[examples/team-config](../examples/team-config).

## Where the file goes

Put `mudara.config.mjs`, `mudara.config.js`, or `mudara.config.json` in the folder you run
Mudara from, normally the project root. Every tool reads it:

| Tool | How it finds the file |
| --- | --- |
| `mudara audit` and `mudara fix` | The current directory, or `--config <file>`. `--no-config` ignores any file. |
| MCP server | The project folder (`--base`). Edits are picked up on the next call. |
| Vite plugin | The Vite root, or the `config` option: a path, or `false` to ignore files. |

A `.mjs` or `.js` config must export the object as `default`. A `.json` config is the same
object as JSON, without custom rules. The playground and CI examples need no config.

## Options

Every option is optional.

| Option | Type | What it does |
| --- | --- | --- |
| `typeScale` | `number[]` | Allowed font sizes in px. Replaces the default scale (12, 13, 14, 16, 18, 20, 24, 30, 36). |
| `fontFamilies` | `string[]` | Allowed font families, by their first name. `["Inter"]` allows `font-family: Inter, sans-serif`. Mudara's own font tokens stay allowed. |
| `minTargetHeight` | `number` | Minimum height in px for buttons, links, and form controls. Default 40. |
| `minContrast` | `number` | Minimum contrast ratio for normal text. Default 4.5. Large text needs 3:1, or this value if it is lower. |
| `bannedCopy` | `(string \| { pattern, flags?, message? })[]` | Text that must not appear. A string matches literally and ignores case. An object takes a regular expression. `message` becomes the fix. |
| `required` | `{ selector, message?, severity? }[]` | CSS selectors that must match something. Reported once, with no element, when missing. |
| `rules` | `{ [code]: "off" \| "warning" \| "error" }` | Turn any rule off, or change its severity. Works on built-in, configured, and custom rules. |
| `customRules` | `{ code, severity?, check }[]` | Rules of your own. See below. |

`typeScale` and `fontFamilies` change what `font-size-off-scale` and `font-family-off-scale`
accept, for inline styles and for stylesheets. `minTargetHeight` and `minContrast` change the
thresholds of `touch-target-size` and `text-contrast`. These rules keep their codes, so tools
that match on them keep working.

`banned-copy` and `required-pattern` are new rule codes. They exist only when a config asks
for them, so they are not in the default rule list.

## Custom rules

```js
customRules: [
  {
    code: "no-all-caps-buttons", // lowercase words joined by dashes; not a built-in code
    severity: "warning", // "warning" (default) or "error"
    check(root, { elements, describe }) {
      return elements
        .filter((el) => el.tagName === "BUTTON" && el.textContent.trim() === el.textContent.trim().toUpperCase())
        .map((el) => ({
          message: `${describe(el)} is in all caps.`,
          element: el, // optional: gives the issue a selector and a box
          expected: "sentence case", // optional
          observed: el.textContent.trim(), // optional
          fix: "Write the label in sentence case.", // optional but worth writing
        }));
    },
  },
],
```

`check` receives the audited root element and a context with every `elements` in it and the
`describe(element)` helper the built-in messages use. It returns a list of findings, or nothing.

Two things to know:

- **`check` runs inside the page being audited.** The CLI and the Vite plugin send its source
  text to the browser. It can use the DOM and its two arguments, and nothing else: no imports, no
  variables from the config file, no Node APIs. Put constants inside the function.
- **A rule that throws does not stop the audit.** It becomes one `rule-error` issue naming the
  rule and the error, and the other rules still run.

If a page's Content Security Policy forbids `unsafe-eval`, custom rules cannot run in the CLI.
Built-in options work everywhere.

## Validation

A config is checked before anything runs, and every problem is listed at once:

```text
mudara: invalid config. mudara.config.mjs: 3 problems
  - unknown option "fontFamily". Did you mean "fontFamilies"? Known options: ...
  - typeScale[1] must be a number from 8 to 200 (px), got "big".
  - rules.font-size-of-scale: no rule has this code. Did you mean "font-size-off-scale"?
```

A bad config exits 2, the same as any usage error, so CI never passes by accident.

## What a team config changes elsewhere

- **`mudara fix`** snaps font sizes to your `typeScale`, in plain px (Mudara's tokens only describe
  Mudara's own scale), and raises a touch-target fix above 44px when `minTargetHeight` is larger.
- **The ESLint plugin** still uses the default scale. It reads source, not a config.
- **Reports** keep their schema. Custom and configured rules appear as ordinary issues with
  their own codes.

## Limits

- There is no spacing option yet. A custom rule can check spacing today.
- `fontFamilies` matches a rule's first family only. A stack that starts with an allowed font and
  falls back to anything else is allowed.
- Custom rules are JavaScript, so a config that uses them must be `.mjs` or `.js`.
