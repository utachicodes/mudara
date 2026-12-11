// Write one small page per gallery example: gallery/<id>/index.html. The pages are
// committed, so the dev server and the CLI audit them like any other file, and a
// test fails if one is missing or out of date.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { EXAMPLES } from "../gallery/examples.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

export function pageFor(example) {
  const lessons = example.patterns.map((line) => `          <li>${escape(line)}</li>`).join("\n");
  const broken = example.broken ? " stage--broken" : "";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escape(example.title)} | Mudara examples</title>
    <meta name="description" content="${escape(example.summary)}" />
    <link rel="icon" type="image/svg+xml" href="/playground/favicon.svg" />
    <link rel="stylesheet" href="/dist/styles.css" />
    <link rel="stylesheet" href="/gallery/gallery.css" />
  </head>
  <body data-example="${example.id}">
    <a class="skip" href="#main">Skip to content</a>
    <header class="bar">
      <a class="brand" href="/">mudara</a>
      <nav aria-label="Primary">
        <a href="/gallery/">Examples</a>
        <a href="https://github.com/utachicodes/mudara#readme">Docs</a>
        <a href="https://github.com/utachicodes/mudara">GitHub</a>
      </nav>
    </header>
    <main class="page" id="main">
      <a class="back" href="/gallery/">All examples</a>
      <p class="eyebrow">${escape(example.kind)}</p>
      <p class="lede">${escape(example.summary)}</p>
      <div class="toolbar">
        <div id="audit-status" role="status" aria-live="polite"></div>
        <div class="actions">
          <button class="md-button md-button--primary" type="button" id="copy-source">Copy source</button>
          <a class="card-link" id="source-link" href="https://github.com/utachicodes/mudara">View on GitHub</a>
        </div>
      </div>
      <p class="eyebrow" id="copy-note" role="status"></p>
      <section class="stage${broken}" id="example" aria-label="Live example"></section>
      <ul id="found" class="lessons" hidden aria-label="What the audit found"></ul>
      <section class="section">
        <h2>What it shows</h2>
        <ul class="lessons">
${lessons}
        </ul>
      </section>
      <section class="section">
        <h2>Source</h2>
        <details class="source" id="source-details">
          <summary>Show the source</summary>
          <pre tabindex="0"><code id="source-code"></code></pre>
        </details>
      </section>
      <noscript><p>The example is rendered with JavaScript. Its source is linked above.</p></noscript>
    </main>
    <footer class="footer">Mudara is MIT licensed.</footer>
    <script type="module" src="/gallery/page.js"></script>
  </body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const example of EXAMPLES) {
    const dir = join(root, "gallery", example.id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.html"), pageFor(example));
  }
  console.log(`wrote ${EXAMPLES.length} example pages`);
}
