// Runs in real Chrome through playwright-core: `npm run test:browser`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

const repo = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

let browser;
let server;
let base;

before(async () => {
  browser = await chromium.launch(process.env.MUDARA_CHROME ? { executablePath: process.env.MUDARA_CHROME } : { channel: "chrome" });
  server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname));
    const file = join(repo, path.endsWith("/") ? `${path}index.html` : path);
    try {
      if (!file.startsWith(repo) || !/^\/(dist|playground)\//.test(path)) throw new Error("outside");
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

async function open(path = "/playground/", viewport = { width: 1280, height: 800 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${base}${path}`);
  return { page, errors };
}

/** The playground with the panel open, through its own button. */
async function withPanel(viewport) {
  const session = await open("/playground/", viewport);
  await session.page.locator("#open-devtools").click();
  await session.page.locator("[data-mudara-devtools] .panel:not([hidden])").waitFor();
  return session;
}

const panel = (page) => page.locator("[data-mudara-devtools] .panel");

test("the panel opens on the playground and shows the demo state tree", async () => {
  const { page, errors } = await withPanel();
  const tree = page.locator('[data-mudara-devtools] [role="tree"]');
  await tree.waitFor();
  const text = await tree.innerText();
  for (const expected of ["ui", "draft", "filter", '"all"', "priority", '"normal"', "todos", "Array(3)"]) {
    assert.ok(text.includes(expected), `the tree should show ${expected}:\n${text}`);
  }
  assert.equal(await page.locator("#open-devtools").getAttribute("aria-pressed"), "true");
  assert.deepEqual(errors, []);
  await page.close();
});

test("the state tree follows live changes made by the app", async () => {
  const { page } = await withPanel();
  const tree = page.locator('[data-mudara-devtools] [role="tree"]');
  await page.locator("#new-task").fill("Write the devtools tests");
  await page.waitForFunction(() => document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector('[role="tree"]').innerText.includes("Write the devtools tests"));
  await page.getByRole("button", { name: "Add task" }).click();
  await page.waitForFunction(() => document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector('[role="tree"]').innerText.includes("Array(4)"));
  // Expand todos and see the new item, including a nested change made from the page.
  await tree.locator('[data-path="ui/todos"]').click();
  await tree.locator('[data-path="ui/todos/3"]').click();
  await page.waitForFunction(() => document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector('[role="tree"]').innerText.includes("Write the devtools tests"));
  await page.locator("#task-filter").selectOption("done");
  await page.waitForFunction(() => document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector('[role="tree"]').innerText.includes('"done"'));
  // The expanded branch stays open across updates.
  assert.equal(await tree.locator('[data-path="ui/todos"]').getAttribute("aria-expanded"), "true");
  await page.close();
});

async function openAudit(page) {
  await page.locator("[data-mudara-devtools] #tab-audit").click();
  await page.locator("[data-mudara-devtools] .issues li").first().waitFor();
}

const chipCount = async (page, name) => Number((await page.locator(`[data-mudara-devtools] [data-key="filter-${name}"]`).innerText()).match(/\d+/)[0]);
const rows = (page) => page.locator("[data-mudara-devtools] .issues > li");

test("the audit tab lists the broken example's issues and the severity filter changes the count", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  const all = await chipCount(page, "all");
  const errors = await chipCount(page, "error");
  const warnings = await chipCount(page, "warning");
  assert.ok(errors > 0 && warnings > 0, "the broken example has both errors and warnings");
  assert.equal(errors + warnings, all);
  assert.equal(await rows(page).count(), all);

  const text = await page.locator("[data-mudara-devtools] .issues").innerText();
  for (const code of ["control-label", "select-chevron-space", "focus-outline-removed"]) assert.ok(text.includes(code), `missing ${code}`);
  assert.match(text, /Fix: /);
  assert.match(text, /select#broken-status/);

  // Every issue the panel lists belongs to the intentionally broken example.
  const outside = await page.evaluate(async () => {
    const { auditWithElements } = await import("/dist/index.js");
    return auditWithElements(document.body).filter((item) => !item.element?.closest("#broken-example")).length;
  });
  assert.equal(outside, 0);

  await page.locator('[data-mudara-devtools] [data-key="filter-error"]').click();
  assert.equal(await rows(page).count(), errors);
  assert.ok((await page.locator("[data-mudara-devtools] .issues .sev.warning").count()) === 0);
  await page.locator('[data-mudara-devtools] [data-key="filter-warning"]').click();
  assert.equal(await rows(page).count(), warnings);
  assert.ok((await page.locator("[data-mudara-devtools] .issues .sev.error").count()) === 0);
  await page.locator('[data-mudara-devtools] [data-key="filter-all"]').click();
  assert.equal(await rows(page).count(), all);
  await page.close();
});

/** The bounding box of the element the row at `index` points to, found independently of the panel. */
async function elementBox(page, key) {
  return page.evaluate(async (wanted) => {
    const { auditWithElements } = await import("/dist/index.js");
    // A key ends in #n for the nth issue with the same code, selector and message.
    const [, base, nth] = /^(.*?)(?:#(\d+))?$/s.exec(wanted);
    const found = auditWithElements(document.body).filter(({ issue }) => `${issue.code}|${issue.selector ?? ""}|${issue.message}` === base)[Number(nth ?? 1) - 1];
    const box = found.element.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  }, key);
}

const highlightBox = (page) =>
  page.evaluate(() => {
    const node = document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector(".highlight");
    if (node.hidden) return null;
    const box = node.getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  });

// The page can still be settling (a scroll-in animation, a late font), so wait up to two
// seconds for the highlight to match the element instead of sampling once.
async function expectHighlightOn(page, key, message) {
  let actual;
  let expected;
  for (let attempt = 0; attempt < 40; attempt++) {
    actual = await highlightBox(page);
    expected = await elementBox(page, key);
    if (actual && ["x", "y", "width", "height"].every((f) => Math.abs(actual[f] - expected[f]) <= 2)) return;
    await page.waitForTimeout(50);
  }
  assertClose(actual, expected, message);
}

function assertClose(actual, expected, message) {
  assert.ok(actual, `${message}: no highlight`);
  for (const field of ["x", "y", "width", "height"]) {
    assert.ok(Math.abs(actual[field] - expected[field]) <= 2, `${message}: ${field} ${actual[field]} vs ${expected[field]}`);
  }
}

test("selecting an issue highlights its element, and the highlight follows scroll and resize", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  assert.equal(await highlightBox(page), null, "nothing is highlighted before a selection");

  const count = Math.min(await rows(page).count(), 4);
  const seen = new Set();
  for (let index = 0; index < count; index++) {
    const button = rows(page).nth(index).locator("button.issue");
    const key = await button.getAttribute("data-key");
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    seen.add(key.split("|")[1]);
    await expectHighlightOn(page, key, `issue ${key}`);
  }
  assert.ok(seen.size > 1, "different issues point at different elements");

  // Follow scroll.
  const key = await rows(page).nth(0).locator("button.issue").getAttribute("data-key");
  await rows(page).nth(0).locator("button.issue").click();
  const before = await highlightBox(page);
  await page.evaluate(() => window.scrollBy(0, 120));
  await page.waitForFunction((top) => {
    const node = document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector(".highlight");
    return Math.abs(node.getBoundingClientRect().top - top) > 50;
  }, before.y);
  await expectHighlightOn(page, key, "after scrolling");

  // Follow resize.
  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForTimeout(100);
  await expectHighlightOn(page, key, "after resizing");

  // Select again to clear.
  await rows(page).nth(0).locator("button.issue").click();
  assert.equal(await highlightBox(page), null);
  await page.close();
});

test("the highlight follows a layout shift that is not a scroll or a resize, and stops working when deselected", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  // An element of our own in normal flow, so the shift is deterministic. The first issue on
  // the page can be a fixed or sticky element, which relative positioning does not move.
  await page.evaluate(() => {
    const p = document.createElement("p");
    p.className = "shifty";
    p.style.fontSize = "15px";
    p.textContent = "Shift me";
    document.body.append(p);
  });
  const button = page.locator('[data-mudara-devtools] button.issue[data-key*="|p.shifty|"]');
  await button.waitFor();
  await button.click();
  const key = await button.getAttribute("data-key");
  await expectHighlightOn(page, key, "before the shift");

  // Move the element without scrolling or resizing, the way a late font, an image or an
  // animation does.
  const before = await highlightBox(page);
  await page.evaluate(() => {
    const target = document.querySelector(".shifty");
    target.style.position = "relative";
    target.style.top = "37px";
  });
  await page.waitForFunction((top) => {
    const node = document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector(".highlight");
    return !node.hidden && Math.abs(node.getBoundingClientRect().top - top - 37) <= 2;
  }, before.y);
  await expectHighlightOn(page, key, "after a layout shift");

  // Deselect: no animation frames are requested by the panel any more.
  await button.click();
  assert.equal(await highlightBox(page), null);
  const frames = await page.evaluate(
    () =>
      new Promise((done) => {
        let count = 0;
        const original = window.requestAnimationFrame;
        window.requestAnimationFrame = (callback) => {
          count++;
          return original.call(window, callback);
        };
        setTimeout(() => {
          window.requestAnimationFrame = original;
          done(count);
        }, 300);
      }),
  );
  assert.equal(frames, 0, "the panel does not poll when nothing is highlighted");
  await page.close();
});

test("two identical issues can be told apart: selecting the second highlights the second element", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  await page.evaluate(() => {
    for (const label of ["first", "second"]) {
      const p = document.createElement("p");
      p.className = "dup";
      p.style.fontSize = "15px";
      p.textContent = `Duplicate ${label}`;
      document.body.append(p);
    }
  });
  const keys = () =>
    page.evaluate(() =>
      [...document.querySelector("[data-mudara-devtools]").shadowRoot.querySelectorAll("button.issue")]
        .map((b) => b.dataset.key)
        .filter((key) => key.includes("|p.dup|")),
    );
  await page.waitForFunction(
    () => [...document.querySelector("[data-mudara-devtools]").shadowRoot.querySelectorAll("button.issue")].filter((b) => b.dataset.key.includes("|p.dup|")).length >= 2,
  );
  const [first, second] = await keys();
  assert.notEqual(first, second, "the two rows have different keys");
  await page.locator(`[data-mudara-devtools] button.issue[data-key="${second}"]`).click();
  const target = await page.evaluate(() => {
    const box = document.querySelectorAll(".dup")[1].getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  });
  assertClose(await highlightBox(page), target, "the second duplicate");
  await page.close();
});

test("the highlight box is pointer-events none and does not block the page", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  await rows(page).nth(0).locator("button.issue").click();
  const style = await page.evaluate(() => getComputedStyle(document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector(".highlight")).pointerEvents);
  assert.equal(style, "none");
  await page.close();
});

test("the panel is keyboard operable: tabs, issue selection and Escape", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  const first = rows(page).nth(0).locator("button.issue");
  await first.focus();
  await page.keyboard.press("Enter");
  assert.equal(await first.getAttribute("aria-pressed"), "true");
  assert.ok(await highlightBox(page));
  await page.keyboard.press("Escape");
  assert.equal(await first.getAttribute("aria-pressed"), "false");
  assert.equal(await highlightBox(page), null);
  assert.ok(await panel(page).isVisible(), "the first Escape only clears the highlight");
  // Arrow keys move between tabs.
  await page.locator("[data-mudara-devtools] #tab-audit").focus();
  await page.keyboard.press("ArrowLeft");
  assert.equal(await page.locator("[data-mudara-devtools] #tab-state").getAttribute("aria-selected"), "true");
  await page.keyboard.press("Escape");
  assert.equal(await panel(page).isVisible(), false);
  assert.equal(await page.locator("#open-devtools").getAttribute("aria-pressed"), "false");
  await page.close();
});

test("an issue with no element is listed and says it cannot be highlighted", async () => {
  const { page } = await open("/playground/");
  await page.evaluate(async () => {
    const { installDevtools } = await import("/dist/devtools/index.js");
    window.__dt = installDevtools({ audit: { required: [{ selector: "#does-not-exist", message: "The page needs a does-not-exist element." }] } });
    window.__dt.open();
  });
  await page.locator("[data-mudara-devtools] #tab-audit").click();
  const row = page.locator("[data-mudara-devtools] .issues li", { hasText: "does-not-exist" });
  await row.waitFor();
  assert.equal(await row.locator("button").count(), 0, "it is not a button");
  assert.match(await row.innerText(), /No element to highlight/);
  await page.close();
});

test("the audit reruns when the page changes", async () => {
  const { page } = await withPanel();
  await openAudit(page);
  const before = await chipCount(page, "all");
  await page.evaluate(() => {
    const bad = document.createElement("button");
    bad.id = "added-late";
    bad.style.cssText = "height:20px;display:block";
    bad.textContent = "Tiny";
    document.getElementById("broken-example").append(bad);
  });
  await page.waitForFunction((n) => {
    const chip = document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector('[data-key="filter-all"]');
    return Number(chip.textContent.match(/\d+/)[0]) > n;
  }, before);
  await page.close();
});

for (const width of [1280, 390]) {
  test(`the panel passes Mudara's own audit and fits at ${width}px`, async () => {
    const { page } = await withPanel({ width, height: 800 });
    for (const view of ["state", "audit"]) {
      await page.locator(`[data-mudara-devtools] #tab-${view}`).click();
      if (view === "audit") {
        await rows(page).nth(0).locator("button.issue").click();
        await page.locator('[data-mudara-devtools] [data-key="filter-all"]').focus();
      }
      const result = await page.evaluate(async () => {
        const { auditUI } = await import("/dist/index.js");
        const shadow = document.querySelector("[data-mudara-devtools]").shadowRoot;
        const node = shadow.querySelector(".panel");
        const box = node.getBoundingClientRect();
        const issues = auditUI(node).map((issue) => `${issue.code}: ${issue.message} (${issue.selector})`);
        const small = [...shadow.querySelectorAll("button")].filter((button) => button.offsetParent && button.getBoundingClientRect().height < 43.5).map((button) => button.textContent);
        const unnamed = [...shadow.querySelectorAll("button")].filter((button) => !(button.getAttribute("aria-label") || button.textContent.trim())).length;
        const overflowing = [node, ...node.querySelectorAll("*")].filter((item) => item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).overflowX !== "auto").map((item) => item.className);
        return { issues, small, unnamed, overflowing, fits: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight, page: document.documentElement.scrollWidth <= innerWidth };
      });
      assert.deepEqual(result.issues, [], `${view} tab audit`);
      assert.deepEqual(result.small, [], "controls at least 44px tall");
      assert.equal(result.unnamed, 0);
      assert.deepEqual(result.overflowing, []);
      assert.ok(result.fits, "the panel fits the viewport");
    }
    await page.close();
  });
}

