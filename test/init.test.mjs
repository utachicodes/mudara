import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { afterEach, beforeEach } from "node:test";

import { BLOCK_END, BLOCK_START, withBlock, withScript } from "../cli/init.mjs";
import { main } from "../cli/main.mjs";

let dir;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mudara-init-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Run the CLI. `answers` are what a person would type, in order; null means there is no terminal. */
async function run(argv, answers = null) {
  const captured = { out: "", err: "", asked: [] };
  const queue = answers && [...answers];
  const io = {
    out: (t) => (captured.out += t),
    err: (t) => (captured.err += t),
    ask: queue
      ? async (question) => {
          captured.asked.push(question);
          return queue.length > 0 ? queue.shift() : "";
        }
      : null,
  };
  const code = await main(argv, io);
  return { code, ...captured };
}
const files = async (path = dir) => (await readdir(path, { recursive: true })).sort();
const read = (name) => readFile(join(dir, name), "utf8");

test("--dry-run shows the plan and writes nothing", async () => {
  const { code, out } = await run(["init", "--dry-run", "--dir", dir]);
  assert.equal(code, 0);
  assert.match(out, /nothing written/);
  assert.match(out, /would create\s+mudara\.config\.mjs/);
  assert.match(out, /would create\s+mudara-example\/index\.html/);
  assert.deepEqual(await files(), []);
});

