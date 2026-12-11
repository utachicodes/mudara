import assert from "node:assert/strict";
import test from "node:test";

import { buildTree, moreLabel } from "../dist/devtools/tree.js";
import { effect, state } from "../dist/reactivity.js";

test("objects and arrays become a tree with previews", () => {
  const tree = buildTree("ui", { name: "a", count: 2, ok: true, none: null, list: [1, "x"] });
  assert.equal(tree.kind, "object");
  assert.equal(tree.preview, "{5 keys}");
  const byKey = Object.fromEntries(tree.children.map((child) => [child.key, child]));
  assert.equal(byKey.name.preview, '"a"');
  assert.equal(byKey.count.preview, "2");
  assert.equal(byKey.ok.kind, "boolean");
  assert.equal(byKey.none.kind, "null");
  assert.equal(byKey.list.kind, "array");
  assert.equal(byKey.list.preview, "Array(2)");
  assert.equal(byKey.list.children[1].path, "ui/list/1");
});

test("a cycle becomes a leaf instead of recursing forever", () => {
  const a = { name: "a" };
  a.self = a;
  a.list = [a, { back: a }];
  const tree = buildTree("a", a);
  const self = tree.children.find((child) => child.key === "self");
  assert.equal(self.kind, "cycle");
  assert.equal(self.children, undefined);
  assert.equal(tree.children.find((child) => child.key === "list").children[1].children[0].kind, "cycle");
});

test("long arrays are cut at maxItems and report how many were left out", () => {
  const tree = buildTree("big", Array.from({ length: 10_000 }, (_, index) => index));
  assert.equal(tree.preview, "Array(10000)");
  assert.equal(tree.children.length, 100);
  assert.equal(tree.more, 9_900);
  assert.equal(moreLabel(tree.more), "and 9900 more");
  assert.equal(buildTree("big", [1, 2, 3], { maxItems: 2 }).more, 1);
});

test("the node budget and depth cap bound the work on a huge or deeply shared graph", () => {
  const shared = Array.from({ length: 100 }, (_, index) => ({ index }));
  const wide = { a: shared, b: shared, c: shared, d: shared };
  const budgeted = buildTree("wide", wide, { maxNodes: 50 });
  const count = (node) => 1 + (node.children ?? []).reduce((sum, child) => sum + count(child), 0);
  assert.ok(count(budgeted) <= 60, `built ${count(budgeted)} nodes`);
  let deep = { end: true };
  for (let index = 0; index < 50; index++) deep = { deep };
  const shallow = buildTree("deep", deep, { maxDepth: 3 });
  assert.match(shallow.children[0].children[0].children[0].preview, /too deep/);
});

test("building a tree never writes to the value, runs getters, or creates dependencies", () => {
  let getterRuns = 0;
  const source = {
    count: 1,
    get computed() {
      getterRuns += 1;
      return 1;
    },
    nested: { list: [1, 2, 3] },
  };
  const before = JSON.stringify(source.nested);
  const store = state(source);
  let runs = 0;
  const stop = effect(() => {
    runs += 1;
    buildTree("store", store);
  });
  store.count = 2;
  store.nested.list.push(4);
  stop();
  assert.equal(runs, 1, "reading through toRaw must not subscribe the effect");
  assert.equal(getterRuns, 0);
  assert.equal(before, '{"list":[1,2,3]}');
  assert.equal(buildTree("store", store).children.find((child) => child.key === "computed").kind, "getter");
});

test("long strings are clipped and special values are described", () => {
  const tree = buildTree("v", { s: "x".repeat(500), f() {}, d: new Date(0), u: undefined, m: new Map([["k", 1]]), n: 10n });
  const byKey = Object.fromEntries(tree.children.map((child) => [child.key, child]));
  assert.ok(byKey.s.preview.length < 100);
  assert.equal(byKey.f.preview, "function f()");
  assert.equal(byKey.d.preview, "1970-01-01T00:00:00.000Z");
  assert.equal(byKey.u.kind, "undefined");
  assert.equal(byKey.m.preview, "Map(1)");
  assert.equal(byKey.n.preview, "10n");
});
