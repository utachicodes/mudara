import {
  auditUI,
  bindChecked,
  bindValue,
  Button,
  computed,
  each,
  EmptyState,
  Field,
  Fragment,
  h,
  mount,
  Select,
  state,
  Text,
  TextInput,
  when,
} from "/dist/index.js";

const ui = state({
  draft: "",
  filter: "all",
  priority: "normal",
  todos: [
    { id: 1, text: "Review the generated dashboard layout", done: true },
    { id: 2, text: "Confirm dropdown labels fit without crowding the arrow", done: false },
    { id: 3, text: "Ship Mudara v0.1 playground", done: false },
  ],
});

const visibleTodos = computed(() =>
  ui.todos.filter((todo) => {
    if (ui.filter === "open") return !todo.done;
    if (ui.filter === "done") return todo.done;
    return true;
  }),
);

const remaining = computed(() => ui.todos.filter((todo) => !todo.done).length);

function addTodo(event) {
  event.preventDefault();
  const value = ui.draft.trim();
  if (!value) return;
  ui.todos.push({
    id: Math.max(0, ...ui.todos.map((todo) => todo.id)) + 1,
    text: value,
    priority: ui.priority,
    done: false,
  });
  ui.draft = "";
}

function removeTodo(id) {
  const index = ui.todos.findIndex((todo) => todo.id === id);
  if (index >= 0) ui.todos.splice(index, 1);
}

function TodoRow(todo) {
  return h(
    "li",
    { class: () => `todo-row${todo.done ? " todo-row--done" : ""}` },
    h("label", { class: "md-checkbox" }, [
      h("input", {
        type: "checkbox",
        class: "md-checkbox__input",
        ...bindChecked(todo, "done"),
      }),
      h("span", { class: "md-checkbox__label" }, () => todo.text),
    ]),
    Button(
      {
        variant: "ghost",
        size: "sm",
        onClick: () => removeTodo(todo.id),
        "aria-label": () => `Remove ${todo.text}`,
      },
      "Remove",
    ),
  );
}

function DemoApp() {
  return h(
    Fragment,
    null,
    h(
      "form",
      { class: "todo-form", onSubmit: addTodo },
      Field(
        { label: "New task", htmlFor: "new-task", hint: "Select Add task, or press Enter." },
        TextInput({
          id: "new-task",
          placeholder: "Describe the task",
          autocomplete: "off",
          ...bindValue(ui, "draft"),
        }),
      ),
      Button({ type: "submit" }, "Add task"),
    ),
    h(
      "div",
      { class: "controls-grid" },
      Field(
        { label: "Show", htmlFor: "task-filter" },
        Select({
          id: "task-filter",
          value: () => ui.filter,
          onChange: (event) => {
            ui.filter = event.target.value;
          },
          options: [
            { value: "all", label: "All tasks" },
            { value: "open", label: "Open tasks" },
            { value: "done", label: "Completed tasks" },
          ],
        }),
      ),
      Field(
        { label: "Priority for new tasks", htmlFor: "task-priority" },
        Select({
          id: "task-priority",
          value: () => ui.priority,
          onChange: (event) => {
            ui.priority = event.target.value;
          },
          options: [
            { value: "low", label: "Low priority" },
            { value: "normal", label: "Normal priority" },
            { value: "high", label: "High priority, needs review soon" },
          ],
        }),
      ),
    ),
    Text(
      { as: "p", tone: "muted" },
      () => `${remaining()} remaining, ${ui.todos.length} total`,
    ),
    when(
      () => visibleTodos().length > 0,
      () =>
        h(
          "ul",
          { class: "todo-list" },
          each(
            () => visibleTodos(),
            (todo) => TodoRow(todo),
            (todo) => todo.id,
          ),
        ),
      () =>
        EmptyState({
          title: "No tasks match this filter",
          description: "Add a task or choose a different filter.",
        }),
    ),
  );
}

mount(document.getElementById("app"), DemoApp);

