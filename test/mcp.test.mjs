import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import test, { after, before } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { AUDIT_RULES } from "../dist/audit.js";
import { createServer, serve } from "../mcp/server.mjs";
import { RULES } from "../mcp/rules.mjs";

const bin = new URL("../bin/mudara-mcp.mjs", import.meta.url).pathname;
let client;

before(async () => {
  client = new Client({ name: "mudara-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [bin], cwd: process.cwd(), stderr: "pipe" }));
});
after(async () => {
  await client.close();
});

test("an MCP client can connect and sees the server's identity and capabilities", () => {
  assert.equal(client.getServerVersion().name, "mudara");
  const capabilities = client.getServerCapabilities();
  assert.ok(capabilities.tools);
  assert.ok(capabilities.resources);
  assert.match(client.getInstructions(), /mudara_audit/);
});

test("tools are listed with schemas and honest annotations", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["mudara_audit", "mudara_fix_apply", "mudara_fix_dry_run", "mudara_rules"]);
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, "object", tool.name);
    assert.ok(tool.description.length > 40, `${tool.name} explains itself`);
  }
  assert.equal(byName.mudara_audit.annotations.readOnlyHint, true);
  assert.equal(byName.mudara_fix_dry_run.annotations.readOnlyHint, true, "a dry run must be marked read-only");
  assert.equal(byName.mudara_fix_apply.annotations.readOnlyHint, false);
  assert.equal(byName.mudara_fix_apply.annotations.destructiveHint, false);
  assert.ok(byName.mudara_audit.outputSchema.properties.schemaVersion, "uses the stable audit schema");
  assert.ok(byName.mudara_fix_dry_run.outputSchema.properties.mode);
});

test("every audit rule is documented, with a valid severity and autofix status", () => {
  assert.deepEqual(Object.keys(RULES).sort(), [...AUDIT_RULES].sort());
  for (const [code, rule] of Object.entries(RULES)) {
    assert.ok(["error", "warning"].includes(rule.severity), code);
    assert.ok(["safe", "hint"].includes(rule.autofix), code);
    assert.ok(rule.summary && rule.flags && rule.fix, `${code} is fully described`);
    assert.ok(rule.autofix === "safe" ? rule.autofixNote : rule.whyNotAutofix, `${code} says why or how`);
  }
});

test("rule documentation is served as resources", async () => {
  const { resources } = await client.listResources();
  const uris = new Set(resources.map((r) => r.uri));
  for (const code of AUDIT_RULES) assert.ok(uris.has(`mudara://rules/${code}`), code);
  for (const uri of ["mudara://rules", "mudara://schema/audit-report", "mudara://schema/fix-report"]) assert.ok(uris.has(uri), uri);

  const index = await client.readResource({ uri: "mudara://rules" });
  assert.match(index.contents[0].text, /\| `img-alt` \| error \| hint only/);
  const rule = await client.readResource({ uri: "mudara://rules/font-size-off-scale" });
  assert.match(rule.contents[0].text, /Autofix:\*\* yes/);
  const schema = JSON.parse((await client.readResource({ uri: "mudara://schema/audit-report" })).contents[0].text);
  assert.equal(schema.properties.schemaVersion.const, 1);
  const { resourceTemplates } = await client.listResourceTemplates();
  assert.equal(resourceTemplates[0].uriTemplate, "mudara://rules/{code}");
  await assert.rejects(client.readResource({ uri: "mudara://rules/nope" }), /Resource not found/);
});

test("mudara_rules explains one rule or all of them", async () => {
  const all = await client.callTool({ name: "mudara_rules", arguments: {} });
  assert.equal(all.structuredContent.rules.length, AUDIT_RULES.length);
  const one = await client.callTool({ name: "mudara_rules", arguments: { code: "img-alt" } });
  assert.equal(one.structuredContent.rules[0].autofix, "hint");
  assert.match(one.content[0].text, /Alt text has to describe the image/);
  const unknown = await client.callTool({ name: "mudara_rules", arguments: { code: "nope" } });
  assert.equal(unknown.isError, true);
});

