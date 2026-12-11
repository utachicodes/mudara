import { flushSync, mount, track } from 'ripple';
import { initialTodos, todoText } from '../../shared/data.js';

let todos: any;
let filter: any;
let nextId = 21;

function App() @{
	todos = track(initialTodos(20) as any[]);
	filter = track('all');
	const visible = track(() => todos.value.filter((t: any) => filter.value === 'all' || (filter.value === 'done' ? t.done : !t.done)));
	const left = track(() => todos.value.filter((t: any) => !t.done).length);
	const toggle = (id: number) => { todos.value = todos.value.map((t: any) => (t.id === id ? { ...t, done: !t.done } : t)); };
	const remove = (id: number) => { todos.value = todos.value.filter((t: any) => t.id !== id); };
	<div class="todo">
		<input class="new" type="text" placeholder="What needs doing?" aria-label="New todo" />
		<ul class="list">
			@for (const todo of visible.value; key todo.id) {
				<li class={todo.done ? 'done' : ''}>
					<input type="checkbox" checked={todo.done} onChange={() => toggle(todo.id)} />
					<span>{todo.text}</span>
					<button type="button" onClick={() => remove(todo.id)}>{'x'}</button>
				</li>
			}
		</ul>
		<p class="count">{left.value + ' items left'}</p>
		<div class="filters">
			@for (const name of ['all', 'active', 'done']; key name) {
				<button type="button" class={filter.value === name ? 'active' : ''} onClick={() => { filter.value = name; }}>{name}</button>
			}
		</div>
	</div>
}

mount(App, { target: document.getElementById('app')! });
flushSync();

const run = (fn: () => void) => { fn(); flushSync(); };
(window as any).bench = {
	add: (text: string) => run(() => { todos.value = todos.value.concat({ id: nextId++, text, done: false }); }),
	toggle: (id: number) => run(() => { todos.value = todos.value.map((t: any) => (t.id === id ? { ...t, done: !t.done } : t)); }),
	remove: (id: number) => run(() => { todos.value = todos.value.filter((t: any) => t.id !== id); }),
	setFilter: (name: string) => run(() => { filter.value = name; }),
	clearDone: () => run(() => { todos.value = todos.value.filter((t: any) => !t.done); }),
	count: () => todos.value.length,
	nextText: todoText,
};
(window as any).__mounted = performance.now();
