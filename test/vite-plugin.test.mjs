import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";
import { build, createLogger, createServer } from "vite";

import mudara, { formatReport, resolveOptions } from "../vite-plugin/index.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const dist = join(repo, "dist", "index.js");
let browser;
const cleanups = [];

before(async () => {
  browser = await chromium.launch(process.env.MUDARA_CHROME ? { executablePath: process.env.MUDARA_CHROME } : { channel: "chrome" });
});
after(async () => {
  await browser.close();
  for (const cleanup of cleanups) await cleanup();
});

/** A dev server on a temp copy of the example app, with its terminal output captured. */
async function dev(plugins, { copy = true, files = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "mudara-vite-"));
  await cp(join(repo, "examples/vite-app"), dir, { recursive: true, filter: (source) => !source.endsWith("vite.config.js") });
  for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
  const logs = [];
  const logger = createLogger("info", { allowClearScreen: false });
  for (const level of ["info", "warn", "error"]) logger[level] = (message) => logs.push(`${level}: ${message}`);
  const server = await createServer({
    root: dir,
    configFile: false,
    customLogger: logger,
    plugins,
    resolve: { alias: { mudara: dist } },
    server: { host: "127.0.0.1", port: 0, strictPort: false, fs: { allow: [dir, repo] } },
    optimizeDeps: { noDiscovery: true },
  });
  await server.listen();
  cleanups.push(async () => {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, logs, server, url: server.resolvedUrls.local[0].replace(/\/$/, "") };
}

