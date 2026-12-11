# mudara fix

Apply the fixes that have exactly one correct answer, and say plainly what is
left for a person. It edits the HTML file in place, touching only the characters
it changes, and it proves each change by rerunning the audit.

```sh
npx mudara fix ./page.html            # dry run: show the changes, write nothing
npx mudara fix ./page.html --write    # apply them
```

Needs the same setup as [`mudara audit`](cli.md): `playwright-core` and a local
Chrome.

## What it fixes

A fix is safe when it edits a plain inline `style` attribute and has one right
answer. Today that is four rules:

| Rule | Fix |
| --- | --- |
| `font-size-off-scale` | Replace the size with the nearest scale step, written as `var(--md-text-sm, 14px)` so it still works if the page does not load Mudara's tokens. Steps with no token, 13px and 36px, use the plain size |
| `select-chevron-space` | Set `padding-right: 36px` when the select has an inline `padding` or `padding-right` |
| `focus-outline-removed` | Remove the inline `outline` declaration |
| `touch-target-size` | Replace an inline px `height` with `min-height: 44px` |

Fixes on the same element are merged into one edit of its `style` attribute.

## What it will not do

Everything else is reported as a hint with the reason, the audit's suggested fix,
and no change to the file:

- **Ambiguous.** A size exactly between two steps (13.5px is 13 or 14, 17px is 16
  or 18) is left for you to pick.
- **Needs a person.** Alt text, labels and accessible names, em dash punctuation,
  heading levels, colors and fonts, duplicate ids, and layout problems.
- **Not in the source.** The style comes from a stylesheet, or is templated
  (`{{ }}`, `<% %>`, `${}`), or the element is created at runtime by script.

The rule is that it never guesses, and it never rewrites your copy.

## How a fix is verified

1. The audit runs on the file and each issue is matched to its start tag in the source.
2. The fixes are applied in memory.
3. The audit runs again on the result. The fixes pass only if every fixed issue is gone
   **and** no new issue appeared.
4. With `--write`, the file is written only when verification passes. Otherwise nothing
   is written and the report says which fix failed (`unverified`).

A dry run does steps 1 to 3, so the report tells you what would happen.

## Options

The options of [`mudara audit`](cli.md#options) apply (`--root`, `--exclude`,
`--width`, `--height`, `--wait`, `--serve`, `--browser`, `--format`, `--output`,
`--fail-on`), plus `--write`. Targets must be HTML files, not URLs.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | What remains after the fixes (applied, or proposed in a dry run) is below `--fail-on` |
| 1 | Issues at or above `--fail-on` remain, or a fix could not be verified |
| 2 | Usage or runtime error |

## Reports

Markdown by default, with a before and after of each changed tag. `--format json`
matches [`schema/fix-report.schema.json`](../schema/fix-report.schema.json), also
exported as `mudara/fix-report.schema.json`. `status` is one of `fixed`, `would-fix`,
`unverified`, `nothing-to-fix`.

## The fix loop for an agent

```sh
npx mudara fix page.html --write --format json   # apply the safe fixes
npx mudara audit page.html --format json         # read what is left
```

Read each remaining issue's `fix`, apply them with judgment, and run the audit
again until it exits 0.

## Limits

- It works on HTML source. A framework component, a template, or a page whose
  markup is built by script has no start tag to edit, so those issues become hints.
- Only the first start tag found for an element is edited. It does not follow
  includes or partials.
- Fixes assume the audit's viewport. Run `fix` at the width where the problem shows.
