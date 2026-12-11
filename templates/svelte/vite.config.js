import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// Inside the Mudara checkout these templates point at the local build, so they run before Mudara is
// installed. In your own project, delete this block and `npm install mudara`.
const repo = fileURLToPath(new URL("../../", import.meta.url));
const local = existsSync(resolve(repo, "adapters/svelte/index.js"));
const alias = local
  ? [
      { find: "mudara/svelte", replacement: resolve(repo, "adapters/svelte/index.js") },
      { find: "mudara/styles.css", replacement: resolve(repo, "dist/styles.css") },
    ]
  : [];

export default {
  base: "./",
  plugins: [svelte()],
  resolve: { alias },
  // Two pages: the clean screen, and a broken variant that the audit must catch.
  build: { rollupOptions: { input: { index: "index.html", broken: "broken.html" } } },
};
