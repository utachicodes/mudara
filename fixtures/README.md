# Broken generated-UI fixtures

Each file here is a small screen with one failure that AI-generated interfaces
repeat, plus the audit codes Mudara should report for it. The corpus keeps the
audit honest: a rule that stops firing, or a rule that starts firing where it
should not, fails the test suite.

Run it:

```sh
npm run fixtures            # report per fixture and rule coverage
npm run fixtures -- --json  # the same report as JSON
```

Fixtures marked `requires: layout` need a real browser. Run the whole
corpus, layout rules included, in Chrome:

```sh
npm run fixtures:browser            # uses the installed Chrome
MUDARA_CHROME=/path/to/chromium npm run fixtures:browser
```

`npm test` runs the corpus in happy-dom, and `npm run test:browser` runs it
in Chrome. CI runs both.

## Format

A fixture is an HTML fragment that starts with a header comment:

```html
<!--
description: A select with 4px of right padding, so long option text runs under the chevron.
expect: select-chevron-space
-->
<label for="status">Status</label>
<select id="status" style="padding-right: 4px">
  <option>Waiting for the finance team to finish the review</option>
</select>
```

| Field | Required | Meaning |
| --- | --- | --- |
| `description` | yes | One sentence on what is broken. |
| `expect` | yes, unless `pending` | Comma-separated audit codes. The audit must report exactly these, no more and no fewer. Use `none` for a clean screen. |
| `requires` | no | `layout` when a rule measures rendered geometry. The happy-dom runner has no layout engine, so it lists these fixtures as skipped; the browser runner runs them at 1280x800 with `mudara/styles.css` loaded. |
| `autofix` | no | What `mudara fix` should do with the fixture: `fixes` (every issue gets a safe fix), `hints` (nothing is fixed, each issue becomes a hint), or `mixed`. `test/fix-browser.test.mjs` checks the fixtures marked `fixes` end to end. |
| `pending` | no | Codes for rules that do not exist yet, such as `layout-overflow` (#3). Reported, never run. |

Matching is exact on the set of codes, so a fixture fails on a missing code and
on an unexpected one. Keep each fixture focused on one failure, and make the
rest of the markup correct: give inputs labels and buttons names, and give
interactive controls `min-height: 44px`. Browsers render unstyled controls
about 20px tall, so without it a fixture also trips `touch-target-size` in a
real browser, even though the Node runner, which has no layout, would not see
it.

## Adding a fixture

1. Add `fixtures/<failure-name>.html` with the header above.
2. Run `npm run fixtures` and confirm it passes.
3. For a layout rule, also run `npm run fixtures:browser`, and add a passing
   look-alike fixture with `expect: none` that shows the correct pattern.
4. If the audit misses the failure, the fixture is still worth adding: open an
   issue for the rule, or mark the code as `pending` until the rule ships.

The runner reports three lists:

- **Covered rules:** at least one passing fixture expects them.
- **Needs layout:** only covered by fixtures that need a browser.
- **Missing rules:** no fixture covers them. This should stay empty.
