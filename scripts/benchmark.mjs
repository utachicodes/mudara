// Measure the audit's precision and recall, and write the report.
//
//   npm run benchmark                 run and write docs/benchmark/
//   npm run benchmark -- --check      run and exit 1 on a false positive in a clean page
//   npm run benchmark -- --stdout     print the summary instead of writing files
//
// Method: take clean pages, seed one defect per case with a seeded random
// choice of target, and check whether the audit reports the seeded rule.
// Recall is detected / seeded. Precision counts every report of a rule on a
// case that was not seeded with it, on clean pages and on pages seeded for
// another rule.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { withHarness } from "./fixtures-browser.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const TEMPLATE_DIR = join(root, "benchmark", "templates");
const OUT_DIR = join(root, "docs", "benchmark");
const CLEAN_WIDTHS = [1280, 768, 390];
const TARGETS_PER_MUTATION = 3;
/** Seeds tried per template and mutation. Seeds that do not make a real defect are discarded. */
const ATTEMPTS = 24;

function hash(text) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

export async function loadTemplates() {
  const files = (await readdir(TEMPLATE_DIR)).filter((file) => file.endsWith(".html")).sort();
  return Promise.all(
    files.map(async (file) => ({ name: file.replace(/\.html$/, ""), html: await readFile(join(TEMPLATE_DIR, file), "utf8") })),
  );
}

/** Run every case in one browser session and return the raw observations. */
export async function collect(templates) {
  return withHarness(async (page) => {
    await page.evaluate(async () => {
      window.mutations = await import("/benchmark/mutations.js");
    });
    const meta = await page.evaluate(() => ({
      rules: [...window.mudara.AUDIT_RULES],
      mutations: window.mutations.MUTATIONS.map(({ id, rule, summary }) => ({ id, rule, summary })),
    }));
    const browser = await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? "unknown");

    const run = (input) =>
      page.evaluate(({ html, mutationId, seed }) => {
        const host = document.getElementById("host");
        host.innerHTML = html;
        window.scrollTo(0, 0);
        let description = null;
        if (mutationId) {
          const mutation = window.mutations.MUTATIONS.find((m) => m.id === mutationId);
          const result = mutation.apply(host, window.mutations.createRandom(seed));
          const valid = result !== null && (!result.verify || result.verify());
          if (!valid) {
            host.replaceChildren();
            for (const extra of document.querySelectorAll("body > style")) extra.remove();
            return { applied: false, rejected: result !== null };
          }
          description = result.description;
        }
        const issues = window.mudara.auditUI(host).map(({ code, selector, message }) => ({ code, selector, message }));
        host.replaceChildren();
        for (const extra of document.querySelectorAll("body > style")) extra.remove();
        return { applied: true, description, issues };
      }, input);

    const clean = [];
    for (const template of templates) {
      for (const width of CLEAN_WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        const result = await run({ html: template.html, mutationId: null, seed: 0 });
        clean.push({ template: template.name, width, issues: result.issues });
      }
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    const seeded = [];
    const rejections = [];
    for (const template of templates) {
      for (const mutation of meta.mutations) {
        const seen = new Set();
        let rejected = 0;
        for (let k = 0; k < ATTEMPTS && seen.size < TARGETS_PER_MUTATION; k++) {
          const seed = hash(`${template.name}:${mutation.id}:${k}`);
          const result = await run({ html: template.html, mutationId: mutation.id, seed });
          if (!result.applied) {
            if (result.rejected) rejected++;
            continue;
          }
          if (seen.has(result.description)) continue;
          seen.add(result.description);
          seeded.push({
            template: template.name,
            mutation: mutation.id,
            rule: mutation.rule,
            description: result.description,
            codes: [...new Set(result.issues.map((issue) => issue.code))].sort(),
            issues: result.issues,
          });
        }
        rejections.push({ template: template.name, mutation: mutation.id, rejected, kept: seen.size });
      }
    }
    return { browser, rules: meta.rules, mutations: meta.mutations, clean, seeded, rejections };
  });
}

