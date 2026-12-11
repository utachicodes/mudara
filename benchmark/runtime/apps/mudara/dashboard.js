import { batch, computed, each, h, mount, state } from "mudara";
import { dashboardTick, formatChange, formatValue, initialDashboard, round1, visibleRows } from "../../shared/data.js";

const ui = state({ ...initialDashboard(), filter: "all", sorted: false });
const visible = computed(() => visibleRows(ui.rows, ui.filter, ui.sorted));
const total = computed(() => visible().reduce((sum, row) => sum + row.value, 0));
const average = computed(() => (visible().length ? total() / visible().length : 0));
const count = (status) => computed(() => ui.rows.filter((row) => row.status === status).length);
const ok = count("ok");
const warn = count("warn");
const down = count("down");

const view = () =>
  h(
    "div",
    { class: "dash" },
    h(
      "div",
      { class: "stats" },
      ...ui.stats.map((stat) =>
        h("div", { class: "stat" }, h("span", { class: "stat-label" }, stat.label), h("span", { class: "stat-value" }, () => stat.value)),
      ),
    ),
    h(
      "p",
      { class: "summary" },
      h("span", { class: "total" }, () => formatValue(total())),
      h("span", { class: "avg" }, () => formatValue(average())),
      h("span", { class: "ok" }, () => ok()),
      h("span", { class: "warn" }, () => warn()),
      h("span", { class: "down" }, () => down()),
    ),
    h(
      "table",
      { class: "services" },
      h(
        "tbody",
        null,
        each(
          () => visible(),
          (row) =>
            h(
              "tr",
              { class: () => `status-${row.status}` },
              h("td", { class: "name" }, row.name),
              h("td", { class: "status" }, () => row.status),
              h("td", { class: "value" }, () => formatValue(row.value)),
              h("td", { class: "change" }, () => formatChange(row.change)),
            ),
          (row) => row.id,
        ),
      ),
    ),
  );

window.bench = {
  tick: (step) => batch(() => {
    const { rows, stats } = dashboardTick(step);
    for (const change of rows) {
      const row = ui.rows[change.index];
      row.value = round1(row.value + change.delta);
      row.change = change.delta;
      if (change.status) row.status = change.status;
    }
    for (const change of stats) ui.stats[change.index].value += change.delta;
  }),
  filter: (status) => { ui.filter = status; },
  sort: (on) => { ui.sorted = on; },
  count: () => visible().length,
};

mount(document.getElementById("app"), view);
window.__mounted = performance.now();
