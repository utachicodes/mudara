import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import test from "node:test";

import { validate } from "./schema.mjs";
import { main } from "../cli/main.mjs";
import { runFix } from "../cli/fix.mjs";
import { auditTargets } from "../cli/run.mjs";

// Fixtures are copied into the repo's own tmp folder inside the working directory, so the
// CLI serves them from the same root as the real run and /dist/ paths keep working.
async function workspace(...names) {
  const dir = await mkdtemp(join(process.cwd(), ".fix-test-"));
  const files = [];
  for (const name of names) {
    const target = join(dir, `${name}.html`);
    await copyFile(join("fixtures", `${name}.html`), target);
    files.push(relative(process.cwd(), target));
  }
  return { dir, files, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

async function run(...argv) {
  const out = { text: "", err: "" };
  const code = await main(argv, { out: (t) => (out.text += t), err: (t) => (out.err += t) });
  return { code, ...out };
}

async function codesIn(file) {
  const [result] = await auditTargets([file], { root: "body", exclude: [], width: 1280, height: 800, wait: 0 });
  return [...new Set(result.issues.map((i) => i.code))].sort();
}

const ALL_FIXABLE = [
  ["dropdown-chevron-collision", "select-chevron-space", `style="padding-right: 36px; min-height: 44px"`],
  ["removed-focus-outline", "focus-outline-removed", `<button type="button" style="min-height: 44px">`],
  ["tiny-targets", "touch-target-size", `style="min-height: 44px"`],
  ["off-scale-unambiguous-size", "font-size-off-scale", `var(--md-text-2xl, 24px)`],
];

test("the fixtures marked autofix: fixes are exactly the ones tested here", async () => {
  const marked = [];
  for (const file of await readdir("fixtures")) {
    if (file.endsWith(".html") && /^\s*autofix:\s*fixes\s*$/m.test(await readFile(join("fixtures", file), "utf8"))) {
      marked.push(file.replace(/\.html$/, ""));
    }
  }
  assert.deepEqual(marked.sort(), ALL_FIXABLE.map(([name]) => name).sort());
});

for (const [name, code, expected] of ALL_FIXABLE) {
  test(`${name}: --write applies the fix and a rerun no longer reports ${code}`, async () => {
    const { files, cleanup } = await workspace(name);
    try {
      assert.ok((await codesIn(files[0])).includes(code), "the fixture starts broken");
      const { code: exit, text } = await run("fix", files[0], "--write", "--format", "json");
      const report = JSON.parse(text);
      assert.equal(report.mode, "write");
      assert.equal(report.files[0].status, "fixed");
      assert.equal(report.files[0].verified, true);
      assert.ok((await readFile(files[0], "utf8")).includes(expected));
      assert.ok(!(await codesIn(files[0])).includes(code), "the rule passes on rerun");
      assert.equal(exit, 0);
    } finally {
      await cleanup();
    }
  });
}

test("the JSON fix report matches the published schema, in both modes", async () => {
  const schema = JSON.parse(await readFile(new URL("../schema/fix-report.schema.json", import.meta.url), "utf8"));
  const { files, cleanup } = await workspace("autofix-mixed", "missing-alt-text");
  try {
    const dry = JSON.parse((await run("fix", ...files, "--format", "json")).text);
    assert.deepEqual(validate(dry, schema), []);
    const written = JSON.parse((await run("fix", ...files, "--write", "--format", "json")).text);
    assert.deepEqual(validate(written, schema), []);
    assert.equal(written.schemaVersion, 1);
  } finally {
    await cleanup();
  }
});

test("a dry run proposes the fixes, verifies them, and leaves the file untouched", async () => {
  const { files, cleanup } = await workspace("tiny-targets");
  try {
    const before = await readFile(files[0], "utf8");
    const { code, text } = await run("fix", files[0], "--format", "json");
    const report = JSON.parse(text);
    assert.equal(report.mode, "dry-run");
    assert.equal(report.files[0].status, "would-fix");
    assert.equal(report.files[0].verified, true);
    assert.equal(report.files[0].fixes.length, 2);
    assert.match(report.files[0].fixes[0].before, /height: 24px/);
    assert.match(report.files[0].fixes[0].after, /min-height: 44px/);
    assert.equal(await readFile(files[0], "utf8"), before, "nothing was written");
    assert.equal(code, 0, "after the proposed fixes nothing is left to fail on");
  } finally {
    await cleanup();
  }
});

test("ambiguous and unsafe issues become hints and the file is not touched", async () => {
  for (const name of ["random-font-sizes", "missing-alt-text", "em-dashes"]) {
    const { files, cleanup } = await workspace(name);
    try {
      const before = await readFile(files[0], "utf8");
      const { code, text } = await run("fix", files[0], "--write", "--format", "json");
      const report = JSON.parse(text);
      assert.equal(report.files[0].status, "nothing-to-fix", name);
      assert.ok(report.files[0].hints.length > 0, name);
      assert.ok(report.files[0].hints.every((h) => h.reason && h.suggestion), `${name}: every hint explains itself`);
      assert.equal(await readFile(files[0], "utf8"), before, `${name} was not modified`);
      assert.equal(code, name === "missing-alt-text" ? 1 : 0, "an error left unfixed still fails the run");
    } finally {
      await cleanup();
    }
  }
});

test("a mixed file gets its safe fixes merged into one edit and keeps the hints", async () => {
  const { files, cleanup } = await workspace("autofix-mixed");
  try {
    const { text } = await run("fix", files[0], "--write", "--format", "json");
    const report = JSON.parse(text);
    const [file] = report.files;
    assert.equal(file.status, "fixed");
    assert.equal(file.fixes.length, 1);
    assert.deepEqual(file.fixes[0].codes, ["focus-outline-removed", "font-size-off-scale"]);
    assert.deepEqual(file.hints.map((h) => h.code).sort(), ["img-alt", "no-em-dash"]);
    const after = await readFile(files[0], "utf8");
    assert.match(after, /<button type="button" style="font-size: var\(--md-text-2xl, 24px\); min-height: 44px">Continue<\/button>/);
    assert.match(after, /Quarterly results — better/, "copy is never rewritten");
    assert.deepEqual(await codesIn(files[0]), ["img-alt", "no-em-dash"]);
    const remaining = file.remaining.issues.map((i) => i.code).sort();
    assert.deepEqual(remaining, ["img-alt", "no-em-dash"]);
  } finally {
    await cleanup();
  }
});

test("only the changed start tag differs, byte for byte", async () => {
  const { files, cleanup } = await workspace("removed-focus-outline");
  try {
    const before = await readFile(files[0], "utf8");
    await run("fix", files[0], "--write");
    const after = await readFile(files[0], "utf8");
    assert.equal(after, before.replace(`style="outline: none; min-height: 44px"`, `style="min-height: 44px"`));
  } finally {
    await cleanup();
  }
});

test("a second --write finds nothing left to change", async () => {
  const { files, cleanup } = await workspace("dropdown-chevron-collision");
  try {
    await run("fix", files[0], "--write");
    const again = JSON.parse((await run("fix", files[0], "--write", "--format", "json")).text);
    assert.equal(again.files[0].status, "nothing-to-fix");
    assert.equal(again.summary.fixed, 0);
  } finally {
    await cleanup();
  }
});

test("nothing is written when the rerun shows a fix did not work or caused a new issue", async () => {
  const { files, cleanup } = await workspace("removed-focus-outline");
  try {
    const before = await readFile(files[0], "utf8");
    let calls = 0;
    const real = auditTargets;
    // First call is the honest audit. The second pretends the fix left the issue behind
    // and introduced a new one.
    const audit = async (targets, options) => {
      calls += 1;
      const results = await real(targets, options);
      if (calls === 2) {
        const stale = { code: "focus-outline-removed", severity: "error", message: "still", selector: "button", src: results[0].issues[0]?.src ?? 0 };
        const fresh = { code: "text-contrast", severity: "warning", message: "new", selector: "button", src: 0 };
        results[0].issues = [stale, fresh];
      }
      return results;
    };
    const [result] = await runFix(files, { root: "body", exclude: [], width: 1280, height: 800, wait: 0, write: true, audit });
    assert.equal(calls, 2);
    assert.equal(result.status, "unverified");
    assert.equal(result.verified, false);
    assert.deepEqual(result.unresolved.map((u) => u.code), ["focus-outline-removed"]);
    assert.deepEqual(result.introduced.map((i) => i.code), ["text-contrast"]);
    assert.equal(await readFile(files[0], "utf8"), before, "the file was left alone");
  } finally {
    await cleanup();
  }
});

test("fix refuses URLs, --write is rejected on audit, and a missing file is a runtime error", async () => {
  assert.equal((await run("fix", "https://example.com")).code, 2);
  assert.match((await run("fix", "https://example.com")).err, /fix works on HTML files/);
  assert.equal((await run("audit", "fixtures/clean-form.html", "--write")).code, 2);
  const missing = await run("fix", "does-not-exist.html");
  assert.equal(missing.code, 2);
  assert.match(missing.err, /file not found/);
});

test("no temporary files are left in the project", async () => {
  const leftovers = (await readdir(process.cwd())).filter((name) => name.startsWith(".fix-test-"));
  assert.deepEqual(leftovers, []);
});
