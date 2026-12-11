// Build, render and grade audit reports. Pure functions, no browser needed.

export const SCHEMA_VERSION = 1;

const WEIGHT = { error: 2, warning: 1 };

/** Assemble the versioned JSON report from per-target results. */
export function buildReport(results, options, version) {
  const targets = results.map((result) => {
    const counts = { error: 0, warning: 0 };
    for (const issue of result.issues) counts[issue.severity] += 1;
    return {
      target: result.target,
      url: result.url,
      viewport: { width: options.width, height: options.height },
      counts,
      issues: result.issues,
    };
  });
  const summary = { targets: targets.length, error: 0, warning: 0 };
  for (const target of targets) {
    summary.error += target.counts.error;
    summary.warning += target.counts.warning;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: "mudara", version },
    options: { root: options.root, exclude: options.exclude, failOn: options.failOn },
    summary,
    targets,
  };
}

/** 0 when clean at the chosen level, 1 when the report should fail a build. */
export function exitCodeFor(report, failOn) {
  if (failOn === "none") return 0;
  const threshold = failOn === "warning" ? WEIGHT.warning : WEIGHT.error;
  for (const target of report.targets) {
    for (const issue of target.issues) {
      if (WEIGHT[issue.severity] >= threshold) return 1;
    }
  }
  return 0;
}

function cell(text) {
  return String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** A readable report for people and for pasting into a pull request. */
export function renderMarkdown(report) {
  const { summary } = report;
  const lines = ["# Mudara audit", ""];
  lines.push(
    summary.error + summary.warning === 0
      ? `No issues in ${plural(summary.targets, "target")}.`
      : `${plural(summary.error, "error")} and ${plural(summary.warning, "warning")} in ${plural(summary.targets, "target")}.`,
    "",
  );
  for (const target of report.targets) {
    lines.push(`## ${target.target}`, "");
    const viewport = `Viewport ${target.viewport.width}x${target.viewport.height}.`;
    if (target.issues.length === 0) {
      lines.push(`${viewport} No issues.`, "");
      continue;
    }
    lines.push(`${viewport} ${plural(target.counts.error, "error")}, ${plural(target.counts.warning, "warning")}.`, "");
    lines.push("| Severity | Rule | Element | Problem |", "| --- | --- | --- | --- |");
    for (const issue of target.issues) {
      lines.push(`| ${issue.severity} | \`${issue.code}\` | ${cell(issue.selector ?? "")} | ${cell(issue.message)} |`);
    }
    lines.push("");
    const fixable = target.issues.filter((issue) => issue.fix);
    if (fixable.length > 0) {
      lines.push("### Fixes", "");
      for (const issue of fixable) {
        const where = issue.selector ? ` on ${issue.selector}` : "";
        const detail = issue.expected && issue.observed ? ` (expected ${issue.expected}, found ${issue.observed})` : "";
        lines.push(`- \`${issue.code}\`${where}${detail}: ${issue.fix}`);
      }
      lines.push("");
    }
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

export function renderReport(report, format) {
  return format === "json" ? `${JSON.stringify(report, null, 2)}\n` : renderMarkdown(report);
}