test("a visible focus ring appears on keyboard focus", async () => {
  const { page } = await withPanel();
  const outline = await page.evaluate(() => {
    const shadow = document.querySelector("[data-mudara-devtools]").shadowRoot;
    return getComputedStyle(shadow.querySelector(".close")).outlineStyle;
  });
  assert.equal(outline, "none", "no ring until focused");
  await page.locator("[data-mudara-devtools] .close").focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => {
    const shadow = document.querySelector("[data-mudara-devtools]").shadowRoot;
    const style = getComputedStyle(shadow.activeElement);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  assert.equal(focused.style, "solid");
  assert.ok(focused.width >= 2);
  await page.close();
});

test("auditing the whole page with the panel open reports nothing caused by the panel", async () => {
  const { page } = await open("/playground/");
  const run = () =>
    page.evaluate(async () => {
      const { auditUI } = await import("/dist/index.js");
      const summarize = (root) => auditUI(root).map((issue) => `${issue.code}|${issue.selector}|${issue.message}`);
      return { body: summarize(document.body), html: summarize(document.documentElement) };
    });
  const without = await run();
  await page.locator("#open-devtools").click();
  await page.locator("[data-mudara-devtools] [role=tree]").waitFor();
  await page.locator("[data-mudara-devtools] #tab-audit").click();
  await rows(page).nth(0).locator("button.issue").click();
  const withPanelOpen = await run();
  assert.deepEqual(withPanelOpen.body, without.body);
  assert.deepEqual(withPanelOpen.html, without.html);
  // The panel's own list excludes anything inside the panel too.
  assert.equal(
    await page.evaluate(() => document.querySelector("[data-mudara-devtools]").shadowRoot.querySelector(".issues").innerText.includes("[data-mudara-devtools]")),
    false,
  );
  await page.close();
});

test("a page that never installs devtools has no host, no globals, and never fetches the module", async () => {
  const session = await browser.newPage();
  const requested = [];
  session.on("request", (request) => requested.push(request.url()));
  const baseline = await session.goto(`${base}/playground/`).then(() => session.evaluate(() => Object.getOwnPropertyNames(window)));
  await session.waitForLoadState("networkidle");
  assert.equal(await session.locator("[data-mudara-devtools]").count(), 0);
  assert.deepEqual(baseline.filter((name) => /devtools/i.test(name)), []);
  assert.deepEqual(requested.filter((url) => /devtools/i.test(url)), []);
  await session.close();
});

test("the core bundle contains no devtools code", () => {
  const files = ["index.js", "dom.js", "ui.js", "audit.js", "reactivity.js"];
  const index = readFileSync(join(repo, "dist", "index.js"), "utf8");
  for (const specifier of index.matchAll(/from "\.\/([^"]+)"/g)) assert.ok(files.includes(specifier[1]), `index.js reaches ${specifier[1]}`);
  for (const file of files) {
    const text = readFileSync(join(repo, "dist", file), "utf8");
    assert.doesNotMatch(text, /devtools/i, `${file} mentions devtools`);
  }
  assert.doesNotMatch(readFileSync(join(repo, "src", "reactivity.ts"), "utf8"), /devtools/i);
});

test("destroy removes the host, listeners, observers and leaves no globals", async () => {
  const { page } = await open("/playground/");
  const report = await page.evaluate(async () => {
    const before = new Set(Object.getOwnPropertyNames(window));
    const listeners = new Map();
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    const observers = new Set();
    const Original = window.MutationObserver;
    EventTarget.prototype.addEventListener = function (type, fn, opts) {
      if (this === window) listeners.set(`${type}`, (listeners.get(`${type}`) ?? 0) + 1);
      return add.call(this, type, fn, opts);
    };
    EventTarget.prototype.removeEventListener = function (type, fn, opts) {
      if (this === window) listeners.set(`${type}`, (listeners.get(`${type}`) ?? 0) - 1);
      return remove.call(this, type, fn, opts);
    };
    window.MutationObserver = class extends Original {
      constructor(callback) {
        super(callback);
        observers.add(this);
      }
      disconnect() {
        observers.delete(this);
        super.disconnect();
      }
    };
    const { installDevtools } = await import("/dist/devtools/index.js");
    const { state } = await import("/dist/index.js");
    const tools = installDevtools({ states: { a: state({ n: 1 }) } });
    tools.open();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const during = { hosts: document.querySelectorAll("[data-mudara-devtools]").length, observers: observers.size };
    tools.destroy();
    await new Promise((resolve) => setTimeout(resolve, 400));
    // Methods after destroy are harmless.
    tools.open();
    tools.track("b", {});
    tools.refresh();
    EventTarget.prototype.addEventListener = add;
    EventTarget.prototype.removeEventListener = remove;
    window.MutationObserver = Original;
    const added = [...Object.getOwnPropertyNames(window)].filter((name) => !before.has(name));
    return {
      during,
      hosts: document.querySelectorAll("[data-mudara-devtools]").length,
      html: document.documentElement.outerHTML.includes("data-mudara-devtools"),
      observers: observers.size,
      leaked: [...listeners].filter(([, n]) => n !== 0),
      added,
    };
  });
  assert.equal(report.during.hosts, 1);
  assert.ok(report.during.observers > 0);
  assert.equal(report.hosts, 0);
  assert.equal(report.html, false);
  assert.equal(report.observers, 0);
  assert.deepEqual(report.leaked, []);
  assert.deepEqual(report.added, []);
  await page.close();
});

test("installing twice replaces the first panel instead of stacking", async () => {
  const { page } = await open("/playground/");
  const hosts = await page.evaluate(async () => {
    const { installDevtools } = await import("/dist/devtools/index.js");
    installDevtools().open();
    installDevtools().open();
    return document.querySelectorAll("[data-mudara-devtools]").length;
  });
  assert.equal(hosts, 1);
  await page.close();
});

test("a cyclic state and a 10,000 item array render quickly and truncate", async () => {
  const { page } = await open("/playground/");
  const result = await page.evaluate(async () => {
    const { installDevtools } = await import("/dist/devtools/index.js");
    const { state } = await import("/dist/index.js");
    const cyclic = state({ name: "loop", list: [] });
    cyclic.self = cyclic;
    cyclic.list.push(cyclic);
    const big = state({ items: Array.from({ length: 10_000 }, (_, index) => ({ id: index })) });
    const started = performance.now();
    const tools = installDevtools({ states: { cyclic, big } });
    tools.open();
    const shadow = document.querySelector("[data-mudara-devtools]").shadowRoot;
    shadow.querySelector('[data-path="cyclic/self"]');
    const click = (path) => shadow.querySelector(`[data-path="${path}"]`)?.click();
    await new Promise((resolve) => setTimeout(resolve, 120));
    click("big/items");
    await new Promise((resolve) => setTimeout(resolve, 120));
    // Change the huge array while the panel watches it.
    big.items.push({ id: 10_000 });
    big.items[0].id = -1;
    await new Promise((resolve) => setTimeout(resolve, 150));
    const text = shadow.querySelector("#view-state").innerText;
    const elapsed = performance.now() - started;
    const rowsDrawn = shadow.querySelectorAll("#view-state li").length;
    return { elapsed, text, rowsDrawn, untouched: big.items.length, first: big.items[0].id };
  });
  assert.ok(result.elapsed < 3000, `took ${result.elapsed}ms`);
  assert.match(result.text, /\[circular reference\]/);
  assert.match(result.text, /Array\(10001\)/);
  assert.match(result.text, /and 9901 more/);
  assert.ok(result.rowsDrawn < 400, `drew ${result.rowsDrawn} rows`);
  assert.equal(result.untouched, 10_001, "inspection did not change the state");
  assert.equal(result.first, -1);
  await page.close();
});

test("inspecting state creates no dependencies in the app", async () => {
  const { page } = await open("/playground/");
  const runs = await page.evaluate(async () => {
    const { installDevtools } = await import("/dist/devtools/index.js");
    const { state, effect } = await import("/dist/index.js");
    const store = state({ a: 1, nested: { b: 2 } });
    let count = 0;
    effect(() => {
      count += 1;
      void store.a;
    });
    const tools = installDevtools({ states: { store } });
    tools.open();
    tools.refresh();
    await new Promise((resolve) => setTimeout(resolve, 100));
    store.nested.b = 3; // the panel watches this; the app's own effect must not rerun
    await new Promise((resolve) => setTimeout(resolve, 100));
    return count;
  });
  assert.equal(runs, 1);
  await page.close();
});
