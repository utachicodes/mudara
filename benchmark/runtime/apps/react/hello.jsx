import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

flushSync(() => createRoot(document.getElementById("app")).render(<p>hello</p>));
window.bench = {};
window.__mounted = performance.now();
