import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { main } from "../cli/main.mjs";
import { loadFixtures } from "../scripts/fixtures.mjs";
import { validate } from "./schema.mjs";

const schema = JSON.parse(await readFile(new URL("../schema/audit-report.schema.json", import.meta.url), "utf8"));

async function run(...argv) {
  const captured = { out: "", err: "" };
  const code = await main(argv, { out: (t) => (captured.out += t), err: (t) => (captured.err += t) });
  return { code, ...captured };
}

test("a clean fixture passes with exit 0 and no issues", async () => {
  const { code, out } = await run("audit", "fixtures/clean-form.html", "--format", "json");
  const report = JSON.parse(out);
  assert.equal(code, 0);
  assert.deepEqual(validate(report, schema), []);
  assert.deepEqual(report.summary, { targets: 1, error: 0, warning: 0 });
});

test("the CLI reports the same rules as the fixture corpus expects", async () => {
  const fixtures = (await loadFixtures()).filter((f) => f.pending.length === 0);
  const files = fixtures.map((f) => `fixtures/${f.name}.html`);
  const { code, out } = await run("audit", ...files, "--format", "json", "--fail-on", "none");
  const report = JSON.parse(out);
  assert.equal(code, 0);
  assert.deepEqual(validate(report, schema), []);
  const wrong = [];
  fixtures.forEach((fixture, index) => {
    const found = [...new Set(report.targets[index].issues.map((i) => i.code))].sort();
    const expected = [...fixture.expect].sort();
    if (found.join() !== expected.join()) wrong.push({ name: fixture.name, expected, found });
  });
  assert.deepEqual(wrong, []);
});

test("exit codes follow --fail-on: errors fail by default, warnings only on request", async () => {
  // img-alt is an error, touch-target-size is a warning.
  const errorFixture = await run("audit", "fixtures/missing-alt-text.html", "--format", "json");
  assert.equal(errorFixture.code, 1);

  const warningFixture = "fixtures/tiny-targets.html";
  assert.equal((await run("audit", warningFixture, "--format", "json")).code, 0);
  assert.equal((await run("audit", warningFixture, "--format", "json", "--fail-on", "warning")).code, 1);
  assert.equal((await run("audit", "fixtures/missing-alt-text.html", "--format", "json", "--fail-on", "none")).code, 0);
});

test("the playground audits clean once the intentional broken example is excluded", async () => {
  const clean = await run("audit", "playground/index.html", "--exclude", "#broken-example", "--format", "json", "--fail-on", "warning");
  assert.equal(clean.code, 0, clean.out);
  assert.deepEqual(JSON.parse(clean.out).summary, { targets: 1, error: 0, warning: 0 });

  const dirty = await run("audit", "playground/index.html", "--format", "json", "--fail-on", "warning");
  assert.equal(dirty.code, 1);
  assert.ok(JSON.parse(dirty.out).summary.error + JSON.parse(dirty.out).summary.warning > 0);
});

test("--root limits the audit and a root that matches nothing is a runtime error", async () => {
  const scoped = await run("audit", "playground/index.html", "--root", "#broken-example", "--format", "json");
  assert.ok(JSON.parse(scoped.out).summary.error > 0);

  const missing = await run("audit", "fixtures/clean-form.html", "--root", "#nope");
  assert.equal(missing.code, 2);
  assert.match(missing.err, /--root "#nope" matched nothing/);
});

test("--output writes the report to a file and keeps stdout empty", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-cli-"));
  try {
    const file = join(dir, "report.md");
    const { code, out } = await run("audit", "fixtures/tiny-targets.html", "--output", file);
    assert.equal(code, 0);
    assert.equal(out, "");
    assert.match(await readFile(file, "utf8"), /^# Mudara audit/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("--width changes the viewport the page is audited at", async () => {
  const { out } = await run("audit", "fixtures/clean-form.html", "--width", "390", "--height", "700", "--format", "json");
  assert.deepEqual(JSON.parse(out).targets[0].viewport, { width: 390, height: 700 });
});

test("--markdown-output writes Markdown beside a JSON report from one run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-cli-"));
  try {
    const json = join(dir, "report.json");
    const markdown = join(dir, "report.md");
    const { code } = await run("audit", "fixtures/missing-alt-text.html", "--format", "json", "--output", json, "--markdown-output", markdown);
    assert.equal(code, 1);
    assert.equal(JSON.parse(await readFile(json, "utf8")).summary.error, 1);
    assert.match(await readFile(markdown, "utf8"), /^# Mudara audit[\s\S]*img-alt/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
