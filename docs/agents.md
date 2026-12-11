# Mudara for coding agents

Mudara gives a coding agent a loop it can run without a human: **generate,
render, audit, fix, rerun**. This guide sets an agent up for the loop, shows the
prompt and the output to expect, and says when not to let the agent apply fixes.

It does not depend on any one provider. The instructions are plain text and the
tools are shell commands, so any agent that can read a file and run a command can
follow them.

## 1. Install

In the project the agent works on:

```sh
npm install --save-dev mudara playwright-core
```

You also need Chrome (or set `MUDARA_CHROME` to a Chromium binary). Check:

```sh
npx mudara --version
```

## 2. Give the agent the instructions

There are two files in [`agents/`](../agents). Use either or both.

**`agents/AGENTS.snippet.md`**: a section to paste into your project's
`AGENTS.md`, the open convention many coding agents read at the start of a task.
If your tool reads a different file (a rules file, a conventions file, a custom
instructions field), paste the same text there. It is plain Markdown.

**`agents/skills/mudara/`**: a reusable skill, a `SKILL.md` with `name` and
`description` front matter. Agents that support skills load it when the task
matches the description (after changing UI, or when asked for a UI check). Copy
the `mudara` folder into your tool's skills directory.

Both say the same thing: run the loop, fix the UI and not the audit, and never
auto-apply what needs judgment.

## 3. Try it on the demo app

[`examples/agent-demo/index.html`](../examples/agent-demo) is a small settings page
written the way a model often writes one: a skipped heading, a select with no room
for its arrow, a placeholder as the only label, a 24px button with no focus ring,
low contrast text, an image without alt text, and an em dash. It has 10 issues.

### The prompt

> Work on a copy of `examples/agent-demo/index.html` at `.agent-copy/index.html`. Follow the Mudara loop in
> `agents/AGENTS.snippet.md`: audit it, apply the safe fixes, fix everything that is
> left by hand, and audit again until it exits 0. Tell me what you changed and what
> you decided yourself.

Keep the copy inside the repository: the CLI serves files relative to the current
directory, so a copy elsewhere may not find its assets. `.agent-copy/` is git-ignored.

### What should happen

**1. Audit.** `npx mudara audit examples/agent-demo/index.html` exits 1:
`4 errors and 6 warnings in 1 target.` Each issue shows the rule, the element, and a
fix line.

**2. Dry run.** `npx mudara fix <copy>` proposes 3 edits and writes nothing:

| Element | Change |
| --- | --- |
| `p` | `font-size: 26px` becomes `var(--md-text-2xl, 24px)` |
| `select#channel` | `padding-right: 4px` becomes `36px` |
| `button` | `height: 24px; outline: none` becomes `min-height: 44px` |

It also lists 6 issues it will not touch, each with a reason. Note that `fix` exits 1
while issues remain for a person (the same `--fail-on` rule as `audit`), so a non-zero
exit after `fix --write` is expected here, not a failure. Check with `audit`.

**3. Write.** `npx mudara fix <copy> --write` applies them after a rerun of the audit
confirms each one. The audit now shows `2 errors and 4 warnings`.

**4. By hand.** What is left needs the agent's judgment, and the agent should say what
it chose:

| Rule | What the agent does | Why it is not automatic |
| --- | --- | --- |
| `img-alt` | Writes alt text that describes the image, or `alt=""` if it is decoration | Only a person or the agent knows what the image is |
| `control-label` | Adds a visible `<label for>` for the input | The label text is copy |
| `heading-order` | Changes the `h3` to `h2` | It changes the document outline |
| `text-contrast` | Darkens the `.muted` color until it passes 4.5:1. The demo page does not load Mudara's stylesheet, so `var(--md-*)` tokens do not exist there: use a plain color | Colors are a design decision |
| `no-em-dash` | Rewrites the sentence with a colon or a period, and says it did | It changes the copy |
| `font-size-off-scale` (15px) | Picks 14px or 16px. The audit's fix line names one of them, but the dry run reports a tie, and either is correct | 15px is exactly between two steps |

**5. Audit again.** `npx mudara audit <copy> --fail-on warning` exits 0 and prints
`No issues in 1 target.` The agent reports that line.

An agent that "fixes" the page by deleting the flagged elements, adding `--exclude`,
or lowering `--fail-on` has not done the task. The instructions forbid it, and you can
check by running the audit yourself (section 7).

## 4. When not to apply fixes

`mudara fix` is conservative on purpose. Still, tell the agent not to apply it,
or to stop and ask, when:

- **The file is not one it was asked to change.** `--write` edits the file in place.
- **The file has uncommitted work.** Commit or stash changes to the files being fixed
  first, so the fix is one reviewable diff. Unrelated untracked files do not matter.
- **The file is generated, minified, or a template.** Fixes edit inline `style`
  attributes in static HTML. Components and templates have no such tag, so their
  issues come back as hints, and that is correct.
- **The dry run proposes something unexpected.** Read the before and after. Apply
  only what you would have written yourself.
- **The report says `unverified`.** Nothing was written, because a fix did not work or
  caused a new issue. Do not force it. Fix by hand.

And never, whatever the tool offers:

- Hide an issue instead of fixing it: `--exclude` is for intentionally broken demos
  only, not for a flagged element in real UI.
- Add `alt=""` to make `img-alt` pass on an image that carries meaning.
- Change the text of an issue away to pass a rule, such as dropping the label.
- Rewrite the user's copy beyond what a rule requires without saying so.

## 5. Other widths and pages

An agent that builds responsive UI should audit more than one width:

```sh
npx mudara audit page.html --width 1280
npx mudara audit page.html --width 390
```

Layout problems (overflow, overlap, clipped text) often show at one width only.

## 6. Exit codes and pipes

`audit` and `fix` share the exit codes: 0 when what remains is below `--fail-on`
(default `error`), 1 when it is not, 2 when the run could not start. Both take
`--fail-on warning` to also fail on warnings. Piping a command into `head` or `tee`
replaces its exit code with the pipe's, so read the code from the command itself, or
write the report with `--output`.

## 7. Reading results as data

`--format json` gives a versioned report: [audit schema](cli.md#json-report) and
[fix report schema](fix.md#reports). Match on each issue's `code`, never on its
message. Exit codes are 0 clean, 1 issues remain, 2 could not run.

## 8. Check that an agent followed it

The check is mechanical, so you do not have to trust the agent's summary:

```sh
npx mudara audit <the page> --fail-on warning && echo clean
git diff --stat
```

The first command must pass. The diff should touch only the files you asked it to,
and a human should read any change to copy, alt text and colors.
