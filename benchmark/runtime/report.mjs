// Turn a raw results file into docs/benchmarks/runtime.md.
//
//   node report.mjs                                    newest results file
//   node report.mjs results/2026-12-11.json            writes ../../docs/benchmarks/runtime.md
//   node report.mjs results/2026-12-11.json --stdout
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const NAMES = { mudara: "Mudara", solid: "Solid", ripple: "Ripple", react: "React" };
const ORDER = ["mudara", "solid", "ripple", "react"];

const sorted = (xs) => xs.slice().sort((a, b) => a - b);
const median = (xs) => {
  const s = sorted(xs);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const quantile = (xs, q) => sorted(xs)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
const ms = (n) => (n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : n.toFixed(0));
const kb = (bytes) => (bytes / 1024).toFixed(1);
const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1);

/** The fastest value in a row is bold, so a reader can find it without reading every cell. */
function row(label, cells, { lowerIsBetter = true } = {}) {
  const valid = cells.filter((c) => c !== null).map((c) => c.value);
  const best = lowerIsBetter ? Math.min(...valid) : Math.max(...valid);
  const out = cells.map((c) => (c === null ? "n/a" : c.value === best ? `**${c.text}**` : c.text));
  return `| ${label} | ${out.join(" | ")} |`;
}

export function render(results, fileName) {
  const frameworks = ORDER.filter((f) => results.bundles[f]);
  const header = `| | ${frameworks.map((f) => NAMES[f]).join(" | ")} |\n|---|${frameworks.map(() => "---:").join("|")}|`;
  const { meta, settings } = results;
  const lines = [];
  const push = (...l) => lines.push(...l);

  push(
    "# Runtime benchmarks",
    "",
    "How Mudara compares with Solid, Ripple, and React on the same small apps, measured in the same browser on one machine. Read the [caveats](#caveats) before quoting any number. Reproduce everything with the commands in [How to rerun](#how-to-rerun).",
    "",
    "Short version: Mudara ships the smallest bundles, starts about as fast as Solid and Ripple and about twice as fast as React, and updates values in place within a couple of milliseconds. It is much slower than Solid, Ripple, and (for removals and filters) React when a list changes shape: adding, removing, reordering, or filtering rows. Two `each()` problems that probably explain much of that are filed as issues ([#50](https://github.com/utachicodes/mudara/issues/50), [#51](https://github.com/utachicodes/mudara/issues/51)).",
    "",
    "## What was measured",
    "",
    "Four apps, each written once per framework in that framework's idiomatic style. A test checks that all four produce identical DOM after every step of a scripted interaction, so they do the same work.",
    "",
    "| App | What it is |",
    "|---|---|",
    "| hello | Mounts one heading. Measures the fixed cost of the runtime. |",
    "| rows | A table of up to 1,000 rows, with the classic create, replace, update, select, swap, remove, append, and clear operations. |",
    "| todo | A to-do list with 1,000 items, a filter, and a count: add, toggle, remove, switch filter, clear completed. |",
    "| dashboard | Four stat tiles and a 30-row table that updates on a timer, with a status filter and a sort. |",
    "",
    "## Results",
    "",
    `Run on ${meta.cpu} (${meta.cores} cores, ${meta.memoryGB} GB), ${meta.os}, Chrome ${meta.chrome}, Node ${meta.node}. ${settings.rounds} rounds, each in a fresh browser, with the order of frameworks and apps shuffled every round. Raw numbers: [\`${fileName}\`](../../benchmark/runtime/results/${fileName}). Bold is the best value in a row.`,
    "",
    "Framework versions: " + Object.entries(meta.versions).map(([k, v]) => `${k} ${v}`).join(", ") + ".",
    "",
    "### Bundle size",
    "",
    "Production build with Vite 8, minified, ES2022. Size of the JavaScript the page loads, gzip level 9. Brotli is in the raw file.",
    "",
    "| App | " + frameworks.map((f) => NAMES[f]).join(" | ") + " |",
    "|---|" + frameworks.map(() => "---:").join("|") + "|",
  );
  for (const fixture of ["hello", "rows", "todo", "dashboard"]) {
    push(row(fixture, frameworks.map((f) => {
      const value = results.bundles[f][fixture].gzip;
      return { value, text: `${kb(value)} KB` };
    })));
  }

  push(
    "",
    "### Startup",
    "",
    "Milliseconds from navigation start to the end of the first mount, taken inside the page with `performance.now()`. Median of all runs. The second table slows the CPU 4x with Chrome's throttling, a rough stand-in for a mid-range phone.",
    "",
  );
  for (const [label, key] of [["Normal CPU", "normal"], ["CPU throttled 4x", "cpu4x"]]) {
    push(`**${label}**`, "", header);
    for (const fixture of ["hello", "rows", "todo", "dashboard"]) {
      push(row(fixture, frameworks.map((f) => {
        const samples = results.startup[f]?.[fixture]?.[key];
        if (!samples?.length) return null;
        const value = median(samples);
        return { value, text: ms(value) };
      })));
    }
    push("");
  }

  push(
    "### Update latency",
    "",
    "Milliseconds from calling the operation to the end of a forced style and layout pass. This includes the framework's work and the browser's layout, and excludes painting. Median over every repetition across all rounds; the spread column is the 5th to 95th percentile for Mudara, to show how noisy a cell is.",
    "",
  );
  for (const fixture of ["rows", "todo", "dashboard"]) {
    const ops = Object.keys(results.latency.mudara?.[fixture] ?? {});
    push(`**${fixture}**`, "");
    push(`| Operation | ${frameworks.map((f) => NAMES[f]).join(" | ")} | Mudara p5 to p95 |`, `|---|${frameworks.map(() => "---:").join("|")}|---:|`);
    for (const op of ops) {
      const cells = frameworks.map((f) => {
        const samples = results.latency[f]?.[fixture]?.[op]?.samples;
        if (!samples?.length) return null;
        const value = median(samples);
        return { value, text: ms(value) };
      });
      const own = results.latency.mudara[fixture][op].samples;
      push(`${row(op, cells)} ${ms(quantile(own, 0.05))} to ${ms(quantile(own, 0.95))} |`);
    }
    push("");
  }

  push(
    "### Memory",
    "",
    "JavaScript heap after a forced garbage collection, from Chrome DevTools Protocol. \"After churn\" is after creating and clearing 1,000 rows five times, which shows whether anything is retained. Median across rounds.",
    "",
    header,
  );
  const memoryCell = (f, stage, field, scale) => {
    const rounds = results.memory[f]?.rounds;
    if (!rounds?.length) return null;
    const value = median(rounds.map((r) => r[stage][field]));
    return { value, text: scale ? scale(value) : String(Math.round(value)) };
  };
  push(row("Empty table", frameworks.map((f) => memoryCell(f, "base", "heap", (v) => `${mb(v)} MB`))));
  push(row("1,000 rows", frameworks.map((f) => memoryCell(f, "loaded", "heap", (v) => `${mb(v)} MB`))));
  push(row("After churn", frameworks.map((f) => memoryCell(f, "cleared", "heap", (v) => `${mb(v)} MB`))));
  push(row("DOM nodes, 1,000 rows", frameworks.map((f) => memoryCell(f, "loaded", "nodes"))));
  push(
    "",
    "## What the numbers say",
    "",
    "These statements are read straight from the tables above and are limited to these fixtures.",
    "",
    ...takeaways(results, frameworks),
    "",
    "## Caveats",
    "",
    "- **One machine, one browser.** Everything ran on a single laptop in Chrome. A different CPU, browser engine, or operating system can reorder close results. Differences under roughly 20% between cells are within the run-to-run noise shown by the spread column and should not be read as a ranking.",
    "- **The implementations were written by Mudara's maintainers.** Each app is idiomatic for its framework, but an expert in Solid, Ripple, or React could probably tune their version. The sources are in [`benchmark/runtime/apps`](../../benchmark/runtime/apps) so you can check and improve them. Pull requests that make another framework faster are welcome.",
    "- **Versions matter.** Solid 1.9 is measured, not Solid 2, because the Solid Vite plugin did not yet accept 2.x when this was written. Ripple is a young framework that changes quickly. React runs in production mode without the React Compiler.",
    "- **Synchronous measurement.** React and Ripple are flushed synchronously (`flushSync`) so the timer sees the finished DOM. Real React apps batch and schedule work, so interactive latency in a real app can differ.",
    "- **Layout, not paint.** The timer ends after a forced layout. It does not include painting or compositing, so it understates what a user sees for every framework equally.",
    "- **Small apps.** Four small fixtures say little about a large application. Bundle size differences are mostly the fixed cost of each runtime and will matter less as an app grows.",
    "- **Not covered:** server rendering, hydration, memory under long sessions, other browsers, mobile devices, and a run with many different row shapes.",
    "- **Mudara's list behavior.** The remove, swap, add, and filter results for Mudara are probably affected by two `each()` issues this benchmark found: it rebuilds rows whose index changed, and it leaks a DOM node when a key appears twice transiently. The first ([#51](https://github.com/utachicodes/mudara/issues/51)) is a suspected cause of the slow list results, not a confirmed one; the second is [#50](https://github.com/utachicodes/mudara/issues/50). The Mudara swap fixture wraps its two writes in `batch` to avoid the second issue, which is how you should write it today.",
    "",
    "## How to rerun",
    "",
    "```sh",
    "npm run build",
    "npm run bench:runtime:setup   # installs React, Solid, Ripple and Vite into benchmark/runtime",
    "npm run bench:runtime         # about 15 minutes, writes benchmark/runtime/results/<date>.json",
    "npm run bench:runtime:report  # regenerates this page from the newest results file",
    "```",
    "",
    "Use `node benchmark/runtime/run.mjs --quick` for a one-minute smoke run. Close other applications first and keep the laptop plugged in: the numbers are only comparable within one run.",
    "",
    "The `test/runtime-bench.test.mjs` suite checks that all four implementations produce identical DOM, so a benchmark cannot silently compare different work.",
    "",
  );
  return `${lines.join("\n")}\n`;
}

