import { For, batch, createMemo, createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { render } from "solid-js/web";
import { dashboardTick, formatChange, formatValue, initialDashboard, round1, visibleRows } from "../../shared/data.js";

const [data, setData] = createStore(initialDashboard());
const [filter, setFilter] = createSignal("all");
const [sorted, setSorted] = createSignal(false);
const visible = createMemo(() => visibleRows(data.rows, filter(), sorted()));
const total = createMemo(() => visible().reduce((sum, row) => sum + row.value, 0));
const average = createMemo(() => (visible().length ? total() / visible().length : 0));
const count = (status) => createMemo(() => data.rows.filter((row) => row.status === status).length);
const ok = count("ok");
const warn = count("warn");
const down = count("down");

function App() {
  return (
    <div class="dash">
      <div class="stats">
        <For each={data.stats}>
          {(stat) => <div class="stat"><span class="stat-label">{stat.label}</span><span class="stat-value">{stat.value}</span></div>}
        </For>
      </div>
      <p class="summary">
        <span class="total">{formatValue(total())}</span>
        <span class="avg">{formatValue(average())}</span>
        <span class="ok">{ok()}</span>
        <span class="warn">{warn()}</span>
        <span class="down">{down()}</span>
      </p>
      <table class="services">
        <tbody>
          <For each={visible()}>
            {(row) => (
              <tr class={`status-${row.status}`}>
                <td class="name">{row.name}</td>
                <td class="status">{row.status}</td>
                <td class="value">{formatValue(row.value)}</td>
                <td class="change">{formatChange(row.change)}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

render(App, document.getElementById("app"));

window.bench = {
  tick: (step) => batch(() => {
    const { rows, stats } = dashboardTick(step);
    for (const change of rows) {
      setData("rows", change.index, (row) => ({ value: round1(row.value + change.delta), change: change.delta, status: change.status ?? row.status }));
    }
    for (const change of stats) setData("stats", change.index, "value", (value) => value + change.delta);
  }),
  filter: (status) => setFilter(status),
  sort: (on) => setSorted(on),
  count: () => visible().length,
};
window.__mounted = performance.now();
