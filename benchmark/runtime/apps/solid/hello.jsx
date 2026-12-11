import { render } from "solid-js/web";

render(() => <p>hello</p>, document.getElementById("app"));
window.bench = {};
window.__mounted = performance.now();
