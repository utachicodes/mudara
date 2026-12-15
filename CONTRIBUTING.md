# Contributing to Mudara

Thanks for helping. Mudara is a guardrail layer for AI-generated interfaces:
generate, render, audit, fix, and rerun. Contributions that make that loop more
reliable are the most welcome.

## Set up

You need Node 22 or later and npm.

```sh
git clone https://github.com/utachicodes/mudara.git
cd mudara
bun install --frozen-lockfile
bun run test
```

`bun run test` builds the package and runs every test. If it passes, your setup works.

Other commands:

| Command | What it does |
| --- | --- |
| `bun run build` | Compile `src/` to `dist/` and copy the styles |
| `bun run typecheck` | Type-check without writing files |
| `bun run test` | Build, then run all tests |
| `bun run fixtures` | Run the broken-UI fixture corpus and print rule coverage |
| `bun run fixtures:browser` | Run the corpus in Chrome, including the layout rules |
| `bun run test:browser` | Run the browser tests (needs Chrome, or set `MUDARA_CHROME`) |
| `bun run benchmark` | Measure the audit's precision and recall and rewrite `docs/benchmark/` |
| `bun run dev` | Serve the playground at http://localhost:5173/playground/ |

If port 5173 is taken, run `PORT=5199 bun run dev`.

## Project layout

| Path | Contents |
| --- | --- |
| `src/reactivity.ts` | `state`, `computed`, `effect`, `batch` |
| `src/dom.ts` | `h`, `mount`, `when`, `each`, form bindings |
| `src/ui.ts` | Guarded primitives such as `Field`, `Select`, `Button` |
| `src/audit.ts` | `auditUI` and its rules |
| `src/styles.css` | Design tokens and primitive styles |
| `test/` | Node test runner suites, using happy-dom |
| `fixtures/` | Broken generated-UI corpus, documented in `fixtures/README.md` |
| `playground/` | The demo site |
| `docs/rfcs/` | Proposals for larger changes |

## Find something to work on

- Issues labeled [good first issue](https://github.com/utachicodes/mudara/labels/good%20first%20issue) are scoped for a first contribution.
- Issues labeled `roadmap` track the plan in the README. Comment on one before you start, so two people do not build the same thing.
- For a bug, open an issue with the bug template first unless the fix is a few lines.

## Make a change

1. Fork the repository and create a branch from `main`, for example `fix/select-padding` or `feat/overflow-rule`.
2. Make the change. Keep it focused on one issue.
3. Add or update tests. A new audit rule also needs a fixture in `fixtures/` and an entry in `AUDIT_RULES`.
4. Run `bun run test` and `bun run typecheck`. Both must pass. For layout rules, also run `bun run test:browser`. If you change a rule, run `bun run benchmark` and commit the regenerated report.
5. Update the README when you change public behavior or the API.

### Commit messages

Use a type prefix, as in the existing history:

```text
feat: add layout-overflow audit rule
fix: accept a single child in primitives
docs: explain the fixture format
test: cover hex colors in contrast checks
chore: update CI matrix
```

Write the body in plain sentences that explain why. Reference the issue with `Closes #12` when the commit finishes it.

### Pull requests

- Fill in the pull request template.
- Link the issue the change closes.
- CI runs the build and tests on Node 22 and 24. A pull request merges only when CI is green.
- Expect review comments. Push follow-up commits to the same branch; the maintainer squashes or merges when it is ready.

## Rules for UI and copy

Mudara asks generated UI to follow its rules, so the project follows them too:

- Use the design tokens and the type scale in `src/styles.css`.
- Every form control has a visible label. Placeholders are hints, not labels.
- Interactive targets are at least 40px tall. Primitives use 44px.
- Keep focus indicators visible.
- Do not skip heading levels.
- Do not use em dashes in UI copy. Use a colon, comma, period, or hyphen.

The playground runs `auditUI()` on its own demo. Keep that result passing.

## Larger changes

New public APIs, new packages, breaking changes, and changes to the audit
issue format need an RFC before code. See [docs/rfcs/README.md](docs/rfcs/README.md).

## Roadmap and decisions

The roadmap lives in the README and in issues labeled `roadmap`. How
decisions are made is described in [GOVERNANCE.md](GOVERNANCE.md).

## Conduct

Everyone who takes part agrees to the [code of conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
