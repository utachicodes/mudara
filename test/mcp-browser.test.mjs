import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { RULES } from "../mcp/rules.mjs";
import { loadFixtures } from "../scripts/fixtures.mjs";
import { auditTargets } from "../cli/run.mjs";

const bin = new URL("../bin/mudara-mcp.mjs", import.meta.url).pathname;
let client;
let dir;

async function put(name) {
  await copyFile(join("fixtures", `${name}.html`), join(dir, `${name}.html`));
  return `${name}.html`;
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "mudara-mcp-"));
  client = new Client({ name: "mudara-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin, "--base", dir], stderr: "pipe" }));
});
after(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

test("mudara_audit returns the stable audit report, validated against its output schema", async () => {
  const file = await put("missing-alt-text");
  const result = await client.callTool({ name: "mudara_audit", arguments: { targets: [file] } });
  assert.equal(result.isError, false);
  const report = result.structuredContent;
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.summary.error, 1);
  assert.equal(report.targets[0].issues[0].code, "img-alt");
  assert.match(result.content[0].text, /# Mudara audit/);

  const clean = await client.callTool({ name: "mudara_audit", arguments: { targets: [await put("clean-form")] } });
  assert.deepEqual(clean.structuredContent.summary, { targets: 1, error: 0, warning: 0 });
});

test("the project's team config applies to MCP audits, and a broken one is a tool error", async () => {
  const file = await put("missing-alt-text");
  const config = join(dir, "mudara.config.json");
  try {
    await writeFile(config, JSON.stringify({ rules: { "img-alt": "off" } }));
    const quiet = await client.callTool({ name: "mudara_audit", arguments: { targets: [file] } });
    assert.equal(quiet.isError, false);
    assert.equal(quiet.structuredContent.summary.error, 0, "the config switched the rule off");

    await writeFile(config, JSON.stringify({ rules: { "img-alt": "loud" } }));
    const broken = await client.callTool({ name: "mudara_audit", arguments: { targets: [file] } });
    assert.equal(broken.isError, true);
    assert.match(broken.content[0].text, /invalid mudara config/);
    assert.match(broken.content[0].text, /rules\.img-alt must be "off", "warning", or "error"/);
  } finally {
    await rm(config, { force: true });
  }
  const back = await client.callTool({ name: "mudara_audit", arguments: { targets: [file] } });
  assert.equal(back.structuredContent.summary.error, 1, "without the config the default audit is back");
});

test("a missing file is a tool error with the reason", async () => {
  const result = await client.callTool({ name: "mudara_audit", arguments: { targets: ["nope.html"] } });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /file not found/);
});

test("the dry run proposes with evidence and leaves the file alone; apply then fixes it", async () => {
  const file = await put("tiny-targets");
  const original = await readFile(join(dir, file), "utf8");

  const dry = await client.callTool({ name: "mudara_fix_dry_run", arguments: { files: [file] } });
  assert.equal(dry.isError, false);
  const [plan] = dry.structuredContent.files;
  assert.equal(dry.structuredContent.mode, "dry-run");
  assert.equal(plan.status, "would-fix");
  assert.equal(plan.verified, true, "the proposal was checked by rerunning the audit");
  assert.equal(plan.fixes.length, 2);
  assert.match(plan.fixes[0].before, /height: 24px/);
  assert.match(plan.fixes[0].after, /min-height: 44px/);
  assert.equal(await readFile(join(dir, file), "utf8"), original, "a dry run writes nothing");

  const applied = await client.callTool({ name: "mudara_fix_apply", arguments: { files: [file] } });
  assert.equal(applied.structuredContent.mode, "write");
  assert.equal(applied.structuredContent.files[0].status, "fixed");
  assert.notEqual(await readFile(join(dir, file), "utf8"), original);

  const after = await client.callTool({ name: "mudara_audit", arguments: { targets: [file] } });
  assert.deepEqual(after.structuredContent.summary, { targets: 1, error: 0, warning: 0 });
});

test("unsafe issues come back as hints with reasons, and the file is not touched", async () => {
  const file = await put("missing-alt-text");
  const original = await readFile(join(dir, file), "utf8");
  const result = await client.callTool({ name: "mudara_fix_apply", arguments: { files: [file] } });
  const [entry] = result.structuredContent.files;
  assert.equal(entry.status, "nothing-to-fix");
  assert.equal(entry.hints[0].code, "img-alt");
  assert.match(entry.hints[0].reason, /alt text has to describe/);
  assert.equal(await readFile(join(dir, file), "utf8"), original);
});

test("documented severities match what the audit really reports across the whole corpus", async () => {
  const names = (await loadFixtures()).filter((f) => f.pending.length === 0).map((f) => `fixtures/${f.name}.html`);
  const results = await auditTargets(names, { root: "body", exclude: [], width: 1280, height: 800, wait: 0 });
  const seen = new Map();
  for (const result of results) for (const issue of result.issues) seen.set(issue.code, issue.severity);
  assert.ok(seen.size >= 12, "the corpus exercises most rules");
  for (const [code, severity] of seen) assert.equal(RULES[code].severity, severity, `${code} severity in the docs`);
});
