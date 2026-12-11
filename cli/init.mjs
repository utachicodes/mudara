// `mudara init`: set a project up for the generate, render, audit, fix loop.
//
// It plans first, then writes. It never overwrites a file you have without asking (or
// --force), only edits a marked block in AGENTS.md, and only adds a script to
// package.json if the name is free.

import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { RuntimeError } from "./run.mjs";

export const BLOCK_START = "<!-- mudara:start -->";
export const BLOCK_END = "<!-- mudara:end -->";
export const SCRIPT_NAME = "audit:ui";
const EXAMPLE_DIR = "mudara-example";

const root = fileURLToPath(new URL("..", import.meta.url));

const CONFIG_TEMPLATE = `// Team config for the Mudara audit. Everything here is optional: with no options set the
// audit behaves exactly as it does without this file. Uncomment what you need.
// Options and examples: https://github.com/utachicodes/mudara/blob/main/docs/config.md

/** @type {import("mudara/config").MudaraConfig} */
export default {
  // Allowed font sizes in px. Replaces the default scale.
  // typeScale: [14, 16, 20, 32],

  // Allowed font families, by first name.
  // fontFamilies: ["Inter"],

  // Minimum height in px for buttons, links, and form controls (default 40).
  // minTargetHeight: 48,

  // Text that must not appear. A string matches literally, ignoring case.
  // bannedCopy: ["lorem ipsum"],

  // Elements every page must have.
  // required: [{ selector: "main h1", severity: "error" }],

  // Turn a rule off, or set its severity: "off", "warning", or "error".
  // rules: { "no-em-dash": "off" },
};
`;

function exampleHtml(base) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Mudara example</title>
    <link rel="stylesheet" href="${base}/styles.css" />
  </head>
  <body>
    <main id="app"></main>
    <script type="module" src="./example.js"></script>
  </body>
</html>
`;
}

function exampleScript(base) {
  return `// A small screen built from Mudara's guarded components. Audit it with:
//   npx mudara audit ${EXAMPLE_DIR}/index.html
import { Button, Field, Heading, Select, Stack, Text, TextInput, mount, state } from "${base}/index.js";

const ui = state({ title: "", priority: "normal", saved: false });

mount(document.getElementById("app"), () =>
  Stack({ gap: "16px" }, [
    Heading({ level: 1 }, "New task"),
    Field(
      { label: "Task name", htmlFor: "task-name" },
      TextInput({ id: "task-name", value: () => ui.title, onInput: (event) => (ui.title = event.target.value) }),
    ),
    Field(
      { label: "Priority", htmlFor: "task-priority" },
      Select({
        id: "task-priority",
        value: () => ui.priority,
        onChange: (event) => (ui.priority = event.target.value),
        options: [
          { value: "low", label: "Low priority" },
          { value: "normal", label: "Normal priority" },
          { value: "high", label: "High priority, needs a reviewer today" },
        ],
      }),
    ),
    Button({ variant: "primary", onClick: () => (ui.saved = true) }, "Save task"),
    () => (ui.saved ? Text({ tone: "success" }, "Saved: " + (ui.title || "untitled")) : null),
  ]),
);
`;
}

async function exists(path) {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isFile() && (entry.name.endsWith(".js") || entry.name === "styles.css")) out.push(entry.name);
  }
  return out.sort();
}

/** Replace the marked block in `text`, or append one. Text outside the markers is never touched. */
export function withBlock(text, block) {
  const wrapped = `${BLOCK_START}\n${block.trim()}\n${BLOCK_END}`;
  const start = text.indexOf(BLOCK_START);
  const end = text.indexOf(BLOCK_END);
  if (start !== -1 && end > start) return text.slice(0, start) + wrapped + text.slice(end + BLOCK_END.length);
  if (text.trim() === "") return `# Agent instructions\n\n${wrapped}\n`;
  return `${text.replace(/\s*$/, "")}\n\n${wrapped}\n`;
}