/** Turn observations into per-rule and per-mutation statistics. */
export function analyze({ rules, mutations, clean, seeded }) {
  const rate = (num, den) => (den === 0 ? null : Math.round((num / den) * 1000) / 1000);
  const perRule = rules.map((rule) => {
    const cases = seeded.filter((c) => c.rule === rule);
    const detected = cases.filter((c) => c.codes.includes(rule));
    const cleanFalse = clean.filter((c) => c.issues.some((i) => i.code === rule));
    const crossTalk = seeded.filter((c) => c.rule !== rule && c.codes.includes(rule));
    const tp = detected.length;
    const fp = cleanFalse.length + crossTalk.length;
    return {
      rule,
      seeded: cases.length,
      detected: tp,
      missed: cases.length - tp,
      recall: rate(tp, cases.length),
      falsePositivesClean: cleanFalse.length,
      falsePositivesCrossTalk: crossTalk.length,
      precision: rate(tp, tp + fp),
    };
  });
  const perMutation = mutations.map((m) => {
    const cases = seeded.filter((c) => c.mutation === m.id);
    const detected = cases.filter((c) => c.codes.includes(m.rule)).length;
    return { ...m, seeded: cases.length, detected, recall: rate(detected, cases.length) };
  });
  const misses = seeded
    .filter((c) => !c.codes.includes(c.rule))
    .map(({ template, mutation, rule, description, codes }) => ({ template, mutation, rule, description, firedInstead: codes }));
  const cleanFalsePositives = clean.flatMap((c) =>
    c.issues.map((i) => ({ template: c.template, width: c.width, code: i.code, selector: i.selector, message: i.message })),
  );
  const crossTalk = seeded.flatMap((c) =>
    c.codes.filter((code) => code !== c.rule).map((code) => ({ template: c.template, mutation: c.mutation, seededRule: c.rule, code, description: c.description })),
  );
  const totals = {
    templates: new Set(clean.map((c) => c.template)).size,
    cleanCases: clean.length,
    seededCases: seeded.length,
    detected: seeded.filter((c) => c.codes.includes(c.rule)).length,
    cleanFalsePositives: cleanFalsePositives.length,
  };
  return { perRule, perMutation, misses, cleanFalsePositives, crossTalk, totals };
}

const pct = (value) => (value === null ? "n/a" : `${Math.round(value * 1000) / 10}%`);

const MIN_CASES = 10;

export function renderReport(observed, stats, notes, templates = []) {
  const lines = [];
  const out = (line = "") => lines.push(line);
  out("# Audit benchmark");
  out();
  out("Generated by `npm run benchmark`. Do not edit by hand: change `benchmark/` and rerun.");
  out();
  out(`Browser: ${observed.browser}. Templates: ${stats.totals.templates}. Seeded cases: ${stats.totals.seededCases}. Clean cases: ${stats.totals.cleanCases}.`);
  out();
  if (notes.findings?.length) {
    out("## Findings");
    out();
    for (const finding of notes.findings) out(`- ${finding}`);
    out();
  }
  out("## Method");
  out();
  out("The fixture corpus in `fixtures/` checks that each rule fires where it should, but the fixtures were written to pass, so they cannot show a rule failing on pages it was not written for. This benchmark seeds defects instead.");
  out();
  const mudaraTemplates = templates.filter((t) => t.html.includes('class="md-')).length;
  const widths = `${CLEAN_WIDTHS.slice(0, -1).join(", ")}, and ${CLEAN_WIDTHS.at(-1)}`;
  out(`1. **Clean pages.** ${stats.totals.templates} hand-written pages in \`benchmark/templates/\` cover forms, cards, a table, an article, a pricing page, a landing page, and a translucent dashboard. ${mudaraTemplates} use Mudara's components and ${stats.totals.templates - mudaraTemplates} use their own CSS. Each must audit clean at ${widths}px wide. Any report there is a false positive.`);
  out(`2. **Seeded defects.** ${observed.mutations.length} mutations in \`benchmark/mutations.js\` each introduce one defect, such as a removed label, an off-scale font size, or a widened container. Each template gets up to ${TARGETS_PER_MUTATION} different targets per mutation, chosen by a seeded random function, so a run is reproducible.`);
  out("3. **Scoring.** Recall is the share of seeded defects whose rule fired. A false positive is any report of a rule on a case that was not seeded with it. It is split into clean pages (a plain false alarm) and pages seeded for a different rule (cross-talk, which can be a legitimate side effect of the defect). Precision is detected / (detected + false positives).");
  out();
  out("A seed only counts if it creates a real defect. Each mutation checks the result (a negative margin must actually overlap something, a widened box must actually pass its container) and the runner discards seeds that fail the check, so a miss is the audit's miss and not a bad seed.");
  out();
  out("Some mutations apply the defect through a stylesheet instead of an inline style. They are separate rows, because the audit reads inline styles and stylesheet rules by different routes.");
  out();
  out("## Results by rule");
  out();
  out("| Rule | Seeded | Detected | Recall | False positives (clean / cross-talk) | Precision |");
  out("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const row of stats.perRule) {
    out(`| \`${row.rule}\` | ${row.seeded} | ${row.detected} | ${pct(row.recall)} | ${row.falsePositivesClean} / ${row.falsePositivesCrossTalk} | ${pct(row.precision)} |`);
  }
  const overall = stats.totals;
  const thin = stats.perRule.filter((row) => row.seeded < MIN_CASES);
  out();
  if (thin.length) {
    out(`Thin evidence: ${thin.map((row) => `\`${row.rule}\` (${row.seeded})`).join(", ")} have fewer than ${MIN_CASES} seeded cases, so their percentages are rough.`);
    out();
  }
  out(`Overall recall: ${overall.detected} of ${overall.seededCases} seeded defects (${pct(overall.detected / overall.seededCases)}). False positives on clean pages: ${overall.cleanFalsePositives}.`);
  out();
  out("## Results by mutation");
  out();
  out("| Mutation | Rule | Seeded | Detected | Recall |");
  out("| --- | --- | ---: | ---: | ---: |");
  for (const row of stats.perMutation) {
    out(`| ${row.summary} | \`${row.rule}\` | ${row.seeded} | ${row.detected} | ${pct(row.recall)} |`);
  }
  out();
  out("## Misses");
  out();
  if (stats.misses.length === 0) {
    out("None.");
  } else {
    out("Seeded defects the audit did not report.");
    out();
    const byMutation = new Map();
    for (const miss of stats.misses) {
      if (!byMutation.has(miss.mutation)) byMutation.set(miss.mutation, []);
      byMutation.get(miss.mutation).push(miss);
    }
    for (const [mutation, items] of byMutation) {
      const summary = observed.mutations.find((m) => m.id === mutation).summary;
      out(`### ${summary} (${items.length} missed)`);
      out();
      if (notes.misses[mutation]) {
        out(notes.misses[mutation]);
        out();
      }
      for (const item of items.slice(0, 6)) out(`- \`${item.template}\`: ${item.description}`);
      if (items.length > 6) out(`- ... and ${items.length - 6} more`);
      out();
    }
  }
  out("## False positives");
  out();
  if (stats.cleanFalsePositives.length === 0) {
    out("**Clean pages: none.** No rule fired on any unmodified template at any width.");
  } else {
    out("**Clean pages.** These are reports on pages with no seeded defect:");
    out();
    for (const fp of stats.cleanFalsePositives) out(`- \`${fp.code}\` on \`${fp.template}\` at ${fp.width}px: ${fp.message}`);
  }
  out();
  if (stats.crossTalk.length === 0) {
    out("**Cross-talk: none.** No mutation set off a rule other than its own.");
  } else {
    out("**Cross-talk.** Rules that fired on a page seeded for a different rule. Many are legitimate side effects of the seeded defect:");
    out();
    const grouped = new Map();
    for (const item of stats.crossTalk) {
      const key = `${item.mutation}\u0000${item.code}`;
      grouped.set(key, [...(grouped.get(key) ?? []), item]);
    }
    for (const [key, items] of grouped) {
      const [mutation, code] = key.split("\u0000");
      out(`- Seeding \`${mutation}\` also reported \`${code}\` ${items.length} time${items.length === 1 ? "" : "s"}.${notes.crossTalk[key] ? ` ${notes.crossTalk[key]}` : ""}`);
    }
  }
  out();
  out("## Limits of this benchmark");
  out();
  out("- The templates and mutations were written by the same people who wrote the rules. A high score shows the rules do what they were written to do on varied pages. It does not show that they find every defect real generated UI contains.");
  out("- The page set is small (see the counts above), and the results depend on the browser and its fonts, because layout rules measure rendered text. The baseline here is from the browser named at the top.");
  out("- Every mutation introduces exactly one defect. Real pages combine several, and some defects hide others.");
  out("- Recall is only measured for defects the mutations can produce. A defect nobody thought to seed is not counted.");
  out();
  out("## Reproduce");
  out();
  out("```sh");
  out("npm run benchmark             # rewrite this report and results.json");
  out("npm run benchmark -- --check  # exit 1 if a clean page produces a false positive");
  out("```");
  out();
  return lines.join("\n");
}

