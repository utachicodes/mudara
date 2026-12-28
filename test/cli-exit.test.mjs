// A run that fails after the local server has started must still exit. These run the real
// binary, because calling main() in process cannot show that something keeps Node alive.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const bin = fileURLToPath(new URL("../bin/mudara.mjs", import.meta.url));
const spec = fileURLToPath(new URL("../examples/specs/task-form.json", import.meta.url));

function run(args, cwd) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      fail(new Error(`mudara ${args.join(" ")} did not exit. stderr: ${stderr}`));
    }, 20000);
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, stderr });
    });
  });
}

test("a run that cannot finish exits 2 instead of hanging", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-exit-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, "page.html"), '<!doctype html><html lang="en"><body><p>x</p></body></html>');
  const noChrome = ["--browser", join(dir, "no-chrome")];

  const cases = [
    { args: ["audit", "page.html", ...noChrome], error: /could not start Chrome/ },
    { args: ["audit", "page.html", "missing.html"], error: /file not found: missing\.html/ },
    { args: ["audit", "page.html", "ftp://example.test/page"], error: /unsupported target/ },
    { args: ["fix", "page.html", ...noChrome], error: /could not start Chrome/ },
    { args: ["spec", "audit", spec, ...noChrome], error: /could not start Chrome/ },
  ];
  for (const { args, error } of cases) {
    await t.test(args.slice(0, 3).join(" "), async () => {
      const result = await run(args, dir);
      assert.match(result.stderr, error);
      assert.equal(result.code, 2);
    });
  }
});
