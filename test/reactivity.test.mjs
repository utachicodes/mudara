import assert from "node:assert/strict";
import test from "node:test";
import {
  batch,
  computed,
  createOwner,
  effect,
  reactive,
  state,
} from "../dist/index.js";

test("deep plain mutation updates effects without .value", () => {
  const ui = state({ user: { name: "Ada", count: 0 } });
  const seen = [];
  const dispose = effect(() => {
    seen.push(`${ui.user.name}:${ui.user.count}`);
  });

  ui.user.count++;
  ui.user.name = "Grace";
  dispose();
  ui.user.count++;

  assert.deepEqual(seen, ["Ada:0", "Ada:1", "Grace:1"]);
});

test("arrays react to push, index writes, and length", () => {
  const ui = reactive({ items: [1, 2] });
  const seen = [];
  const dispose = effect(() => {
    seen.push(ui.items.join(","));
  });

  ui.items.push(3);
  ui.items[0] = 9;
  dispose();
  ui.items.push(4);

  assert.deepEqual(seen, ["1,2", "1,2,3", "9,2,3"]);
});

test("computed is callable, cached, and invalidated by dependencies", () => {
  const ui = state({ count: 2 });
  let runs = 0;
  const doubled = computed(() => {
    runs++;
    return ui.count * 2;
  });

  assert.equal(doubled(), 4);
  assert.equal(doubled.value, 4);
  assert.equal(runs, 1);

  ui.count++;
  assert.equal(doubled(), 6);
  assert.equal(runs, 2);
});

test("batch coalesces effect runs", () => {
  const ui = state({ a: 0, b: 0 });
  let runs = 0;
  const dispose = effect(() => {
    runs++;
    void ui.a;
    void ui.b;
  });

  batch(() => {
    ui.a++;
    ui.b++;
  });
  dispose();

  assert.equal(runs, 2);
});

test("an owner whose function throws disposes the effects it created", () => {
  const ui = state({ n: 0 });
  let runs = 0;
  assert.throws(
    () =>
      createOwner(() => {
        effect(() => {
          runs++;
          void ui.n;
        });
        throw new Error("boom");
      }),
    /boom/,
  );
  const after = runs;
  ui.n++;
  assert.equal(runs, after);
});
