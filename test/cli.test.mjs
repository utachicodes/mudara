import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { UsageError, parseCli } from "../cli/args.mjs";
import { main } from "../cli/main.mjs";
import { buildReport, exitCodeFor, renderMarkdown, renderReport } from "../cli/report.mjs";
import { validate } from "./schema.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const schema = JSON.parse(readFileSync(new URL("../schema/audit-report.schema.json", import.meta.url), "utf8"));
const options = { width: 1280, height: 800, root: "body", exclude: [], failOn: "error" };

const issue = (code, severity, extra = {}) => ({ code, severity, message: `${code} happened`, ...extra });
const results = (...issues) => [{ target: "page.html", url: null, issues }];

function capture() {
  const io = { out: "", err: "" };
  return { io: { out: (text) => (io.out += text), err: (text) => (io.err += text) }, output: io };
}

test("parseCli reads targets and applies defaults", () => {
  const command = parseCli(["audit", "a.html", "https://example.com"]);
  assert.equal(command.command, "audit");
  assert.deepEqual(command.targets, ["a.html", "https://example.com"]);
  assert.equal(command.options.format, "markdown");
  assert.equal(command.options.failOn, "error");
  assert.equal(command.options.root, "body");
  assert.equal(command.options.width, 1280);
  assert.equal(command.options.height, 800);
});

test("parseCli collects repeated --exclude and numeric options", () => {
  const { options: parsed } = parseCli([
    "audit", "a.html", "--exclude", "#one", "--exclude", ".two", "--width", "390", "--fail-on", "warning", "--format", "json",
  ]);
  assert.deepEqual(parsed.exclude, ["#one", ".two"]);
  assert.equal(parsed.width, 390);
  assert.equal(parsed.failOn, "warning");
  assert.equal(parsed.format, "json");
});

test("parseCli rejects bad input with a UsageError", () => {
  for (const argv of [
    ["audit"],
    ["lint", "a.html"],
    ["audit", "a.html", "--format", "xml"],
    ["audit", "a.html", "--fail-on", "maybe"],
    ["audit", "a.html", "--width", "wide"],
    ["audit", "a.html", "--width", "5"],
    ["audit", "a.html", "--nope"],
  ]) {
    assert.throws(() => parseCli(argv), UsageError, argv.join(" "));
  }
});

test("exit code follows --fail-on", () => {
  const warningOnly = buildReport(results(issue("touch-target-size", "warning")), options, "1.0.0");
  const withError = buildReport(results(issue("img-alt", "error")), options, "1.0.0");
  const clean = buildReport(results(), options, "1.0.0");

  assert.equal(exitCodeFor(clean, "error"), 0);
  assert.equal(exitCodeFor(clean, "warning"), 0);

  assert.equal(exitCodeFor(warningOnly, "error"), 0);
  assert.equal(exitCodeFor(warningOnly, "warning"), 1);
  assert.equal(exitCodeFor(warningOnly, "none"), 0);

  assert.equal(exitCodeFor(withError, "error"), 1);
  assert.equal(exitCodeFor(withError, "warning"), 1);
  assert.equal(exitCodeFor(withError, "none"), 0);
});

test("one failing target fails the whole run", () => {
  const report = buildReport(
    [
      { target: "ok.html", url: null, issues: [] },
      { target: "bad.html", url: null, issues: [issue("img-alt", "error")] },
    ],
    options,
    "1.0.0",
  );
  assert.equal(exitCodeFor(report, "error"), 1);
  assert.deepEqual(report.summary, { targets: 2, error: 1, warning: 0 });
});

test("the JSON report matches the published schema", () => {
  const report = buildReport(
    results(
      issue("text-contrast", "error", {
        selector: "p.note",
        expected: "4.5:1",
        observed: "2.1:1",
        fix: "Darken the text.",
        box: { x: 1, y: 2, width: 30, height: 4 },
      }),
      issue("touch-target-size", "warning"),
    ),
    options,
    "1.0.0",
  );
  assert.deepEqual(validate(report, schema), []);
  assert.equal(report.schemaVersion, 1);
  assert.deepEqual(validate(JSON.parse(renderReport(report, "json")), schema), []);
});

