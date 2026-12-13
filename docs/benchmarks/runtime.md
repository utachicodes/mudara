# Runtime benchmarks

How Mudara compares with Solid, Ripple, and React on the same small apps, measured in the same browser on one machine. Read the [caveats](#caveats) before quoting any number. Reproduce everything with the commands in [How to rerun](#how-to-rerun).

Short version: Mudara ships the smallest bundles (1.5 KB gzipped for hello against 65.7 KB for React) and starts about as fast as Solid and Ripple (rows app: 18.6 ms against 20.6 and 21.5) and about twice as fast as React (38.4 ms). Updating values in place is fast in every framework. List changes were Mudara's weak spot in the first run, because `each()` rebuilt every row on every update; after the fix, removing, adding, and filtering rows at 1,000 items cost up to 3.03 ms. Swapping two rows is the remaining gap. Read the [caveats](#caveats) before quoting any number.

## What was measured

Four apps, each written once per framework in that framework's idiomatic style. A test checks that all four produce identical DOM after every step of a scripted interaction, so they do the same work.

| App | What it is |
|---|---|
| hello | Mounts one heading. Measures the fixed cost of the runtime. |
| rows | A table of up to 1,000 rows, with the classic create, replace, update, select, swap, remove, append, and clear operations. |
| todo | A to-do list with 1,000 items, a filter, and a count: add, toggle, remove, switch filter, clear completed. |
| dashboard | Four stat tiles and a 30-row table that updates on a timer, with a status filter and a sort. |

## Results

Run on Apple M3 Pro (11 cores, 18 GB), Darwin 27.0.0 (arm64), Chrome 159.0.8154.58, Node v26.12.1. 5 rounds, each in a fresh browser, with the order of frameworks and apps shuffled every round. Raw numbers: [`2026-12-13.json`](../../benchmark/runtime/results/2026-12-13.json). Bold is the best value in a row.

Framework versions: mudara 0.1.0 (this repository), react 19.3.1, solid 1.9.20, ripple 0.6.1, vite 8.4.2.

### Bundle size

Production build with Vite 8, minified, ES2022. Size of the JavaScript the page loads, gzip level 9. Brotli is in the raw file.

| App | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| hello | **1.5 KB** | 3.6 KB | 5.5 KB | 65.7 KB |
| rows | **3.1 KB** | 5.5 KB | 10.3 KB | 66.6 KB |
| todo | **3.0 KB** | 6.5 KB | 10.3 KB | 66.3 KB |
| dashboard | **3.4 KB** | 6.6 KB | 10.8 KB | 66.8 KB |

### Startup

Milliseconds from navigation start to the end of the first mount, taken inside the page with `performance.now()`. Median of all runs. The second table slows the CPU 4x with Chrome's throttling, a rough stand-in for a mid-range phone.

**Normal CPU**

| | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| hello | 21.8 | 17.0 | **16.6** | 33.0 |
| rows | **18.6** | 20.6 | 21.5 | 38.4 |
| todo | 20.1 | 20.5 | **18.3** | 34.6 |
| dashboard | 22.2 | 19.8 | **18.6** | 39.0 |

**CPU throttled 4x**

| | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| hello | 45.0 | 42.7 | **39.9** | 97.8 |
| rows | **50.3** | 51.2 | 51.6 | 105 |
| todo | **49.3** | 52.1 | 53.1 | 109 |
| dashboard | 68.8 | 59.8 | **54.5** | 107 |

### Update latency

Milliseconds from calling the operation to the end of a forced style and layout pass. This includes the framework's work and the browser's layout, and excludes painting. Median over every repetition across all rounds; the spread column is the 5th to 95th percentile for Mudara, to show how noisy a cell is.

**rows**

| Operation | Mudara | Solid | Ripple | React | Mudara p5 to p95 |
|---|---:|---:|---:|---:|---:|
| create 1,000 rows | 23.5 | **20.0** | 20.0 | 22.1 | 21.4 to 33.9 |
| replace 1,000 rows | 27.9 | 23.0 | **21.7** | 27.0 | 24.8 to 34.2 |
| update every 10th row | 6.92 | **6.49** | 6.80 | 7.44 | 3.45 to 9.17 |
| select a row | 0.77 | 0.42 | **0.05** | 1.38 | 0.65 to 17.5 |
| swap two rows | 22.0 | **1.70** | 1.84 | 23.1 | 19.1 to 25.5 |
| remove a row | 3.03 | **1.59** | 1.63 | 3.09 | 2.59 to 17.2 |
| append 1,000 rows | 29.7 | **24.9** | 25.5 | 29.8 | 24.8 to 39.7 |
| clear 1,000 rows | 3.26 | 1.82 | **1.76** | 3.62 | 2.92 to 8.74 |

**todo**

| Operation | Mudara | Solid | Ripple | React | Mudara p5 to p95 |
|---|---:|---:|---:|---:|---:|
| add an item (1,000 items) | 1.78 | 1.81 | **0.49** | 2.51 | 1.26 to 2.46 |
| toggle an item (1,000 items) | 0.60 | 0.40 | **0.16** | 2.04 | 0.49 to 0.80 |
| remove an item (1,000 items) | 2.13 | 1.84 | **0.40** | 2.54 | 1.80 to 2.54 |
| switch filter to active (1,000 items) | 1.03 | 0.55 | **0.15** | 2.39 | 0.82 to 1.47 |
| clear completed (1,000 items) | 0.22 | 0.77 | **0.08** | 1.80 | 0.18 to 0.26 |

**dashboard**

| Operation | Mudara | Solid | Ripple | React | Mudara p5 to p95 |
|---|---:|---:|---:|---:|---:|
| tick: 30 rows and 4 stats change | 1.26 | 1.03 | **0.81** | 0.96 | 0.82 to 2.04 |
| filter to one status | 0.67 | 1.07 | **0.19** | 0.37 | 0.39 to 1.41 |
| sort by value | 1.23 | 1.16 | **1.10** | 1.16 | 1.07 to 1.56 |

### Memory

JavaScript heap after a forced garbage collection, from Chrome DevTools Protocol. "After churn" is after creating and clearing 1,000 rows five times, which shows whether anything is retained. Median across rounds.

| | Mudara | Solid | Ripple | React |
|---|---:|---:|---:|---:|
| Empty table | 1.3 MB | **1.3 MB** | 1.4 MB | 1.9 MB |
| 1,000 rows | 3.1 MB | 2.5 MB | **2.4 MB** | 3.4 MB |
| After churn | 1.8 MB | **1.5 MB** | 1.6 MB | 2.4 MB |
| DOM nodes, 1,000 rows | 10017 | 9030 | 9033 | **9017** |

### Mudara before and after the `each()` fix

The first run of this benchmark (`2026-12-11.json`) found that `each()` threw away and rebuilt every row on every update ([#51](https://github.com/utachicodes/mudara/issues/51)) and leaked a DOM node when a key repeated ([#50](https://github.com/utachicodes/mudara/issues/50)). Both are fixed. Same machine, same apps, median ms:

| Operation | Before | After | Change |
|---|---:|---:|---:|
| create 1,000 rows | 25.1 | 23.5 | about the same |
| replace 1,000 rows | 32.3 | 27.9 | about the same |
| update every 10th row | 7.84 | 6.92 | about the same |
| select a row | 1.01 | 0.77 | 1.3x faster |
| swap two rows | 30.4 | 22.0 | 1.4x faster |
| remove a row | 30.2 | 3.03 | 9.9x faster |
| append 1,000 rows | 54.5 | 29.7 | 1.8x faster |
| clear 1,000 rows | 4.20 | 3.26 | 1.3x faster |
| add an item (1,000 items) | 22.1 | 1.78 | 12.4x faster |
| toggle an item (1,000 items) | 0.67 | 0.60 | about the same |
| remove an item (1,000 items) | 22.9 | 2.13 | 10.7x faster |
| switch filter to active (1,000 items) | 21.7 | 1.03 | 21.1x faster |
| clear completed (1,000 items) | 0.26 | 0.22 | 1.2x faster |

## What the numbers say

These statements are read straight from the tables above and are limited to these fixtures.

- **Size:** Mudara's hello app is 1.5 KB gzipped, against 3.6 KB for Solid, 5.5 KB for Ripple, and 65.7 KB for React. The rows app is 3.1, 5.5, 10.3, and 66.6 KB in the same order.
- **Startup:** for the rows app the median first mount is Mudara 18.6 ms, Solid 20.6 ms, Ripple 21.5 ms, React 38.4 ms.
- **List changes** (ms, 1,000 rows): remove a row: Mudara 3.03, Solid 1.59, Ripple 1.63, React 3.09; add an item (1,000 items): Mudara 1.78, Solid 1.81, Ripple 0.49, React 2.51; remove an item (1,000 items): Mudara 2.13, Solid 1.84, Ripple 0.40, React 2.54; switch filter to active (1,000 items): Mudara 1.03, Solid 0.55, Ripple 0.15, React 2.39; swap two rows: Mudara 22.0, Solid 1.70, Ripple 1.84, React 23.1.
- **Swapping two rows is the remaining gap** (22.0 ms against 1.70 ms for the fastest other framework). The fixture writes the swap as two plain assignments, and `each()` runs after each write, so a row is destroyed and recreated in between ([#53](https://github.com/utachicodes/mudara/issues/53)). In Chrome that cost is mostly layout, not JavaScript.
- **Updating values in place is fast everywhere** (ms, every framework under 2.5 ms here). toggle an item (1,000 items): Mudara 0.60, Solid 0.40, Ripple 0.16, React 2.04; tick: 30 rows and 4 stats change: Mudara 1.26, Solid 1.03, Ripple 0.81, React 0.96; clear completed (1,000 items): Mudara 0.22, Solid 0.77, Ripple 0.08, React 1.80.

## Caveats

- **One machine, one browser.** Everything ran on a single laptop in Chrome. A different CPU, browser engine, or operating system can reorder close results. Differences under roughly 20% between cells are within the run-to-run noise shown by the spread column and should not be read as a ranking.
- **The implementations were written by Mudara's maintainers.** Each app is idiomatic for its framework, but an expert in Solid, Ripple, or React could probably tune their version. The sources are in [`benchmark/runtime/apps`](../../benchmark/runtime/apps) so you can check and improve them. Pull requests that make another framework faster are welcome.
- **Versions matter.** Solid 1.9 is measured, not Solid 2, because the Solid Vite plugin did not yet accept 2.x when this was written. Ripple is a young framework that changes quickly. React runs in production mode without the React Compiler.
- **Synchronous measurement.** React and Ripple are flushed synchronously (`flushSync`) so the timer sees the finished DOM. Real React apps batch and schedule work, so interactive latency in a real app can differ.
- **Layout, not paint.** The timer ends after a forced layout. It does not include painting or compositing, so it understates what a user sees for every framework equally.
- **Small apps.** Four small fixtures say little about a large application. Bundle size differences are mostly the fixed cost of each runtime and will matter less as an app grows.
- **Not covered:** server rendering, hydration, memory under long sessions, other browsers, mobile devices, and a run with many different row shapes.
- **Mudara's list results changed during this work.** The first run found two `each()` problems ([#50](https://github.com/utachicodes/mudara/issues/50), [#51](https://github.com/utachicodes/mudara/issues/51)) that were fixed afterwards; the before and after table shows both runs. Only the newest run is used in the other tables.

## How to rerun

```sh
npm run build
npm run bench:runtime:setup   # installs React, Solid, Ripple and Vite into benchmark/runtime
npm run bench:runtime         # about 15 minutes, writes benchmark/runtime/results/<date>.json
npm run bench:runtime:report  # regenerates this page from the newest results file
```

Use `node benchmark/runtime/run.mjs --quick` for a one-minute smoke run. Close other applications first and keep the laptop plugged in: the numbers are only comparable within one run.

The `test/runtime-bench.test.mjs` suite checks that all four implementations produce identical DOM, so a benchmark cannot silently compare different work.

