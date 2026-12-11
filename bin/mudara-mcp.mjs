#!/usr/bin/env node
// Mudara MCP server. Speaks MCP over stdio. See docs/mcp.md.
//
//   mudara-mcp [--base <dir>]
//
// File targets must be inside --base (default: the current directory).

import { realpathSync } from "node:fs";
import { resolve } from "node:path";

import { createServer, serve } from "../mcp/server.mjs";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  process.stdout.write("Usage: mudara-mcp [--base <dir>]\nMCP server over stdio. File targets must be inside --base (default: the current directory).\n");
  process.exit(0);
}
const baseIndex = args.indexOf("--base");
if (baseIndex !== -1 && !args[baseIndex + 1]) {
  process.stderr.write("mudara-mcp: --base needs a directory\n");
  process.exit(2);
}
let base;
try {
  base = realpathSync(resolve(baseIndex === -1 ? process.cwd() : args[baseIndex + 1]));
} catch {
  process.stderr.write(`mudara-mcp: --base ${args[baseIndex + 1]} does not exist\n`);
  process.exit(2);
}
process.chdir(base);

await serve(await createServer({ base }), process.stdin, process.stdout);
