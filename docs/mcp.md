# Mudara MCP server

`mudara-mcp` lets an MCP-compatible coding agent run the audit and the safe
fixes as tools, and read the rule documentation as resources. It runs on your
machine over stdio. It makes no model call and no network call of its own: it
opens the pages you point it at in a local Chrome, nothing more.

## Set up

It needs Node 22+, `playwright-core`, and a local Chrome (or `MUDARA_CHROME`), the
same as the [CLI](cli.md).

```sh
npm install --save-dev mudara playwright-core
```

Then register the server with your agent. The server's working folder is the
project: file targets must be inside it.

Most MCP clients (Cursor, Windsurf, Zed, VS Code, and others) read an `mcpServers` config like this one. Clients that register servers from a command line take the same command and arguments:

```json
{
  "mcpServers": {
    "mudara": { "command": "npx", "args": ["--no-install", "mudara-mcp"] }
  }
}
```

Run from your project folder, or pass `--base <dir>`. Until Mudara is on npm, point at a
checkout instead: `"command": "node", "args": ["/path/to/mudara/bin/mudara-mcp.mjs", "--base", "."]`.

## Tools

| Tool | What it does | Writes files |
| --- | --- | --- |
| `mudara_audit` | Audit URLs or local HTML files in Chrome. Returns the [audit report](cli.md#json-report) as structured content, plus Markdown | No |
| `mudara_fix_dry_run` | Plan the [safe fixes](fix.md), verify them by rerunning the audit, and return each edit as before and after, the hints, and what would remain | No |
| `mudara_fix_apply` | Apply the safe fixes, only if the rerun confirms every fix and shows no new issue | Yes, HTML files in the project |
| `mudara_rules` | Explain one rule or all of them | No |

Annotations say so: `mudara_audit` and `mudara_fix_dry_run` are `readOnlyHint: true`,
so a client can approve them without prompting while still asking before
`mudara_fix_apply`.

Common inputs: `root`, `exclude` (selectors to remove first), `width`, `height`,
`wait`. Outputs use the same versioned schemas as the CLI, declared as each tool's
`outputSchema`, so a client can validate them.

Finding issues is a normal result, not an error. A tool error (`isError: true`)
means the call itself failed: a missing file, a path outside the project, a bad
argument.

## Resources

- `mudara://rules`: every rule with its severity and whether it can be fixed automatically.
- `mudara://rules/{code}`: one rule: what it flags, how to fix it, why it is or is not autofixed.
- `mudara://schema/audit-report` and `mudara://schema/fix-report`: the JSON Schemas.

## The loop

1. The agent generates or edits UI.
2. `mudara_audit` on the page.
3. `mudara_fix_dry_run`, then `mudara_fix_apply` for the safe fixes.
4. For the remaining issues, the agent changes the UI itself using each issue's `fix` text
   (and `mudara_rules` when it needs the reasoning). Alt text, copy, colors and layout are never
   auto-edited.
5. `mudara_audit` again, until the summary shows no errors.

## Safety

- File targets must stay inside the project folder (`--base`, default the current directory).
- The project's [team config](config.md) (`mudara.config.*` in that folder) applies to every audit and fix. It is re-read on each call, so edits take effect without a restart. A broken config is a tool error that lists the problems.
  The check follows symlinks, so a link inside the project cannot lead outside it.
- Fixes only edit `.html` and `.htm` files, and only style attributes, and only after the
  rerun passes.
- URLs are allowed for `mudara_audit`, because auditing a dev server on localhost is the main
  use. The page is opened in a browser and its scripts run, so only point it at pages you trust.
- Tool calls run one at a time, because each can start a browser.

## Testing

`test/mcp.test.mjs` and `test/mcp-browser.test.mjs` drive the server with the official
`@modelcontextprotocol/sdk` client over real stdio. The SDK validates each result against the
tool's `outputSchema`. To try it by hand:

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"hand","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"mudara_audit","arguments":{"targets":["fixtures/missing-alt-text.html"]}}}' \
  | node bin/mudara-mcp.mjs
```
