import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

import { SPEC_SCHEMA, SPEC_VERSION, SpecError, renderSpec, validateSpec } from "../dist/spec.js";
import { main } from "../cli/main.mjs";
import { validate } from "./schema.mjs";

const EXAMPLES = new URL("../examples/specs/", import.meta.url);

async function examples() {
  const names = (await readdir(EXAMPLES)).filter((name) => name.endsWith(".json")).sort();
  return Promise.all(names.map(async (name) => [name, JSON.parse(await readFile(new URL(name, EXAMPLES), "utf8"))]));
}

const form = (patch = {}) => ({
  specVersion: 1,
  screen: "form",
  title: "Sign up",
  fields: [{ type: "text", id: "name", label: "Name" }],
  submit: { label: "Create account" },
  ...patch,
});

const run = async (argv) => {
  const captured = { out: "", err: "" };
  const code = await main(argv, { out: (t) => (captured.out += t), err: (t) => (captured.err += t), ask: null });
  return { code, ...captured };
};

test("the schema is versioned", () => {
  assert.equal(SPEC_VERSION, 1);
  assert.equal(SPEC_SCHEMA.$schema, "https://json-schema.org/draft/2020-12/schema");
  assert.match(SPEC_SCHEMA.description, /Version 1/);
});

test("every example spec is valid", async () => {
  const all = await examples();
  assert.deepEqual(all.map(([name]) => name), ["ops-dashboard.json", "orders-table.json", "settings.json", "task-form.json"]);
  for (const [name, spec] of all) {
    const result = validateSpec(spec);
    assert.deepEqual(result.errors, [], name);
    assert.equal(result.ok, true);
  }
});

test("schema/ui-spec.schema.json is the schema the validator reads", async () => {
  const onDisk = JSON.parse(await readFile(new URL("../schema/ui-spec.schema.json", import.meta.url), "utf8"));
  assert.deepEqual(onDisk, JSON.parse(JSON.stringify(SPEC_SCHEMA)), "run `npm run schema` and commit the result");
});

test("the schema file and the validator agree on a corpus of valid and invalid specs", async () => {
  const schema = JSON.parse(await readFile(new URL("../schema/ui-spec.schema.json", import.meta.url), "utf8"));
  const valid = (await examples()).map(([, spec]) => spec);
  const invalid = [
    form({ title: "" }),
    form({ title: "x".repeat(81) }),
    form({ title: "Sign up — now" }),
    form({ screen: "wizard" }),
    form({ fields: [] }),
    form({ fields: [{ type: "text", id: "Name", label: "Name" }] }),
    form({ fields: [{ type: "select", id: "plan", label: "Plan" }] }),
    form({ fields: [{ type: "select", id: "plan", label: "Plan", options: [] }] }),
    form({ fields: [{ type: "textarea", id: "bio", label: "Bio", rows: 40 }] }),
    form({ fields: [{ type: "text", id: "name", label: "Name", lable: "x" }] }),
    form({ submit: {} }),
    form({ submit: { label: "Go", variant: "huge" } }),
    form({ extra: true }),
    { specVersion: 1, screen: "table", title: "T", columns: [{ key: "a", label: "A" }], rows: [{ a: { nested: 1 } }] },
    { specVersion: 1, screen: "dashboard", title: "D", stats: [{ label: "L", value: "x".repeat(30) }] },
    { specVersion: 2, screen: "form", title: "x", fields: [], submit: { label: "x" } },
  ];
  for (const spec of valid) {
    assert.deepEqual(validate(spec, schema), [], "schema accepts an example");
    assert.equal(validateSpec(spec).ok, true);
  }
  for (const spec of [form(), ...valid]) assert.equal(validate(spec, schema).length, 0);
  for (const spec of invalid) {
    assert.notEqual(validate(spec, schema).length, 0, `schema rejects ${JSON.stringify(spec).slice(0, 80)}`);
    assert.equal(validateSpec(spec).ok, false, `validator rejects ${JSON.stringify(spec).slice(0, 80)}`);
  }
});