function renderAudit(root, emptyMessage) {
  const list = document.getElementById("audit-results");
  const issues = auditUI(root);
  list.replaceChildren();

  if (issues.length === 0) {
    const item = document.createElement("li");
    item.dataset.pass = "true";
    item.textContent = emptyMessage;
    list.appendChild(item);
    return;
  }

  for (const issue of issues) {
    const item = document.createElement("li");
    item.dataset.severity = issue.severity;
    const title = document.createElement("strong");
    title.textContent = `${issue.code}: `;
    item.append(title, document.createTextNode(issue.message));
    list.appendChild(item);
  }
}

document.getElementById("audit-demo").addEventListener("click", () => {
  renderAudit(
    document.getElementById("app"),
    "Pass. The live demo follows the Mudara UX rules.",
  );
});

document.getElementById("audit-broken").addEventListener("click", () => {
  renderAudit(
    document.getElementById("broken-example"),
    "Pass. No violations found.",
  );
});

const tabButtons = document.querySelectorAll("[data-tab-target]");
const tabPanels = document.querySelectorAll("[data-panel]");

function selectEditorTab(name) {
  tabButtons.forEach((button) => {
    const active = button.dataset.tabTarget === name;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  tabPanels.forEach((panel) => {
    panel.hidden = panel.dataset.panel !== name;
  });
}

tabButtons.forEach((button) => {
  button.addEventListener("click", () => selectEditorTab(button.dataset.tabTarget));
});

const revealObserver =
  "IntersectionObserver" in window
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add("is-visible");
            revealObserver.unobserve(entry.target);
          }
        },
        { threshold: 0.12 },
      )
    : null;

document.querySelectorAll("[data-reveal]").forEach((element) => {
  if (revealObserver) revealObserver.observe(element);
  else element.classList.add("is-visible");
});

const copyStatus = document.getElementById("copy-status");
document.querySelectorAll("[data-copy]").forEach((copyButton) => {
  const originalText = copyButton.textContent;
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(copyButton.dataset.copy);
      copyButton.textContent = "Copied";
      copyStatus.textContent = "Local setup command copied to clipboard.";
    } catch {
      copyButton.textContent = "Select text";
      copyStatus.textContent = "Copy failed. Select the command and copy it manually.";
    }
    setTimeout(() => {
      copyButton.textContent = originalText;
    }, 1800);
  });
});

document.querySelector('a.hero__cta[href="#demo"]').addEventListener("click", (event) => {
  event.preventDefault();
  document.getElementById("new-task").focus();
});

// Glass buttons: move the specular sheen toward the pointer.
for (const button of document.querySelectorAll(".glass--button")) {
  button.addEventListener("pointermove", (event) => {
    const box = button.getBoundingClientRect();
    button.style.setProperty("--glass-x", `${((event.clientX - box.left) / box.width) * 100}%`);
    button.style.setProperty("--glass-y", `${((event.clientY - box.top) / box.height) * 100}%`);
  });
  button.addEventListener("pointerleave", () => {
    button.style.removeProperty("--glass-x");
    button.style.removeProperty("--glass-y");
  });
}

// Devtools are loaded only when asked for, so the demo does not pay for them otherwise.
const devtoolsButton = document.getElementById("open-devtools");
let devtools;

function showDevtoolsState(open) {
  devtoolsButton.setAttribute("aria-pressed", String(open));
  devtoolsButton.textContent = open ? "Close devtools panel" : "Open devtools panel";
}

async function setDevtools(open) {
  if (!devtools) {
    const { installDevtools } = await import("/dist/devtools/index.js");
    devtools = installDevtools({ states: { ui }, root: document.body, onClose: () => showDevtoolsState(false) });
  }
  if (open) devtools.open();
  else devtools.close();
  showDevtoolsState(open);
}

devtoolsButton.addEventListener("click", () => setDevtools(devtoolsButton.getAttribute("aria-pressed") !== "true"));
if (new URLSearchParams(location.search).has("devtools")) setDevtools(true);
