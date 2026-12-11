import { memo, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { dashboardTick, formatChange, formatValue, initialDashboard, round1, visibleRows } from "../../shared/data.js";

let setData;
let setFilterState;
let setSortedState;
let visibleCount = 0;

const Row = memo(function Row({ row }) {
  return (
    <tr className={`status-${row.status}`}>
      <td className="name">{row.name}</td>
      <td className="status">{row.status}</td>
      <td className="value">{formatValue(row.value)}</td>
      <td className="change">{formatChange(row.change)}</td>
    </tr>
  );
});

const Stat = memo(function Stat({ stat }) {
  return (
    <div className="stat"><span className="stat-label">{stat.label}</span><span className="stat-value">{stat.value}</span></div>
  );
});

function App() {
  const [data, setDataState] = useState(initialDashboard);
  const [filter, setFilter] = useState("all");
  const [sorted, setSorted] = useState(false);
  setData = setDataState;
  setFilterState = setFilter;
  setSortedState = setSorted;
  const visible = useMemo(() => visibleRows(data.rows, filter, sorted), [data.rows, filter, sorted]);
  visibleCount = visible.length;
  const total = useMemo(() => visible.reduce((sum, row) => sum + row.value, 0), [visible]);
  const average = visible.length ? total / visible.length : 0;
  const counts = useMemo(() => ({ ok: data.rows.filter((r) => r.status === "ok").length, warn: data.rows.filter((r) => r.status === "warn").length, down: data.rows.filter((r) => r.status === "down").length }), [data.rows]);
  return (
    <div className="dash">
      <div className="stats">{data.stats.map((stat) => <Stat key={stat.label} stat={stat} />)}</div>
      <p className="summary">
        <span className="total">{formatValue(total)}</span>
        <span className="avg">{formatValue(average)}</span>
        <span className="ok">{counts.ok}</span>
        <span className="warn">{counts.warn}</span>
        <span className="down">{counts.down}</span>
      </p>
      <table className="services"><tbody>{visible.map((row) => <Row key={row.id} row={row} />)}</tbody></table>
    </div>
  );
}

flushSync(() => createRoot(document.getElementById("app")).render(<App />));

window.bench = {
  tick: (step) => flushSync(() => setData((data) => {
    const { rows, stats } = dashboardTick(step);
    const nextRows = data.rows.slice();
    for (const change of rows) {
      const row = nextRows[change.index];
      nextRows[change.index] = { ...row, value: round1(row.value + change.delta), change: change.delta, status: change.status ?? row.status };
    }
    const nextStats = data.stats.slice();
    for (const change of stats) nextStats[change.index] = { ...nextStats[change.index], value: nextStats[change.index].value + change.delta };
    return { rows: nextRows, stats: nextStats };
  })),
  filter: (status) => flushSync(() => setFilterState(status)),
  sort: (on) => flushSync(() => setSortedState(on)),
  count: () => visibleCount,
};
window.__mounted = performance.now();
