---
name: mudara
description: Audit and repair generated web UI with Mudara. Use after creating or changing any HTML page or component, when asked to check UI quality, accessibility basics, spacing, touch targets, contrast, labels, or layout overflow, or when a Mudara audit reports issues. Runs generate, render, audit, fix, rerun until the audit is clean.
---

# Mudara: audit and fix generated UI

Mudara audits rendered UI for the defects generated interfaces repeat (missing
labels, tiny targets, off-scale type, removed focus rings, low contrast, layout
overflow) and applies the fixes that have one right answer.

## When to use

After you create or change a page or component, before you tell the user it is
done. Also when the user asks for a UI check, or pastes Mudara output.

## Requirements

`mudara` and `playwright-core` installed in the project, and a local Chrome. If
`npx mudara --version` fails, say so and ask before installing anything.

## The loop

1. Make the page renderable: a static `.html` file, or a URL from the dev server.
2. Audit: `npx mudara audit <target> --fail-on warning`
   - exit 0: clean. Stop.
   - exit 1: issues found. Continue.
   - exit 2: it could not run. Read the message (missing file, wrong path,
     Chrome not found: set `MUDARA_CHROME`). Fix the cause, then audit again.
3. Safe fixes, dry run first:
   `npx mudara fix <file.html>` and read the proposed before and after.
   Then `npx mudara fix <file.html> --write` if they look right. `fix` exits 1 while
   issues remain for you; judge the result with `audit`, and do not pipe either command
   into `head`, which hides its exit code.
4. Fix the remaining issues by hand. Each has `expected`, `observed` and a
   `fix` line. `--format json` gives them as data. Use Mudara's primitives and
   `var(--md-*)` tokens rather than inline values. Tokens only exist on pages that load
   `mudara/styles.css`; elsewhere use plain values from the type scale.
5. Audit again. Repeat until exit 0. Report the final summary line.

## What fix will and will not do

Safe (inline styles in `.html` files only): an off-scale font size to the
nearest step, select right padding to 36px, a removed focus outline restored,
a short `height` to `min-height: 44px`.

Never auto-fixed, because they need judgment, so you write them: alt text, label and accessible names, copy
(em dashes), heading levels, colors and contrast, fonts, duplicate ids, layout
overflow and overlap, and any size exactly between two scale steps.

## Do not

- Silence the audit instead of fixing the UI: no `--exclude` on a real issue, no
  lower `--fail-on`, no deleting the flagged element.
- Add `alt=""` to an image that carries meaning, or invent alt text.
- Run `fix --write` without reading the dry run, on files you were not asked to
  change, or when it reports `unverified`.
- Rewrite the user's copy beyond what a rule requires, and say when you did.

## Reading a rule

`npx mudara audit` prints the rule code. The "Audit generated UI" section of the
Mudara README lists every rule, what it flags, and its thresholds.
