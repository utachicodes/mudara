// `mudara fix`: plan safe fixes for HTML files, verify them in the browser, and
// write them only when the verification passes.

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { planFixes } from "./fixes.mjs";
import { exitCodeFor } from "./report.mjs";
import { RuntimeError, auditTargets } from "./run.mjs";
import { applyEdits, findStartTags, instrument } from "./source.mjs";

export const FIX_SCHEMA_VERSION = 1;

const keyOf = (issue) => `${issue.code}#${issue.src}`;
const strip = ({ src, ...issue }) => issue;

async function auditSource(file, abs, text, tags, options) {
  const overrides = new Map([[abs, instrument(text, tags)]]);
  const audit = options.audit ?? auditTargets; // options.audit lets tests stand in for the browser
  const [result] = await audit([file], { ...options, overrides, withSource: true });
  return result.issues;
}

async function fixFile(file, options) {
  const abs = resolve(file);
  const source = await readFile(abs, "utf8").catch(() => {
    throw new RuntimeError(`file not found: ${file}`);
  });
  const tags = findStartTags(source);
  const before = await auditSource(file, abs, source, tags, options);
  const plan = planFixes(
    source,
    tags,
    before.map((issue) => ({ issue: strip(issue), src: issue.src })),
    options.auditConfig,
  );

  const base = { file, fixes: [], hints: plan.hints };
  if (plan.edits.length === 0) {
    return { ...base, status: "nothing-to-fix", verified: null, remaining: before.map(strip) };
  }

  // Apply the fixes in memory, then audit the result before deciding anything.
  const fixed = applyEdits(source, plan.edits);
  const fixedTags = findStartTags(fixed);
  const after = await auditSource(file, abs, fixed, fixedTags, options);

  const afterKeys = new Set(after.map(keyOf));
  const beforeKeys = new Set(before.map(keyOf));
  const unresolved = [];
  for (const fix of plan.fixes) {
    for (const code of fix.codes) {
      if (afterKeys.has(`${code}#${fix.index}`)) unresolved.push({ code, selector: fix.selector });
    }
  }
  const introduced = after.filter((issue) => !beforeKeys.has(keyOf(issue))).map(strip);
  const verified = fixedTags.length === tags.length && unresolved.length === 0 && introduced.length === 0;

  let status = verified ? "would-fix" : "unverified";
  if (verified && options.write) {
    await writeFile(abs, fixed);
    status = "fixed";
  }
  return {
    ...base,
    status,
    verified,
    fixes: plan.fixes.map(({ index, ...fix }) => fix),
    unresolved,
    introduced,
    remaining: (verified ? after : before).map(strip),
  };
}

/** Run the fixer over each file. Returns one result per file. */
export async function runFix(files, options) {
  const results = [];
  for (const file of files) {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(file)) {
      throw new RuntimeError(`fix works on HTML files, not URLs: ${file}`);
    }
    results.push(await fixFile(file, options));
  }
  return results;
}

export function buildFixReport(results, options, version) {
  const files = results.map((result) => {
    const counts = { error: 0, warning: 0 };
    for (const issue of result.remaining) counts[issue.severity] += 1;
    return { ...result, remainingCounts: counts };
  });
  const summary = { files: files.length, fixed: 0, hints: 0, remaining: { error: 0, warning: 0 } };
  for (const file of files) {
    summary.fixed += file.fixes.length;
    summary.hints += file.hints.length;
    summary.remaining.error += file.remainingCounts.error;
    summary.remaining.warning += file.remainingCounts.warning;
  }
  return {
    schemaVersion: FIX_SCHEMA_VERSION,
    tool: { name: "mudara", version },
    mode: options.write ? "write" : "dry-run",
    options: { root: options.root, exclude: options.exclude, failOn: options.failOn },
    summary,
    files: files.map(({ remainingCounts, remaining, ...file }) => ({ ...file, remaining: { counts: remainingCounts, issues: remaining } })),
  };
}

/** 0 when what remains is below --fail-on, 1 when it is not or a fix could not be verified. */
export function fixExitCode(report, failOn) {
  if (report.files.some((file) => file.status === "unverified")) return 1;
  const asAudit = {
    targets: report.files.map((file) => ({ issues: file.remaining.issues })),
  };
  return exitCodeFor(asAudit, failOn);
}

function plural(count, word) {
  const many = word.endsWith("x") ? `${word}es` : `${word}s`;
  return `${count} ${count === 1 ? word : many}`;
}

const STATUS = {
  fixed: "Fixed and verified",
  "would-fix": "Would fix (dry run, nothing written)",
  unverified: "Not written: the fixes did not verify",
  "nothing-to-fix": "Nothing to fix automatically",
};

export function renderFixMarkdown(report) {
  const { summary } = report;
  const lines = ["# Mudara fix", ""];
  const verb = report.mode === "write" ? "applied" : "proposed";
  lines.push(
    `${plural(summary.fixed, "fix")} ${verb}, ${plural(summary.hints, "issue")} left for a person, in ${plural(summary.files, "file")}.` +
      (report.mode === "dry-run" ? " Dry run: no file was changed. Add `--write` to apply." : ""),
    "",
  );
  for (const file of report.files) {
    lines.push(`## ${file.file}`, "", `${STATUS[file.status]}.`, "");
    if (file.fixes.length > 0) {
      lines.push("### Fixes", "");
      for (const fix of file.fixes) {
        lines.push(`- \`${fix.codes.join("`, `")}\` on ${fix.selector ?? "element"}: ${fix.description}`, "");
        lines.push("  ```diff", `  - ${fix.before}`, `  + ${fix.after}`, "  ```");
      }
      lines.push("");
    }
    if (file.unresolved?.length || file.introduced?.length) {
      lines.push("### Why nothing was written", "");
      for (const item of file.unresolved ?? []) lines.push(`- \`${item.code}\` on ${item.selector} was still reported after the fix.`);
      for (const item of file.introduced ?? []) lines.push(`- The fix introduced \`${item.code}\` on ${item.selector}.`);
      lines.push("");
    }
    if (file.hints.length > 0) {
      lines.push("### Needs a person", "", "| Rule | Element | Why it was not fixed | Suggestion |", "| --- | --- | --- | --- |");
      for (const hint of file.hints) {
        const cell = (text) => String(text ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
        lines.push(`| \`${hint.code}\` | ${cell(hint.selector)} | ${cell(hint.reason)} | ${cell(hint.suggestion)} |`);
      }
      lines.push("");
    }
    const { error, warning } = file.remaining.counts;
    lines.push(`Remaining after ${report.mode === "write" ? "the fixes" : "the proposed fixes"}: ${plural(error, "error")}, ${plural(warning, "warning")}.`, "");
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

export function renderFixReport(report, format) {
  return format === "json" ? `${JSON.stringify(report, null, 2)}\n` : renderFixMarkdown(report);
}
