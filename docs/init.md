# mudara init

One command to set a project up for the generate, render, audit, fix, rerun loop.

```sh
npx mudara init
```

Mudara is not on npm yet. Until it is, run it from a checkout: `node /path/to/mudara/bin/mudara.mjs init`.

## What it creates

| File | What it is |
| --- | --- |
| `mudara.config.mjs` | A starter [team config](config.md). Every option is commented out, so it changes nothing until you edit it. |
| `mudara-example/index.html`, `example.js` | A small screen built from Mudara's guarded components. It passes the audit. |
| `mudara-example/vendor/mudara/` | A copy of Mudara for the example, only when Mudara is not installed in the project yet. |
| `AGENTS.md` | Instructions that tell a coding agent to audit, fix and rerun after any UI change. See [agents.md](agents.md). |
| `package.json` | Adds one script, `audit:ui`, if a `package.json` exists and the name is free. Init does not create a `package.json`. |

With `--skill-dir <path>` it also copies the reusable agent skill to `<path>/mudara/SKILL.md`. That is
off by default, because skill folders differ between agents. Pass the folder your agent reads.

## Safe by default

- **It asks before it writes.** It lists what it will do, and asks once to continue.
- **It never replaces a file of yours without asking.** If a file exists and differs, it asks
  `Replace it? [y/N]`. With `--yes` the answer is always no, and the file is kept and reported as skipped.
  `--force` replaces. Files that are identical are left alone.
- **`AGENTS.md` is edited only between two markers**, `<!-- mudara:start -->` and `<!-- mudara:end -->`.
  Your own text above and below is never touched. Run init again to refresh the block.
- **`package.json` gets one new script**, and only if the project has one and `audit:ui` is not already taken. Its indentation is kept.
  A `package.json` that is not valid JSON is left alone.
- **`--dry-run` shows the plan** and writes nothing.

## Options

| Option | |
| --- | --- |
| `--yes`, `-y` | Accept the defaults without asking. Existing files are kept. |
| `--force` | Replace existing files that differ. |
| `--dry-run` | Print what would happen and write nothing. |
| `--dir <path>` | The project folder. Default: the current directory. |
| `--skill-dir <path>` | Also copy the agent skill into `<path>/mudara/`. |

With no terminal (CI, or an agent running it) and no `--yes`, init stops with a message instead of guessing.

## After init

```sh
npm install --save-dev mudara playwright-core   # once Mudara is published; until then, install from a checkout
npm run audit:ui
```

If the project had no `package.json`, init added no script: run `npx mudara audit mudara-example/index.html`
instead, or run init again after installing to add the script.

The audit needs Chrome and `playwright-core`; see [cli.md](cli.md). The example page itself renders in any browser
without them. If the audit passes, the setup works end to end. Then ask your agent for a screen.

Init does not run `npm install` for you, and it does not change any file it did not list.

## Rerunning

Init is safe to run again. Unchanged files are reported as unchanged, the `AGENTS.md` block is refreshed in
place, and nothing else moves.
