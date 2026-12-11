// Runs in real Chrome: `npm run test:browser`.
import assert from "node:assert/strict";
import test from "node:test";

import { analyze, collect, loadTemplates } from "../scripts/benchmark.mjs";

const templates = await loadTemplates();
const observed = await collect(templates);
const stats = analyze(observed);

test("every clean template audits clean at every width", () => {
  assert.deepEqual(stats.cleanFalsePositives, []);
  assert.ok(stats.totals.cleanCases >= templates.length * 3);
});

test("no rule fires on a page seeded for a different rule", () => {
  assert.deepEqual(stats.crossTalk, []);
});

test("precision is perfect for every rule that fired", () => {
  for (const row of stats.perRule) {
    if (row.precision !== null) assert.equal(row.precision, 1, `${row.rule} has false positives`);
  }
});

test("recall holds for defects set inline or in markup", () => {
  const known = new Set(["font-family-stylesheet", "font-size-stylesheet", "focus-outline-stylesheet"]);
  for (const row of stats.perMutation.filter((m) => !known.has(m.id))) {
    assert.ok(row.seeded >= 2, `${row.id} seeded only ${row.seeded} cases`);
    assert.equal(row.recall, 1, `${row.id} missed a seeded defect`);
  }
});

test("every rule has at least one seeded case", () => {
  for (const row of stats.perRule) assert.ok(row.seeded > 0, `${row.rule} was never seeded`);
});

test("a run is reproducible", async () => {
  const again = analyze(await collect(templates));
  assert.deepEqual(again.perRule, stats.perRule);
  assert.deepEqual(again.misses, stats.misses);
});
