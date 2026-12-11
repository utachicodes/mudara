// Run the broken-UI fixture corpus through auditUI and report rule coverage.
//
//   npm run fixtures            human-readable report, exits 1 on any failure
//   npm run fixtures -- --json  machine-readable report
//
// The runner uses happy-dom, which has no layout engine. Fixtures marked
// `requires: layout` are listed but not run here, because rules such as
// touch-target-size measure rendered geometry.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Window } from "happy-dom";

const root = fileURLToPath(new URL("..", import.meta.url));
export const FIXTURE_DIR = join(root, "fixtures");

/** Parse the leading `<!-- key: value -->` header of a fixture. */
export function parseFixture(name, source) {
  const header = /^\s*<!--([\s\S]*?)-->/.exec(source);
  if (!header) throw new Error(`${name}: missing the <!-- ... --> header`);
  const fields = {};
  for (const line of header[1].split("\n")) {
    const match = /^\s*([a-z]+):\s*(.*?)\s*$/.exec(line);
    if (match) fields[match[1]] = match[2];
  }
  if (!fields.description) throw new Error(`${name}: header needs a description`);
  if (!fields.expect && !fields.pending) {
    throw new Error(`${name}: header needs expect (or pending for a rule that does not exist yet)`);
  }
  const list = (value) =>
    !value || value === "none" ? [] : value.split(",").map((code) => code.trim()).filter(Boolean);
  return {
    name,
    description: fields.description,
    expect: list(fields.expect),
    pending: list(fields.pending),
    requiresLayout: fields.requires === "layout",
    html: source.slice(header[0].length),
  };
}

export async function loadFixtures(dir = FIXTURE_DIR) {
  const files = (await readdir(dir)).filter((file) => file.endsWith(".html")).sort();
  return Promise.all(
    files.map(async (file) =>
      parseFixture(file.replace(/\.html$/, ""), await readFile(join(dir, file), "utf8")),
    ),
  );
}

export async function runFixtures(fixtures) {
  const window = new Window({ url: "http://localhost" });
  const previous = {};
  const globals = { window, document: window.document, Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement };
  for (const [key, value] of Object.entries(globals)) {
    previous[key] = globalThis[key];
    globalThis[key] = value;
  }
  try {
    const { auditUI, AUDIT_RULES } = await import(join(root, "dist", "index.js"));
    const results = [];
    for (const fixture of fixtures) {
      checkKnownRules(fixture, AUDIT_RULES);
      if (fixture.requiresLayout) {
        results.push({ ...fixture, status: "skipped", actual: [], issues: [] });
        continue;
      }
      const host = window.document.createElement("div");
      window.document.body.append(host);
      host.innerHTML = fixture.html;
      const issues = auditUI(host);
      host.remove();
      results.push(compareFixture(fixture, issues));
    }
    return summarize(results, AUDIT_RULES);
  } finally {
    window.happyDOM.abort();
    for (const [key, value] of Object.entries(previous)) globalThis[key] = value;
  }
}

export function checkKnownRules(fixture, rules) {
  for (const code of fixture.expect) {
    if (!rules.includes(code)) {
      throw new Error(`${fixture.name}: expects unknown rule "${code}". Use pending for planned rules.`);
    }
  }
}

/** Exact set comparison: a missing code and an unexpected code both fail. */
export function compareFixture(fixture, issues) {
  const actual = [...new Set(issues.map((issue) => issue.code))].sort();
  const expected = [...fixture.expect].sort();
  const missing = expected.filter((code) => !actual.includes(code));
  const unexpected = actual.filter((code) => !expected.includes(code));
  const status = missing.length || unexpected.length ? "failed" : "passed";
  return { ...fixture, status, actual, missing, unexpected, issues };
}

export function summarize(results, rules) {
  const covered = rules.filter((rule) =>
    results.some((result) => result.status === "passed" && result.expect.includes(rule)),
  );
  const layoutOnly = rules.filter(
    (rule) =>
      !covered.includes(rule) &&
      results.some((result) => result.status === "skipped" && result.expect.includes(rule)),
  );
  const missingRules = rules.filter((rule) => !covered.includes(rule) && !layoutOnly.includes(rule));
  const pending = [...new Set(results.flatMap((result) => result.pending))].sort();
  return { results, covered, layoutOnly, missingRules, pending };
}

export function printSummary(summary) {
  if (process.argv.includes("--json")) {
    const { results, ...rest } = summary;
    const compact = results.map(({ html, ...result }) => result);
    console.log(JSON.stringify({ ...rest, results: compact }, null, 2));
  } else {
    console.log(report(summary));
  }
  if (summary.results.some((result) => result.status === "failed")) process.exitCode = 1;
}

export function report(summary) {
  const lines = [];
  for (const result of summary.results) {
    const mark = { passed: "PASS", failed: "FAIL", skipped: "SKIP" }[result.status];
    lines.push(`${mark}  ${result.name}`);
    if (result.status === "failed") {
      if (result.missing.length) lines.push(`      missing:    ${result.missing.join(", ")}`);
      if (result.unexpected.length) lines.push(`      unexpected: ${result.unexpected.join(", ")}`);
    }
    if (result.status === "skipped") lines.push("      needs a browser with layout");
  }
  const failed = summary.results.filter((result) => result.status === "failed").length;
  lines.push("");
  lines.push(`Covered rules (${summary.covered.length}): ${summary.covered.join(", ") || "none"}`);
  lines.push(`Needs layout (${summary.layoutOnly.length}): ${summary.layoutOnly.join(", ") || "none"}`);
  lines.push(`Missing rules (${summary.missingRules.length}): ${summary.missingRules.join(", ") || "none"}`);
  lines.push(`Pending rules (${summary.pending.length}): ${summary.pending.join(", ") || "none"}`);
  lines.push("");
  lines.push(failed ? `${failed} fixture(s) failed.` : "All runnable fixtures passed.");
  return lines.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  printSummary(await runFixtures(await loadFixtures()));
}
