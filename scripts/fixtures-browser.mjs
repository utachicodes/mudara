// Run the fixture corpus in a real browser, so layout rules can be checked.
//
//   npm run fixtures:browser            human-readable report, exits 1 on any failure
//   npm run fixtures:browser -- --json  machine-readable report
//
// Uses playwright-core with the locally installed Chrome (GitHub's Ubuntu
// runners ship it). Set MUDARA_CHROME to a Chrome or Chromium binary to use
// another one. Every fixture runs here, including those marked
// `requires: layout`, at a fixed 1280x800 viewport.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

import { checkKnownRules, compareFixture, loadFixtures, printSummary, summarize } from "./fixtures.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const HARNESS = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><link rel="stylesheet" href="/dist/styles.css" /></head>
  <body style="margin: 0; padding: 24px"><div id="host"></div></body>
</html>`;

function serve() {
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname));
    if (path === "/harness") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(HARNESS);
      return;
    }
    const file = join(root, path);
    if (!file.startsWith(root) || !(path.startsWith("/dist/") || path.startsWith("/benchmark/"))) {
      response.writeHead(404).end();
      return;
    }
    try {
      const body = await readFile(file);
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

/**
 * Open the harness page and hand it to `use`. The page has mudara/styles.css
 * loaded and an empty #host; `window.mudara` is the built library.
 */
export async function withHarness(use) {
  const server = await serve();
  const { port } = server.address();
  const browser = await chromium.launch(
    process.env.MUDARA_CHROME ? { executablePath: process.env.MUDARA_CHROME } : { channel: "chrome" },
  );
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`http://127.0.0.1:${port}/harness`);
    await page.evaluate(async () => {
      window.mudara = await import("/dist/index.js");
    });
    return await use(page);
  } finally {
    await browser.close();
    server.close();
  }
}

export async function runBrowserFixtures(fixtures) {
  return withHarness(async (page) => {
    const rules = await page.evaluate(() => [...window.mudara.AUDIT_RULES]);
    const results = [];
    for (const fixture of fixtures) {
      checkKnownRules(fixture, rules);
      const issues = await page.evaluate((html) => {
        const host = document.getElementById("host");
        host.innerHTML = html;
        window.scrollTo(0, 0);
        const found = window.mudara.auditUI(host);
        host.replaceChildren();
        return found;
      }, fixture.html);
      results.push(compareFixture(fixture, issues));
    }
    return summarize(results, rules);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  printSummary(await runBrowserFixtures(await loadFixtures()));
}
