// Open each target in Chrome and run the audit inside the page.

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { serializeOptions } from "../config/index.mjs";

export class RuntimeError extends Error {}

const here = fileURLToPath(new URL(".", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function startServer(root, overrides) {
  const server = createServer(async (request, response) => {
    let path;
    try {
      path = normalize(decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname));
    } catch {
      response.writeHead(400).end();
      return;
    }
    let file = join(root, path);
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      if (!overrides?.has(file) && (await stat(file)).isDirectory()) file = join(file, "index.html");
      const body = overrides?.has(file) ? overrides.get(file) : await readFile(file);
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => done(server));
  });
}

/** The audit source, stripped of its module syntax so it can run in any page. */
async function auditScript() {
  const source = await readFile(join(here, "..", "dist", "audit.js"), "utf8").catch(() => {
    throw new RuntimeError("dist/audit.js is missing. Run `npm run build` first.");
  });
  return `${source.replace(/^export /gm, "")}\nwindow.__mudaraAudit = { auditUI, auditWithElements };`;
}

async function loadChromium() {
  try {
    return (await import("playwright-core")).chromium;
  } catch {
    throw new RuntimeError("playwright-core is not installed. Run: npm install --save-dev playwright-core");
  }
}

async function launch(chromium, browser) {
  try {
    return await chromium.launch(browser ? { executablePath: browser } : { channel: "chrome" });
  } catch (error) {
    throw new RuntimeError(
      `could not start Chrome (${String(error.message).split("\n")[0]}). Install Chrome, or pass --browser <path> or set MUDARA_CHROME.`,
    );
  }
}

/**
 * Audit every target. Returns `[{ target, url, issues }]` in order (`url` is null for files).
 * Internal options for the fixer: `overrides` (a Map of absolute file path to the text
 * to serve instead) and `withSource` (each issue also carries `src`, the index of its
 * start tag in the source, or null). Throws
 * RuntimeError for anything that stops the run: a missing file, a page that
 * will not load, a root selector that matches nothing.
 */
export async function auditTargets(targets, options) {
  const servers = new Map();
  // Close the local servers however the run ends. A server left listening keeps the
  // process alive, so a failed run would print its error and then never exit.
  try {
    return await auditWithServers(targets, options, servers);
  } finally {
    for (const server of servers.values()) server.close();
  }
}

async function auditWithServers(targets, options, servers) {
  const resolved = [];
  for (const target of targets) {
    if (/^https?:\/\//i.test(target)) {
      resolved.push({ target, openUrl: target, url: target });
      continue;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) {
      throw new RuntimeError(`unsupported target "${target}". Use http(s) URLs or HTML file paths.`);
    }
    const file = resolve(target);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() && !options.overrides?.has(file)) throw new RuntimeError(`file not found: ${target}`);
    const cwd = process.cwd();
    const inside = file === cwd || file.startsWith(cwd + sep);
    const root = options.serve ? resolve(options.serve) : inside ? cwd : resolve(file, "..");
    const within = relative(root, file);
    if (within.startsWith("..")) throw new RuntimeError(`${target} is outside the --serve directory ${root}`);
    if (!servers.has(root)) servers.set(root, await startServer(root, options.overrides));
    const { port } = servers.get(root).address();
    resolved.push({
      target,
      openUrl: `http://127.0.0.1:${port}/${within.split(sep).map(encodeURIComponent).join("/")}`,
      url: null,
    });
  }

  const script = await auditScript();
  const chromium = await loadChromium();
  const browser = await launch(chromium, options.browser);
  try {
    const results = [];
    for (const { target, openUrl, url } of resolved) {
      const page = await browser.newPage({ viewport: { width: options.width, height: options.height } });
      try {
        const response = await page.goto(openUrl, { waitUntil: "load", timeout: 30000 }).catch((error) => {
          throw new RuntimeError(`could not open ${target}: ${String(error.message).split("\n")[0]}`);
        });
        if (response && response.status() >= 400) {
          throw new RuntimeError(`could not open ${target}: HTTP ${response.status()}`);
        }
        if (options.wait > 0) await page.waitForTimeout(options.wait);
        await page.addScriptTag({ content: script });
        const outcome = await page.evaluate(
          ({ root, exclude, withSource, audit }) => {
            // Custom rules arrive as source text; turn each back into a function in this page.
            const config = audit && {
              ...audit,
              customRules: audit.customRules?.map(({ code, severity, checkSource }) => ({
                code,
                severity,
                check: new Function(`return (${checkSource});`)(),
              })),
            };
            for (const selector of exclude) {
              for (const element of document.querySelectorAll(selector)) element.remove();
            }
            const element = document.querySelector(root);
            if (!element) return { missing: true };
            if (!withSource) return { issues: window.__mudaraAudit.auditUI(element, config) };
            // The fixer asks for each issue's start tag in the source (see cli/source.mjs).
            return {
              issues: window.__mudaraAudit.auditWithElements(element, config).map(({ issue, element: target }) => {
                const marker = target?.getAttribute("data-mudara-src");
                return { ...issue, src: marker === null || marker === undefined ? null : Number(marker) };
              }),
            };
          },
          {
            root: options.root,
            exclude: options.exclude,
            withSource: Boolean(options.withSource),
            audit: serializeOptions(options.auditConfig),
          },
        );
        if (outcome.missing) throw new RuntimeError(`--root "${options.root}" matched nothing in ${target}`);
        results.push({ target, url, issues: outcome.issues });
      } finally {
        await page.close();
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}

