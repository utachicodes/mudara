# Runtime benchmarks

How Mudara compares with Solid, Ripple, and React on the same small apps, measured in the same browser on one machine. Read the [caveats](#caveats) before quoting any number. Reproduce everything with the commands in [How to rerun](#how-to-rerun).

Short version: Mudara ships the smallest bundles, starts about as fast as Solid and Ripple and about twice as fast as React, and updates values in place within a couple of milliseconds. It is much slower than Solid, Ripple, and (for removals and filters) React when a list changes shape: adding, removing, reordering, or filtering rows. Two `each()` problems that probably explain much of that are filed as issues ([#50](https://github.com/utachicodes/mudara/issues/50), [#51](https://github.com/utachicodes/mudara/issues/51)).

## What was measured

Four apps, each written once per framework in that framework's idiomatic style. A test checks that all four produce identical DOM after every step of a scripted interaction, so they do the same work.

| App | What it is |
|---|---|
| hello | Mounts one heading. Measures the fixed cost of the runtime. |
| rows | A table of up to 1,000 rows, with the classic create, replace, update, select, swap, remove, append, and clear operations. |
| todo | A to-do list with 1,000 items, a filter, and a count: add, toggle, remove, switch filter, clear completed. |
| dashboard | Four stat tiles and a 30-row table that updates on a timer, with a status filter and a sort. |

## Results

Run on Apple M3 Pro (11 cores, 18 GB), Darwin 27.0.0 (arm64), Chrome 159.0.8154.58, Node v26.12.1. 5 rounds, each in a fresh browser, with the order of frameworks and apps shuffled every round. Raw numbers: [`2026-12-11.json`](../../benchmark/runtime/results/2026-12-11.json). Bold is the best value in a row.

Framework versions: mudara 0.1.0 (this repository), react 19.3.1, solid 1.9.20, ripple 0.6.1, vite 8.4.2.

### Bundle size

Production build with Vite 8, minified, ES2022. Size of the JavaScript the page loads, gzip level 9. Brotli is in the raw file.

| App | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| hello | **1.4 KB** | 3.6 KB | 5.5 KB | 65.7 KB |
| rows | **3.0 KB** | 5.5 KB | 10.3 KB | 66.6 KB |
| todo | **2.8 KB** | 6.5 KB | 10.3 KB | 66.3 KB |
| dashboard | **3.2 KB** | 6.6 KB | 10.8 KB | 66.8 KB |

### Startup

Milliseconds from navigation start to the end of the first mount, taken inside the page with `performance.now()`. Median of all runs. The second table slows the CPU 4x with Chrome's throttling, a rough stand-in for a mid-range phone.

**Normal CPU**

| | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| hello | 16.8 | **14.5** | 20.0 | 34.1 |
| rows | 19.9 | 20.8 | **17.8** | 39.1 |
| todo | **16.4** | 19.0 | 17.2 | 36.9 |
| dashboard | 21.9 | 20.2 | **19.9** | 35.7 |

**CPU throttled 4x**

| | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| hello | **37.4** | 37.6 | 39.8 | 89.7 |
| rows | 54.2 | **45.3** | 48.6 | 107 |
| todo | 44.5 | 46.7 | **43.9** | 104 |
| dashboard | 62.8 | 58.2 | **49.9** | 104 |

### Update latency

Milliseconds from calling the operation to the end of a forced style and layout pass. This includes the framework's work and the browser's layout, and excludes painting. Median over every repetition across all rounds; the spread column is the 5th to 95th percentile for Mudara, to show how noisy a cell is.

**rows**

| Operation | Mudara | Solid | Ripple | React | Mudara p5 to p95 |
|---|---:|---:|---:|---:|---:|
| create 1,000 rows | 25.1 | 20.4 | **20.2** | 23.5 | 22.0 to 35.7 |
| replace 1,000 rows | 32.3 | 24.9 | **22.9** | 32.5 | 27.1 to 40.7 |
| update every 10th row | 7.84 | 7.87 | **7.24** | 10.6 | 4.20 to 18.1 |
| select a row | 1.01 | 0.55 | **0.07** | 2.49 | 0.75 to 21.0 |
| swap two rows | 30.4 | 2.21 | **2.10** | 26.6 | 25.8 to 39.7 |
| remove a row | 30.2 | 2.06 | **1.86** | 4.40 | 24.9 to 37.8 |
| append 1,000 rows | 54.5 | 27.5 | **26.9** | 32.7 | 48.6 to 78.3 |
| clear 1,000 rows | 4.20 | 1.89 | **1.79** | 3.61 | 1.21 to 12.0 |

**todo**

| Operation | Mudara | Solid | Ripple | React | Mudara p5 to p95 |
|---|---:|---:|---:|---:|---:|
| add an item (1,000 items) | 22.1 | 1.56 | **0.40** | 2.46 | 20.5 to 31.4 |
| toggle an item (1,000 items) | 0.67 | 0.39 | **0.16** | 2.11 | 0.53 to 1.24 |
| remove an item (1,000 items) | 22.9 | 1.63 | **0.42** | 2.39 | 20.8 to 30.8 |
| switch filter to active (1,000 items) | 21.7 | 0.46 | **0.17** | 2.40 | 19.8 to 28.2 |
| clear completed (1,000 items) | 0.26 | 0.67 | **0.12** | 2.08 | 0.21 to 0.44 |

**dashboard**

| Operation | Mudara | Solid | Ripple | React | Mudara p5 to p95 |
|---|---:|---:|---:|---:|---:|
| tick: 30 rows and 4 stats change | 1.27 | 0.96 | **0.70** | 0.79 | 0.93 to 2.20 |
| filter to one status | 2.36 | 1.09 | **0.14** | 0.27 | 1.85 to 3.11 |
| sort by value | 2.07 | 1.10 | 1.01 | **0.99** | 1.69 to 3.02 |

### Memory

JavaScript heap after a forced garbage collection, from Chrome DevTools Protocol. "After churn" is after creating and clearing 1,000 rows five times, which shows whether anything is retained. Median across rounds.

| | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| Empty table | 1.3 MB | **1.3 MB** | 1.4 MB | 1.9 MB |
| 1,000 rows | 3.0 MB | 2.5 MB | **2.4 MB** | 3.4 MB |
| After churn | 1.8 MB | **1.5 MB** | 1.6 MB | 2.3 MB |
| DOM nodes, 1,000 rows | 10017 | 9030 | 9033 | **9017** |

## What the numbers say

These statements are read straight from the tables above and are limited to these fixtures.

- **Size:** Mudara's hello app is 1.4 KB gzipped, against 3.6 KB for Solid, 5.5 KB for Ripple, and 65.7 KB for React. The rows app is 3.0, 5.5, 10.3, and 66.6 KB in the same order.
- **Startup:** for the rows app the median first mount is Mudara 19.9 ms, Solid 20.8 ms, Ripple 17.8 ms, React 39.1 ms.
- **List changes are Mudara's weak spot:** swap two rows (14x the fastest other framework), remove a row (16x the fastest other framework), add an item (1,000 items) (55x the fastest other framework), switch filter to active (1,000 items) (124x the fastest other framework). The likely cause is the row rebuilding described in the caveats, which is filed as an issue and has not been fixed or re-measured yet.
- **Updating values in place is fast everywhere** (ms, every framework under 2.5 ms here). toggle an item (1,000 items): Mudara 0.67, Solid 0.39, Ripple 0.16, React 2.11; tick: 30 rows and 4 stats change: Mudara 1.27, Solid 0.96, Ripple 0.70, React 0.79; clear completed (1,000 items): Mudara 0.26, Solid 0.67, Ripple 0.12, React 2.08.

## Caveats

- **One machine, one browser.** Everything ran on a single laptop in Chrome. A different CPU, browser engine, or operating system can reorder close results. Differences under roughly 20% between cells are within the run-to-run noise shown by the spread column and should not be read as a ranking.
- **The implementations were written by Mudara's maintainers.** Each app is idiomatic for its framework, but an expert in Solid, Ripple, or React could probably tune their version. The sources are in [`benchmark/runtime/apps`](../../benchmark/runtime/apps) so you can check and improve them. Pull requests that make another framework faster are welcome.
- **Versions matter.** Solid 1.9 is measured, not Solid 2, because the Solid Vite plugin did not yet accept 2.x when this was written. Ripple is a young framework that changes quickly. React runs in production mode without the React Compiler.
- **Synchronous measurement.** React and Ripple are flushed synchronously (`flushSync`) so the timer sees the finished DOM. Real React apps batch and schedule work, so interactive latency in a real app can differ.
- **Layout, not paint.** The timer ends after a forced layout. It does not include painting or compositing, so it understates what a user sees for every framework equally.
- **Small apps.** Four small fixtures say little about a large application. Bundle size differences are mostly the fixed cost of each runtime and will matter less as an app grows.
- **Not covered:** server rendering, hydration, memory under long sessions, other browsers, mobile devices, and a run with many different row shapes.
- **Mudara's list behavior.** The remove, swap, add, and filter results for Mudara are probably affected by two `each()` issues this benchmark found: it rebuilds rows whose index changed, and it leaks a DOM node when a key appears twice transiently. The first ([#51](https://github.com/utachicodes/mudara/issues/51)) is a suspected cause of the slow list results, not a confirmed one; the second is [#50](https://github.com/utachicodes/mudara/issues/50). The Mudara swap fixture wraps its two writes in `batch` to avoid the second issue, which is how you should write it today.

## How to rerun

```sh
npm run build
npm run bench:runtime:setup   # installs React, Solid, Ripple and Vite into benchmark/runtime
npm run bench:runtime         # about 15 minutes, writes benchmark/runtime/results/<date>.json
npm run bench:runtime:report  # regenerates this page from the newest results file
```

Use `node benchmark/runtime/run.mjs --quick` for a one-minute smoke run. Close other applications first and keep the laptop plugged in: the numbers are only comparable within one run.

The `test/runtime-bench.test.mjs` suite checks that all four implementations produce identical DOM, so a benchmark cannot silently compare different work.

