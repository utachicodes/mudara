import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import test, { after, before } from "node:test";

import { chromium } from "playwright-core";

import { main } from "../cli/main.mjs";
import { EXAMPLES } from "../gallery/examples.js";

const repo = process.cwd();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
let server;
let browser;
let base;

before(async () => {
  server = createServer(async (request, response) => {
    let path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname));
    if (path.endsWith("/")) path += "index.html";
    try {
      const file = join(repo, path);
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

async function open(path, viewport = { width: 1280, height: 720 }) {
  const context = await browser.newContext({ viewport, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("requestfailed", (request) => problems.push(`failed ${request.url()}`));
  page.on("response", (response) => response.status() >= 400 && problems.push(`${response.status()} ${response.url()}`));
  await page.goto(base + path);
  await page.waitForFunction(() => document.documentElement.dataset.galleryReady === "true");
  return { page, context, problems };
}

const auditPage = (page, selector = "body") =>
  page.evaluate(async (root) => {
    const { auditUI } = await import("/dist/index.js");
    return auditUI(document.querySelector(root)).map((issue) => issue.code);
  }, selector);

test("the index lists every example with a live audit badge that says what the audit found", async () => {
  const { page, context, problems } = await open("/gallery/");
  const cards = await page.$$eval(".example-card", (list) =>
    list.map((card) => ({ id: card.dataset.example, audit: card.dataset.audit, codes: card.dataset.codes, status: card.querySelector("[data-status]").innerText })),
  );
  assert.deepEqual(cards.map((c) => c.id), EXAMPLES.map((e) => e.id));
  for (const example of EXAMPLES) {
    const card = cards.find((c) => c.id === example.id);
    assert.equal(card.audit, "expected", `${example.id}: ${card.status}`);
    if (example.broken) {
      assert.equal(card.codes, example.broken.rules.join(","));
      assert.match(card.status, /^Catches /);
    } else {
      assert.equal(card.codes, "");
      assert.equal(card.status, "Passes the audit");
    }
  }
  assert.deepEqual(problems, []);
  await context.close();
});

for (const example of EXAMPLES) {
  test(`${example.id}: the page renders the example, audits it live, links the source and copies it`, async () => {
    const { page, context, problems } = await open(`/gallery/${example.id}/`);
    assert.ok((await page.locator("#example h1").innerText()).length > 0, "the example rendered");
    assert.ok((await page.locator("#source-code").textContent()).length > 100, "the source is in the page (it is inside a closed details)");
    assert.equal(await page.locator("#source-link").getAttribute("href"), `https://github.com/utachicodes/mudara/blob/main/${example.source}`);

    const status = await page.locator("#audit-status").innerText();
    const found = await auditPage(page, "#example");
    if (example.broken) {
      assert.deepEqual([...new Set(found)].sort(), example.broken.rules);
      assert.match(status, /^Broken on purpose/);
      assert.ok((await page.locator("#found li").count()) >= 1, "it lists what the audit found");
    } else {
      assert.deepEqual(found, []);
      assert.match(status, /^Passes all 16 audit rules$/);
    }

    await page.getByRole("button", { name: "Copy source" }).click();
    await page.waitForFunction(() => document.getElementById("copy-note").textContent !== "");
    assert.equal(await page.locator("#copy-note").innerText(), "Copied to the clipboard.");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied, await page.locator("#source-code").textContent());
    assert.deepEqual(problems, []);
    await context.close();
  });
}

test("the mudara CLI audits each example's page the same way (--root #example)", async () => {
  for (const example of EXAMPLES) {
    const captured = { out: "", err: "" };
    const code = await main(
      ["audit", `gallery/${example.id}/index.html`, "--root", "#example", "--no-config", "--format", "json", "--fail-on", "warning"],
      { out: (t) => (captured.out += t), err: (t) => (captured.err += t), ask: null },
    );
    const report = JSON.parse(captured.out);
    const codes = [...new Set(report.targets[0].issues.map((issue) => issue.code))].sort();
    assert.deepEqual(codes, example.broken?.rules ?? [], example.id);
    assert.equal(code, example.broken ? 1 : 0, example.id);
  }
});

test("the gallery frame itself passes the audit at four widths, with nothing hidden off the side", async () => {
  const pages = ["/gallery/", ...EXAMPLES.filter((e) => !e.broken).map((e) => `/gallery/${e.id}/`)];
  for (const path of pages) {
    for (const width of [1280, 768, 390, 320]) {
      const { page, context } = await open(path, { width, height: 800 });
      assert.deepEqual(await auditPage(page), [], `${path} at ${width}px`);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(sideways, false, `${path} at ${width}px scrolls sideways`);
      await context.close();
    }
  }
});

test("no scrolling is needed to act: the status, Copy and the example are on the first screen at 1280x720", async () => {
  const { page, context } = await open("/gallery/orders-table/", { width: 1280, height: 720 });
  for (const locator of [page.locator("#audit-status"), page.getByRole("button", { name: "Copy source" }), page.locator("#source-link"), page.locator("#example h1")]) {
    const box = await locator.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= 720, "visible without scrolling");
  }
  await context.close();

  const index = await open("/gallery/", { width: 1280, height: 720 });
  const first = await index.page.locator(".example-card [data-open]").first().boundingBox();
  assert.ok(first && first.y + first.height <= 720, "the first Open link is on the first screen");
  await index.context.close();
});

test("support queue: search and filter the table, open a ticket, mark it resolved", async () => {
  const { page, context, problems } = await open("/gallery/support-queue/");
  const rows = page.locator("#example tbody tr");
  assert.equal(await rows.count(), 5);
  await page.getByLabel("Search").fill("invoice");
  assert.equal(await rows.count(), 1);
  assert.match(await page.locator("#example p", { hasText: "of 5 tickets" }).innerText(), /^1 of 5 tickets$/);
  await page.getByLabel("Search").fill("");
  await page.getByLabel("Status").selectOption("pending");
  assert.equal(await rows.count(), 2);

  await page.getByLabel("Search").fill("zzz");
  assert.equal(await rows.count(), 0);
  assert.match(await page.locator("#example .md-empty").innerText(), /No tickets match/);
  await page.getByLabel("Search").fill("");
  await page.getByLabel("Status").selectOption("all");

  assert.equal(await page.locator("#example h2").count(), 0, "no details panel until a ticket is opened");
  await page.getByRole("button", { name: "Open T-1042" }).click();
  assert.equal(await page.locator("#example h2").innerText(), "Ticket T-1042");
  await page.getByRole("button", { name: "Mark resolved" }).click();
  assert.equal(await page.getByRole("button", { name: "Mark resolved" }).isDisabled(), true);
  assert.equal(await rows.nth(0).locator(".md-badge").innerText(), "resolved");
  await page.getByRole("button", { name: "Close details" }).click();
  assert.equal(await page.locator("#example h2").count(), 0);

  // The screen still passes the audit after all of that.
  assert.deepEqual(await auditPage(page, "#example"), []);
  assert.deepEqual(problems, []);
  await context.close();
});
