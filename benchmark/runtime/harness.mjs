// Shared by the measurement script and the equivalence test: serve a built app, open it in
// Chrome, and read its DOM in a framework-neutral form.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

import { chromium } from "playwright-core";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

export function serve(root) {
  const server = createServer(async (request, response) => {
    let path = normalize(decodeURIComponent(new URL(request.url, "http://x").pathname));
    if (path.endsWith("/")) path += "index.html";
    try {
      const file = join(root, path);
      if ((await stat(file)).isDirectory()) throw new Error("dir");
      // Cross-origin isolation gives performance.now() microsecond resolution instead of 100us.
      response.writeHead(200, {
        "content-type": TYPES[extname(file)] ?? "application/octet-stream",
        "cache-control": "no-store",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
      });
      response.end(await readFile(file));
    } catch {
      response.writeHead(404).end();
    }
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

export function launch() {
  const args = ["--js-flags=--expose-gc", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"];
  return chromium.launch(process.env.MUDARA_CHROME ? { executablePath: process.env.MUDARA_CHROME, args } : { channel: "chrome", args });
}

/**
 * The DOM under #app as plain data: tags, the attributes that matter, checkbox and input state, and
 * text. Comments and empty text nodes are ignored, so the markers a framework leaves behind do not count.
 */
export function snapshotInPage() {
  const walk = (node) => {
    if (node.nodeType === 3) {
      const text = node.data;
      return text.trim() === "" ? null : text;
    }
    if (node.nodeType !== 1) return null;
    const attrs = {};
    for (const { name, value } of [...node.attributes].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      // An empty class attribute and no class attribute mean the same thing; frameworks differ on which they write.
      if (name === "class" && value === "") continue;
      // checked and value are compared as live state below. Frameworks differ on whether they also
      // write them as attributes, which does not change what a user sees or can do.
      if (["class", "type", "data-id", "placeholder", "aria-label", "role"].includes(name)) attrs[name] = value;
    }
    if (node.tagName === "INPUT") {
      attrs.checkedState = node.checked;
      if (node.type !== "checkbox") attrs.valueState = node.value;
    }
    const children = [];
    for (const child of node.childNodes) {
      const result = walk(child);
      if (result === null) continue;
      if (typeof result === "string" && typeof children[children.length - 1] === "string") children[children.length - 1] += result;
      else children.push(result);
    }
    return { tag: node.tagName.toLowerCase(), attrs, children };
  };
  return walk(document.getElementById("app"));
}
