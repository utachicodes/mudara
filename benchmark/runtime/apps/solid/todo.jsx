import { For, batch, createMemo, createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { render } from "solid-js/web";
import { initialTodos, todoText } from "../../shared/data.js";

const [todos, setTodos] = createStore(initialTodos(20));
const [filter, setFilter] = createSignal("all");
let nextId = 21;
const visible = createMemo(() => todos.filter((t) => filter() === "all" || (filter() === "done" ? t.done : !t.done)));
const left = createMemo(() => todos.filter((t) => !t.done).length);

const toggle = (id) => setTodos((t) => t.id === id, "done", (done) => !done);
const remove = (id) => setTodos((list) => list.filter((t) => t.id !== id));

function App() {
  return (
    <div class="todo">
      <input class="new" type="text" placeholder="What needs doing?" aria-label="New todo" />
      <ul class="list">
        <For each={visible()}>
          {(todo) => (
            <li class={todo.done ? "done" : ""}>
              <input type="checkbox" checked={todo.done} onChange={() => toggle(todo.id)} />
              <span>{todo.text}</span>
              <button type="button" onClick={() => remove(todo.id)}>x</button>
            </li>
          )}
        </For>
      </ul>
      <p class="count">{left()} items left</p>
      <div class="filters">
        <For each={["all", "active", "done"]}>
          {(name) => <button type="button" class={filter() === name ? "active" : ""} onClick={() => setFilter(name)}>{name}</button>}
        </For>
      </div>
    </div>
  );
}

render(App, document.getElementById("app"));

window.bench = {
  add: (text) => setTodos((list) => list.concat({ id: nextId++, text, done: false })),
  toggle,
  remove,
  setFilter: (name) => setFilter(name),
  clearDone: () => batch(() => setTodos((list) => list.filter((t) => !t.done))),
  count: () => todos.length,
  nextText: todoText,
};
window.__mounted = performance.now();