async function readNotes() {
  try {
    return JSON.parse(await readFile(join(root, "benchmark", "notes.json"), "utf8"));
  } catch {
    return { misses: {}, crossTalk: {} };
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const observed = await collect(await loadTemplates());
  const stats = analyze(observed);
  const notes = await readNotes();
  const templates = await loadTemplates();
  if (process.argv.includes("--stdout")) {
    console.log(JSON.stringify({ browser: observed.browser, totals: stats.totals, perRule: stats.perRule, perMutation: stats.perMutation }, null, 2));
  } else if (!process.argv.includes("--check")) {
    await mkdir(OUT_DIR, { recursive: true });
    await writeFile(join(OUT_DIR, "README.md"), renderReport(observed, stats, notes, templates));
    await writeFile(
      join(OUT_DIR, "results.json"),
      `${JSON.stringify({ browser: observed.browser, totals: stats.totals, perRule: stats.perRule, perMutation: stats.perMutation, misses: stats.misses, cleanFalsePositives: stats.cleanFalsePositives, crossTalk: stats.crossTalk }, null, 2)}\n`,
    );
    console.log(`Wrote docs/benchmark/README.md and results.json (${stats.totals.seededCases} seeded, ${stats.totals.cleanCases} clean).`);
  }
  for (const row of stats.perRule) {
    console.log(`${row.rule.padEnd(24)} recall ${pct(row.recall).padStart(6)}  precision ${pct(row.precision).padStart(6)}  (${row.detected}/${row.seeded}, fp ${row.falsePositivesClean}+${row.falsePositivesCrossTalk})`);
  }
  if (stats.cleanFalsePositives.length > 0) {
    console.error(`\n${stats.cleanFalsePositives.length} false positive(s) on clean pages:`);
    for (const fp of stats.cleanFalsePositives) console.error(`  ${fp.code} on ${fp.template} at ${fp.width}px: ${fp.message}`);
    if (process.argv.includes("--check")) process.exitCode = 1;
  }
}