/** Add the audit script to package.json text if its name is free. Returns the new text, or a reason it was left alone. */
export function withScript(text, command) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return { skip: "package.json is not valid JSON, so it was left alone" };
  }
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) return { skip: "package.json is not an object" };
  if (manifest.scripts?.[SCRIPT_NAME] !== undefined) {
    return manifest.scripts[SCRIPT_NAME] === command ? { same: true } : { skip: `a "${SCRIPT_NAME}" script already exists` };
  }
  const indent = /^[ \t]+(?=")/m.exec(text)?.[0] ?? "  ";
  manifest.scripts = { ...(manifest.scripts ?? {}), [SCRIPT_NAME]: command };
  return { text: `${JSON.stringify(manifest, null, indent)}${text.endsWith("\n") ? "\n" : ""}` };
}

/**
 * Plan what init would do in `dir`. Nothing is written. Each item is one of:
 *   { path, action: "create" | "update" | "unchanged" | "conflict" | "skip", content?, reason?, copyFrom? }
 * A conflict is a file that exists with different content: init asks before replacing it.
 */
export async function planInit(options) {
  const dir = resolve(options.dir ?? ".");
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) throw new RuntimeError(`${options.dir ?? "."} is not a folder`);

  const installed = await exists(join(dir, "node_modules", "mudara", "dist", "index.js"));
  const vendored = !installed;
  // Paths in the example are relative to mudara-example/, so it works from any server root that contains the project.
  const base = vendored ? "./vendor/mudara" : "../node_modules/mudara/dist";
  const items = [];

  const file = async (path, content) => {
    const full = join(dir, path);
    if (!(await exists(full))) return items.push({ path, action: "create", content });
    const current = await readFile(full, "utf8");
    items.push({ path, action: current === content ? "unchanged" : "conflict", content });
  };

  await file("mudara.config.mjs", CONFIG_TEMPLATE);
  await file(`${EXAMPLE_DIR}/index.html`, exampleHtml(base));
  await file(`${EXAMPLE_DIR}/example.js`, exampleScript(base));

  if (vendored) {
    const dist = join(root, "dist");
    if (!(await exists(join(dist, "index.js")))) throw new RuntimeError("dist/ is missing. Run `npm run build` in the Mudara checkout first.");
    for (const name of await listFiles(dist)) {
      const path = `${EXAMPLE_DIR}/vendor/mudara/${name}`;
      await file(path, await readFile(join(dist, name), "utf8"));
    }
  }

  // The agent instructions live in a marked block, so a person's own AGENTS.md text stays theirs.
  const snippet = await readFile(join(root, "agents", "AGENTS.snippet.md"), "utf8");
  const agentsPath = join(dir, "AGENTS.md");
  const agentsBefore = (await exists(agentsPath)) ? await readFile(agentsPath, "utf8") : null;
  const agentsAfter = withBlock(agentsBefore ?? "", snippet);
  items.push({
    path: "AGENTS.md",
    action: agentsBefore === null ? "create" : agentsAfter === agentsBefore ? "unchanged" : "update",
    content: agentsAfter,
    note: agentsBefore === null ? undefined : "only the block between the mudara markers changes",
  });

  const manifestPath = join(dir, "package.json");
  const command = `mudara audit ${EXAMPLE_DIR}/index.html --fail-on warning`;
  if (await exists(manifestPath)) {
    const result = withScript(await readFile(manifestPath, "utf8"), command);
    if (result.skip) items.push({ path: "package.json", action: "skip", reason: result.skip });
    else if (result.same) items.push({ path: "package.json", action: "unchanged" });
    else items.push({ path: "package.json", action: "update", content: result.text, note: `adds the "${SCRIPT_NAME}" script` });
  } else {
    items.push({ path: "package.json", action: "skip", reason: "there is no package.json here, so no script was added" });
  }

  if (options.skillDir) {
    const skill = await readFile(join(root, "agents", "skills", "mudara", "SKILL.md"), "utf8");
    await file(join(options.skillDir, "mudara", "SKILL.md"), skill);
  }

  return { dir, items, vendored, installed };
}