test("the schema checker rejects a malformed report", () => {
  const report = buildReport(results(issue("img-alt", "error")), options, "1.0.0");
  const broken = { ...report, schemaVersion: 2, targets: [{ ...report.targets[0], issues: [{ code: "x", severity: "fatal" }] }] };
  const errors = validate(broken, schema);
  assert.ok(errors.some((e) => e.includes("schemaVersion")));
  assert.ok(errors.some((e) => e.includes("severity")));
  assert.ok(errors.some((e) => e.includes('missing "message"')));
});

test("markdown lists issues with their fixes and escapes table cells", () => {
  const markdown = renderMarkdown(
    buildReport(
      results(issue("heading-order", "warning", { selector: "h4", message: "a | b", expected: "h3", observed: "h4", fix: "Use h3." })),
      options,
      "1.0.0",
    ),
  );
  assert.match(markdown, /^# Mudara audit/);
  assert.match(markdown, /0 errors and 1 warning in 1 target\./);
  assert.match(markdown, /\| warning \| `heading-order` \| h4 \| a \\\| b \|/);
  assert.match(markdown, /- `heading-order` on h4 \(expected h3, found h4\): Use h3\./);
  assert.match(renderMarkdown(buildReport(results(), options, "1.0.0")), /No issues in 1 target\./);
});

test("help and version exit 0, usage errors and missing files exit 2", async () => {
  for (const [argv, code, where, pattern] of [
    [["--help"], 0, "out", /mudara audit/],
    [[], 0, "out", /Exit codes/],
    [["--version"], 0, "out", /^\d+\.\d+\.\d+\n$/],
    [["audit"], 2, "err", /at least one URL or HTML file/],
    [["audit", "x.html", "--format", "xml"], 2, "err", /--format must be one of/],
    [["audit", "does-not-exist.html"], 2, "err", /file not found: does-not-exist\.html/],
  ]) {
    const { io, output } = capture();
    assert.equal(await main(argv, io), code, argv.join(" "));
    assert.match(output[where], pattern);
  }
});

/** Run the real CLI binary and require it to exit before the deadline. */
async function runCli(args, timeoutMs = 4000) {
  const child = spawn(process.execPath, [join(root, "bin", "mudara.mjs"), ...args], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let err = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (err += chunk));
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, timeoutMs);
  const code = await new Promise((done, fail) => {
    child.once("error", fail);
    child.once("close", done);
  });
  clearTimeout(timer);
  return { code, out, err, timedOut };
}

test("startup errors exit promptly instead of leaking local servers", async () => {
  const result = await runCli(["audit", "fixtures/clean-form.html", "--browser", "/nonexistent"]);
  assert.equal(result.timedOut, false, `CLI hung after startup error: ${result.err}`);
  assert.equal(result.code, 2, result.err);
  assert.match(result.err, /could not start Chrome/);
});

test("startup errors close servers for every file root", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-cli-"));
  try {
    const first = join(dir, "a");
    const second = join(dir, "b");
    await mkdir(first);
    await mkdir(second);
    await writeFile(join(first, "one.html"), "<!doctype html><html><body></body></html>");
    await writeFile(join(second, "two.html"), "<!doctype html><html><body></body></html>");
    const result = await runCli([
      "audit", join(first, "one.html"), join(second, "two.html"), "--browser", "/nonexistent",
    ]);
    assert.equal(result.timedOut, false, `CLI hung with multiple servers: ${result.err}`);
    assert.equal(result.code, 2, result.err);
    assert.match(result.err, /could not start Chrome/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("target validation errors after a server starts do not leak the server", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-cli-"));
  try {
    const outside = join(dir, "outside.html");
    await writeFile(outside, "<!doctype html><html><body></body></html>");
    const result = await runCli(["audit", "fixtures/clean-form.html", outside, "--serve", "fixtures"]);
    assert.equal(result.timedOut, false, `CLI hung after target error: ${result.err}`);
    assert.equal(result.code, 2, result.err);
    assert.match(result.err, /outside the --serve directory/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("fix and spec audit exit promptly on startup errors with file targets", async () => {
  for (const args of [
    ["fix", "fixtures/clean-form.html", "--browser", "/nonexistent"],
    ["spec", "audit", "examples/specs/task-form.json", "--browser", "/nonexistent"],
  ]) {
    const result = await runCli(args);
    assert.equal(result.timedOut, false, `CLI hung for ${args[0]}: ${result.err}`);
    assert.equal(result.code, 2, `${args.join(" ")}: ${result.err}`);
    assert.match(result.err, /could not start Chrome/);
  }
});
