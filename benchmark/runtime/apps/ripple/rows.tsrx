import { flushSync, mount, track } from 'ripple';
import { rowSource } from '../../shared/data.js';

const source = rowSource();

// Rows are plain objects. Ripple re-renders a keyed item when its object is replaced under the
// same key, which is how it expects a label to change. track() is only allowed inside a component.
const make = (n: number) => source.make(n);

let rows: any;
let selected: any;

function App() @{
	rows = track([] as any[]);
	selected = track(null as number | null);
	<table class="rows">
		<tbody>
			@for (const row of rows.value; key row.id) {
				<tr class={selected.value === row.id ? 'selected' : ''}>
					<td class="id">{row.id}</td>
					<td class="label"><a>{row.label}</a></td>
					<td class="actions">
						<button type="button" onClick={() => { rows.value = rows.value.filter((r: any) => r.id !== row.id); }}>{'x'}</button>
					</td>
				</tr>
			}
		</tbody>
	</table>
}

mount(App, { target: document.getElementById('app')! });
flushSync();

const run = (fn: () => void) => { fn(); flushSync(); };
(window as any).bench = {
	create: (n: number) => run(() => { rows.value = make(n); selected.value = null; }),
	append: (n: number) => run(() => { rows.value = rows.value.concat(make(n)); }),
	update: () => run(() => { rows.value = rows.value.map((row: any, i: number) => (i % 10 === 0 ? { ...row, label: row.label + ' !!!' } : row)); }),
	select: (i: number) => run(() => { selected.value = rows.value[i].id; }),
	swap: () => run(() => {
		if (rows.value.length <= 998) return;
		const next = rows.value.slice();
		[next[1], next[998]] = [next[998], next[1]];
		rows.value = next;
	}),
	remove: (i: number) => run(() => { rows.value = rows.value.filter((_: any, j: number) => j !== i); }),
	clear: () => run(() => { rows.value = []; selected.value = null; }),
	count: () => rows.value.length,
};

(window as any).bench.create(100);
(window as any).__mounted = performance.now();
