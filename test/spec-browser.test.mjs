import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import test, { after, before } from "node:test";

import { chromium } from "playwright-core";

import { main } from "../cli/main.mjs";

const repo = process.cwd();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
let browser;
let server;
let base;

const page = (spec) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>spec</title>
<link rel="stylesheet" href="/dist/styles.css"></head><body><div id="app"></div>
<script type="module">
import { renderSpec } from "/dist/spec.js";
window.submitted = [];
window.actions = [];
window.cancelled = 0;
document.getElementById("app").append(renderSpec(${JSON.stringify(spec).replace(/</g, "\\u003c")}, {
  onSubmit: (values) => window.submitted.push(values),
  onCancel: () => window.cancelled++,
  onAction: (name, row) => window.actions.push([name, row]),
}));
window.ready = true;
</script></body></html>`;

before(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://x");
    if (url.pathname === "/__spec") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(page(JSON.parse(url.searchParams.get("json"))));
      return;
    }
    const file = join(repo, normalize(decodeURIComponent(url.pathname)));
    try {
      if ((await stat(file)).isDirectory()) throw new Error("dir");
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.MUDARA_CHROME ? { executablePath: process.env.MUDARA_CHROME } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  server?.close();
});

const examples = async () =>
  Promise.all(
    (await readdir(join(repo, "examples/specs")))
      .filter((n) => n.endsWith(".json"))
      .sort()
      .map(async (n) => [n, JSON.parse(await readFile(join(repo, "examples/specs", n), "utf8"))]),
  );

async function open(spec, width = 1280) {
  const tab = await browser.newPage({ viewport: { width, height: 800 } });
  await tab.goto(`${base}/__spec?json=${encodeURIComponent(JSON.stringify(spec))}`);
  await tab.waitForFunction(() => window.ready === true);
  return tab;
}

const run = async (argv) => {
  const captured = { out: "", err: "" };
  const code = await main(argv, { out: (t) => (captured.out += t), err: (t) => (captured.err += t), ask: null });
  return { code, ...captured };
};

test("each example renders its content, not an empty page", async () => {
  const expectations = {
    "task-form.json": async (tab) => {
      assert.equal(await tab.locator("h1").innerText(), "New task");
      assert.equal(await tab.locator("input, select, textarea").count(), 4);
      assert.equal(await tab.getByRole("button", { name: "Create task" }).count(), 1);
    },
    "settings.json": async (tab) => {
      assert.deepEqual(await tab.locator("h2").allInnerTexts(), ["General", "Notifications"]);
      assert.equal(await tab.locator("#workspace-name").inputValue(), "Northwind");
      assert.equal(await tab.locator("#mentions").isChecked(), true);
    },
    "orders-table.json": async (tab) => {
      assert.equal(await tab.locator("tbody tr").count(), 4);
      assert.deepEqual(await tab.locator("th").allInnerTexts(), ["Order", "Customer", "Status", "Total", "Actions"]);
      assert.equal(await tab.locator("th[scope=col]").count(), 5);
    },
    "ops-dashboard.json": async (tab) => {
      assert.equal(await tab.locator(".md-stat").count(), 4);
      assert.equal(await tab.locator(".md-list li").count(), 3);
    },
  };
  for (const [name, spec] of await examples()) {
    const tab = await open(spec);
    await expectations[name](tab);
    assert.equal(await tab.locator("h1").count(), 1, `${name} has exactly one h1`);
    await tab.close();
  }
});

test("every example passes the audit in the browser at four widths", async () => {
  for (const [name, spec] of await examples()) {
    for (const width of [1280, 768, 390, 320]) {
      const tab = await open(spec, width);
      const issues = await tab.evaluate(async () => (await import("/dist/audit.js")).auditUI(document.body));
      assert.deepEqual(issues.map((i) => `${i.code} ${i.selector}`), [], `${name} at ${width}px`);
      await tab.close();
    }
  }
});

test("mudara spec audit: all examples pass, exit 0, and the report names the spec files", async () => {
  const result = await run(["spec", "audit", "examples/specs/task-form.json", "examples/specs/orders-table.json", "--no-config", "--format", "json", "--fail-on", "warning"]);
  assert.equal(result.code, 0, result.out + result.err);
  const report = JSON.parse(result.out);
  assert.deepEqual(report.targets.map((t) => t.target), ["examples/specs/task-form.json", "examples/specs/orders-table.json"]);
  assert.equal(report.summary.error + report.summary.warning, 0);
});

test("mudara spec audit: an invalid spec is reported, never rendered, and exits 1", async () => {
  const result = await run(["spec", "audit", "test/fixtures-spec/bad.json", "examples/specs/settings.json", "--no-config", "--format", "json"]);
  assert.equal(result.code, 1);
  assert.match(result.err, /FAIL {2}test\/fixtures-spec\/bad\.json/);
  const report = JSON.parse(result.out);
  assert.deepEqual(report.targets.map((t) => t.target), ["examples/specs/settings.json"], "only the valid spec was audited");

  const onlyBad = await run(["spec", "audit", "test/fixtures-spec/bad.json", "--no-config"]);
  assert.equal(onlyBad.code, 1);
});

test("a form marks required fields, focuses the first, and submits only when complete", async () => {
  const spec = (await examples()).find(([n]) => n === "task-form.json")[1];
  const tab = await open(spec);
  await tab.getByRole("button", { name: "Create task" }).click();
  assert.equal(await tab.evaluate(() => window.submitted.length), 0);
  assert.match(await tab.locator("#name-error").innerText(), /Enter task name/);
  assert.equal(await tab.evaluate(() => document.activeElement.id), "name");
  assert.equal(await tab.locator("#name").getAttribute("aria-invalid"), "true");

  await tab.locator("#name").fill("Write the release notes");
  await tab.locator("#owner").selectOption("Jonas");
  await tab.locator("#urgent").check();
  await tab.getByRole("button", { name: "Create task" }).click();
  assert.deepEqual(await tab.evaluate(() => window.submitted), [
    { name: "Write the release notes", owner: "Jonas", notes: "", urgent: true },
  ]);
  assert.equal(await tab.locator("#name-error").isHidden(), true);

  await tab.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await tab.evaluate(() => window.cancelled), 1);
  await tab.close();
});

test("table action buttons are named per row and report which row was used", async () => {
  const spec = (await examples()).find(([n]) => n === "orders-table.json")[1];
  const tab = await open(spec);
  assert.equal(await tab.getByRole("button", { name: "View #1041" }).count(), 1);
  await tab.getByRole("button", { name: "View #1041" }).click();
  assert.deepEqual(await tab.evaluate(() => window.actions), [["View", { order: "#1041", customer: "Jonas Weber", status: "Processing", total: "$48.50" }]]);
  await tab.close();
});

test("an empty table shows the empty message instead of a table", async () => {
  const tab = await open({
    specVersion: 1, screen: "table", title: "Orders", columns: [{ key: "a", label: "A" }], rows: [],
    empty: { title: "No orders yet", description: "New orders show up here." },
  });
  assert.equal(await tab.locator("table").count(), 0);
  assert.match(await tab.locator(".md-empty").innerText(), /No orders yet/);
  await tab.close();
});

test("a maximum-size form (30 fields) and long copy still pass the audit at 320px", async () => {
  const fields = Array.from({ length: 30 }, (_, i) => ({
    type: i % 3 === 0 ? "select" : i % 3 === 1 ? "text" : "textarea",
    id: `field-${i}`,
    label: `A label that is as long as the schema allows it to be, number ${i}`.slice(0, 60),
    hint: "A hint that is as long as the schema allows it to be, which is quite long indeed, yes.".slice(0, 120),
    ...(i % 3 === 0 ? { options: ["An option with a rather long label that wraps on a phone", "Short"] } : {}),
  }));
  const spec = { specVersion: 1, screen: "form", title: "T".repeat(80), description: "D".repeat(280), fields, submit: { label: "S".repeat(30) } };
  const tab = await open(spec, 320);
  const issues = await tab.evaluate(async () => (await import("/dist/audit.js")).auditUI(document.body));
  assert.deepEqual(issues.map((i) => `${i.code} ${i.selector}`), []);
  await tab.close();
});
