# Publishing mudara to npm

The exact checklist for cutting an npm release. Run the steps in order, on a
clean tree, and do not skip the tarball review or the post-publish smoke test.
Publishing is a maintainer action: it needs an npm account with publish rights
to the `mudara` package.

## What ships

Packaging is controlled by the `files` allowlist in `package.json`. There is
no `.npmignore` in this repo. npm also always includes `package.json`,
`README.md`, and `LICENSE`.

The allowlist ships these directories: `adapters`, `agents`, `bin`, `cli`,
`config`, `dist`, `eslint-plugin`, `mcp`, `playground`, `schema`, `templates`,
and `vite-plugin`.

Verified on 2026-12-13, at version 0.1.0, after `npm run build`:

- `npm pack --dry-run --json` reported 107 files (unpacked size 511882 bytes).
  The count changes only when a shipped directory gains or loses a file, so
  review the list itself each release rather than trusting the number.
- Present: both bins (`bin/mudara.mjs`, `bin/mudara-mcp.mjs`, executable in
  the tarball), all of `dist/` (entry points, `dist/styles.css`, and the
  `devtools` subpath), and every target named under `exports` in
  `package.json` (`.`, `./devtools`, `./server`, `./hydrate`,
  `./styles.css`, `./spec`, `./config`, `./react`, `./vue`, `./svelte`,
  `./eslint`, `./vite`, and the three schema JSON files).
- Absent, with no leaks: `src/`, `test/`, `docs/`, `examples/`, `fixtures/`,
  `gallery/`, `benchmark/`, `scripts/`, `site/`, and `node_modules/`.
  (`templates/*/src/` is inside the shipped `templates/` directory, not the
  repo-root `src/`.)

## Checklist

### 1. Preconditions

- Node `>=22` (the `engines` field in `package.json`).
- Logged in with publish rights: `npm whoami` prints your npm username.
- Clean tree on `main`: `git status --short` prints nothing.

### 2. Build, typecheck, test

```sh
npm ci
npm run build
npm run typecheck
npm test
```

`npm test` runs `npm run build` first, then the test suites. All of them must
pass. Note that `npm publish` runs the `prepublishOnly` script
(`npm run build && npm run test`) again on its own, and aborts if either
fails, so a green run here is necessary but the publish step rechecks it.

### 3. Review the tarball (dry run)

```sh
npm pack --dry-run --json
```

This writes no tarball. Review the `files[].path` list against "What ships"
above: both `bin/` files and `dist/` present, every `exports` target present,
and nothing from `src/`, `test/`, `docs/`, `examples/`, `fixtures/`,
`gallery/`, `benchmark/`, `scripts/`, `site/`, or `node_modules/`. As a quick
leak check, this prints nothing (grep exit 1 is the expected result):

```sh
npm pack --dry-run --json | grep -E '"path": "(src|test|docs|examples|fixtures|gallery|benchmark|scripts|site)/'
```

If the list is wrong, fix the `files` allowlist in `package.json` in a PR
first. Do not publish around a bad tarball. After the dry run,
`git status --short` must still be clean; a real `npm pack` without
`--dry-run` drops a `.tgz` in the repo root, which is not git-ignored.

### 4. Bump the version

```sh
npm version patch --no-git-tag-version   # or: minor, major
```

This updates `package.json` and `package-lock.json` together. Never edit the
version in only one of them by hand. Commit both files on a branch, open a PR,
merge it, then pull `main` and repeat steps 2 and 3 on the merged tree, so the
published tarball is built from exactly what is being released.

### 5. Publish

```sh
npm whoami
npm publish --access public
```

`prepublishOnly` reruns the build and the full test suite before anything is
uploaded. When the command succeeds, confirm the registry sees the new
version:

```sh
npm view mudara version
```

### 6. Post-publish install smoke test

Install the published package in a throwaway directory, never in this repo:

```sh
SMOKE="$(mktemp -d /tmp/mudara-smoke.XXXXXX)"
cd "$SMOKE"
npm init -y
npm install mudara@<version>   # the version from step 4, for example 0.1.1
./node_modules/.bin/mudara --version
node --input-type=module -e "import * as m from 'mudara'; const n = Object.keys(m).length; console.log('exports:', n); if (!n) process.exit(1)"
node --input-type=module -e "import { existsSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; const url = import.meta.resolve('mudara/styles.css'); console.log(url); if (!existsSync(fileURLToPath(url))) process.exit(1)"
```

Expected results: `mudara --version` prints the published version, the root
import prints a non-zero export count (41 exports at 0.1.0), and the styles
entry point resolves under `node_modules/mudara/dist/styles.css`. These exact
commands were verified on 2026-12-13 against a locally packed 0.1.0 tarball.
Clean up afterwards with `rm -rf "$SMOKE"` from outside the directory.

If the smoke test fails, do not reuse the version number: published versions
are immutable. Fix the cause, bump a new patch version (step 4), and repeat
from step 2.

### 7. After publishing

- Tag the release from the `main` checkout: `git tag v<version>` then
  `git push origin v<version>`. The GitHub Action can then be pinned to a
  release tag instead of `main` (see [ci.md](ci.md)).
- Open a follow-up docs PR removing the "not published yet" wording from the
  README quick start and from `docs/init.md`, so the install instructions
  match reality.
- Update or close the tracking issue for the publish (issue #7) with the
  published version and the smoke test results.
