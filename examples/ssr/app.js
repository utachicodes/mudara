// The app. The server and the browser both import this file and call App() with the same state.
// In your own project the import below is `from "mudara"`.
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Heading,
  Select,
  Stack,
  Text,
  TextInput,
  bindValue,
  computed,
  each,
  h,
  state,
  when,
} from "../../dist/index.js";

export const initialState = () => ({
  draft: "",
  filter: "all",
  todos: [
    { id: 1, title: "Read the SSR guide", done: true },
    { id: 2, title: "Hydrate this page", done: false },
    { id: 3, title: 'Ship it <safely> & "quoted"', done: false },
  ],
});

export function App(initial = initialState()) {
  const app = state(initial);
  let nextId = Math.max(0, ...app.todos.map((todo) => todo.id)) + 1;
  const visible = computed(() =>
    app.todos.filter((todo) => app.filter === "all" || (app.filter === "done") === todo.done),
  );
  const remaining = computed(() => app.todos.filter((todo) => !todo.done).length);

  const add = () => {
    const title = app.draft.trim();
    if (!title) return;
    app.todos.push({ id: nextId++, title, done: false });
    app.draft = "";
  };

  return h(
    "main",
    { id: "todo-app" },
    Card(
      {},
      Stack({ gap: "4" }, [
        Heading({ level: 1 }, "Todos"),
        Text({ tone: "muted", as: "p" }, () => `${remaining.value} of ${app.todos.length} left`),
        Field(
          { label: "New task", htmlFor: "new-task" },
          TextInput({
            id: "new-task",
            placeholder: "What needs doing?",
            ...bindValue(app, "draft"),
          }),
        ),
        Button({ onClick: add }, "Add task"),
        Field(
          { label: "Show", htmlFor: "filter" },
          Select({
            id: "filter",
            value: () => app.filter,
            options: [
              { value: "all", label: "All tasks" },
              { value: "active", label: "Active" },
              { value: "done", label: "Done" },
            ],
            onChange: (event) => (app.filter = event.target.value),
          }),
        ),
        when(
          () => visible.value.length > 0,
          () =>
            h(
              "ul",
              { class: "todo-list" },
              each(
                () => visible.value,
                (todo) =>
                  h(
                    "li",
                    { class: "todo-row" },
                    Checkbox({
                      id: `todo-${todo.id}`,
                      checked: () => todo.done,
                      onChange: (event) => (todo.done = event.target.checked),
                      label: todo.title,
                    }),
                    when(
                      () => todo.done,
                      () => Badge({ tone: "success" }, "done"),
                    ),
                    Button(
                      {
                        variant: "ghost",
                        size: "sm",
                        "aria-label": `Remove ${todo.title}`,
                        onClick: () => app.todos.splice(app.todos.indexOf(todo), 1),
                      },
                      "Remove",
                    ),
                  ),
                (todo) => todo.id,
              ),
            ),
          () => EmptyState({ title: "Nothing here", description: "Add a task above." }),
        ),
      ]),
    ),
  );
}
