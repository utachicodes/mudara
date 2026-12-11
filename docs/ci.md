# Mudara audit in CI

The Mudara GitHub Action runs [`mudara audit`](cli.md) on your pages, uploads the
report as an artifact, writes it to the job summary, and fails the job when
issues reach the severity you choose. It needs no secrets and no access to your
app's data: it opens the files or URLs you list in a browser on the runner.

```yaml
name: UX audit
on: pull_request

permissions:
  contents: read

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci   # with mudara and playwright-core in devDependencies
      - run: npm run build
      - uses: utachicodes/mudara@main
        with:
          targets: dist/index.html
          fail-on: error
```

GitHub's Ubuntu runners include Chrome. Pin the action to a release tag once
Mudara publishes one; `main` moves.

## Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `targets` | required | Whitespace-separated URLs or HTML file paths |
| `fail-on` | `error` | `error`, `warning`, or `none`. The lowest severity that fails the job |
| `root` | `body` | Audit inside this selector |
| `exclude` | none | Selectors to remove before auditing, one per line |
| `width`, `height` | 1280, 800 | Viewport. Run the action once per width to check several |
| `wait` | 300 | Extra settle time after load, in milliseconds |
| `command` | `npx --no-install mudara` | How to start the CLI. The default uses the copy installed in your project |
| `artifact-name` | `mudara-audit` | Name of the uploaded artifact. Give each use in one workflow its own |
| `comment` | `false` | `true` posts or updates one pull-request comment |
| `github-token` | the workflow token | Used only for the comment |

## Outputs

`exit-code` (0 clean, 1 issues at or above `fail-on`, 2 could not run), `errors`,
`warnings`, `report-json`, `report-markdown`.

## What you get

- **Job summary:** the Markdown report, on the run's summary page.
- **Artifact:** `mudara-audit` holds `report.json` (see the
  [schema](cli.md#json-report)) and `report.md`. It is uploaded even when the audit
  fails, so you can read why.
- **Gate:** the final step fails the job with the CLI's exit code. Because the
  report is uploaded first, a failing run still has its evidence.

## Pull-request comment

```yaml
permissions:
  contents: read
  pull-requests: write
steps:
  - uses: utachicodes/mudara@main
    with:
      targets: dist/index.html
      comment: "true"
```

One comment is created and then updated on every push, found by a hidden marker.
Pull requests from forks get a read-only token, so the comment is skipped with a
note in the log and the audit and gate still work.

## Several pages or widths

```yaml
      - uses: utachicodes/mudara@main
        with:
          targets: dist/index.html dist/pricing.html
          artifact-name: mudara-desktop
      - uses: utachicodes/mudara@main
        with:
          targets: dist/index.html dist/pricing.html
          width: 390
          artifact-name: mudara-mobile
```

If the first step fails the job, later steps are skipped. Add `if: always()` to
the second to see both.

## Proof it gates

[`.github/workflows/audit-example.yml`](../.github/workflows/audit-example.yml)
runs the action on a clean fixture, which must pass, and on a seeded broken
fixture inside `continue-on-error`, then asserts the step failed with exit code 1.

## Security

The action reads your inputs as environment variables and passes the CLI its
arguments without a shell, so selectors and paths cannot inject commands. It
never reads secrets. The optional comment uses only the workflow token you give it.
