// Team configuration for the audit: validation with errors a person can act on.
//
//   // mudara.config.mjs
//   import { defineConfig } from "mudara/config";
//   export default defineConfig({ typeScale: [14, 16, 20, 32], fontFamilies: ["Inter"] });
//
// Nothing here needs a browser. The CLI, the MCP server, and the Vite plugin all
// load the file through `loadConfig` (cli/config.mjs) and hand the result to the audit.

import { AUDIT_RULES, CONFIGURED_RULES } from "../dist/audit.js";

export class ConfigError extends Error {
  constructor(problems, source) {
    super(`${source}: ${problems.length === 1 ? problems[0] : `${problems.length} problems\n  - ${problems.join("\n  - ")}`}`);
    this.name = "ConfigError";
    this.problems = problems;
    this.source = source;
  }
}

const KEYS = ["typeScale", "fontFamilies", "minTargetHeight", "minContrast", "bannedCopy", "required", "rules", "customRules"];
const LEVELS = ["off", "warning", "error"];
const SEVERITIES = ["warning", "error"];
const CODE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** Identity helper so editors can type-check and autocomplete a config. */
export function defineConfig(config) {
  return config;
}

function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = row[j];
      row[j] = next;
    }
  }
  return row[b.length];
}

function suggest(word, choices) {
  let best = null;
  let bestDistance = Math.max(2, Math.floor(word.length / 3)) + 1;
  for (const choice of choices) {
    const d = distance(word.toLowerCase(), choice.toLowerCase());
    if (d < bestDistance) [best, bestDistance] = [choice, d];
  }
  return best ? ` Did you mean "${best}"?` : "";
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const show = (value) => (typeof value === "string" ? JSON.stringify(value) : Array.isArray(value) ? "an array" : value === null ? "null" : typeof value === "object" ? "an object" : String(value));

/** A function's source as an expression, so it can run inside a page. Method shorthand is normalised. */
export function functionSource(fn) {
  const text = Function.prototype.toString.call(fn).trim();
  if (/^(async\s+)?function\b/.test(text) || /^(async\s*)?(\([^)]*\)|[\w$]+)\s*=>/.test(text)) return text;
  return `function ${text.replace(/^async\s+/, "")}`;
}

/**
 * Check a config and return the options the audit takes. Throws a ConfigError that lists
 * every problem at once. Custom rules keep their `check` function and also get `checkSource`,
 * which is what the CLI sends to the page.
 */
