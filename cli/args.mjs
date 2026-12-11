import { parseArgs } from "node:util";

export class UsageError extends Error {}

export const FORMATS = ["json", "markdown"];
export const FAIL_ON = ["error", "warning", "none"];

export const HELP = `mudara: audit rendered pages and fix what can be fixed safely

Usage
  mudara audit <target...> [options]
  mudara fix <file.html...> [options]
  mudara spec validate <spec.json...> [--format json]
  mudara spec audit <spec.json...> [options]
  mudara init [options]

A target is an http(s) URL or a path to an HTML file. Files are served from a
local static server so absolute asset paths such as /dist/index.js resolve.

Options
  --format <json|markdown>   Report format (default markdown)
  --output <file>            Write the report to a file instead of stdout
  --markdown-output <file>   Also write the Markdown report to a file, whatever
                             --format is (one run gives JSON and Markdown)
  --fail-on <level>          Exit 1 at this severity or worse: error (default),
                             warning, or none
  --root <selector>          Audit inside this element (default body)
  --exclude <selector>       Remove matching elements first; repeatable
  --width <px>               Viewport width (default 1280)
  --height <px>              Viewport height (default 800)
  --wait <ms>                Extra settle time after load (default 300)
  --serve <dir>              Static server root for file targets (default: the
                             current directory, or the file's folder if outside it)
  --browser <path>           Chrome or Chromium binary (or set MUDARA_CHROME)
  --config <file>            Team config (fonts, type scale, banned copy, custom
                             rules). Default: mudara.config.mjs, .js, or .json
                             in the current directory, if one exists
  --no-config                Ignore any config file and use the default audit
  -h, --help                 Show this help
  -v, --version              Show the version

fix options
  --write                    Apply the fixes. Without it, fix is a dry run that
                             shows the proposed changes and writes nothing.
                             Fixes are written only if a rerun of the audit
                             confirms each one worked and nothing new appeared.

spec
  validate checks UI spec files against the schema and says how to fix each
  problem. audit validates, then renders each valid spec in Chrome and runs the
  audit on the screen it produces. Invalid specs are reported and never rendered.
  Exit 0 when all pass, 1 when a spec is invalid or the audit finds issues at
  --fail-on, 2 on a usage or runtime error. See docs/spec.md.

init options
  --yes, -y                  Accept the defaults without asking. Files that already
                             exist are kept, never replaced.
  --force                    Replace existing files that differ (with --yes or alone)
  --dry-run                  Show what init would do and write nothing
  --dir <path>               The project folder (default: the current directory)
  --skill-dir <path>         Also copy the agent skill into <path>/mudara/, for
                             agents that read skills from a folder

Exit codes
  0  no issues at or above --fail-on
  1  issues found at or above --fail-on
  2  usage or runtime error (bad flag, missing file, browser did not start)

Needs playwright-core and a local Chrome: npm install --save-dev playwright-core
`;

function integer(name, value, min, max) {
  const text = String(value);
  const number = Number(text);
  if (!/^\d+$/.test(text) || number < min || number > max) {
    throw new UsageError(`--${name} must be a whole number from ${min} to ${max}, got "${text}"`);
  }
  return number;
}

/** Parse argv (without node and script) into a command description. */
export function parseCli(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        format: { type: "string", default: "markdown" },
        output: { type: "string" },
        "markdown-output": { type: "string" },
        "fail-on": { type: "string", default: "error" },
        root: { type: "string", default: "body" },
        exclude: { type: "string", multiple: true, default: [] },
        width: { type: "string", default: "1280" },
        height: { type: "string", default: "800" },
        wait: { type: "string", default: "300" },
        serve: { type: "string" },
        browser: { type: "string" },
        config: { type: "string" },
        "no-config": { type: "boolean", default: false },
        write: { type: "boolean", default: false },
        yes: { type: "boolean", short: "y", default: false },
        force: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        dir: { type: "string" },
        "skill-dir": { type: "string" },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    throw new UsageError(error.message);
  }
  const { values, positionals } = parsed;
  if (values.help) return { command: "help" };
  if (values.version) return { command: "version" };

  const [command, ...targets] = positionals;
  if (command === undefined) return { command: "help" };
  if (command !== "audit" && command !== "fix" && command !== "init" && command !== "spec") {
    throw new UsageError(`unknown command "${command}". Try: mudara audit <target>, mudara fix <file>, mudara spec validate <file>, or mudara init`);
  }
  if (command === "spec") {
    const [sub, ...files] = targets;
    if (sub !== "validate" && sub !== "audit") {
      throw new UsageError(`spec needs a subcommand: mudara spec validate <file...> or mudara spec audit <file...>${sub ? ` (got "${sub}")` : ""}`);
    }
    if (files.length === 0) throw new UsageError(`spec ${sub} needs at least one spec file`);
    if (values.config && values["no-config"]) throw new UsageError("--config and --no-config cannot be used together");
    if (!FORMATS.includes(values.format)) {
      throw new UsageError(`--format must be one of ${FORMATS.join(", ")}, got "${values.format}"`);
    }
    if (!FAIL_ON.includes(values["fail-on"])) {
      throw new UsageError(`--fail-on must be one of ${FAIL_ON.join(", ")}, got "${values["fail-on"]}"`);
    }
    return {
      command,
      sub,
      targets: files,
      options: {
        format: values.format,
        output: values.output,
        markdownOutput: values["markdown-output"],
        failOn: values["fail-on"],
        exclude: values.exclude,
        width: integer("width", values.width, 200, 10000),
        height: integer("height", values.height, 200, 10000),
        wait: integer("wait", values.wait, 0, 60000),
        browser: values.browser ?? process.env.MUDARA_CHROME,
        config: values.config,
        noConfig: values["no-config"],
      },
    };
  }
  if (command === "init") {
    if (targets.length > 0) throw new UsageError(`init takes no files (got "${targets[0]}"). Use --dir <path> to pick the project folder.`);
    return {
      command,
      targets: [],
      options: { yes: values.yes, force: values.force, dryRun: values["dry-run"], dir: values.dir, skillDir: values["skill-dir"] },
    };
  }
  if (targets.length === 0) {
    throw new UsageError(command === "fix" ? "fix needs at least one HTML file" : "audit needs at least one URL or HTML file");
  }
  if (values.write && command !== "fix") throw new UsageError("--write only applies to mudara fix");
  if (values.config && values["no-config"]) throw new UsageError("--config and --no-config cannot be used together");
  if (!FORMATS.includes(values.format)) {
    throw new UsageError(`--format must be one of ${FORMATS.join(", ")}, got "${values.format}"`);
  }
  if (!FAIL_ON.includes(values["fail-on"])) {
    throw new UsageError(`--fail-on must be one of ${FAIL_ON.join(", ")}, got "${values["fail-on"]}"`);
  }
  return {
    command,
    targets,
    options: {
      write: values.write,
      format: values.format,
      output: values.output,
      markdownOutput: values["markdown-output"],
      failOn: values["fail-on"],
      root: values.root,
      exclude: values.exclude,
      width: integer("width", values.width, 200, 10000),
      height: integer("height", values.height, 200, 10000),
      wait: integer("wait", values.wait, 0, 60000),
      serve: values.serve,
      browser: values.browser ?? process.env.MUDARA_CHROME,
      config: values.config,
      noConfig: values["no-config"],
    },
  };
}
