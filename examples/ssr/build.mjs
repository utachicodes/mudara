// Prerender the app to a static index.html: `node examples/ssr/build.mjs`.
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { prerender } from "../../dist/server.js";
import { App, initialState } from "./app.js";

export function renderPage() {
  const initial = initialState();
  const body = prerender(() => App(initial), { state: initial });
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Mudara SSR todos</title>
    <link rel="stylesheet" href="../../dist/styles.css" />
    <style>
      body { margin: 0; padding: 24px; font-family: var(--md-font-sans); background: var(--md-surface); color: var(--md-text, #1f2933); }
      #app { max-width: 560px; margin: 0 auto; }
      .todo-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
      .todo-row { display: flex; align-items: center; gap: 12px; justify-content: space-between; }
    </style>
  </head>
  <body>
    <div id="app">${body}</div>
    <script type="module" src="./client.js"></script>
  </body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(new URL("./index.html", import.meta.url), renderPage());
  console.log("Wrote examples/ssr/index.html");
}
