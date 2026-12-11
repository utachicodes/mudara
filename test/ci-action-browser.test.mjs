import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { run } from "../scripts/ci-audit.mjs";

function parseOutputs(file) {
  return Object.fromEntries(readFileSync(file, "utf8").trim().split("\n").map((line) => line.split(/=(.*)/s).slice(0, 2)));
}

async function audit(targets, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mudara-action-"));
  const env = {
    ...process.env,
    MUDARA_TARGETS: targets,
    MUDARA_COMMAND: "node bin/mudara.mjs",
    MUDARA_OUTPUT_DIR: join(dir, "audit"),
    GITHUB_OUTPUT: join(dir, "output.txt"),
    GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
    ...extra,
  };
  writeFileSync(env.GITHUB_OUTPUT, "");
  writeFileSync(env.GITHUB_STEP_SUMMARY, "");
  const code = await run(env);
  return {
    code,
    outputs: parseOutputs(env.GITHUB_OUTPUT),
    summary: readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"),
    dir: env.MUDARA_OUTPUT_DIR,
  };
}

test("a passing fixture gives exit-code 0, a readable summary, and both report files", async () => {
  const result = await audit("fixtures/clean-form.html");
  assert.equal(result.code, 0, "the script itself always exits 0 so the report can be uploaded");
  assert.equal(result.outputs["exit-code"], "0");
  assert.equal(result.outputs.errors, "0");
  assert.match(result.summary, /^# Mudara audit/);
  assert.match(result.summary, /No issues/);
  assert.ok(existsSync(join(result.dir, "report.json")));
  assert.ok(existsSync(join(result.dir, "report.md")));
});

test("a seeded broken fixture gives exit-code 1 and lists the problem", async () => {
  const result = await audit("fixtures/missing-alt-text.html");
  assert.equal(result.outputs["exit-code"], "1");
  assert.equal(result.outputs.errors, "1");
  assert.match(result.summary, /img-alt/);
  assert.match(result.summary, /### Fixes/);
  assert.equal(JSON.parse(readFileSync(join(result.dir, "report.json"), "utf8")).summary.error, 1);
});

test("fail-on controls the gate: a warning passes by default and fails when asked", async () => {
  assert.equal((await audit("fixtures/tiny-targets.html")).outputs["exit-code"], "0");
  const strict = await audit("fixtures/tiny-targets.html", { MUDARA_FAIL_ON: "warning" });
  assert.equal(strict.outputs["exit-code"], "1");
  assert.equal(strict.outputs.warnings, "2");
  assert.equal((await audit("fixtures/missing-alt-text.html", { MUDARA_FAIL_ON: "none" })).outputs["exit-code"], "0");
});

test("exclude takes one selector per line", async () => {
  const result = await audit("playground/index.html", { MUDARA_EXCLUDE: "#broken-example\n", MUDARA_FAIL_ON: "warning" });
  assert.equal(result.outputs["exit-code"], "0");
});

test("a run that cannot start reports exit-code 2 and explains why in the summary", async () => {
  const result = await audit("fixtures/does-not-exist.html");
  assert.equal(result.outputs["exit-code"], "2");
  assert.match(result.summary, /could not run/);
  assert.match(result.summary, /file not found/);
  assert.ok(existsSync(join(result.dir, "report.md")), "something is always there to upload");
});