/**
 * Run init. `ask(question)` returns the person's answer, or is null when nothing can be asked
 * (no terminal). Returns `{ dir, items, vendored, installed }` where each item has its final action:
 * created, updated, unchanged, or skipped.
 */
export async function runInit(options, ask = null) {
  const plan = await planInit(options);
  const interactive = !options.yes && !options.dryRun;
  if (interactive && !ask) {
    throw new RuntimeError("init asks before it writes, and there is no terminal to ask in. Pass --yes to accept the defaults, or --dry-run to see the plan.");
  }

  const writable = plan.items.filter((item) => item.action === "create" || item.action === "update" || item.action === "conflict");
  if (interactive && writable.length > 0) {
    const answer = (await ask(`Mudara will set up ${plan.dir} (${writable.length} file${writable.length === 1 ? "" : "s"}). Continue? [Y/n] `)).trim().toLowerCase();
    if (answer === "n" || answer === "no") {
      return { ...plan, items: plan.items.map((item) => ({ ...item, final: "skipped", reason: "cancelled" })), cancelled: true };
    }
  }

  for (const item of plan.items) {
    if (item.action === "unchanged") item.final = "unchanged";
    else if (item.action === "skip") item.final = "skipped";
    else if (item.action === "create" || item.action === "update") item.final = item.action === "create" ? "created" : "updated";
    else {
      // The file exists and differs. Replace it only on an explicit yes.
      let replace = Boolean(options.force);
      if (!replace && interactive) replace = /^y(es)?$/i.test((await ask(`${item.path} already exists and differs. Replace it? [y/N] `)).trim());
      item.final = replace ? "updated" : "skipped";
      if (!replace) item.reason = options.yes || options.dryRun ? "already exists (use --force to replace it)" : "kept your file";
    }
  }

  if (!options.dryRun) {
    for (const item of plan.items) {
      if (item.final !== "created" && item.final !== "updated") continue;
      const full = join(plan.dir, item.path);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, item.content);
    }
  }
  return plan;
}

export function renderInit(result, options = {}) {
  const lines = [];
  const where = relative(process.cwd(), result.dir) || ".";
  lines.push(options.dryRun ? `Mudara init plan for ${where} (nothing written)` : `Mudara init in ${where}`);
  lines.push("");
  for (const item of result.items) {
    const status = options.dryRun ? ({ created: "would create", updated: "would update" }[item.final] ?? item.final) : item.final;
    const detail = item.reason ?? item.note ?? "";
    lines.push(`  ${status.padEnd(18)} ${item.path}${detail ? `  (${detail})` : ""}`);
  }
  if (result.cancelled) {
    lines.push("", "Cancelled. Nothing was written.");
    return `${lines.join("\n")}\n`;
  }
  const hasManifest = result.items.some((item) => item.path === "package.json" && item.final !== "skipped");
  const run = hasManifest ? `npm run ${SCRIPT_NAME}` : `npx mudara audit ${EXAMPLE_DIR}/index.html`;
  lines.push("", "Next:");
  let step = 1;
  if (!result.installed) {
    lines.push(`  ${step++}. Install Mudara and a browser driver:  npm install --save-dev mudara playwright-core`);
    lines.push("     (Mudara is not on npm yet. Until it is, install from a checkout: npm install --save-dev /path/to/mudara playwright-core)");
    lines.push("     The example page itself renders without it: it carries its own copy in mudara-example/vendor/.");
  }
  lines.push(`  ${step++}. Audit the example screen:  ${run}`);
  lines.push(`  ${step++}. Open mudara-example/index.html through any static server to see it.`);
  lines.push(`  ${step++}. Ask your coding agent for a screen. AGENTS.md now tells it to audit, fix and rerun.`);
  return `${lines.join("\n")}\n`;
}
