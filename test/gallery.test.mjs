import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import test from "node:test";

import { AUDIT_RULES } from "../dist/index.js";
import { validateSpec } from "../dist/spec.js";
import { EXAMPLES, byId } from "../gallery/examples.js";
import { pageFor } from "../scripts/build-gallery.mjs";

const root = new URL("../", import.meta.url);
const exists = (path) => access(new URL(path, root)).then(() => true, () => false);

test("the registry has the five kinds of example the issue asks for, and ids are unique", () => {
  const ids = EXAMPLES.map((example) => example.id);
  assert.equal(new Set(ids).size, ids.length);
  const kinds = new Set(EXAMPLES.map((example) => example.kind));
  for (const kind of ["Form", "Settings", "Table", "Dashboard", "Internal tool"]) assert.ok(kinds.has(kind), kind);
  assert.equal(byId("task-form").title, "Task form");
  assert.equal(byId("nope"), undefined);
});

test("every example links a source file that exists, explains its patterns, and says what it shows", async () => {
  for (const example of EXAMPLES) {
    assert.ok(await exists(example.source), `${example.id}: ${example.source} exists`);
    assert.ok(example.summary.length > 20, `${example.id} has a summary`);
    assert.ok(example.patterns.length >= 3, `${example.id} explains at least three patterns`);
    assert.ok(!example.summary.includes("—") && example.patterns.every((p) => !p.includes("—")), `${example.id}: no em dashes`);
  }
});

test("spec examples are valid specs", async () => {
  for (const example of EXAMPLES.filter((e) => e.source.endsWith(".json"))) {
    const result = validateSpec(JSON.parse(await readFile(new URL(example.source, root), "utf8")));
    assert.deepEqual(result.errors, [], example.id);
  }
});

test("broken variants exist only to teach a rule, and name real rules", () => {
  const broken = EXAMPLES.filter((example) => example.broken);
  assert.ok(broken.length >= 1 && broken.length <= 3, "a few, not a pile");
  for (const example of broken) {
    assert.ok(example.id.startsWith("broken-"), `${example.id} says it is broken in its id`);
    assert.ok(example.title.startsWith("Broken"), `${example.id} says it is broken in its title`);
    assert.equal(example.broken.rules.length, 1, `${example.id} teaches exactly one rule`);
    for (const rule of example.broken.rules) assert.ok(AUDIT_RULES.includes(rule), `${rule} is a real rule`);
    assert.ok(example.patterns.some((line) => /^Fix:/.test(line)), `${example.id} says how to fix it`);
  }
});

test("each example has a committed page, and the pages are what the generator writes", async () => {
  for (const example of EXAMPLES) {
    const onDisk = await readFile(new URL(`gallery/${example.id}/index.html`, root), "utf8");
    assert.equal(onDisk, pageFor(example), `run \`node scripts/build-gallery.mjs\` and commit ${example.id}`);
  }
  const folders = (await readdir(new URL("gallery/", root), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.deepEqual(folders.filter((name) => name !== "examples").sort(), EXAMPLES.map((e) => e.id).sort(), "no page without an example");
});

test("the site build ships the gallery and the specs it renders", async () => {
  const script = await readFile(new URL("scripts/build-site.mjs", root), "utf8");
  assert.match(script, /gallery/);
  assert.match(script, /examples\/specs/);
});
