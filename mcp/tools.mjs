// The Mudara tools, as MCP tool definitions plus handlers. A handler returns
// `{ text, structured }`; it throws ToolError for a failure the agent can act on.

import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

import { buildFixReport, renderFixMarkdown, runFix } from "../cli/fix.mjs";
import { buildReport, renderMarkdown } from "../cli/report.mjs";
import { loadConfig } from "../cli/config.mjs";
import { RuntimeError, auditTargets } from "../cli/run.mjs";
import { ConfigError } from "../config/index.mjs";
import { RULES, ruleMarkdown, rulesIndexMarkdown } from "./rules.mjs";

export class ToolError extends Error {}

const viewport = {
  root: { type: "string", description: "CSS selector to audit inside. Default body." },
  exclude: { type: "array", items: { type: "string" }, description: "CSS selectors to remove before auditing, for example an intentionally broken demo." },
  width: { type: "integer", minimum: 200, maximum: 10000, description: "Viewport width in px. Default 1280. Layout bugs often show at one width only." },
  height: { type: "integer", minimum: 200, maximum: 10000, description: "Viewport height in px. Default 800." },
  wait: { type: "integer", minimum: 0, maximum: 60000, description: "Extra settle time after load, in ms. Default 300." },
};

function integer(args, name, fallback, min, max) {
  const value = args[name];
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ToolError(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function options(args, extra = {}) {
  const exclude = args.exclude ?? [];
  if (!Array.isArray(exclude) || exclude.some((item) => typeof item !== "string")) {
    throw new ToolError("exclude must be an array of CSS selectors");
  }
  if (args.root !== undefined && typeof args.root !== "string") throw new ToolError("root must be a CSS selector");
  return {
    root: args.root ?? "body",
    exclude,
    width: integer(args, "width", 1280, 200, 10000),
    height: integer(args, "height", 800, 200, 10000),
    wait: integer(args, "wait", 300, 0, 60000),
    failOn: "error",
    browser: process.env.MUDARA_CHROME,
    ...extra,
  };
}

function stringList(args, name) {
  const value = args[name];
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => typeof item !== "string" || item === "")) {
    throw new ToolError(`${name} must be a non-empty array of strings`);
  }
  return value;
}

/** A file target must stay inside the folder the server was started in. URLs pass through. */
async function guardPath(base, target, { htmlOnly }) {
  if (/^https?:\/\//i.test(target)) {
    if (htmlOnly) throw new ToolError(`${target} is a URL. Fixes only edit local HTML files.`);
    return target;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) throw new ToolError(`unsupported target ${target}. Use an http(s) URL or an HTML file path.`);
  const absolute = resolve(base, target);
  const real = await realpath(absolute).catch(() => absolute);
  const realBase = await realpath(base).catch(() => base);
  const inside = (root, path) => {
    const rel = relative(root, path);
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  };
  // Check both the path as written and where it really points, so a symlink cannot lead out.
  if (!inside(base, absolute) || !inside(realBase, real)) throw new ToolError(`${target} is outside the project folder ${base}`);
  if (htmlOnly && !/\.html?$/i.test(target)) throw new ToolError(`${target} is not an .html or .htm file`);
  return relative(realBase, real) || ".";
}

/** The project's team config, if it has one, so tools audit by the same rules as the CLI. */
async function withConfig(base, opts) {
  try {
    return { ...opts, auditConfig: (await loadConfig({ cwd: base })).options };
  } catch (error) {
    if (error instanceof ConfigError) throw new ToolError(`invalid mudara config. ${error.message}`);
    throw error;
  }
}

async function guarded(run) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof RuntimeError) throw new ToolError(error.message);
    throw error;
  }
}

const REPORT_SCHEMA = "../schema/audit-report.schema.json";
const FIX_SCHEMA = "../schema/fix-report.schema.json";