test("--yes sets up an empty folder and explains the next command", async () => {
  const { code, out } = await run(["init", "--yes", "--dir", dir]);
  assert.equal(code, 0);
  const made = await files();
  for (const expected of ["mudara.config.mjs", "AGENTS.md", "mudara-example/index.html", "mudara-example/example.js", "mudara-example/vendor/mudara/index.js", "mudara-example/vendor/mudara/styles.css"]) {
    assert.ok(made.includes(expected), `${expected} was created`);
  }
  assert.match(out, /skipped\s+package\.json\s+\(there is no package\.json here/);
  assert.match(out, /Next:/);
  assert.match(out, /npx mudara audit mudara-example\/index\.html/, "with no package.json the next command is the direct one");
  assert.match(out, /not on npm yet/);
  assert.match(await read("mudara-example/index.html"), /href="\.\/vendor\/mudara\/styles\.css"/);
});

test("with a package.json the next command is the script, and existing scripts and indentation survive", async () => {
  await writeFile(join(dir, "package.json"), `{\n\t"name": "demo",\n\t"scripts": { "test": "echo hi" }\n}\n`);
  const { out } = await run(["init", "--yes", "--dir", dir]);
  const manifest = JSON.parse(await read("package.json"));
  assert.equal(manifest.scripts.test, "echo hi");
  assert.equal(manifest.scripts["audit:ui"], "mudara audit mudara-example/index.html --fail-on warning");
  assert.match(await read("package.json"), /\n\t"name"/, "tabs are kept");
  assert.match(out, /npm run audit:ui/);
});

test("a script with the same name, or a package.json that is not JSON, is left alone and says so", async () => {
  await writeFile(join(dir, "package.json"), `{ "scripts": { "audit:ui": "my own thing" } }\n`);
  const first = await run(["init", "--yes", "--dir", dir]);
  assert.match(first.out, /skipped\s+package\.json\s+\(a "audit:ui" script already exists\)/);
  assert.equal(JSON.parse(await read("package.json")).scripts["audit:ui"], "my own thing");

  await writeFile(join(dir, "package.json"), "{ not json");
  const second = await run(["init", "--yes", "--dir", dir]);
  assert.match(second.out, /not valid JSON/);
  assert.equal(await read("package.json"), "{ not json");
  assert.deepEqual([withScript("[]", "x").skip, withScript('{"scripts":{"audit:ui":"x"}}', "x").same], ["package.json is not an object", true]);
});

test("existing files are never replaced without confirmation", async () => {
  await writeFile(join(dir, "mudara.config.mjs"), "export default { minContrast: 7 };\n");

  const yes = await run(["init", "--yes", "--dir", dir]);
  assert.match(yes.out, /skipped\s+mudara\.config\.mjs\s+\(already exists \(use --force to replace it\)\)/);
  assert.equal(await read("mudara.config.mjs"), "export default { minContrast: 7 };\n", "--yes keeps the file");

  const no = await run(["init", "--dir", dir], ["", "n"]);
  assert.match(no.asked.join("\n"), /mudara\.config\.mjs already exists and differs\. Replace it\? \[y\/N\]/);
  assert.equal(await read("mudara.config.mjs"), "export default { minContrast: 7 };\n", "answering no keeps the file");

  const yesAnswer = await run(["init", "--dir", dir], ["", "y"]);
  assert.match(await read("mudara.config.mjs"), /Team config for the Mudara audit/);
  assert.match(yesAnswer.out, /updated\s+mudara\.config\.mjs/);
});

test("--force replaces existing files that differ", async () => {
  await writeFile(join(dir, "mudara.config.mjs"), "export default {};\n");
  await run(["init", "--yes", "--force", "--dir", dir]);
  assert.match(await read("mudara.config.mjs"), /Team config for the Mudara audit/);
});

test("answering no to the first question cancels and writes nothing", async () => {
  const { code, out, asked } = await run(["init", "--dir", dir], ["n"]);
  assert.equal(code, 0);
  assert.match(asked[0], /Continue\? \[Y\/n\]/);
  assert.match(out, /Cancelled\. Nothing was written\./);
  assert.deepEqual(await files(), []);
});

test("without --yes and with nowhere to ask, init stops instead of guessing", async () => {
  const { code, err } = await run(["init", "--dir", dir], null);
  assert.equal(code, 2);
  assert.match(err, /no terminal to ask in\. Pass --yes/);
  assert.deepEqual(await files(), []);
});

test("AGENTS.md keeps the person's text, gets one marked block, and a second run changes nothing", async () => {
  await writeFile(join(dir, "AGENTS.md"), "# My rules\n\nBe brief.\n");
  await run(["init", "--yes", "--dir", dir]);
  const first = await read("AGENTS.md");
  assert.ok(first.startsWith("# My rules\n\nBe brief.\n"));
  assert.equal(first.split(BLOCK_START).length, 2);
  assert.match(first, /mudara audit <page\.html or URL> --fail-on warning/);

  const again = await run(["init", "--yes", "--dir", dir]);
  assert.equal(await read("AGENTS.md"), first);
  assert.match(again.out, /unchanged\s+AGENTS\.md/);
  assert.match(again.out, /unchanged\s+mudara\.config\.mjs/);
});

test("a stale block is refreshed in place and nothing outside the markers moves", () => {
  const before = `top\n\n${BLOCK_START}\nold text\n${BLOCK_END}\n\nbottom\n`;
  const after = withBlock(before, "new text");
  assert.equal(after, `top\n\n${BLOCK_START}\nnew text\n${BLOCK_END}\n\nbottom\n`);
  assert.equal(withBlock(after, "new text"), after);
  assert.match(withBlock("", "x"), /^# Agent instructions\n\n<!-- mudara:start -->\nx\n<!-- mudara:end -->\n$/);
});

test("--skill-dir copies the agent skill and nothing else is placed in an agent folder", async () => {
  await run(["init", "--yes", "--dir", dir, "--skill-dir", "agent-skills"]);
  assert.match(await read("agent-skills/mudara/SKILL.md"), /^---\nname: mudara/m);
  const without = await mkdtemp(join(tmpdir(), "mudara-init-"));
  try {
    await run(["init", "--yes", "--dir", without]);
    assert.ok(!(await files(without)).some((f) => f.includes("SKILL.md")), "the skill is opt-in");
  } finally {
    await rm(without, { recursive: true, force: true });
  }
});

test("when Mudara is installed in the project the example uses it instead of a vendored copy", async () => {
  await mkdir(join(dir, "node_modules/mudara/dist"), { recursive: true });
  await writeFile(join(dir, "node_modules/mudara/dist/index.js"), "export {};\n");
  const { out } = await run(["init", "--yes", "--dir", dir]);
  assert.ok(!(await files()).some((f) => f.includes("vendor")));
  assert.match(await read("mudara-example/index.html"), /href="\.\.\/node_modules\/mudara\/dist\/styles\.css"/);
  assert.match(await read("mudara-example/example.js"), /from "\.\.\/node_modules\/mudara\/dist\/index\.js"/);
  assert.ok(!/Install Mudara/.test(out), "no install step when it is already installed");
});

test("init rejects stray arguments and a folder that does not exist", async () => {
  const stray = await run(["init", "somefile.html", "--yes"]);
  assert.equal(stray.code, 2);
  assert.match(stray.err, /init takes no files/);
  const missing = await run(["init", "--yes", "--dir", join(dir, "nope")]);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /is not a folder/);
});

test("the starter config is valid and changes nothing", async () => {
  await run(["init", "--yes", "--dir", dir]);
  const { validateConfig } = await import("../config/index.mjs");
  const loaded = (await import(`${join(dir, "mudara.config.mjs")}?t=${Date.now()}`)).default;
  assert.deepEqual(validateConfig(loaded), {});
});
