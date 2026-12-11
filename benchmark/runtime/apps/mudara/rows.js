import { batch, each, h, mount, state } from "mudara";
import { rowSource } from "../../shared/data.js";

const source = rowSource();
const ui = state({ rows: [], selected: null });

const view = () =>
  h(
    "table",
    { class: "rows" },
    h(
      "tbody",
      null,
      each(
        () => ui.rows,
        (row) =>
          h(
            "tr",
            { class: () => (ui.selected === row.id ? "selected" : "") },
            h("td", { class: "id" }, row.id),
            h("td", { class: "label" }, h("a", null, () => row.label)),
            h("td", { class: "actions" }, h("button", { type: "button", onClick: () => remove(row.id) }, "x")),
          ),
        (row) => row.id,
      ),
    ),
  );

function remove(id) {
  const i = ui.rows.findIndex((row) => row.id === id);
  if (i >= 0) ui.rows.splice(i, 1);
}

window.bench = {
  create: (n) => { ui.rows = source.make(n); ui.selected = null; },
  append: (n) => { ui.rows.push(...source.make(n)); },
  update: () => { for (let i = 0; i < ui.rows.length; i += 10) ui.rows[i].label += " !!!"; },
  select: (i) => { ui.selected = ui.rows[i].id; },
  swap: () => batch(() => { const r = ui.rows; if (r.length > 998) { const t = r[1]; r[1] = r[998]; r[998] = t; } }),
  remove: (i) => { ui.rows.splice(i, 1); },
  clear: () => { ui.rows = []; ui.selected = null; },
  count: () => ui.rows.length,
};

mount(document.getElementById("app"), view);
window.bench.create(100);
window.__mounted = performance.now();
