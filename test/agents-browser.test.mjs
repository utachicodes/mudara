import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import test from "node:test";

import { main } from "../cli/main.mjs";

// The numbers in docs/agents.md section 3 are claims. This replays the walkthrough
// so they cannot drift from what the tools really do.

async function run(...argv) {
  const out = { text: "", err: "" };
  const code = await main(argv, { out: (t) => (out.text += t), err: (t) => (out.err += t) });
  return { code, ...out };
}

test("the demo app walkthrough in docs/agents.md is true, step by step", async () => {
  const dir = await mkdtemp(join(process.cwd(), ".agents-test-"));
  const copy = relative(process.cwd(), join(dir, "index.html"));
  try {
    await copyFile("examples/agent-demo/index.html", join(dir, "index.html"));

    // 1. Audit: 4 errors and 6 warnings.
    const first = await run("audit", copy, "--format", "json", "--fail-on", "warning");
    assert.equal(first.code, 1);
    const initial = JSON.parse(first.text);
    assert.deepEqual(initial.summary, { targets: 1, error: 4, warning: 6 });
    assert.deepEqual(
      [...new Set(initial.targets[0].issues.map((i) => i.code))].sort(),
      ["control-label", "focus-outline-removed", "font-size-off-scale", "heading-order", "img-alt", "no-em-dash", "select-chevron-space", "text-contrast", "touch-target-size"],
    );

    // 2. Dry run: three edits, six hints, nothing written.
    const original = await readFile(join(dir, "index.html"), "utf8");
    const dry = JSON.parse((await run("fix", copy, "--format", "json")).text);
    assert.equal(dry.files[0].status, "would-fix");
    assert.equal(dry.files[0].fixes.length, 3);
    assert.equal(dry.files[0].hints.length, 6);
    assert.deepEqual(dry.files[0].hints.map((h) => h.code).sort(), ["control-label", "font-size-off-scale", "heading-order", "img-alt", "no-em-dash", "text-contrast"]);
    assert.equal(await readFile(join(dir, "index.html"), "utf8"), original);

    // 3. Write: two errors and four warnings are left.
    await run("fix", copy, "--write");
    const afterFix = JSON.parse((await run("audit", copy, "--format", "json")).text);
    assert.deepEqual(afterFix.summary, { targets: 1, error: 2, warning: 4 });

    // 4. The by-hand fixes the guide lists.
    let html = await readFile(join(dir, "index.html"), "utf8");
    html = html
      .replace("<img src=", '<img alt="Team avatar placeholder" src=')
      .replace('<input type="text" placeholder="Name of the digest">', '<label for="digest">Name of the digest</label>\n      <input id="digest" type="text">')
      .replace("<h3>Notifications</h3>", "<h2>Notifications</h2>")
      .replace(".muted { color: #b8c0cc; }", ".muted { color: #52606d; }")
      .replace("Quarterly digest — sent on the first Monday.", "Quarterly digest: sent on the first Monday.")
      .replace("font-size: 15px", "font-size: 16px");
    await writeFile(join(dir, "index.html"), html);

    // 5. Clean, at a desktop and a phone width.
    for (const width of ["1280", "390"]) {
      const final = await run("audit", copy, "--fail-on", "warning", "--width", width);
      assert.equal(final.code, 0, `width ${width}\n${final.text}`);
      assert.match(final.text, /No issues in 1 target\./);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
