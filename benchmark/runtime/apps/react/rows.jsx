import { memo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { rowSource } from "../../shared/data.js";

const source = rowSource();
let rowsRef = [];
let setRowsState;
let setSelectedState;

const Row = memo(function Row({ row, selected, onRemove }) {
  return (
    <tr className={selected ? "selected" : ""}>
      <td className="id">{row.id}</td>
      <td className="label"><a>{row.label}</a></td>
      <td className="actions"><button type="button" onClick={() => onRemove(row.id)}>x</button></td>
    </tr>
  );
});

function App() {
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(null);
  setRowsState = setRows;
  setSelectedState = setSelected;
  rowsRef = rows;
  const onRemove = (id) => flushSync(() => setRows((current) => current.filter((row) => row.id !== id)));
  return (
    <table className="rows">
      <tbody>
        {rows.map((row) => (
          <Row key={row.id} row={row} selected={selected === row.id} onRemove={onRemove} />
        ))}
      </tbody>
    </table>
  );
}

const root = createRoot(document.getElementById("app"));
flushSync(() => root.render(<App />));

const run = (fn) => flushSync(fn);
window.bench = {
  create: (n) => run(() => { setRowsState(source.make(n)); setSelectedState(null); }),
  append: (n) => run(() => setRowsState((rows) => rows.concat(source.make(n)))),
  update: () => run(() => setRowsState((rows) => rows.map((row, i) => (i % 10 === 0 ? { ...row, label: row.label + " !!!" } : row)))),
  select: (i) => run(() => setSelectedState(rowsRef[i].id)),
  swap: () => run(() => setRowsState((rows) => {
    if (rows.length <= 998) return rows;
    const next = rows.slice();
    [next[1], next[998]] = [next[998], next[1]];
    return next;
  })),
  remove: (i) => run(() => setRowsState((rows) => rows.filter((_, j) => j !== i))),
  clear: () => run(() => { setRowsState([]); setSelectedState(null); }),
  count: () => rowsRef.length,
};

window.bench.create(100);
window.__mounted = performance.now();
