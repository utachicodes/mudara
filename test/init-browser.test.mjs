import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { afterEach, beforeEach } from "node:test";

import { main } from "../cli/main.mjs";

let dir;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "mudara-init-browser-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function run(...argv) {
  const captured = { out: "", err: "" };
  const code = await main(argv, { out: (t) => (captured.out += t), err: (t) => (captured.err += t), ask: null });
  return { code, ...captured };
}
const auditExample = (...extra) => run("audit", join(dir, "mudara-example/index.html"), "--serve", dir, "--fail-on", "warning", ...extra);

test("a fresh project can run the example and audit it clean, with the copy init vendors", async () => {
  assert.equal((await run("init", "--yes", "--dir", dir)).code, 0);
  const result = await auditExample("--format", "json");
  assert.equal(result.code, 0, result.out + result.err);
  assert.deepEqual(JSON.parse(result.out).summary, { targets: 1, error: 0, warning: 0 });
  // A clean audit of an empty page would prove nothing, so check the screen really rendered.
  for (const selector of ["h1", "#task-name", "#task-priority", "button"]) {
    const found = await auditExample("--root", selector);
    assert.equal(found.code, 0, `${selector} should be on the page: ${found.err}`);
  }
});

test("the same example works against an installed copy of Mudara", async () => {
  await mkdir(join(dir, "node_modules/mudara"), { recursive: true });
  await cp("dist", join(dir, "node_modules/mudara/dist"), { recursive: true });
  assert.equal((await run("init", "--yes", "--dir", dir)).code, 0);
  assert.match(await readFile(join(dir, "mudara-example/example.js"), "utf8"), /node_modules\/mudara\/dist\/index\.js/);
  const result = await auditExample("--root", "#task-priority");
  assert.equal(result.code, 0, result.err);
  assert.equal((await auditExample()).code, 0);
});

test("the audit really is looking at the example: a broken change to it fails", async () => {
  await run("init", "--yes", "--dir", dir);
  const page = join(dir, "mudara-example/index.html");
  await writeFile(page, (await readFile(page, "utf8")).replace("</main>", `</main><button type="button" style="height: 12px; outline: none">x</button>`));
  const result = await auditExample("--format", "json");
  assert.equal(result.code, 1);
  const codes = JSON.parse(result.out).targets[0].issues.map((issue) => issue.code);
  assert.ok(codes.includes("touch-target-size") && codes.includes("focus-outline-removed"), codes.join(", "));
});

test("running init again over a finished setup changes nothing and the example still passes", async () => {
  await run("init", "--yes", "--dir", dir);
  const again = await run("init", "--yes", "--dir", dir);
  assert.ok(!/created|updated/.test(again.out.split("Next:")[0].replace("Mudara init", "")), again.out);
  assert.equal((await auditExample()).code, 0);
});
