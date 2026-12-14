// Keyed list behavior: rows survive updates, duplicate keys render, nothing leaks.
import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost" });
Object.assign(globalThis, {
  window,
  document: window.document,
  Node: window.Node,
  Element: window.Element,
  HTMLElement: window.HTMLElement,
  DocumentFragment: window.DocumentFragment,
  Text: window.Text,
  Event: window.Event,
});

const { batch, each, effect, h, mount, state, when } = await import("../dist/index.js");

const target = () => {
  const element = document.createElement("div");
  document.body.appendChild(element);
  return element;
};
const rowsOf = (list) => Array.from({ length: list }, (_, i) => ({ id: i + 1, label: `r${i + 1}` }));
const texts = (root) => [...root.querySelectorAll("li")].map((li) => li.textContent);

function list(ui, renderRow) {
  const root = target();
  mount(root, () => h("ul", each(() => ui.rows, renderRow, (row) => row.id)));
  return root;
}

test("rows that did not change keep their DOM node when others are added or removed", () => {
  const ui = state({ rows: rowsOf(5) });
  const root = list(ui, (row) => h("li", () => row.label));
  const before = [...root.querySelectorAll("li")];

  ui.rows.splice(0, 1); // remove the first row: every other row's index changes
  const afterRemove = [...root.querySelectorAll("li")];
  assert.deepEqual(texts(root), ["r2", "r3", "r4", "r5"]);
  afterRemove.forEach((li, i) => assert.equal(li, before[i + 1], `row ${i + 2} is the same node`));

  ui.rows.splice(1, 0, { id: 9, label: "new" }); // insert in the middle
  assert.deepEqual(texts(root), ["r2", "new", "r3", "r4", "r5"]);
  const afterInsert = [...root.querySelectorAll("li")];
  assert.equal(afterInsert[0], before[1]);
  assert.equal(afterInsert[2], before[2]);
  assert.equal(afterInsert[4], before[4]);
});

test("a row that reads its index is rebuilt when the index changes", () => {
  const ui = state({ rows: rowsOf(3) });
  const root = list(ui, (row, index) => h("li", `${index}:${row.label}`));
  assert.deepEqual(texts(root), ["0:r1", "1:r2", "2:r3"]);
  ui.rows.splice(0, 1);
  assert.deepEqual(texts(root), ["0:r2", "1:r3"]);
});

test("reordering moves existing nodes instead of rebuilding them", () => {
  const ui = state({ rows: rowsOf(4) });
  const root = list(ui, (row) => h("li", () => row.label));
  const [a, b, c, d] = root.querySelectorAll("li");
  ui.rows = [ui.rows[3], ui.rows[2], ui.rows[1], ui.rows[0]];
  assert.deepEqual([...root.querySelectorAll("li")], [d, c, b, a]);
  assert.deepEqual(texts(root), ["r4", "r3", "r2", "r1"]);
});

test("an unbatched swap leaves no stray node behind", () => {
  const ui = state({ rows: rowsOf(5) });
  const root = list(ui, (row) => h("li", () => row.label));
  const rows = ui.rows;
  const t = rows[1];
  rows[1] = rows[3];
  rows[3] = t;
  assert.deepEqual(texts(root), ["r1", "r4", "r3", "r2", "r5"]);
  assert.equal(root.querySelector("ul").children.length, 5);
  ui.rows = [];
  assert.equal(root.querySelector("ul").children.length, 0, "clearing leaves nothing behind");
});

test("an unbatched swap keeps both DOM nodes (issue #53)", () => {
  const ui = state({ rows: rowsOf(5) });
  const root = list(ui, (row) => h("li", () => row.label));
  const before = [...root.querySelectorAll("li")];
  const rows = ui.rows;
  const t = rows[1];
  rows[1] = rows[3];
  rows[3] = t;
  const after = [...root.querySelectorAll("li")];
  assert.deepEqual(texts(root), ["r1", "r4", "r3", "r2", "r5"]);
  assert.equal(after[1], before[3], "the row moved to index 1 kept its node");
  assert.equal(after[3], before[1], "the row moved to index 3 kept its node");
});

test("removed rows detach at once but dispose at the microtask", async () => {
  const ui = state({ rows: rowsOf(3) });
  let runs = 0;
  const root = list(ui, (row) => {
    effect(() => {
      void row.label;
      runs++;
    });
    return h("li", () => row.label);
  });
  assert.equal(runs, 3);
  const removed = ui.rows[0];
  ui.rows.splice(0, 1);
  assert.deepEqual(texts(root), ["r2", "r3"], "the node leaves the list immediately");
  removed.label = "changed";
  assert.equal(runs, 4, "the retired row still lives within the same task");
  await Promise.resolve();
  await Promise.resolve();
  removed.label = "changed again";
  assert.equal(runs, 4, "the retired row is disposed at the microtask");
});

test("a key that appears twice renders twice, and both go away together", () => {
  const ui = state({ rows: [{ id: 1, label: "a" }, { id: 1, label: "b" }, { id: 2, label: "c" }] });
  const root = list(ui, (row) => h("li", () => row.label));
  assert.deepEqual(texts(root), ["a", "b", "c"]);
  ui.rows.push({ id: 1, label: "d" });
  assert.deepEqual(texts(root), ["a", "b", "c", "d"]);
  ui.rows.splice(0, 2);
  assert.deepEqual(texts(root), ["c", "d"]);
  ui.rows = [];
  assert.equal(root.querySelector("ul").children.length, 0);
});

test("primitive lists keyed by position still update", () => {
  const ui = state({ words: ["a", "b", "c"] });
  const root = target();
  mount(root, () => h("ul", each(() => ui.words, (word) => h("li", word))));
  ui.words.push("d");
  ui.words.splice(0, 1);
  assert.deepEqual(texts(root), ["b", "c", "d"]);
});

test("rows are disposed with their list, and keep working until then", () => {
  const ui = state({ show: true, rows: rowsOf(3), ticks: 0 });
  let runs = 0;
  const root = target();
  mount(root, () =>
    h("div", when(() => ui.show, () =>
      h("ul", each(() => ui.rows, (row) => {
        effect(() => {
          void row.label;
          runs++;
        });
        return h("li", () => row.label);
      }, (row) => row.id)),
    )),
  );
  assert.equal(runs, 3);
  ui.rows[0].label = "changed";
  assert.equal(runs, 4, "a row's own effect still runs");
  ui.rows.push({ id: 4, label: "r4" });
  assert.equal(runs, 5, "existing rows were not rebuilt, only the new one rendered");

  ui.show = false;
  assert.equal(root.querySelectorAll("li").length, 0);
  const after = runs;
  ui.rows[1].label = "ignored";
  assert.equal(runs, after, "row effects stop when the list is removed");
  ui.show = true;
  assert.equal(root.querySelectorAll("li").length, 4);
});

test("batched changes to the list render once", () => {
  const ui = state({ rows: rowsOf(3) });
  let renders = 0;
  const root = list(ui, (row) => {
    renders++;
    return h("li", () => row.label);
  });
  assert.equal(renders, 3);
  batch(() => {
    ui.rows.push({ id: 4, label: "r4" });
    ui.rows.push({ id: 5, label: "r5" });
  });
  assert.equal(renders, 5);
  assert.deepEqual(texts(root), ["r1", "r2", "r3", "r4", "r5"]);
});
