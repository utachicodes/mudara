import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import test, { after, before } from "node:test";

import { chromium } from "playwright-core";
import { build } from "vite";

import { main } from "../cli/main.mjs";

const FRAMEWORKS = ["react", "vue", "svelte"];
const repo = process.cwd();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

let out;
let browser;
let server;
let base;

async function audit(fw, page, ...extra) {
  const captured = { out: "", err: "" };
  const code = await main(
    ["audit", join(out, fw, page), "--serve", join(out, fw), "--no-config", "--fail-on", "warning", ...extra],
    { out: (t) => (captured.out += t), err: (t) => (captured.err += t), ask: null },
  );
  return { code, ...captured };
}

before(async () => {
  out = await mkdtemp(join(tmpdir(), "mudara-frameworks-"));
  for (const fw of FRAMEWORKS) {
    const root = join(repo, "templates", fw);
    await build({ root, configFile: join(root, "vite.config.js"), logLevel: "silent", build: { outDir: join(out, fw), emptyOutDir: true } });
  }
  // Serves the built templates, and the core library at /__core/ for the markup comparison.
  server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname));
    const file = path.startsWith("/__core/") ? join(repo, "dist", path.slice(8)) : join(out, path);
    try {
      if ((await stat(file)).isDirectory()) throw new Error("directory");
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  server?.close();
  await rm(out, { recursive: true, force: true });
});

for (const fw of FRAMEWORKS) {
  test(`${fw}: the template builds and its screen passes the audit, and it really rendered`, async () => {
    const result = await audit(fw, "index.html", "--format", "json");
    assert.equal(result.code, 0, result.out + result.err);
    assert.deepEqual(JSON.parse(result.out).summary, { targets: 1, error: 0, warning: 0 });
    // A clean audit of an empty page proves nothing.
    for (const selector of ["h1", "#task-name", "#task-priority", "button"]) {
      assert.equal((await audit(fw, "index.html", "--root", selector)).code, 0, `${selector} is on the ${fw} page`);
    }
  });

  test(`${fw}: the seeded broken variant is caught, rule by rule`, async () => {
    const result = await audit(fw, "broken.html", "--format", "json");
    assert.equal(result.code, 1);
    const codes = [...new Set(JSON.parse(result.out).targets[0].issues.map((issue) => issue.code))].sort();
    assert.deepEqual(codes, [
      "control-label",
      "focus-outline-removed",
      "font-size-off-scale",
      "heading-order",
      "img-alt",
      "no-em-dash",
      "select-chevron-space",
      "touch-target-size",
    ]);
  });

  test(`${fw}: the screen works, and its markup matches the core primitives`, async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.goto(`${base}/${fw}/index.html`);
      await page.waitForSelector("#task-name");

      // Same screen from the core primitives, compared as a tree of tags, classes and ARIA wiring.
      const same = await page.evaluate(async () => {
        const core = await import("/__core/index.js");
        const expected = core.Stack({ gap: "16px" }, [
          core.Heading({ level: 1 }, "New task"),
          core.Field({ label: "Task name", htmlFor: "task-name" }, core.TextInput({ id: "task-name" })),
          core.Field(
            { label: "Priority", htmlFor: "task-priority" },
            core.Select({
              id: "task-priority",
              options: [
                { value: "low", label: "Low priority" },
                { value: "normal", label: "Normal priority" },
                { value: "high", label: "High priority, needs a reviewer today" },
              ],
            }),
          ),
          core.Button({ variant: "primary" }, "Save task"),
        ]);
        const KEEP = ["role", "for", "type", "id", "aria-describedby", "aria-invalid", "aria-hidden", "data-align", "hidden"];
        const shape = (node) => {
          if (node.nodeType === 3) return node.textContent.trim() || null;
          if (node.nodeType !== 1) return null;
          const attrs = {};
          for (const name of KEEP) if (node.hasAttribute(name)) attrs[name] = node.hasAttribute(name) && node.getAttribute(name) === "" && name === "hidden" ? true : node.getAttribute(name);
          const style = (node.getAttribute("style") ?? "").replace(/[\s;]/g, "");
          return {
            tag: node.tagName.toLowerCase(),
            class: [...node.classList].sort().join(" "),
            attrs,
            style,
            children: [...node.childNodes].map(shape).filter((child) => child !== null),
          };
        };
        const actual = document.querySelector("main").firstElementChild;
        return { actual: shape(actual), expected: shape(expected) };
      });
      assert.deepEqual(same.actual, same.expected, `${fw} markup differs from the core primitives`);

      // And it is live: typing and clicking go through the framework's own state.
      await page.fill("#task-name", "Buy milk");
      await page.selectOption("#task-priority", "high");
      await page.click("text=Save task");
      await page.waitForSelector("text=Saved: Buy milk");
      assert.equal(await page.inputValue("#task-priority"), "high");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}

test("the adapters expose the same component names as the core primitives", async () => {
  const names = (module) => Object.keys(module).filter((key) => /^[A-Z]/.test(key)).sort();
  const core = await import("../dist/index.js");
  const react = await import("../adapters/react/index.js");
  const vue = await import("../adapters/vue/index.js");
  const shared = ["Badge", "Button", "Card", "Checkbox", "EmptyState", "Field", "Heading", "Select", "Stack", "Text", "TextInput", "Textarea"];
  for (const name of shared) assert.ok(typeof core[name] === "function", `core ${name}`);
  assert.deepEqual(names(react), shared);
  assert.deepEqual(names(vue), shared);
  const svelte = (await readFile(join(repo, "adapters/svelte/index.js"), "utf8")).match(/as (\w+) }/g).map((m) => m.slice(3, -2)).sort();
  assert.deepEqual(svelte, shared);
});
