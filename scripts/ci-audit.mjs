// Run `mudara audit` for the GitHub Action in action.yml, publish the results,
// and always exit 0 so the report can be uploaded. A later step applies the
// gate from the `exit-code` output. Configuration comes from environment
// variables, never from shell-interpolated text.
//
// MUDARA_TARGETS      required, whitespace-separated URLs or HTML files
// MUDARA_COMMAND      how to start the CLI (default "npx --no-install mudara")
// MUDARA_FAIL_ON      error | warning | none (default error)
// MUDARA_ROOT         audit inside this selector
// MUDARA_EXCLUDE      selectors to remove, one per line
// MUDARA_WIDTH, MUDARA_HEIGHT, MUDARA_WAIT
// MUDARA_OUTPUT_DIR   where report.json and report.md go (default mudara-audit)
// MUDARA_COMMENT      "true" to post or update a pull-request comment
//
// Writes to GITHUB_OUTPUT and GITHUB_STEP_SUMMARY when they are set.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MARKER = "<!-- mudara-audit -->";

function list(value) {
  return (value ?? "").split(/\s+/).filter(Boolean);
}

export function buildArgs(env, outputDir) {
  const targets = list(env.MUDARA_TARGETS);
  if (targets.length === 0) throw new Error("targets is required: give at least one URL or HTML file");
  const args = ["audit", ...targets, "--format", "json", "--output", join(outputDir, "report.json")];
  args.push("--markdown-output", join(outputDir, "report.md"));
  args.push("--fail-on", env.MUDARA_FAIL_ON || "error");
  if (env.MUDARA_ROOT) args.push("--root", env.MUDARA_ROOT);
  for (const selector of (env.MUDARA_EXCLUDE ?? "").split("\n").map((line) => line.trim()).filter(Boolean)) {
    args.push("--exclude", selector);
  }
  for (const [name, flag] of [["MUDARA_WIDTH", "--width"], ["MUDARA_HEIGHT", "--height"], ["MUDARA_WAIT", "--wait"]]) {
    if (env[name]) args.push(flag, env[name]);
  }
  return args;
}

export function commentBody(markdown, exitCode, failOn) {
  const status = exitCode === 0 ? "passed" : exitCode === 1 ? `failed (issues at ${failOn} or worse)` : "could not run";
  return `${MARKER}\n**Mudara audit ${status}**\n\n${markdown}`;
}

/** Create or update the single Mudara comment on a pull request. Never throws. */
export async function postComment(env, body, fetchImpl = fetch) {
  try {
    const eventPath = env.GITHUB_EVENT_PATH;
    const number = eventPath && existsSync(eventPath) ? JSON.parse(readFileSync(eventPath, "utf8")).pull_request?.number : undefined;
    if (!number || !env.GITHUB_REPOSITORY || !env.GITHUB_TOKEN) return "skipped: not a pull request run, or no token";
    const api = env.GITHUB_API_URL || "https://api.github.com";
    const headers = {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "mudara-audit-action",
    };
    const base = `${api}/repos/${env.GITHUB_REPOSITORY}/issues`;
    const existing = await fetchImpl(`${base}/${number}/comments?per_page=100`, { headers });
    if (!existing.ok) return `skipped: could not list comments (HTTP ${existing.status})`;
    const found = (await existing.json()).find((comment) => comment.body?.includes(MARKER));
    const response = found
      ? await fetchImpl(`${base}/comments/${found.id}`, { method: "PATCH", headers, body: JSON.stringify({ body }) })
      : await fetchImpl(`${base}/${number}/comments`, { method: "POST", headers, body: JSON.stringify({ body }) });
    return response.ok ? (found ? "updated comment" : "posted comment") : `skipped: HTTP ${response.status} (fork pull requests cannot comment)`;
  } catch (error) {
    return `skipped: ${error.message}`;
  }
}

function setOutput(env, name, value) {
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

export async function run(env = process.env) {
  const outputDir = env.MUDARA_OUTPUT_DIR || "mudara-audit";
  mkdirSync(outputDir, { recursive: true });
  const failOn = env.MUDARA_FAIL_ON || "error";
  const [command, ...prefix] = (env.MUDARA_COMMAND || "npx --no-install mudara").split(/\s+/).filter(Boolean);

  const result = spawnSync(command, [...prefix, ...buildArgs(env, outputDir)], { encoding: "utf8", env });
  process.stderr.write(result.stderr ?? "");
  const exitCode = result.status ?? 2;

  const jsonPath = join(outputDir, "report.json");
  const markdownPath = join(outputDir, "report.md");
  let errors = 0;
  let warnings = 0;
  let markdown;
  if (existsSync(jsonPath) && existsSync(markdownPath)) {
    const report = JSON.parse(readFileSync(jsonPath, "utf8"));
    errors = report.summary.error;
    warnings = report.summary.warning;
    markdown = readFileSync(markdownPath, "utf8");
  } else {
    // The CLI stops with exit 2 before it writes anything when, for example, a file is missing.
    markdown = `# Mudara audit\n\nThe audit could not run.\n\n\`\`\`\n${(result.stderr || result.error?.message || "unknown error").trim()}\n\`\`\`\n`;
    writeFileSync(markdownPath, markdown);
  }

  setOutput(env, "exit-code", exitCode);
  setOutput(env, "errors", errors);
  setOutput(env, "warnings", warnings);
  setOutput(env, "report-json", jsonPath);
  setOutput(env, "report-markdown", markdownPath);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  if (env.MUDARA_COMMENT === "true") {
    process.stderr.write(`mudara: ${await postComment(env, commentBody(markdown, exitCode, failOn))}\n`);
  }
  return exitCode;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  try {
    await run();
  } catch (error) {
    process.stderr.write(`mudara: ${error.message}\n`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "exit-code=2\n");
  }
}
