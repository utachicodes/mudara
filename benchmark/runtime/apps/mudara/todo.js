import { batch, computed, each, h, mount, state } from "mudara";
import { initialTodos, todoText } from "../../shared/data.js";

const ui = state({ todos: initialTodos(20), filter: "all", nextId: 21 });
const visible = computed(() =>
  ui.todos.filter((todo) => ui.filter === "all" || (ui.filter === "done" ? todo.done : !todo.done)),
);
const left = computed(() => ui.todos.filter((todo) => !todo.done).length);

const toggle = (id) => { const todo = ui.todos.find((t) => t.id === id); if (todo) todo.done = !todo.done; };
const remove = (id) => { const i = ui.todos.findIndex((t) => t.id === id); if (i >= 0) ui.todos.splice(i, 1); };

const view = () =>
  h(
    "div",
    { class: "todo" },
    h("input", { class: "new", type: "text", placeholder: "What needs doing?", "aria-label": "New todo" }),
    h(
      "ul",
      { class: "list" },
      each(
        () => visible(),
        (todo) =>
          h(
            "li",
            { class: () => (todo.done ? "done" : "") },
            h("input", { type: "checkbox", checked: () => todo.done, onChange: () => toggle(todo.id) }),
            h("span", null, todo.text),
            h("button", { type: "button", onClick: () => remove(todo.id) }, "x"),
          ),
        (todo) => todo.id,
      ),
    ),
    h("p", { class: "count" }, () => `${left()} items left`),
    h(
      "div",
      { class: "filters" },
      ...["all", "active", "done"].map((name) =>
        h("button", { type: "button", class: () => (ui.filter === name ? "active" : ""), onClick: () => { ui.filter = name; } }, name),
      ),
    ),
  );

window.bench = {
  add: (text) => { ui.todos.push({ id: ui.nextId++, text, done: false }); },
  toggle,
  remove,
  setFilter: (name) => { ui.filter = name; },
  clearDone: () => batch(() => { for (let i = ui.todos.length - 1; i >= 0; i--) if (ui.todos[i].done) ui.todos.splice(i, 1); }),
  count: () => ui.todos.length,
  nextText: todoText,
};

mount(document.getElementById("app"), view);
window.__mounted = performance.now();