export function createTools({ base, version, schemas }) {
  const tools = [
    {
      name: "mudara_audit",
      title: "Audit rendered UI",
      description:
        "Open pages in Chrome, run the Mudara UX audit, and return the issues. Targets are http(s) URLs or HTML files inside the project. Finding issues is a normal result, not an error. Returns the versioned audit report (schemaVersion 1) as structured content and a Markdown summary. Use it after generating or changing UI, then fix what it reports and run it again until it is clean.",
      inputSchema: {
        type: "object",
        properties: { targets: { type: "array", items: { type: "string" }, minItems: 1, description: "URLs or HTML file paths, relative to the project folder." }, ...viewport },
        required: ["targets"],
        additionalProperties: false,
      },
      outputSchema: schemas.audit,
      annotations: { title: "Audit rendered UI", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      async handler(args) {
        const targets = await Promise.all(stringList(args, "targets").map((t) => guardPath(base, t, { htmlOnly: false })));
        const opts = await withConfig(base, options(args));
        const results = await guarded(() => auditTargets(targets, opts));
        const report = buildReport(results, opts, version);
        return { text: renderMarkdown(report), structured: report };
      },
    },
    {
      name: "mudara_fix_dry_run",
      title: "Propose safe fixes (writes nothing)",
      description:
        "Plan the fixes Mudara can make safely in local HTML files and verify them by rerunning the audit on the result, without changing any file. Returns each proposed edit as a before and after of the start tag, the issues that need a person (hints, with the reason each was not fixed), and what would remain. Review it, then call mudara_fix_apply.",
      inputSchema: {
        type: "object",
        properties: { files: { type: "array", items: { type: "string" }, minItems: 1, description: "HTML files inside the project folder." }, ...viewport },
        required: ["files"],
        additionalProperties: false,
      },
      outputSchema: schemas.fix,
      annotations: { title: "Propose safe fixes", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async handler(args) {
        const files = await Promise.all(stringList(args, "files").map((f) => guardPath(base, f, { htmlOnly: true })));
        const opts = await withConfig(base, options(args, { write: false }));
        const report = buildFixReport(await guarded(() => runFix(files, opts)), opts, version);
        return { text: renderFixMarkdown(report), structured: report };
      },
    },
    {
      name: "mudara_fix_apply",
      title: "Apply safe fixes",
      description:
        "Apply the safe fixes to local HTML files. Edits only the style attributes it reports, and writes a file only if a rerun of the audit confirms every fix worked and caused no new issue; otherwise it writes nothing. Run mudara_fix_dry_run first. Issues that need judgment (alt text, copy, colors, layout) are never changed: fix those yourself using each issue's fix text, then audit again.",
      inputSchema: {
        type: "object",
        properties: { files: { type: "array", items: { type: "string" }, minItems: 1, description: "HTML files inside the project folder." }, ...viewport },
        required: ["files"],
        additionalProperties: false,
      },
      outputSchema: schemas.fix,
      annotations: { title: "Apply safe fixes", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async handler(args) {
        const files = await Promise.all(stringList(args, "files").map((f) => guardPath(base, f, { htmlOnly: true })));
        const opts = await withConfig(base, options(args, { write: true }));
        const report = buildFixReport(await guarded(() => runFix(files, opts)), opts, version);
        return { text: renderFixMarkdown(report), structured: report };
      },
    },
    {
      name: "mudara_rules",
      title: "Explain audit rules",
      description:
        "Describe the audit rules: what each flags, its severity, how to fix it, and whether mudara_fix_apply can fix it. Pass a rule code for one rule, or omit it for all of them.",
      inputSchema: {
        type: "object",
        properties: { code: { type: "string", enum: Object.keys(RULES), description: "A rule code such as img-alt." } },
        additionalProperties: false,
      },
      annotations: { title: "Explain audit rules", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async handler(args) {
        if (args.code === undefined) {
          return {
            text: rulesIndexMarkdown(),
            structured: { rules: Object.entries(RULES).map(([code, rule]) => ({ code, severity: rule.severity, autofix: rule.autofix, summary: rule.summary })) },
          };
        }
        const text = ruleMarkdown(args.code);
        if (!text) throw new ToolError(`unknown rule "${args.code}". Known rules: ${Object.keys(RULES).join(", ")}`);
        const { severity, summary, flags, fix, autofix } = RULES[args.code];
        return { text, structured: { rules: [{ code: args.code, severity, autofix, summary, flags, fix }] } };
      },
    },
  ];
  return tools;
}

export { FIX_SCHEMA, REPORT_SCHEMA };
