// What the equivalence check runs (every step, compared across frameworks) and what the
// measurements time. Steps call methods on window.bench, which each app provides.

/** [method, ...args] per step. After each step every framework's DOM must be identical. */
export const EQUIVALENCE = {
  hello: [],
  rows: [
    ["create", 1000], ["update"], ["select", 5], ["swap"], ["remove", 3], ["append", 10],
    ["select", 0], ["update"], ["create", 50], ["clear"],
  ],
  todo: [
    ["add", "Added task 1"], ["add", "Added task 2"], ["toggle", 2], ["toggle", 5], ["remove", 4],
    ["setFilter", "active"], ["toggle", 6], ["setFilter", "done"], ["setFilter", "all"],
    ["clearDone"], ["add", "Added task 3"], ["setFilter", "done"], ["clearDone"], ["setFilter", "all"],
  ],
  dashboard: [
    ["tick", 1], ["tick", 2], ["filter", "warn"], ["sort", true], ["tick", 3], ["filter", "down"],
    ["tick", 4], ["filter", "all"], ["sort", false], ["tick", 5],
  ],
};

/**
 * Measured operations. `prepare` runs untimed before every repetition, `run` is the timed call.
 * Each is [method, ...args]. An argument `{ rep: [base, modulo] }` becomes base + (repetition % modulo).
 */
export const MEASURED = {
  rows: [
    { name: "create 1,000 rows", prepare: [["clear"]], run: ["create", 1000] },
    { name: "replace 1,000 rows", prepare: [["create", 1000]], run: ["create", 1000] },
    { name: "update every 10th row", prepare: [["create", 1000]], run: ["update"] },
    { name: "select a row", prepare: [["create", 1000]], run: ["select", { rep: [100, 800] }] },
    { name: "swap two rows", prepare: [["create", 1000]], run: ["swap"] },
    { name: "remove a row", prepare: [["create", 1000]], run: ["remove", 1] },
    { name: "append 1,000 rows", prepare: [["create", 1000]], run: ["append", 1000] },
    { name: "clear 1,000 rows", prepare: [["create", 1000]], run: ["clear"] },
  ],
  todo: [
    { name: "add an item (1,000 items)", prepare: [["fill", 1000]], run: ["add", "Added task"] },
    { name: "toggle an item (1,000 items)", prepare: [["fill", 1000]], run: ["toggle", { rep: [100, 800] }] },
    { name: "remove an item (1,000 items)", prepare: [["fill", 1000]], run: ["remove", { rep: [100, 800] }] },
    { name: "switch filter to active (1,000 items)", prepare: [["fill", 1000], ["setFilter", "all"]], run: ["setFilter", "active"] },
    { name: "clear completed (1,000 items)", prepare: [["fill", 1000], ["setFilter", "all"]], run: ["clearDone"] },
  ],
  dashboard: [
    { name: "tick: 30 rows and 4 stats change", prepare: [], run: ["tick", { rep: [1, 1000000] }] },
    { name: "filter to one status", prepare: [["filter", "all"]], run: ["filter", "warn"] },
    { name: "sort by value", prepare: [["sort", false]], run: ["sort", true] },
  ],
};

/** Page-side helper: the shared `fill` step for the todo fixture adds items until there are n. */
export const PAGE_HELPERS = `
  window.__fill = (n) => { while (window.bench.count() < n) window.bench.add(window.bench.nextText(window.bench.count())); };
`;
