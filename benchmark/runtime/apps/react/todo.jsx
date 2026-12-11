import { memo, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { initialTodos, todoText } from "../../shared/data.js";

let todosRef = [];
let setTodosState;
let setFilterState;
let nextId = 21;

const Item = memo(function Item({ todo, onToggle, onRemove }) {
  return (
    <li className={todo.done ? "done" : ""}>
      <input type="checkbox" checked={todo.done} onChange={() => onToggle(todo.id)} />
      <span>{todo.text}</span>
      <button type="button" onClick={() => onRemove(todo.id)}>x</button>
    </li>
  );
});

function App() {
  const [todos, setTodos] = useState(() => initialTodos(20));
  const [filter, setFilter] = useState("all");
  setTodosState = setTodos;
  setFilterState = setFilter;
  todosRef = todos;
  const visible = useMemo(() => todos.filter((t) => filter === "all" || (filter === "done" ? t.done : !t.done)), [todos, filter]);
  const left = useMemo(() => todos.filter((t) => !t.done).length, [todos]);
  const onToggle = (id) => flushSync(() => setTodos((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t))));
  const onRemove = (id) => flushSync(() => setTodos((list) => list.filter((t) => t.id !== id)));
  return (
    <div className="todo">
      <input className="new" type="text" placeholder="What needs doing?" aria-label="New todo" />
      <ul className="list">
        {visible.map((todo) => <Item key={todo.id} todo={todo} onToggle={onToggle} onRemove={onRemove} />)}
      </ul>
      <p className="count">{left} items left</p>
      <div className="filters">
        {["all", "active", "done"].map((name) => (
          <button key={name} type="button" className={filter === name ? "active" : ""} onClick={() => setFilter(name)}>{name}</button>
        ))}
      </div>
    </div>
  );
}

flushSync(() => createRoot(document.getElementById("app")).render(<App />));

window.bench = {
  add: (text) => flushSync(() => setTodosState((list) => list.concat({ id: nextId++, text, done: false }))),
  toggle: (id) => flushSync(() => setTodosState((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))),
  remove: (id) => flushSync(() => setTodosState((list) => list.filter((t) => t.id !== id))),
  setFilter: (name) => flushSync(() => setFilterState(name)),
  clearDone: () => flushSync(() => setTodosState((list) => list.filter((t) => !t.done))),
  count: () => todosRef.length,
  nextText: todoText,
};
window.__mounted = performance.now();
