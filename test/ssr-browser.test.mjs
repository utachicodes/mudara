// Server render, then hydrate, in real Chrome: `npm run test:browser`.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { main } from "../cli/main.mjs";
import * as api from "../dist/index.js";
import { renderToString } from "../dist/server.js";

const repo = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

let browser;
let server;
let base;

before(async () => {
  browser = await chromium.launch(process.env.MUDARA_CHROME ? { executablePath: process.env.MUDARA_CHROME } : { channel: "chrome" });
  server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname));
    const file = join(repo, path.endsWith("/") ? `${path}index.html` : path);
    try {
      if (!file.startsWith(repo) || !/^\/(dist|examples\/ssr)\//.test(path)) throw new Error("outside");
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});

/** Open the prerendered example. With `hold`, the client script is replaced by an empty one. */
async function open({ hold }) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  if (hold) {
    await page.route("**/examples/ssr/client.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: "" }),
    );
  }
  await page.goto(`${base}/examples/ssr/index.html`);
  return { page, errors };
}

/** Run the real client entry, as if it had just finished loading. */
const runClient = (page) => page.evaluate(() => import("/examples/ssr/client.js?late").then(() => undefined));

async function eventually(check, message = "condition") {
  const deadline = Date.now() + 8000;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${message}${last ? `: ${last}` : ""}`);
}

const markers = (page) => page.locator("#app [data-mh]").count();
const items = (page) =>
  page.locator("#app .todo-row").evaluateAll((rows) => rows.map((row) => row.querySelector(".md-checkbox__label").textContent));

test("hydration keeps the server's elements, adds nothing, and leaves no markers behind", async () => {
  const { page, errors } = await open({ hold: true });
  const before = await page.evaluate(() => {
    const app = document.getElementById("app");
    let n = 0;
    for (const element of app.querySelectorAll("*")) element.__kept = n++;
    window.__removed = [];
    window.__added = [];
    new MutationObserver((records) => {
      for (const record of records) {
        window.__removed.push(...[...record.removedNodes].map((node) => node.nodeName));
        window.__added.push(...[...record.addedNodes].map((node) => node.nodeName));
      }
    }).observe(app, { childList: true, subtree: true });
    return {
      elements: n,
      rows: app.querySelectorAll(".todo-row").length,
      text: app.textContent,
      markers: app.querySelectorAll("[data-mh]").length,
    };
  });
  assert.equal(before.rows, 3);
  assert.ok(before.markers > 20, "the server markup carries markers before hydration");

  // Before hydration the page is inert: toggling a checkbox does not update the counter.
  await page.locator("#todo-2").check({ force: true });
  assert.match(await page.locator("#app p.md-text").first().textContent(), /2 of 3 left/);
  await page.locator("#todo-2").uncheck({ force: true });

  await runClient(page);
  await eventually(async () => (await markers(page)) === 0, "markers to be removed");
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)));

  const after = await page.evaluate(() => {
    const app = document.getElementById("app");
    const kept = [...app.querySelectorAll("*")].map((element) => element.__kept);
    const walker = document.createTreeWalker(app, NodeFilter.SHOW_COMMENT);
    const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode.data);
    return {
      kept,
      comments,
      rows: app.querySelectorAll(".todo-row").length,
      text: app.textContent,
      removed: window.__removed,
      added: window.__added,
    };
  });
  assert.deepEqual(after.kept, Array.from({ length: before.elements }, (_, i) => i), "every element is the server's own element");
  assert.deepEqual(after.comments, [], "no marker comments remain");
  assert.equal(after.rows, 3, "no duplicate content");
  assert.equal(after.text, before.text, "the visible text is unchanged");
  assert.ok(after.removed.every((name) => name === "#comment"), `only markers were removed: ${after.removed}`);
  assert.ok(after.added.every((name) => name === "#text"), `no element was added: ${after.added}`);
  assert.deepEqual(errors, []);
  await page.close();
});

test("after hydration the app is live: type, add, toggle, filter, remove", async () => {
  const { page, errors } = await open({ hold: true });
  await runClient(page);
  await eventually(async () => (await markers(page)) === 0, "hydration");
  const remaining = page.locator("#app p.md-text").first();

  await page.locator("#new-task").fill("Buy <b>milk</b>");
  await page.getByRole("button", { name: "Add task" }).click();
  await eventually(async () => (await items(page)).length === 4, "the new item");
  assert.equal((await items(page)).at(-1), "Buy <b>milk</b>", "text stays text");
  assert.equal(await page.locator("#app b").count(), 0);
  assert.equal(await page.locator("#new-task").inputValue(), "", "the input was cleared");
  await eventually(async () => /3 of 4 left/.test(await remaining.textContent()), "the counter");

  await page.locator("#todo-2").check();
  await eventually(async () => /2 of 4 left/.test(await remaining.textContent()), "the counter after toggling");
  await eventually(async () => (await page.locator("#app .md-badge").count()) === 2, "the done badge");

  await page.locator("#filter").selectOption("done");
  await eventually(async () => (await items(page)).length === 2, "the done filter");
  assert.deepEqual(await items(page), ["Read the SSR guide", "Hydrate this page"]);
  await page.locator("#filter").selectOption("all");
  await eventually(async () => (await items(page)).length === 4, "all items again");

  await page.getByRole("button", { name: "Remove Hydrate this page" }).click();
  await eventually(async () => (await items(page)).length === 3, "the removal");
  assert.ok(!(await items(page)).includes("Hydrate this page"));
  assert.equal(await markers(page), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test("the example hydrates on its own when the client script loads normally", async () => {
  const { page, errors } = await open({ hold: false });
  await eventually(async () => (await markers(page)) === 0, "hydration");
  await page.locator("#new-task").fill("Natural load");
  await page.getByRole("button", { name: "Add task" }).click();
  await eventually(async () => (await items(page)).includes("Natural load"), "the new item");
  assert.equal((await items(page)).length, 4);
  assert.deepEqual(errors, []);
  await page.close();
});

test("the hydrated page passes the audit", async () => {
  const { page } = await open({ hold: false });
  await eventually(async () => (await markers(page)) === 0, "hydration");
  const issues = await page.evaluate(async () => {
    const { auditUI } = await import("/dist/index.js");
    return auditUI(document.getElementById("app"));
  });
  assert.deepEqual(issues, []);
  await page.close();
});

test("mudara audit passes on the example page through the CLI", async () => {
  let out = "";
  const code = await main(["audit", "examples/ssr/index.html", "--format", "json"], { out: (t) => (out += t), err: () => {} });
  const report = JSON.parse(out);
  assert.equal(code, 0, out);
  assert.deepEqual(report.summary, { targets: 1, error: 0, warning: 0 });
});

// Mismatch cases: the server renders `server`, the client hydrates `client`.
const CASES = [
  {
    name: "a different tag",
    server: ({ h }) => h("div", {}, h("p", "same")),
    client: ({ h }) => h("div", {}, h("section", "same")),
    kind: "tag",
    includes: ["expected: <section>", "found:    <p>", "div#root > div > p", "node #0"],
  },
  {
    name: "different text",
    server: ({ h }) => h("p", "hello"),
    client: ({ h }) => h("p", "world"),
    kind: "text",
    includes: ['expected: text "world"', 'found:    text "hello"', "div#root > p > #text"],
  },
  {
    name: "an extra server node",
    server: ({ h }) => [h("p", "a"), h("p", "b")],
    client: ({ h }) => [h("p", "a")],
    kind: "unclaimed-server-node",
    includes: ["the client never created this node", "div#root > p:nth-child(2)", "<p>", "server rendered more nodes"],
  },
  {
    name: "a missing server node",
    server: ({ h }) => [h("p", "a")],
    client: ({ h }) => [h("p", "a"), h("p", "b")],
    kind: "extra-client-node",
    includes: ["expected: <p>", "the server markup has no node #2", "created more nodes than the server rendered", "div#root > p > #text"],
  },
  {
    name: "a list item added on the client shifts every later node",
    server: ({ h }) => h("ul", {}, h("li", "a")),
    client: ({ h }) => h("ul", {}, h("li", "a"), h("li", "b")),
    kind: "tag",
    includes: ["expected: <li>", "found:    <ul>", "added or removed earlier"],
  },
  {
    name: "a wrong initial state",
    server: ({ h, text }) => h("p", {}, text(() => "count 1")),
    client: ({ h, text }) => h("p", {}, text(() => "count 2")),
    kind: "text",
    includes: ['expected: text "count 2"', 'found:    text "count 1"', "div#root > p > #text"],
  },
  {
    name: "a branch that differs (when)",
    server: ({ h, when }) => h("div", {}, when(() => true, () => h("b", "on"), () => h("i", "off"))),
    client: ({ h, when }) => h("div", {}, when(() => false, () => h("b", "on"), () => h("i", "off"))),
    kind: "tag",
    includes: ["expected: <i>", "found:    <b>"],
  },
  {
    name: "markup the HTML parser rewrote",
    server: ({ h }) => h("table", {}, h("tr", {}, h("td", "x"))),
    client: ({ h }) => h("table", {}, h("tr", {}, h("td", "x"))),
    kind: "structure",
    includes: ["inside <table>", "inside <tbody> in the server markup", "<tr> without a <tbody>"],
  },
];

async function tryHydrate(page, html, clientSource) {
  return page.evaluate(
    async ({ html, clientSource }) => {
      document.body.innerHTML = `<div id="root">${html}</div>`;
      const api = await import("/dist/index.js");
      const { hydrate } = await import("/dist/hydrate.js");
      const render = eval(`(${clientSource})`);
      const root = document.getElementById("root");
      try {
        hydrate(root, () => render(api));
        return { ok: true };
      } catch (error) {
        const { name, message, kind, index, path, expected, found, snippet, hint } = error;
        return { ok: false, name, message, kind, index, path, expected, found, snippet, hint, text: root.textContent };
      }
    },
    { html, clientSource },
  );
}

for (const mismatch of CASES) {
  test(`a mismatch fails with a useful HydrationError: ${mismatch.name}`, async () => {
    const { page } = await open({ hold: true });
    const html = renderToString(() => mismatch.server(api));
    const result = await tryHydrate(page, html, mismatch.client.toString());
    assert.equal(result.ok, false, "hydration must not succeed");
    assert.equal(result.name, "HydrationError");
    assert.equal(result.kind, mismatch.kind, result.message);
    for (const part of mismatch.includes) assert.ok(result.message.includes(part), `message should include ${JSON.stringify(part)}:\n${result.message}`);
    assert.match(result.message, /Date\.now\(\)/, "the hint names the usual causes");
    assert.ok(result.message.includes("path:") && result.message.includes("server html:"));
    assert.ok(result.path.startsWith("div#root"));
    assert.ok(result.snippet.length > 0 && !result.snippet.includes("data-mh"), "the snippet is readable HTML");
    await page.close();
  });
}

test("a failed hydration leaves the server's text readable", async () => {
  const { page } = await open({ hold: true });
  const html = renderToString(() => api.h("p", {}, api.text(() => "count 1")));
  const result = await tryHydrate(page, html, `({ h, text }) => h("p", {}, text(() => "count 2"))`);
  assert.equal(result.kind, "text");
  assert.equal(result.text, "count 1");
  await page.close();
});

test("hydrating an element with no server markup says so", async () => {
  const { page } = await open({ hold: true });
  const result = await tryHydrate(page, "<p>plain html</p>", `({ h }) => h("p", "plain html")`);
  assert.equal(result.kind, "no-server-markup");
  assert.ok(result.message.includes("div#root has no data-mh or <!--mh:N--> markers"));
  assert.ok(result.message.includes("use mount() instead"));
  await page.close();
});
