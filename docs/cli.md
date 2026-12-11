# mudara audit

Run the Mudara UX audit from a terminal, in CI, or from a coding agent. It opens
each target in Chrome, runs `auditUI` on the rendered page, and prints a report.
Layout rules (overflow, clipping, overlap) work here because the page is really
laid out.

```sh
npm install --save-dev mudara playwright-core
npx mudara audit ./dist/index.html
npx mudara audit https://staging.example.com --format json --output audit.json
```

Needs Node 22+, `playwright-core`, and a local Chrome. Set `MUDARA_CHROME` or
pass `--browser <path>` to use another Chrome or Chromium binary.

## Targets

A target is an `http(s)` URL or the path to an HTML file. File targets are served
from a temporary local server, so absolute paths such as `/dist/index.js` resolve.
The server root is the current directory, or the file's folder when the file is
outside it. Override with `--serve <dir>`.

To audit a saved DOM snapshot, save it as an HTML file and pass the path.

Several targets run in one browser and produce one report.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `--format json\|markdown` | `markdown` | Report format |
| `--output <file>` | stdout | Write the report to a file |
| `--fail-on error\|warning\|none` | `error` | Lowest severity that makes the run exit 1 |
| `--root <selector>` | `body` | Audit inside this element |
| `--exclude <selector>` | none | Remove matching elements before auditing. Repeatable. Use it for intentionally broken demos |
| `--width <px>` / `--height <px>` | 1280 / 800 | Viewport |
| `--wait <ms>` | 300 | Settle time after the page loads |
| `--serve <dir>` | see above | Static server root for file targets |
| `--browser <path>` | `MUDARA_CHROME` | Chrome or Chromium binary |
| `--config <file>` | | Team config. Without it, `mudara.config.mjs`, `.js`, or `.json` in the current directory is used if present. See [config.md](config.md). |
| `--no-config` | | Ignore any config file and run the default audit. |

`mudara init` sets a project up. Its own options are in [init.md](init.md).

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | No issues at or above `--fail-on` |
| 1 | At least one issue at or above `--fail-on` |
| 2 | Usage or runtime error: bad flag, missing file, page would not load, `--root` matched nothing, browser did not start |

Each rule reports either `error` or `warning` (see `severity` on every issue).
With the default `--fail-on error`, warnings are printed but do not fail the
run. Use `--fail-on warning` to be strict.

To audit several widths, run the command once per width. A layout bug often
shows at one width only.

## JSON report

`--format json` prints a report that matches
[`schema/audit-report.schema.json`](../schema/audit-report.schema.json), also
exported as `mudara/audit-report.schema.json`.

```json
{
  "schemaVersion": 1,
  "tool": { "name": "mudara", "version": "0.1.0" },
  "options": { "root": "body", "exclude": [], "failOn": "error" },
  "summary": { "targets": 1, "error": 1, "warning": 0 },
  "targets": [
    {
      "target": "fixtures/missing-alt-text.html",
      "url": null,
      "viewport": { "width": 1280, "height": 800 },
      "counts": { "error": 1, "warning": 0 },
      "issues": [
        {
          "code": "img-alt",
          "severity": "error",
          "message": "img is missing alt text. Use alt=\"\" only for decorative images.",
          "selector": "img",
          "expected": "an alt attribute: a description, or alt=\"\" if decorative",
          "observed": "no alt attribute",
          "box": { "x": 8, "y": 8, "width": 16, "height": 16 },
          "fix": "Add alt=\"...\" describing what the image shows, or alt=\"\" if it is purely decorative."
        }
      ]
    }
  ]
}
```

- `schemaVersion` is bumped only for breaking changes. New optional fields can
  appear without a bump, so read fields you know and ignore the rest.
- Match on `code`, not `message`. Wording can change.
- `url` is the page URL for remote targets and `null` for files, which are
  served on a random local port.
- `expected`, `observed`, `fix` and `box` are optional per issue. `box` is the
  element's rendered rectangle in CSS pixels, for cropping a screenshot.
- Reports contain no timestamps, so identical pages give identical reports.

## Markdown report

The default format: a summary line, a table of issues per target, and a list of
fixes. It is meant for a pull-request comment or a coding agent's next prompt.

## In CI

Use the GitHub Action, which uploads the report, writes the job summary and gates
the job. See [ci.md](ci.md). To call the CLI directly:

```yaml
- run: npx mudara audit ./dist/index.html --fail-on warning --output audit.md
```

`--markdown-output <file>` writes the Markdown report in the same run as a JSON
one, so you can gate on JSON and publish Markdown without opening Chrome twice.

To apply the safe fixes, see [fix.md](fix.md).

## Using it from an agent

Run the audit, read the `fix` of each issue, apply them, and run it again until
it exits 0. `--format json` is the stable interface.
