// Measure every framework on every fixture and write raw results as JSON.
//
//   node run.mjs                 full run (5 rounds)
//   node run.mjs --quick         one short round, for checking the harness works
//   node run.mjs --rounds 9 --reps 25 --out results/mine.json
//
// Order is shuffled within each round so no framework always runs first or last, and every
// number is kept (not just a summary) so the report can show the spread.
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { FIXTURES, FRAMEWORKS, buildApp, bundleSizes } from "./build.mjs";
import { launch, serve } from "./harness.mjs";
import { rng } from "./shared/data.js";
import { MEASURED, PAGE_HELPERS } from "./shared/workloads.js";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");

function options(argv) {
  const get = (name, fallback) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : fallback;
  };
  const quick = argv.includes("--quick");
  return {
    quick,
    rounds: Number(get("rounds", quick ? 1 : 5)),
    reps: Number(get("reps", quick ? 4 : 15)),
    warmup: Number(get("warmup", quick ? 1 : 3)),
    startupRuns: Number(get("startup-runs", quick ? 1 : 3)),
    out: get("out", join(here, "results", `${new Date().toISOString().slice(0, 10)}${quick ? "-quick" : ""}.json`)),
    only: get("only", "")?.split(",").filter(Boolean) ?? [],
    skipBuild: argv.includes("--skip-build"),
  };
}

function shuffle(list, next) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const median = (xs) => {
  const s = xs.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

async function openApp(browser, url, { throttle = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.addInitScript(PAGE_HELPERS);
  await page.goto(url);
  await page.waitForFunction(() => window.__mounted !== undefined, null, { timeout: 20000 });
  return { page, cdp, context, errors };
}

/** Time one operation `reps` times in the page. Setup is untimed; the timer includes a forced layout. */
function timeOperation(page, spec, reps, warmup) {
  return page.evaluate(
    async ({ spec, reps, warmup }) => {
      const value = (arg, rep) => (arg && typeof arg === "object" && arg.rep ? arg.rep[0] + (rep % arg.rep[1]) : arg);
      const call = ([method, ...args], rep) => {
        if (method === "fill") return window.__fill(args[0]);
        return window.bench[method](...args.map((arg) => value(arg, rep)));
      };
      const samples = [];
      for (let rep = 0; rep < reps + warmup; rep++) {
        for (const step of spec.prepare) call(step, rep);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const start = performance.now();
        call(spec.run, rep);
        void document.body.offsetHeight; // style and layout, so the cost of the DOM change is included
        const end = performance.now();
        if (rep >= warmup) samples.push(end - start);
      }
      return samples;
    },
    { spec, reps, warmup },
  );
}

async function heap(cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const { usedSize } = await cdp.send("Runtime.getHeapUsage");
  const counters = await cdp.send("Memory.getDOMCounters");
  return { heap: usedSize, nodes: counters.nodes, listeners: counters.jsEventListeners };
}

async function measureMemory(browser, url) {
  const { page, cdp, context } = await openApp(browser, url);
  await page.evaluate(() => window.bench.clear());
  const base = await heap(cdp);
  await page.evaluate(() => window.bench.create(1000));
  const loaded = await heap(cdp);
  await page.evaluate(() => { for (let i = 0; i < 5; i++) { window.bench.create(1000); window.bench.clear(); } });
  const cleared = await heap(cdp);
  await context.close();
  return { base, loaded, cleared };
}

async function environment(browser, versions) {
  let commit = "unknown";
  let dirty = false;
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo }).toString().trim();
    dirty = execFileSync("git", ["status", "--porcelain", "--", "src", "benchmark/runtime"], { cwd: repo }).toString().trim() !== "";
  } catch {}
  return {
    date: new Date().toISOString(),
    commit,
    dirty,
    node: process.version,
    chrome: browser.version(),
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: os.cpus()[0]?.model ?? "unknown",
    cores: os.cpus().length,
    memoryGB: Math.round(os.totalmem() / 2 ** 30),
    versions,
  };
}

async function frameworkVersions() {
  const read = async (name) => JSON.parse(await readFile(join(here, "node_modules", name, "package.json"), "utf8")).version;
  const mudara = JSON.parse(await readFile(join(repo, "package.json"), "utf8")).version;
  return {
    mudara: `${mudara} (this repository)`,
    react: await read("react"),
    solid: await read("solid-js"),
    ripple: await read("ripple"),
    vite: await read("vite"),
  };
}

const opts = options(process.argv.slice(2));
const frameworks = FRAMEWORKS.filter((f) => !opts.only.length || opts.only.includes(f));
const results = { meta: null, settings: opts, bundles: {}, startup: {}, latency: {}, memory: {} };
const at = (obj, ...path) => path.reduce((o, k) => (o[k] ??= {}), obj);

// 1. Build, and record bundle sizes.
const dirs = {};
for (const framework of frameworks) {
  for (const fixture of FIXTURES) {
    dirs[`${framework}/${fixture}`] = opts.skipBuild ? join(here, "out", framework, fixture) : await buildApp(framework, fixture);
    at(results.bundles, framework)[fixture] = await bundleSizes(dirs[`${framework}/${fixture}`]);
  }
}

// 2. Measure.
const next = rng(20260101);
for (let round = 1; round <= opts.rounds; round++) {
  const browser = await launch();
  if (round === 1) results.meta = await environment(browser, await frameworkVersions());
  for (const framework of shuffle(frameworks, next)) {
    for (const fixture of shuffle(FIXTURES, next)) {
      const { server, url } = await serve(dirs[`${framework}/${fixture}`]);
      const note = `round ${round}/${opts.rounds} ${framework}/${fixture}`;
      process.stderr.write(`${note}\n`);
      try {
        for (const [label, throttle] of [["normal", 1], ["cpu4x", 4]]) {
          const samples = at(results.startup, framework, fixture);
          samples[label] ??= [];
          for (let i = 0; i < opts.startupRuns; i++) {
            const { page, context } = await openApp(browser, url, { throttle });
            samples[label].push(await page.evaluate(() => window.__mounted));
            await context.close();
          }
        }
        if (MEASURED[fixture]) {
          const { page, context, errors } = await openApp(browser, url);
          for (const spec of MEASURED[fixture]) {
            const samples = await timeOperation(page, spec, opts.reps, opts.warmup);
            const slot = at(results.latency, framework, fixture);
            slot[spec.name] ??= { samples: [], roundMedians: [] };
            slot[spec.name].samples.push(...samples);
            slot[spec.name].roundMedians.push(median(samples));
          }
          if (errors.length) throw new Error(`page errors in ${note}: ${errors[0]}`);
          await context.close();
        }
        if (fixture === "rows") {
          const memory = await measureMemory(browser, url);
          (at(results.memory, framework).rounds ??= []).push(memory);
        }
      } finally {
        server.close();
      }
    }
  }
  await browser.close();
}

await mkdir(dirname(opts.out), { recursive: true });
await writeFile(opts.out, `${JSON.stringify(results, null, 2)}\n`);
console.log(`wrote ${opts.out}`);
