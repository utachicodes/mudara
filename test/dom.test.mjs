import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost" });
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;
globalThis.Element = window.Element;
globalThis.HTMLElement = window.HTMLElement;
globalThis.DocumentFragment = window.DocumentFragment;
globalThis.Text = window.Text;
globalThis.Event = window.Event;

const {
  auditUI,
  bindValue,
  Button,
  each,
  Field,
  h,
  mount,
  Select,
  state,
  TextInput,
  when,
} = await import("../dist/index.js");

function target() {
  const element = document.createElement("div");
  document.body.appendChild(element);
  return element;
}

function click(element) {
  element.dispatchEvent(new window.Event("click", { bubbles: true }));
}

test("counter mutates plain state and updates only its text", () => {
  const root = target();
  const ui = state({ count: 0 });
  const dispose = mount(root, () =>
    h(
      "button",
      { onClick: () => ui.count++ },
      "Count: ",
      () => ui.count,
    ),
  );

  const button = root.querySelector("button");
  assert.equal(button.textContent, "Count: 0");
  click(button);
  click(button);
  assert.equal(button.textContent, "Count: 2");
  dispose();
  assert.equal(root.textContent, "");
});

test("dynamic attributes and bound inputs stay in sync", () => {
  const root = target();
  const ui = state({ name: "Ada", active: false });
  mount(root, () =>
    h(
      "div",
      { class: () => (ui.active ? "on" : "off") },
      h("input", {
        id: "name",
        ...bindValue(ui, "name"),
      }),
      h("p", () => ui.name),
    ),
  );

  const input = root.querySelector("input");
  assert.equal(root.firstElementChild.className, "off");
  input.value = "Grace";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(ui.name, "Grace");
  assert.match(root.textContent, /Grace/);
});

test("when swaps branches without leaking the old branch", () => {
  const root = target();
  const ui = state({ show: true, label: "yes" });
  mount(root, () =>
    h(
      "div",
      when(
        () => ui.show,
        () => h("p", () => ui.label),
        () => h("p", "no"),
      ),
    ),
  );

  assert.match(root.textContent, /yes/);
  ui.label = "updated";
  assert.match(root.textContent, /updated/);
  ui.show = false;
  assert.match(root.textContent, /no/);
  ui.label = "ignored";
  assert.doesNotMatch(root.textContent, /ignored/);
});

test("each renders, reuses, adds, and removes rows", () => {
  const root = target();
  const ui = state({
    items: [
      { id: 1, text: "one" },
      { id: 2, text: "two" },
    ],
  });
  mount(root, () =>
    h(
      "ul",
      each(
        () => ui.items,
        (item) => h("li", () => item.text),
        (item) => item.id,
      ),
    ),
  );

  assert.deepEqual(
    [...root.querySelectorAll("li")].map((item) => item.textContent),
    ["one", "two"],
  );
  ui.items[0].text = "ONE";
  ui.items.push({ id: 3, text: "three" });
  ui.items.splice(1, 1);
  assert.deepEqual(
    [...root.querySelectorAll("li")].map((item) => item.textContent),
    ["ONE", "three"],
  );
});

test("Select reserves room for its chevron and keeps it decorative", () => {
  const root = target();
  const ui = state({ filter: "all" });
  mount(root, () =>
    Select({
      id: "filter",
      value: () => ui.filter,
      onChange: (event) => {
        ui.filter = event.target.value;
      },
      options: [
        { value: "all", label: "All tasks" },
        { value: "open", label: "Open tasks" },
      ],
    }),
  );

  const wrapper = root.querySelector(".md-select-wrap");
  const select = root.querySelector("select.md-select");
  const chevron = root.querySelector(".md-select-chevron");
  assert.ok(wrapper?.contains(select));
  assert.ok(wrapper?.contains(chevron));
  assert.equal(chevron.getAttribute("aria-hidden"), "true");
  select.value = "open";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(ui.filter, "open");
});

test("audit flags AI-typical UX mistakes", () => {
  const root = target();
  root.innerHTML = `
    <h1>Title</h1>
    <h3 style="font-family: Papyrus; font-size: 15px">Skipped heading \u2014 bad copy</h3>
    <label for="status">Status</label>
    <select id="status" style="padding-right: 4px">
      <option>An extremely long selected option label</option>
    </select>
    <input placeholder="Only a placeholder" />
    <img src="x.png" />
  `;

  const codes = auditUI(root).map((issue) => issue.code);
  assert.ok(codes.includes("no-em-dash"));
  assert.ok(codes.includes("heading-order"));
  assert.ok(codes.includes("font-family-off-scale"));
  assert.ok(codes.includes("font-size-off-scale"));
  assert.ok(codes.includes("select-chevron-space"));
  assert.ok(codes.includes("control-label"));
  assert.ok(codes.includes("img-alt"));
});

test("primitives accept a single child as well as an array", () => {
  const field = Field({ label: "Name", htmlFor: "name" }, TextInput({ id: "name" }));
  const button = Button({}, "Save");
  const listed = Button({}, ["Save"]);
  assert.ok(field.querySelector("input#name"));
  assert.equal(button.textContent, "Save");
  assert.equal(listed.textContent, "Save");
});
