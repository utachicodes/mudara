import { For, batch, createSignal } from "solid-js";
import { render } from "solid-js/web";
import { rowSource } from "../../shared/data.js";

const source = rowSource();
const [rows, setRows] = createSignal([]);
const [selected, setSelected] = createSignal(null);

const make = (n) => source.make(n).map(({ id, label }) => {
  const [text, setText] = createSignal(label);
  return { id, text, setText };
});

function remove(id) {
  setRows((current) => current.filter((row) => row.id !== id));
}

function App() {
  return (
    <table class="rows">
      <tbody>
        <For each={rows()}>
          {(row) => (
            <tr class={selected() === row.id ? "selected" : ""}>
              <td class="id">{row.id}</td>
              <td class="label"><a>{row.text()}</a></td>
              <td class="actions"><button type="button" onClick={() => remove(row.id)}>x</button></td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

render(App, document.getElementById("app"));

window.bench = {
  create: (n) => batch(() => { setRows(make(n)); setSelected(null); }),
  append: (n) => setRows((current) => current.concat(make(n))),
  update: () => batch(() => { rows().forEach((row, i) => { if (i % 10 === 0) row.setText(row.text() + " !!!"); }); }),
  select: (i) => setSelected(rows()[i].id),
  swap: () => setRows((current) => {
    if (current.length <= 998) return current;
    const next = current.slice();
    [next[1], next[998]] = [next[998], next[1]];
    return next;
  }),
  remove: (i) => setRows((current) => current.filter((_, j) => j !== i)),
  clear: () => batch(() => { setRows([]); setSelected(null); }),
  count: () => rows().length,
};

window.bench.create(100);
window.__mounted = performance.now();
