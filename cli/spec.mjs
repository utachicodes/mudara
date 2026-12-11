// `mudara spec validate` and `mudara spec audit`: check UI spec files, and
// render each one in Chrome to run the audit on the screen it produces.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { RuntimeError, auditTargets } from "./run.mjs";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));

async function loadSpecModule() {
  try {
    return await import("../dist/spec.js");
  } catch {
    throw new RuntimeError("dist/spec.js is missing. Run `npm run build` first.");
  }
}

/** Read and check each file. Never throws for a bad spec; reports it instead. */
export async function validateFiles(files) {
  const { validateSpec } = await loadSpecModule();
  const results = [];
  for (const file of files) {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch {
      throw new RuntimeError(`file not found: ${file}`);
    }
    let spec;
    try {
      spec = JSON.parse(text);
    } catch (error) {
      results.push({
        file,
        ok: false,
        spec: null,
        errors: [{ path: "$", message: `Not valid JSON: ${error.message}`, fix: "Fix the JSON syntax, then run it again." }],
      });
      continue;
    }
    const { ok, errors } = validateSpec(spec);
    results.push({ file, ok, spec, errors });
  }
  return results;
}

export function renderValidation(results, format) {
  if (format === "json") {
    return `${JSON.stringify({ ok: results.every((r) => r.ok), files: results.map(({ file, ok, errors }) => ({ file, ok, errors })) }, null, 2)}\n`;
  }
  const lines = [];
  for (const { file, ok, errors } of results) {
    if (ok) {
      lines.push(`ok    ${file}`);
      continue;
    }
    lines.push(`FAIL  ${file}  (${errors.length} ${errors.length === 1 ? "problem" : "problems"})`);
    for (const error of errors) {
      lines.push(`  ${error.path}: ${error.message}`, `    fix: ${error.fix}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function validationExitCode(results) {
  return results.every((r) => r.ok) ? 0 : 1;
}

function pageFor(spec) {
  const json = JSON.stringify(spec).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${String(spec.title).replace(/</g, "&lt;")}</title>
<link rel="stylesheet" href="/dist/styles.css">
</head>
<body>
<div id="app"></div>
<script type="module">
import { renderSpec } from "/dist/spec.js";
document.getElementById("app").append(renderSpec(${json}));
</script>
</body>
</html>
`;
}

/**
 * Validate each spec, then render the valid ones in Chrome and audit them.
 * Returns `{ invalid, audited }`: invalid specs are never rendered.
 */
export async function auditSpecs(files, options) {
  const checked = await validateFiles(files);
  const invalid = checked.filter((r) => !r.ok);
  const valid = checked.filter((r) => r.ok);
  if (valid.length === 0) return { invalid, results: [] };

  const overrides = new Map();
  const targets = valid.map((entry, index) => {
    const virtual = join(PACKAGE_ROOT, `.mudara-spec-${index}.html`);
    overrides.set(virtual, pageFor(entry.spec));
    return virtual;
  });
  const results = await auditTargets(targets, {
    ...options,
    serve: PACKAGE_ROOT,
    overrides,
    root: "body",
  });
  return {
    invalid,
    results: results.map((result, index) => ({ ...result, target: valid[index].file })),
  };
}
