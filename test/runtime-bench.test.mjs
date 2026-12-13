// The runtime benchmark compares frameworks only if they do the same work. This builds every app
// and checks that all four produce identical DOM after every scripted step, then smoke-runs the
// measurement script and checks the published report still matches its raw data.
//
// Needs the benchmark's own dependencies: npm run bench:runtime:setup. Locally the suite skips
// without them; CI sets MUDARA_REQUIRE_BENCH=1 so a missing install is a failure, not a skip.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const bench = resolve(here, "../benchmark/runtime");
const installed = existsSync(join(bench, "node_modules", "solid-js"));
if (!installed && process.env.MUDARA_REQUIRE_BENCH) {
  throw new Error("benchmark dependencies are missing: run npm run bench:runtime:setup");
}
const skip = installed ? false : "benchmark dependencies not installed (npm run bench:runtime:setup)";

test("all four frameworks render identical DOM at every step", { skip, timeout: 600000 }, async () => {
  const { FIXTURES, FRAMEWORKS, buildApp } = await import(join(bench, "build.mjs"));
  const { launch, serve, snapshotInPage } = await import(join(bench, "harness.mjs"));
  const { EQUIVALENCE } = await import(join(bench, "shared/workloads.js"));

  const outRoot = await mkdtemp(join(tmpdir(), "mudara-bench-"));
  const browser = await launch();
  try {
    for (const fixture of FIXTURES) {
      const trails = {};
      for (const framework of FRAMEWORKS) {
        const dir = await buildApp(framework, fixture, { outRoot });
        const { server, url } = await serve(dir);
        const page = await browser.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(String(error)));
        try {
          await page.goto(url);
          await page.waitForFunction(() => window.__mounted !== undefined, null, { timeout: 15000 });
          const trail = [JSON.stringify(await page.evaluate(snapshotInPage))];
          for (const [method, ...args] of EQUIVALENCE[fixture]) {
            await page.evaluate(([m, a]) => window.bench[m](...a), [method, args]);
            trail.push(JSON.stringify(await page.evaluate(snapshotInPage)));
          }
          assert.deepEqual(errors, [], `${framework}/${fixture} threw`);
          trails[framework] = trail;
        } finally {
          await page.close();
          server.close();
        }
      }
      const reference = trails.mudara;
      assert.ok(reference.length > 0);
      for (const framework of FRAMEWORKS) {
        for (let step = 0; step < reference.length; step++) {
          assert.equal(trails[framework][step], reference[step], `${framework} differs from mudara in ${fixture} at step ${step}`);
        }
      }
    }
  } finally {
    await browser.close();
    await rm(outRoot, { recursive: true, force: true });
  }
});

test("a smoke run of the measurement script produces well-formed results", { skip, timeout: 600000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-bench-run-"));
  const out = join(dir, "quick.json");
  try {
    execFileSync("node", [join(bench, "run.mjs"), "--quick", "--only", "mudara", "--out", out], { stdio: "pipe" });
    const results = JSON.parse(await readFile(out, "utf8"));
    assert.deepEqual(Object.keys(results.bundles.mudara).sort(), ["dashboard", "hello", "rows", "todo"]);
    for (const [fixture, operations] of Object.entries(results.latency.mudara)) {
      for (const [name, entry] of Object.entries(operations)) {
        assert.ok(entry.samples.length > 0, `${fixture}: ${name} has samples`);
        assert.ok(entry.samples.every((s) => Number.isFinite(s) && s >= 0), `${fixture}: ${name} samples are numbers`);
      }
    }
    assert.ok(results.startup.mudara.hello.normal[0] > 0);
    assert.ok(results.memory.mudara.rounds[0].loaded.heap > results.memory.mudara.rounds[0].base.heap);
    assert.ok(results.meta.chrome && results.meta.versions.react);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the published report matches the newest committed results", async () => {
  const files = (await readdir(join(bench, "results"))).filter((f) => f.endsWith(".json") && !f.includes("quick")).sort();
  assert.ok(files.length > 0, "a results file is committed");
  const newest = files.at(-1);
  const { render } = await import(join(bench, "report.mjs"));
  const results = JSON.parse(await readFile(join(bench, "results", newest), "utf8"));
  const baseline = files.length > 1
    ? { name: files[0], results: JSON.parse(await readFile(join(bench, "results", files[0]), "utf8")) }
    : null;
  const expected = render(results, newest, baseline);
  const published = await readFile(resolve(here, "../docs/benchmarks/runtime.md"), "utf8");
  assert.equal(published, expected, "docs/benchmarks/runtime.md is stale: run npm run bench:runtime:report");
  assert.ok(!/—/.test(published), "no em dashes in the report");
});
