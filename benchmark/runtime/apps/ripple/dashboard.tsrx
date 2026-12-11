import { flushSync, mount, track } from 'ripple';
import { dashboardTick, formatChange, formatValue, initialDashboard, round1, visibleRows } from '../../shared/data.js';

let data: any;
let filter: any;
let sorted: any;
let visibleList: any;

function App() @{
	data = track(initialDashboard() as any);
	filter = track('all');
	sorted = track(false);
	const visible = track(() => visibleRows(data.value.rows, filter.value, sorted.value));
	visibleList = visible;
	const total = track(() => visible.value.reduce((sum: number, row: any) => sum + row.value, 0));
	const average = track(() => (visible.value.length ? total.value / visible.value.length : 0));
	const counts = track(() => ({
		ok: data.value.rows.filter((r: any) => r.status === 'ok').length,
		warn: data.value.rows.filter((r: any) => r.status === 'warn').length,
		down: data.value.rows.filter((r: any) => r.status === 'down').length,
	}));
	<div class="dash">
		<div class="stats">
			@for (const stat of data.value.stats; key stat.label) {
				<div class="stat"><span class="stat-label">{stat.label}</span><span class="stat-value">{stat.value}</span></div>
			}
		</div>
		<p class="summary">
			<span class="total">{formatValue(total.value)}</span>
			<span class="avg">{formatValue(average.value)}</span>
			<span class="ok">{counts.value.ok}</span>
			<span class="warn">{counts.value.warn}</span>
			<span class="down">{counts.value.down}</span>
		</p>
		<table class="services">
			<tbody>
				@for (const row of visible.value; key row.id) {
					<tr class={'status-' + row.status}>
						<td class="name">{row.name}</td>
						<td class="status">{row.status}</td>
						<td class="value">{formatValue(row.value)}</td>
						<td class="change">{formatChange(row.change)}</td>
					</tr>
				}
			</tbody>
		</table>
	</div>
}

mount(App, { target: document.getElementById('app')! });
flushSync();

const run = (fn: () => void) => { fn(); flushSync(); };
(window as any).bench = {
	tick: (step: number) => run(() => {
		const { rows, stats } = dashboardTick(step);
		const nextRows = data.value.rows.slice();
		for (const change of rows) {
			const row = nextRows[change.index];
			nextRows[change.index] = { ...row, value: round1(row.value + change.delta), change: change.delta, status: change.status ?? row.status };
		}
		const nextStats = data.value.stats.slice();
		for (const change of stats) nextStats[change.index] = { ...nextStats[change.index], value: nextStats[change.index].value + change.delta };
		data.value = { rows: nextRows, stats: nextStats };
	}),
	filter: (status: string) => run(() => { filter.value = status; }),
	sort: (on: boolean) => run(() => { sorted.value = on; }),
	count: () => visibleList.value.length,
};
(window as any).__mounted = performance.now();