export function validateConfig(input, { source = "mudara config" } = {}) {
  const problems = [];
  if (!isObject(input)) throw new ConfigError([`the config must be an object, got ${show(input)}. Export it with \`export default defineConfig({ ... })\`.`], source);

  for (const key of Object.keys(input)) {
    if (!KEYS.includes(key)) problems.push(`unknown option "${key}".${suggest(key, KEYS)} Known options: ${KEYS.join(", ")}.`);
  }
  const out = {};

  if (input.typeScale !== undefined) {
    const value = input.typeScale;
    if (!Array.isArray(value) || value.length === 0) {
      problems.push(`typeScale must be a non-empty array of px sizes, like [14, 16, 20, 32]. Got ${show(value)}.`);
    } else {
      const bad = value.findIndex((n) => typeof n !== "number" || !Number.isFinite(n) || n < 8 || n > 200);
      if (bad >= 0) problems.push(`typeScale[${bad}] must be a number from 8 to 200 (px), got ${show(value[bad])}.`);
      else out.typeScale = [...new Set(value)].sort((a, b) => a - b);
    }
  }

  if (input.fontFamilies !== undefined) {
    const value = input.fontFamilies;
    if (!Array.isArray(value) || value.length === 0 || value.some((f) => typeof f !== "string" || f.trim() === "")) {
      problems.push(`fontFamilies must be a non-empty array of font names, like ["Inter", "JetBrains Mono"]. Got ${show(value)}.`);
    } else {
      out.fontFamilies = value.map((f) => f.trim());
    }
  }

  if (input.minTargetHeight !== undefined) {
    const n = input.minTargetHeight;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 16 || n > 100) problems.push(`minTargetHeight must be a number from 16 to 100 (px), got ${show(n)}.`);
    else out.minTargetHeight = n;
  }

  if (input.minContrast !== undefined) {
    const n = input.minContrast;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 1 || n > 21) problems.push(`minContrast must be a contrast ratio from 1 to 21, like 4.5 or 7. Got ${show(n)}.`);
    else out.minContrast = n;
  }

  if (input.bannedCopy !== undefined) {
    if (!Array.isArray(input.bannedCopy)) {
      problems.push(`bannedCopy must be an array of strings or { pattern, flags?, message? } objects. Got ${show(input.bannedCopy)}.`);
    } else {
      out.bannedCopy = [];
      input.bannedCopy.forEach((entry, i) => {
        const item = typeof entry === "string" ? { pattern: entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags: "i" } : entry;
        if (!isObject(item) || typeof item.pattern !== "string" || item.pattern === "") {
          problems.push(`bannedCopy[${i}] must be a non-empty string or an object with a "pattern" string, got ${show(entry)}.`);
          return;
        }
        if (item.flags !== undefined && (typeof item.flags !== "string" || !/^[gimsuy]*$/.test(item.flags))) {
          problems.push(`bannedCopy[${i}].flags must use only the letters g, i, m, s, u, y, got ${show(item.flags)}.`);
          return;
        }
        if (item.message !== undefined && typeof item.message !== "string") {
          problems.push(`bannedCopy[${i}].message must be a string, got ${show(item.message)}.`);
          return;
        }
        try {
          // eslint-disable-next-line no-new
          new RegExp(item.pattern, item.flags ?? "i");
        } catch (error) {
          problems.push(`bannedCopy[${i}].pattern is not a valid regular expression: ${error.message}`);
          return;
        }
        out.bannedCopy.push({ pattern: item.pattern, flags: item.flags ?? "i", ...(item.message ? { message: item.message } : {}) });
      });
    }
  }

  if (input.required !== undefined) {
    if (!Array.isArray(input.required)) {
      problems.push(`required must be an array of { selector, message?, severity? } objects. Got ${show(input.required)}.`);
    } else {
      out.required = [];
      input.required.forEach((item, i) => {
        if (!isObject(item) || typeof item.selector !== "string" || item.selector.trim() === "") {
          problems.push(`required[${i}] must be an object with a "selector" string, like { selector: "main h1" }. Got ${show(item)}.`);
          return;
        }
        if (item.severity !== undefined && !SEVERITIES.includes(item.severity)) {
          problems.push(`required[${i}].severity must be "warning" or "error", got ${show(item.severity)}.`);
          return;
        }
        if (item.message !== undefined && typeof item.message !== "string") {
          problems.push(`required[${i}].message must be a string, got ${show(item.message)}.`);
          return;
        }
        out.required.push({ selector: item.selector, ...(item.message ? { message: item.message } : {}), ...(item.severity ? { severity: item.severity } : {}) });
      });
    }
  }

  const customCodes = [];
  if (input.customRules !== undefined) {
    if (!Array.isArray(input.customRules)) {
      problems.push(`customRules must be an array of { code, check } objects. Got ${show(input.customRules)}.`);
    } else {
      out.customRules = [];
      input.customRules.forEach((rule, i) => {
        if (!isObject(rule)) {
          problems.push(`customRules[${i}] must be an object with "code" and "check", got ${show(rule)}.`);
          return;
        }
        if (typeof rule.code !== "string" || !CODE.test(rule.code)) {
          problems.push(`customRules[${i}].code must be lowercase words joined by dashes, like "no-lorem-ipsum". Got ${show(rule.code)}.`);
          return;
        }
        if ([...AUDIT_RULES, ...CONFIGURED_RULES, "rule-error"].includes(rule.code)) {
          problems.push(`customRules[${i}].code "${rule.code}" is already a built-in rule. Pick another code.`);
          return;
        }
        if (customCodes.includes(rule.code)) {
          problems.push(`customRules[${i}].code "${rule.code}" is used twice.`);
          return;
        }
        if (typeof rule.check !== "function") {
          problems.push(`customRules[${i}].check must be a function (root, { elements, describe }) that returns findings, got ${show(rule.check)}.`);
          return;
        }
        if (rule.severity !== undefined && !SEVERITIES.includes(rule.severity)) {
          problems.push(`customRules[${i}].severity must be "warning" or "error", got ${show(rule.severity)}.`);
          return;
        }
        customCodes.push(rule.code);
        out.customRules.push({
          code: rule.code,
          ...(rule.severity ? { severity: rule.severity } : {}),
          check: rule.check,
          checkSource: functionSource(rule.check),
        });
      });
    }
  }

  if (input.rules !== undefined) {
    if (!isObject(input.rules)) {
      problems.push(`rules must be an object from rule code to "off", "warning", or "error". Got ${show(input.rules)}.`);
    } else {
      const known = [...AUDIT_RULES, ...CONFIGURED_RULES, ...customCodes];
      out.rules = {};
      for (const [code, level] of Object.entries(input.rules)) {
        if (!known.includes(code)) {
          problems.push(`rules.${code}: no rule has this code.${suggest(code, known)}`);
        } else if (!LEVELS.includes(level)) {
          problems.push(`rules.${code} must be "off", "warning", or "error", got ${show(level)}.`);
        } else {
          out.rules[code] = level;
        }
      }
    }
  }

  if (problems.length > 0) throw new ConfigError(problems, source);
  return out;
}

/** What goes over the wire to a page: the same options, with each custom rule as source text. */
export function serializeOptions(options) {
  if (!options) return undefined;
  const { customRules, ...rest } = options;
  return { ...rest, ...(customRules ? { customRules: customRules.map(({ code, severity, checkSource }) => ({ code, severity, checkSource })) } : {}) };
}
