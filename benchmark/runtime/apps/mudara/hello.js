import { h, mount } from "mudara";

mount(document.getElementById("app"), () => h("p", null, "hello"));
window.bench = {};
window.__mounted = performance.now();
