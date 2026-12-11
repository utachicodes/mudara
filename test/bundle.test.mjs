// A client-only app must not pay for server rendering or hydration.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { build } from "vite";

const dist = fileURLToPath(new URL("../dist", import.meta.url));

async function bundle(source) {
  const dir = await mkdtemp(join(tmpdir(), "mudara-bundle-"));
  try {
    const entry = join(dir, "entry.js");
    await writeFile(entry, source.replaceAll("DIST", dist));
    const output = await build({
      root: dir,
      logLevel: "silent",
      build: { write: false, minify: true, rollupOptions: { input: entry } },
    });
    const chunk = (Array.isArray(output) ? output[0] : output).output.find((item) => item.type === "chunk");
    return { code: chunk.code, gzip: gzipSync(chunk.code, { level: 9 }).length };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Strings that only the server renderer or the hydration code contain.
const SERVER_ONLY = ["data-mh", "was created during the render", "is not a valid tag name", "mudara-state", "void element"];
const HYDRATE_ONLY = ["HydrationError", "Hydration mismatch", "mh:", "no-server-markup"];

test("a client-only app bundles none of the server or hydration code", async () => {
  const { code, gzip } = await bundle(`
    import { h, mount, state, when, each, Button, TextInput, bindValue } from "DIST/index.js";
    const s = state({ items: [], draft: "" });
    mount(document.body, () => h("div", {}, TextInput({ ...bindValue(s, "draft") }), Button({}, "Add"),
      when(() => s.items.length, () => h("ul", {}, each(() => s.items, (i) => h("li", i))))));
  `);
  for (const text of [...SERVER_ONLY, ...HYDRATE_ONLY]) assert.ok(!code.includes(text), `the client bundle contains ${JSON.stringify(text)}`);
  assert.ok(gzip < 3600, `a small app should stay small, got ${gzip} bytes gzipped`);
});

test("a hello world client bundle stays small", async () => {
  const { code, gzip } = await bundle(`import { h, mount } from "DIST/index.js"; mount(document.body, () => h("p", "hi"));`);
  for (const text of [...SERVER_ONLY, ...HYDRATE_ONLY]) assert.ok(!code.includes(text), text);
  // Measured at 1454 bytes gzipped with the SSR hooks in place, against 1394 without them.
  assert.ok(gzip < 1700, `hello world is ${gzip} bytes gzipped`);
});

test("the checks above can fail: the hydrate and server entries do carry those strings", async () => {
  const hydrate = await bundle(`import { hydrate } from "DIST/hydrate.js"; import { h } from "DIST/index.js"; hydrate(document.body, () => h("p"));`);
  for (const text of HYDRATE_ONLY) assert.ok(hydrate.code.includes(text), `the hydrate bundle should contain ${JSON.stringify(text)}`);
  const server = await bundle(`import { prerender } from "DIST/server.js"; import { h } from "DIST/index.js"; console.log(prerender(() => h("p"), { state: 1 }));`);
  for (const text of SERVER_ONLY) assert.ok(server.code.includes(text), `the server bundle should contain ${JSON.stringify(text)}`);
});