test("every error says where it is, what is wrong and how to fix it", () => {
  const bad = form({
    title: "A — B",
    fields: [{ type: "txt", id: "a", label: "x" }, { type: "text", id: "A", label: "", lable: "z" }],
    submit: {},
  });
  const { ok, errors } = validateSpec(bad);
  assert.equal(ok, false);
  assert.ok(errors.length >= 5);
  for (const error of errors) {
    assert.ok(error.path.length > 0);
    assert.ok(error.message.length > 8, error.message);
    assert.ok(error.fix.length > 8, error.fix);
  }
  const byPath = Object.fromEntries(errors.map((e) => [e.path, e]));
  assert.match(byPath.title.message, /em dash/);
  assert.match(byPath["fields[0].type"].fix, /Did you mean "text"/);
  assert.match(byPath["fields[1].lable"].fix, /Did you mean "label"/);
  assert.match(byPath["submit.label"].message, /Missing/);
});

test("it reports every problem at once, not just the first", () => {
  const { errors } = validateSpec(form({ title: "", fields: [{ type: "text", id: "BAD", label: "" }], submit: { label: "" } }));
  assert.deepEqual(errors.map((e) => e.path).sort(), ["fields[0].id", "fields[0].label", "submit.label", "title"]);
});

test("duplicate ids, unknown row keys and bad select values are caught with a fix", () => {
  const dup = validateSpec(form({ fields: [{ type: "text", id: "a", label: "A" }, { type: "text", id: "a", label: "B" }] }));
  assert.equal(dup.errors[0].path, "fields[1].id");
  assert.match(dup.errors[0].message, /already used/);

  const row = validateSpec({
    specVersion: 1, screen: "table", title: "T",
    columns: [{ key: "name", label: "Name" }], rows: [{ nmae: "x" }],
  });
  assert.equal(row.errors[0].path, "rows[0].nmae");
  assert.match(row.errors[0].fix, /Did you mean "name"/);

  const select = validateSpec(form({ fields: [{ type: "select", id: "p", label: "P", options: ["a", "b"], value: "c" }] }));
  assert.equal(select.errors[0].path, "fields[0].value");
  assert.match(select.errors[0].fix, /"a", "b"/);
});

test("an empty table needs an empty message, and a dashboard needs content", () => {
  const empty = validateSpec({ specVersion: 1, screen: "table", title: "T", columns: [{ key: "a", label: "A" }], rows: [] });
  assert.equal(empty.errors[0].path, "empty");
  const ok = validateSpec({ specVersion: 1, screen: "table", title: "T", columns: [{ key: "a", label: "A" }], rows: [], empty: { title: "Nothing yet" } });
  assert.equal(ok.ok, true);
  const dash = validateSpec({ specVersion: 1, screen: "dashboard", title: "D" });
  assert.match(dash.errors[0].message, /at least one of/);
});

test("a spec for another version is rejected with the version named", () => {
  const { errors } = validateSpec({ ...form(), specVersion: 2 });
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /version 2/);
  assert.match(errors[0].fix, /specVersion/);
});

test("non-objects are rejected without throwing", () => {
  for (const value of [null, 3, "x", [], undefined]) {
    const { ok, errors } = validateSpec(value);
    assert.equal(ok, false);
    assert.equal(errors[0].path, "$");
  }
});

test("renderSpec refuses an invalid spec and lists every problem", () => {
  assert.throws(
    () => renderSpec(form({ title: "" })),
    (error) => error instanceof SpecError && error.errors[0].path === "title" && /Invalid UI spec/.test(error.message),
  );
});

test("mudara spec validate: exit 0 for good files, 1 for bad, 2 for a missing file", async () => {
  const good = await run(["spec", "validate", "examples/specs/task-form.json", "examples/specs/settings.json"]);
  assert.equal(good.code, 0);
  assert.match(good.out, /ok {4}examples\/specs\/task-form\.json/);

  const bad = await run(["spec", "validate", "test/fixtures-spec/bad.json"]);
  assert.equal(bad.code, 1);
  assert.match(bad.out, /FAIL/);
  assert.match(bad.out, /fix: /);

  const json = await run(["spec", "validate", "test/fixtures-spec/bad.json", "--format", "json"]);
  const parsed = JSON.parse(json.out);
  assert.equal(parsed.ok, false);
  assert.ok(parsed.files[0].errors.length > 0);

  const notJson = await run(["spec", "validate", "package.json.nope"]);
  assert.equal(notJson.code, 2);

  const syntax = await run(["spec", "validate", "test/fixtures-spec/not-json.txt"]);
  assert.equal(syntax.code, 1);
  assert.match(syntax.out, /Not valid JSON/);
});

test("mudara spec usage errors exit 2", async () => {
  assert.equal((await run(["spec"])).code, 2);
  assert.equal((await run(["spec", "check", "a.json"])).code, 2);
  assert.equal((await run(["spec", "validate"])).code, 2);
});