test("bad input is a tool error the agent can read, not a crash", async () => {
  for (const [name, args, pattern] of [
    ["mudara_audit", {}, /targets must be a non-empty array/],
    ["mudara_audit", { targets: ["a.html"], width: 5 }, /width must be a whole number/],
    ["mudara_audit", { targets: ["../outside.html"] }, /outside the project folder/],
    ["mudara_audit", { targets: ["/etc/hosts"] }, /outside the project folder/],
    ["mudara_audit", { targets: ["ftp://example.com/x"] }, /unsupported target/],
    ["mudara_fix_dry_run", { files: ["https://example.com"] }, /Fixes only edit local HTML files/],
    ["mudara_fix_apply", { files: ["README.md"] }, /not an .html or .htm file/],
    ["mudara_fix_apply", { files: ["../x.html"] }, /outside the project folder/],
  ]) {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, `${name} ${JSON.stringify(args)}`);
    assert.match(result.content[0].text, pattern);
  }
});

test("an unknown tool is a protocol error", async () => {
  await assert.rejects(client.callTool({ name: "mudara_nope", arguments: {} }), /Unknown tool/);
});

async function exchange(lines) {
  const server = await createServer();
  const input = new PassThrough();
  const output = new PassThrough();
  const done = serve(server, input, output);
  for (const line of lines) input.write(`${line}\n`);
  input.end();
  await done;
  output.end();
  const text = await new Promise((resolve) => {
    let data = "";
    output.on("data", (chunk) => (data += chunk));
    output.on("end", () => resolve(data));
  });
  return text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

test("the transport answers bad JSON, unknown methods and batches, and stays silent for notifications", async () => {
  const replies = await exchange([
    "{not json",
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "nope" }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: {} }),
    JSON.stringify([{ jsonrpc: "2.0", id: 2, method: "ping" }, { jsonrpc: "2.0", id: 3, method: "ping" }]),
    JSON.stringify({ jsonrpc: "1.0", id: 4, method: "ping" }),
  ]);
  assert.equal(replies.find((r) => r.error?.code === -32700)?.id, null);
  assert.equal(replies.find((r) => r.id === 1).error.code, -32601);
  assert.deepEqual(replies.filter((r) => [2, 3].includes(r.id)).map((r) => r.result), [{}, {}]);
  assert.equal(replies.find((r) => r.id === 4).error.code, -32600);
  assert.equal(replies.length, 5, "no reply to either notification");
});

test("initialize falls back to a supported protocol version", async () => {
  const [reply] = await exchange([JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } })]);
  assert.equal(reply.result.protocolVersion, "2025-06-18");
});

test("the server never calls a model or the network by itself", async () => {
  for (const file of await readdir(new URL("../mcp/", import.meta.url))) {
    const source = await readFile(new URL(`../mcp/${file}`, import.meta.url), "utf8");
    assert.ok(!/\bfetch\(|anthropic|openai|https?\.request|node:https?|node:net|node:dgram/i.test(source), `${file} must not make network or model calls`);
  }
});

test("a symlink inside the project cannot lead a tool outside it", async () => {
  const outside = await mkdtemp(join(tmpdir(), "mudara-outside-"));
  const project = await mkdtemp(join(tmpdir(), "mudara-project-"));
  try {
    await writeFile(join(outside, "secret.html"), "<p>secret</p>");
    await symlink(join(outside, "secret.html"), join(project, "link.html"));
    const server = await createServer({ base: project });
    for (const name of ["mudara_audit", "mudara_fix_apply"]) {
      const args = name === "mudara_audit" ? { targets: ["link.html"] } : { files: ["link.html"] };
      const reply = await server.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
      assert.equal(reply.result.isError, true, name);
      assert.match(reply.result.content[0].text, /outside the project folder/, name);
    }
    assert.equal(await readFile(join(outside, "secret.html"), "utf8"), "<p>secret</p>");
  } finally {
    await rm(outside, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  }
});
