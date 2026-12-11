import { flushSync, mount } from 'ripple';

function App() @{
	<p>{'hello'}</p>
}

mount(App, { target: document.getElementById('app')! });
flushSync();
(window as any).bench = {};
(window as any).__mounted = performance.now();