const badge = (page) => page.locator("[data-mudara-overlay] .badge");
const waitLog = async (logs, pattern, timeout = 15000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = logs.find((line) => pattern.test(line));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no log matched ${pattern}\n${logs.join("\n")}`);
};

test("the example app shows audit feedback in the overlay, the terminal and the JSON endpoint, with no wiring", async () => {
  const { logs, url } = await dev([mudara({ delay: 50 })]);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(url);
    await badge(page).waitFor();
    assert.match(await badge(page).textContent(), /Mudara: \d+ issues?/);

    // Overlay: the badge opens a list with each rule and its fix, and is reachable by keyboard.
    await badge(page).click();
    const items = page.locator("[data-mudara-overlay] li");
    assert.ok((await items.count()) >= 5);
    const text = await page.locator("[data-mudara-overlay] .panel").innerText();
    for (const code of ["img-alt", "heading-order", "no-em-dash", "control-label", "touch-target-size"]) assert.match(text, new RegExp(code));
    assert.match(text, /Fix:/);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("[data-mudara-overlay] .panel").count(), 0);

    // Terminal.
    const report = await waitLog(logs, /\[mudara\] \/: \d+ errors?, \d+ warnings?/);
    assert.match(report, /^warn:/, "errors are logged as warnings");
    const all = logs.join("\n");
    assert.match(all, /img-alt on img/);
    assert.match(all, /Add alt=/, "the fix line is printed");

    // JSON endpoint.
    const json = await (await fetch(`${url}/__mudara/report`)).json();
    assert.ok(json.pages["/"].issues.some((issue) => issue.code === "img-alt"));
    assert.equal(json.pages["/"].width, 1280);
  } finally {
    await page.close();
  }
});

test("saving a fix reruns the audit and the feedback goes clean", async () => {
  const { dir, logs, url } = await dev([mudara({ delay: 50 })]);
  const page = await browser.newPage();
  try {
    await page.goto(url);
    await badge(page).waitFor();
    assert.match(await badge(page).textContent(), /issues?/);
    await writeFile(
      join(dir, "src/main.js"),
      `document.getElementById("app").innerHTML = '<h1>Team settings</h1><label for="n">Name</label><input id="n" type="text"><button type="button" style="min-height: 44px">Save</button>';\n`,
    );
    await page.waitForFunction(() => document.querySelector("[data-mudara-overlay]")?.shadowRoot?.querySelector(".badge")?.textContent.includes("no issues"), null, { timeout: 15000 });
    await waitLog(logs, /\[mudara\] \/: clean/);
  } finally {
    await page.close();
  }
});

test("a DOM change reruns the audit without a reload", async () => {
  const { logs, url } = await dev([mudara({ delay: 50, ignore: ["img-alt", "heading-order", "no-em-dash", "control-label", "touch-target-size"] })]);
  const page = await browser.newPage();
  try {
    await page.goto(url);
    await badge(page).waitFor();
    assert.match(await badge(page).textContent(), /no issues/);
    await page.evaluate(() => {
      document.body.insertAdjacentHTML("beforeend", `<a href="/x" style="display:inline-block;height:10px">Go</a><p style="font-size: 26px">late</p>`);
    });
    await page.waitForFunction(() => /\d+ issue/.test(document.querySelector("[data-mudara-overlay]")?.shadowRoot?.querySelector(".badge")?.textContent ?? ""), null, { timeout: 15000 });
    await waitLog(logs, /font-size-off-scale|touch-target-size/);
  } finally {
    await page.close();
  }
});

const TEAM_CONFIG = `export default { customRules: [{ code: "team-h1", severity: "error", check(root) { return [...root.querySelectorAll("h1")].map((element) => ({ message: "the team rule saw an h1", element })); } }] };\n`;

test("a team config in the project is picked up, custom rules included, and config: false ignores it", async () => {
  const withConfig = await dev([mudara({ delay: 50 })], { files: { "mudara.config.mjs": TEAM_CONFIG } });
  const page = await browser.newPage();
  await page.goto(withConfig.url);
  await waitLog(withConfig.logs, /team-h1 on h1/);
  assert.match(await badge(page).textContent(), /issues?/);
  const report = await (await fetch(`${withConfig.url}/__mudara/report`)).json();
  assert.ok(report.pages["/"].issues.some((issue) => issue.code === "team-h1" && issue.severity === "error"));
  await page.close();

  const ignored = await dev([mudara({ delay: 50, config: false })], { files: { "mudara.config.mjs": TEAM_CONFIG } });
  const second = await browser.newPage();
  await second.goto(ignored.url);
  await waitLog(ignored.logs, /\[mudara\] \//);
  assert.ok(!ignored.logs.join("\n").includes("team-h1"), "config: false means the default audit");
  await second.close();
});

test("ignore, terminal: false and overlay: false each do only what they say", async () => {
  const quiet = await dev([mudara({ delay: 50, terminal: false })]);
  let page = await browser.newPage();
  await page.goto(quiet.url);
  await badge(page).waitFor();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(quiet.logs.filter((line) => line.includes("[mudara]")).length, 0, "terminal: false prints nothing");
  assert.ok((await (await fetch(`${quiet.url}/__mudara/report`)).json()).pages["/"], "but the endpoint still has the report");
  await page.close();

  const noOverlay = await dev([mudara({ delay: 50, overlay: false, ignore: ["img-alt"] })]);
  page = await browser.newPage();
  await page.goto(noOverlay.url);
  await waitLog(noOverlay.logs, /\[mudara\] \//);
  assert.equal(await page.locator("[data-mudara-overlay]").count(), 0, "overlay: false adds no overlay");
  assert.ok(!noOverlay.logs.join("\n").includes("img-alt"), "ignored rules are not reported");
  await page.close();
});

test("when disabled, or not configured, nothing is injected and nothing runs", async () => {
  for (const plugins of [[], [mudara({ enabled: false })]]) {
    const { url } = await dev(plugins);
    const html = await (await fetch(`${url}/`)).text();
    assert.ok(!/virtual:mudara|__x00__/.test(html), "no script is injected");
    const client = await fetch(`${url}/@id/__x00__virtual:mudara-client`);
    assert.ok(!(await client.text()).includes("auditUI"), "the client module is not served");
    const page = await browser.newPage();
    await page.goto(url);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await page.locator("[data-mudara-overlay]").count(), 0);
    await page.close();
    const endpoint = await fetch(`${url}/__mudara/report`);
    assert.ok(!(endpoint.headers.get("content-type") ?? "").includes("json"), "no endpoint");
  }
});

test("MUDARA_DISABLE=1 turns it off without editing the config", () => {
  process.env.MUDARA_DISABLE = "1";
  try {
    assert.equal(resolveOptions({}).enabled, false);
    assert.equal(mudara().transformIndexHtml, undefined);
  } finally {
    delete process.env.MUDARA_DISABLE;
  }
});

test("a production build contains nothing from the plugin", async () => {
  const dir = await mkdtemp(join(tmpdir(), "mudara-vite-build-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  await cp(join(repo, "examples/vite-app"), dir, { recursive: true, filter: (source) => !source.endsWith("vite.config.js") });
  await build({ root: dir, configFile: false, logLevel: "silent", plugins: [mudara()], build: { outDir: join(dir, "out"), emptyOutDir: true } });
  for (const file of await readdir(join(dir, "out"), { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const content = await readFile(join(file.parentPath, file.name), "utf8");
    assert.ok(!/virtual:mudara|data-mudara|auditUI|__mudara/.test(content), `${file.name} must not contain the plugin`);
  }
});

test("options are validated, so a typo fails loudly", () => {
  assert.throws(() => resolveOptions({ overlays: true }), /unknown option "overlays"/);
  assert.throws(() => resolveOptions({ delay: -1 }), /delay must be a whole number/);
  assert.throws(() => resolveOptions({ ignore: "img-alt" }), /ignore must be an array/);
  assert.throws(() => resolveOptions({ enabled: "yes" }), /enabled must be true or false/);
  assert.throws(() => resolveOptions({ root: "" }), /root must be a CSS selector/);
  assert.throws(() => resolveOptions([]), /options must be an object/);
  assert.deepEqual(resolveOptions({}).ignore, []);
});

test("the terminal format is compact and capped", () => {
  const issues = Array.from({ length: 12 }, (_, i) => ({ code: `rule-${i}`, severity: i < 2 ? "error" : "warning", selector: "p", fix: "do it" }));
  const text = formatReport({ page: "/a", width: 390, summary: { error: 2, warning: 10 }, issues }, 3);
  assert.match(text, /^\[mudara\] \/a: 2 errors, 10 warnings \(390px\)/);
  assert.equal(text.split("\n").filter((line) => line.includes("rule-")).length, 3);
  assert.match(text, /and 9 more/);
  assert.match(formatReport({ page: "/", width: 1280, summary: { error: 0, warning: 0 }, issues: [] }, 3), /\/: clean/);
});

test("the injected client stays small", async () => {
  const size = (await readFile(join(repo, "vite-plugin/client.js"))).length;
  assert.ok(size < 12000, `client.js is ${size} bytes`);
});
