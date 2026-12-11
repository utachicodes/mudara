import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";

import { main } from "../cli/main.mjs";

const repo = process.cwd();
let dir;

async function run(...argv) {
  const captured = { out: "", err: "" };
  const code = await main(argv, { out: (t) => (captured.out += t), err: (t) => (captured.err += t) });
  return { code, ...captured };
}
const issueCodes = (out) =>
  JSON.parse(out)
    .targets.flatMap((target) => target.issues.map((issue) => issue.code))
    .sort();

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "mudara-config-"));
  await copyFile("examples/team-config/index.html", join(dir, "index.html"));
});
after(async () => {
  process.chdir(repo);
  await rm(dir, { recursive: true, force: true });
});

test("the example team config changes the audit of the example page, predictably", async () => {
  const page = "examples/team-config/index.html";
  const plain = await run("audit", page, "--no-config", "--format", "json", "--fail-on", "none");
  assert.deepEqual(issueCodes(plain.out), ["font-family-off-scale", "no-em-dash"]);

  const team = await run("audit", page, "--config", "examples/team-config/mudara.config.mjs", "--format", "json", "--fail-on", "none");
  assert.deepEqual(issueCodes(team.out), [
    "banned-copy",
    "banned-copy",
    "font-size-off-scale",
    "no-all-caps-buttons",
    "touch-target-size",
  ]);
  const all = JSON.parse(team.out).targets[0].issues;
  const caps = all.find((issue) => issue.code === "no-all-caps-buttons");
  assert.equal(caps.observed, "SUBMIT");
  assert.equal(caps.fix, 'Write the label in sentence case, like "Submit".');
  assert.equal(all.find((issue) => issue.code === "touch-target-size").expected, "height >= 48px");
});

test("a config in the working directory is found on its own, and --no-config and --config override it", async () => {
  await writeFile(join(dir, "mudara.config.mjs"), `export default { bannedCopy: ["lorem ipsum"], rules: { "no-em-dash": "off" } };\n`);
  await writeFile(join(dir, "other.config.json"), JSON.stringify({ rules: { "font-family-off-scale": "off" } }));
  process.chdir(dir);
  try {
    const found = await run("audit", "index.html", "--format", "json", "--fail-on", "none");
    assert.deepEqual(issueCodes(found.out), ["banned-copy", "font-family-off-scale"], "discovered: banned copy on, em dash off");

    const ignored = await run("audit", "index.html", "--no-config", "--format", "json", "--fail-on", "none");
    assert.deepEqual(issueCodes(ignored.out), ["font-family-off-scale", "no-em-dash"], "--no-config is the default audit");

    const named = await run("audit", "index.html", "--config", "other.config.json", "--format", "json", "--fail-on", "none");
    assert.deepEqual(issueCodes(named.out), ["no-em-dash"], "--config wins over discovery and reads JSON");

    const both = await run("audit", "index.html", "--config", "other.config.json", "--no-config");
    assert.equal(both.code, 2);
    assert.match(both.err, /--config and --no-config cannot be used together/);
  } finally {
    process.chdir(repo);
  }
});

test("a broken config stops the run with exit 2 and every problem listed, and a missing one is named", async () => {
  await writeFile(join(dir, "bad.config.mjs"), `export default { typeScale: [14, "x"], fontFamily: ["Inter"], rules: { "no-em-dash": "loud" } };\n`);
  const bad = await run("audit", join(dir, "index.html"), "--config", join(dir, "bad.config.mjs"));
  assert.equal(bad.code, 2);
  assert.match(bad.err, /invalid config\./);
  assert.match(bad.err, /3 problems/);
  assert.match(bad.err, /Did you mean "fontFamilies"\?/);
  assert.match(bad.err, /typeScale\[1\] must be a number/);

  const missing = await run("audit", join(dir, "index.html"), "--config", join(dir, "nope.mjs"));
  assert.equal(missing.code, 2);
  assert.match(missing.err, /nope\.mjs: file not found/);

  await writeFile(join(dir, "throws.config.mjs"), `throw new Error("boom");\n`);
  const throws = await run("audit", join(dir, "index.html"), "--config", join(dir, "throws.config.mjs"));
  assert.equal(throws.code, 2);
  assert.match(throws.err, /could not load the file: boom/);
});

test("a custom rule that throws shows up as a rule-error issue and the rest of the audit still runs", async () => {
  await writeFile(join(dir, "throwing.config.mjs"), `export default { customRules: [{ code: "always-breaks", check() { throw new Error("bad rule"); } }] };\n`);
  const result = await run("audit", join(dir, "index.html"), "--config", join(dir, "throwing.config.mjs"), "--format", "json", "--fail-on", "none");
  assert.deepEqual(issueCodes(result.out), ["font-family-off-scale", "no-em-dash", "rule-error"]);
  assert.match(JSON.parse(result.out).targets[0].issues.find((i) => i.code === "rule-error").message, /always-breaks" threw: bad rule/);
});

test("fix snaps to the team's type scale, in plain px, and still reports a tie as a hint without one", async () => {
  await writeFile(join(dir, "size.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body><main><h1>Title</h1><p style="font-size: 17px">Hello</p></main></body></html>\n`);
  await writeFile(join(dir, "team.config.json"), JSON.stringify({ typeScale: [14, 16, 20] }));

  const team = await run("fix", join(dir, "size.html"), "--config", join(dir, "team.config.json"), "--format", "json");
  const teamText = JSON.stringify(JSON.parse(team.out));
  assert.match(teamText, /font-size 17px to 16px/);
  assert.ok(!teamText.includes("--md-text"), "a team scale gets plain px, not Mudara's tokens");

  const plain = await run("fix", join(dir, "size.html"), "--no-config", "--format", "json");
  assert.match(JSON.stringify(JSON.parse(plain.out)), /exactly between 16px and 18px/);
  assert.equal(await readFile(join(dir, "size.html"), "utf8").then((t) => t.includes("17px")), true, "a dry run writes nothing");
});
