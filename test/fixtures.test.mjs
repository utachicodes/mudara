import assert from "node:assert/strict";
import test from "node:test";

import { loadFixtures, parseFixture, runFixtures } from "../scripts/fixtures.mjs";

test("every runnable fixture reports exactly its expected rules", async () => {
  const summary = await runFixtures(await loadFixtures());
  const failed = summary.results.filter((result) => result.status === "failed");
  assert.deepEqual(
    failed.map(({ name, missing, unexpected }) => ({ name, missing, unexpected })),
    [],
  );
});

test("every audit rule is covered by a fixture", async () => {
  const summary = await runFixtures(await loadFixtures());
  assert.deepEqual(summary.missingRules, []);
  assert.ok(summary.covered.length > 0);
});

test("the corpus includes a clean negative control", async () => {
  const fixtures = await loadFixtures();
  assert.ok(fixtures.some((fixture) => fixture.expect.length === 0 && fixture.pending.length === 0));
});

test("a fixture with the wrong expectation fails with missing and unexpected codes", async () => {
  const fixture = parseFixture(
    "wrong",
    "<!--\ndescription: Expects the wrong rule.\nexpect: img-alt\n-->\n<p>Saved &#8212; done.</p>",
  );
  const [result] = (await runFixtures([fixture])).results;
  assert.equal(result.status, "failed");
  assert.deepEqual(result.missing, ["img-alt"]);
  assert.deepEqual(result.unexpected, ["no-em-dash"]);
});

test("short hex colors are checked for contrast", async () => {
  const fixture = parseFixture(
    "short-hex",
    '<!--\ndescription: Short hex gray on white.\nexpect: text-contrast\n-->\n<div style="background-color: #fff"><p style="color: #aaa">Faint</p></div>',
  );
  const [result] = (await runFixtures([fixture])).results;
  assert.equal(result.status, "passed");
});

test("layout fixtures are skipped, not passed, outside a browser", async () => {
  const fixture = parseFixture(
    "layout",
    "<!--\ndescription: Needs geometry.\nexpect: touch-target-size\nrequires: layout\n-->\n<button>Go</button>",
  );
  const summary = await runFixtures([fixture]);
  assert.equal(summary.results[0].status, "skipped");
  assert.ok(summary.layoutOnly.includes("touch-target-size"));
});

test("malformed fixtures are rejected", async () => {
  assert.throws(() => parseFixture("bare", "<p>No header</p>"), /missing the <!-- ... --> header/);
  assert.throws(() => parseFixture("no-expect", "<!--\ndescription: x\n-->"), /needs expect/);
  await assert.rejects(
    runFixtures([parseFixture("typo", "<!--\ndescription: x\nexpect: img-alts\n-->")]),
    /unknown rule "img-alts"/,
  );
});
