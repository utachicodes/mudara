## UI quality: Mudara

This project audits generated UI with Mudara. After you create or change any
page or component that renders UI, run the loop below before you report the
work as done.

### The loop

1. Render the page (build it, or start the dev server).
2. Audit it:
   `npx mudara audit <page.html or URL> --fail-on warning`
   It exits 0 when clean, 1 when issues remain, 2 when it could not run (read the
   message and fix the cause, for example a wrong path).
3. Apply the safe fixes, dry run first:
   `npx mudara fix <page.html>` then `npx mudara fix <page.html> --write`
   Only static `.html` files with inline styles are fixable this way.
4. Fix what is left yourself. Each issue has a `fix` line and the values it
   expected and found. Use `--format json` if you want to read them as data.
5. Audit again. Repeat until it exits 0. Report the final summary line.

### Rules for fixing

- Fix the UI, never the audit. Do not use `--exclude` to hide a real issue, do
  not lower `--fail-on`, and do not delete the text, image or control that is
  flagged.
- Use Mudara's primitives (`Field`, `Select`, `Button`, `TextInput`) and tokens
  (`var(--md-text-sm)`, `var(--md-space-*)`) instead of inline sizes and ad hoc
  fonts. They already pass the rules.
- Always run `mudara fix` without `--write` first and read what it proposes.
  `fix` exits 1 while issues remain for you to fix by hand. That is expected: judge
  the result with `mudara audit`, and do not pipe the command into `head`, which hides its exit code.
- Run `--write` only on files you were asked to change, ideally with a clean
  git tree so the diff is reviewable.
- Some issues are never auto-fixed because they need judgment: alt text, label
  text, copy (em dashes), heading levels, colors, fonts, duplicate ids and
  layout. Write these yourself and say what you chose. Do not invent alt text
  you cannot justify from the page, and use `alt=""` only for decorative images.
  For an em dash, use a colon or a period. Say which words you changed.
- Tokens such as `var(--md-text-sm)` exist only on pages that load `mudara/styles.css`.
  On other pages use plain values from the type scale (12, 13, 14, 16, 18, 20, 24, 30, 36).
- If `mudara fix` reports `unverified`, it wrote nothing. Do not force it.
  Read why and fix by hand.
- Audit at the widths you support: `--width 390` for phones.