function takeaways(results, frameworks) {
  const sizes = (fixture) => Object.fromEntries(frameworks.map((f) => [f, results.bundles[f][fixture].gzip]));
  const hello = sizes("hello");
  const rowsBundle = sizes("rows");
  const startup = Object.fromEntries(
    frameworks.map((f) => [f, median(results.startup[f].rows.normal)]),
  );
  const latency = (f, fixture, op) => median(results.latency[f][fixture][op].samples);
  const out = [];
  out.push(
    `- **Size:** Mudara's hello app is ${kb(hello.mudara)} KB gzipped, against ${kb(hello.solid)} KB for Solid, ${kb(hello.ripple)} KB for Ripple, and ${kb(hello.react)} KB for React. The rows app is ${kb(rowsBundle.mudara)}, ${kb(rowsBundle.solid)}, ${kb(rowsBundle.ripple)}, and ${kb(rowsBundle.react)} KB in the same order.`,
  );
  out.push(
    `- **Startup:** for the rows app the median first mount is ${Object.entries(startup).map(([f, v]) => `${NAMES[f]} ${ms(v)} ms`).join(", ")}.`,
  );
  const listOps = [
    ["rows", "swap two rows"],
    ["rows", "remove a row"],
    ["todo", "add an item (1,000 items)"],
    ["todo", "switch filter to active (1,000 items)"],
  ];
  const slow = listOps
    .map(([fixture, op]) => {
      const mine = latency("mudara", fixture, op);
      const best = Math.min(...frameworks.filter((f) => f !== "mudara").map((f) => latency(f, fixture, op)));
      return { op, ratio: mine / best };
    })
    .filter((x) => x.ratio > 1.5);
  if (slow.length) {
    out.push(
      `- **List changes are Mudara's weak spot:** ${slow.map((x) => `${x.op} (${x.ratio.toFixed(0)}x the fastest other framework)`).join(", ")}. The likely cause is the row rebuilding described in the caveats, which is filed as an issue and has not been fixed or re-measured yet.`,
    );
  }
  const fine = [
    ["todo", "toggle an item (1,000 items)"],
    ["dashboard", "tick: 30 rows and 4 stats change"],
    ["todo", "clear completed (1,000 items)"],
  ].map(([fixture, op]) => `${op}: ${frameworks.map((f) => `${NAMES[f]} ${ms(latency(f, fixture, op))}`).join(", ")}`);
  out.push(`- **Updating values in place is fast everywhere** (ms, every framework under 2.5 ms here). ${fine.join("; ")}.`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // With no file given, use the newest full run in results/.
  let file = process.argv[2]?.startsWith("--") ? undefined : process.argv[2];
  if (!file) {
    const { readdir } = await import("node:fs/promises");
    const names = (await readdir(join(here, "results"))).filter((f) => f.endsWith(".json") && !f.includes("quick")).sort();
    if (!names.length) {
      console.error("no results found: run npm run bench:runtime first");
      process.exit(2);
    }
    file = join(here, "results", names.at(-1));
  }
  const results = JSON.parse(await readFile(resolve(file), "utf8"));
  const markdown = render(results, file.split("/").pop());
  if (process.argv.includes("--stdout")) process.stdout.write(markdown);
  else {
    const out = resolve(here, "../../docs/benchmarks/runtime.md");
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, markdown);
    console.log(`wrote ${out}`);
  }
}
