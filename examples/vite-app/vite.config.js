import { fileURLToPath } from "node:url";

import mudara from "../../vite-plugin/index.mjs";

// In your own project: `import mudara from "mudara/vite"` and add `mudara()` to plugins.
// The alias below exists only because this example lives inside the Mudara repository,
// where the package is not installed in node_modules.
const dist = (file) => fileURLToPath(new URL(`../../dist/${file}`, import.meta.url));

export default {
  plugins: [mudara()],
  resolve: { alias: { mudara: dist("index.js") } },
};
