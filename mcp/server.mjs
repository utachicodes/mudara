// A Model Context Protocol server over stdio. It speaks newline-delimited
// JSON-RPC 2.0, needs no SDK, and never calls a model: it only runs the audit
// and the fixer on the machine it starts on.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { RULES, ruleMarkdown, rulesIndexMarkdown } from "./rules.mjs";
import { ToolError, createTools } from "./tools.mjs";

const SUPPORTED_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS =
  "Mudara audits rendered UI for UX defects and applies the fixes that have one right answer. " +
  "Loop: generate UI, call mudara_audit, call mudara_fix_dry_run then mudara_fix_apply for the safe fixes, " +
  "fix the remaining issues yourself using each issue's fix text, and audit again until it is clean. " +
  "mudara_rules explains any rule. Never edit a rule's output to hide an issue: change the UI.";

const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function readJson(relative) {
  return JSON.parse(await readFile(fileURLToPath(new URL(relative, import.meta.url)), "utf8"));
}

/** Strip the JSON Schema dialect keys so any client's validator can load the schema. */
function plain({ $schema, $id, ...rest }) {
  return rest;
}

export async function createServer({ base = process.cwd() } = {}) {
  const version = (await readJson("../package.json")).version;
  const schemas = {
    audit: plain(await readJson("../schema/audit-report.schema.json")),
    fix: plain(await readJson("../schema/fix-report.schema.json")),
  };
  const tools = createTools({ base, version, schemas });
  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  const resources = [
    { uri: "mudara://rules", name: "rules", title: "All audit rules", mimeType: "text/markdown", description: "Every rule with its severity and whether it can be fixed automatically." },
    { uri: "mudara://schema/audit-report", name: "audit-report-schema", title: "Audit report schema", mimeType: "application/schema+json", description: "JSON Schema for mudara_audit's structured output." },
    { uri: "mudara://schema/fix-report", name: "fix-report-schema", title: "Fix report schema", mimeType: "application/schema+json", description: "JSON Schema for the fix tools' structured output." },
  ];
  const resourceTemplates = [
    { uriTemplate: "mudara://rules/{code}", name: "rule", title: "One audit rule", mimeType: "text/markdown", description: "What a rule flags, how to fix it, and whether it can be fixed automatically." },
  ];

  function readResource(uri) {
    if (uri === "mudara://rules") return { uri, mimeType: "text/markdown", text: rulesIndexMarkdown() };
    if (uri === "mudara://schema/audit-report") return { uri, mimeType: "application/schema+json", text: JSON.stringify(schemas.audit, null, 2) };
    if (uri === "mudara://schema/fix-report") return { uri, mimeType: "application/schema+json", text: JSON.stringify(schemas.fix, null, 2) };
    const match = /^mudara:\/\/rules\/([a-z-]+)$/.exec(uri);
    const text = match && ruleMarkdown(match[1]);
    return text ? { uri, mimeType: "text/markdown", text } : undefined;
  }

  // Each call can launch Chrome, so run tool calls one at a time.
  let queue = Promise.resolve();
  const serialize = (task) => {
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  };

  async function callTool(params) {
    const tool = byName.get(params?.name);
    if (!tool) return { error: [-32602, `Unknown tool: ${params?.name}`] };
    const args = params.arguments ?? {};
    if (typeof args !== "object" || Array.isArray(args)) return { error: [-32602, "arguments must be an object"] };
    try {
      const { text, structured } = await serialize(() => tool.handler(args));
      return { result: { content: [{ type: "text", text }], structuredContent: structured, isError: false } };
    } catch (error) {
      if (error instanceof ToolError) return { result: { content: [{ type: "text", text: error.message }], isError: true } };
      process.stderr.write(`mudara-mcp: ${error.stack ?? error}\n`);
      return { result: { content: [{ type: "text", text: `Internal error: ${error.message}` }], isError: true } };
    }
  }

  /** Handle one parsed JSON-RPC message. Resolves to a response object, or null for notifications. */
  async function handle(message) {
    if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
      return message && "id" in message ? rpcError(message.id, -32600, "Invalid request") : rpcError(null, -32600, "Invalid request");
    }
    const { id, method, params } = message;
    const isNotification = !("id" in message);
    const ok = (result) => (isNotification ? null : { jsonrpc: "2.0", id, result });
    const fail = (code, text) => (isNotification ? null : rpcError(id, code, text));

    switch (method) {
      case "initialize": {
        const requested = params?.protocolVersion;
        return ok({
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
          serverInfo: { name: "mudara", title: "Mudara UX audit", version },
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: tools.map(({ handler, ...definition }) => definition) });
      case "tools/call": {
        const outcome = await callTool(params);
        return outcome.error ? fail(...outcome.error) : ok(outcome.result);
      }
      case "resources/list":
        return ok({ resources: [...resources, ...Object.keys(RULES).map((code) => ({ uri: `mudara://rules/${code}`, name: code, title: code, mimeType: "text/markdown" }))] });
      case "resources/templates/list":
        return ok({ resourceTemplates });
      case "resources/read": {
        const contents = typeof params?.uri === "string" ? readResource(params.uri) : undefined;
        return contents ? ok({ contents: [contents] }) : fail(-32002, `Resource not found: ${params?.uri}`);
      }
      default:
        if (isNotification) return null; // notifications/initialized, notifications/cancelled, ...
        return fail(-32601, `Method not found: ${method}`);
    }
  }

  return { handle, tools, resources };
}

/** Read newline-delimited JSON-RPC from `input` and write responses to `output`. */
export async function serve(server, input, output) {
  let buffer = "";
  const pending = new Set();
  const write = (message) => output.write(`${JSON.stringify(message)}\n`);

  const dispatch = (line) => {
    if (!line.trim()) return;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      write(rpcError(null, -32700, "Parse error"));
      return;
    }
    const messages = Array.isArray(parsed) ? parsed : [parsed];
    for (const message of messages) {
      const task = server.handle(message).then((response) => {
        if (response) write(response);
      });
      pending.add(task);
      task.finally(() => pending.delete(task));
    }
  };

  input.setEncoding("utf8");
  input.on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      dispatch(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
    }
  });
  await new Promise((done) => input.on("end", done));
  if (buffer.trim()) dispatch(buffer);
  await Promise.all(pending);
}
