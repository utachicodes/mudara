import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { HELP, UsageError, parseCli } from "./args.mjs";
import { buildReport, exitCodeFor, renderMarkdown, renderReport } from "./report.mjs";
import { buildFixReport, fixExitCode, renderFixReport, runFix } from "./fix.mjs";
import { ConfigError } from "../config/index.mjs";
import { loadConfig } from "./config.mjs";
import { renderInit, runInit } from "./init.mjs";
import { RuntimeError, auditTargets } from "./run.mjs";
import { auditSpecs, renderValidation, validateFiles, validationExitCode } from "./spec.mjs";

/** Ask a question on the terminal, or return null when stdin is not one. */
function defaultAsk() {
  if (!process.stdin.isTTY) return null;
  return async (question) => {
    const { createInterface } = await import("node:readline/promises");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  };
}

async function version() {
  const manifest = new URL("../package.json", import.meta.url);
  return JSON.parse(await readFile(fileURLToPath(manifest), "utf8")).version;
}

/**
 * Run the CLI. Returns the exit code instead of exiting, so tests can call it.
 * `io` carries stdout and stderr writers.
 */
export async function main(argv, io = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) }) {
  try {
    const command = parseCli(argv);
    if (command.command === "help") {
      io.out(HELP);
      return 0;
    }
    if (command.command === "version") {
      io.out(`${await version()}\n`);
      return 0;
    }
    if (command.command === "init") {
      const result = await runInit(command.options, "ask" in io ? io.ask : defaultAsk());
      io.out(renderInit(result, command.options));
      return 0;
    }
    if (command.command === "spec" && command.sub === "validate") {
      const results = await validateFiles(command.targets);
      io.out(renderValidation(results, command.options.format));
      return validationExitCode(results);
    }
    const { options: auditConfig } = await loadConfig({ path: command.options.config, disabled: command.options.noConfig });
    command.options.auditConfig = auditConfig;
    if (command.command === "fix") {
      const report = buildFixReport(await runFix(command.targets, command.options), command.options, await version());
      const text = renderFixReport(report, command.options.format);
      if (command.options.output) {
        await writeFile(command.options.output, text);
        io.err(`mudara: wrote ${command.options.output}\n`);
      } else {
        io.out(text);
      }
      return fixExitCode(report, command.options.failOn);
    }
    let results;
    let invalid = [];
    if (command.command === "spec") {
      ({ invalid, results } = await auditSpecs(command.targets, command.options));
      if (invalid.length > 0) io.err(renderValidation(invalid, "text"));
    } else {
      results = await auditTargets(command.targets, command.options);
    }
    const report = buildReport(results, command.options, await version());
    const text = renderReport(report, command.options.format);
    if (command.options.markdownOutput) {
      await writeFile(command.options.markdownOutput, renderMarkdown(report));
    }
    if (command.options.output) {
      await writeFile(command.options.output, text);
      io.err(`mudara: wrote ${command.options.output}\n`);
    } else {
      io.out(text);
    }
    const code = exitCodeFor(report, command.options.failOn);
    return invalid.length > 0 ? Math.max(code, 1) : code;
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`mudara: ${error.message}\nRun \`mudara --help\` for usage.\n`);
      return 2;
    }
    if (error instanceof ConfigError) {
      io.err(`mudara: invalid config. ${error.message}\n`);
      return 2;
    }
    if (error instanceof RuntimeError) {
      io.err(`mudara: ${error.message}\n`);
      return 2;
    }
    throw error;
  }
}
