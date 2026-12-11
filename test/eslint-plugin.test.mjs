import assert from "node:assert/strict";
import test from "node:test";

import { ESLint, RuleTester } from "eslint";

import plugin, { recommendedRules } from "../eslint-plugin/index.mjs";
import { examples } from "../eslint-plugin/examples.mjs";

const languageOptions = { ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } };

// Run RuleTester's cases synchronously inside the test that calls it. Registering them as
// node:test subtests would let the parent finish first and cancel them.
RuleTester.describe = (name, fn) => fn();
RuleTester.it = (name, fn) => fn();
RuleTester.itOnly = RuleTester.it;

for (const [name, rule] of Object.entries(plugin.rules)) {
  const spec = examples[name];
  test(`${name}: valid and invalid examples behave as documented`, () => {
    assert.ok(spec, `${name} has examples`);
    const tester = new RuleTester({ languageOptions });
    tester.run(name, rule, {
      valid: spec.valid.map(({ code }) => ({ code })),
      invalid: spec.invalid.map(({ code, errors, output }) => ({
        code,
        errors: errors.map((messageId) => ({ messageId })),
        ...(output === undefined ? {} : { output }),
      })),
    });
  });
}

test("every rule has at least two valid and two invalid examples, and a description", () => {
  for (const [name, rule] of Object.entries(plugin.rules)) {
    assert.ok(examples[name].valid.length >= 2, `${name} valid examples`);
    assert.ok(examples[name].invalid.length >= 2, `${name} invalid examples`);
    assert.ok(rule.meta.docs.description.length > 20, `${name} description`);
    assert.ok(rule.meta.messages && Object.keys(rule.meta.messages).length > 0, `${name} messages`);
  }
  assert.deepEqual(Object.keys(examples).sort(), Object.keys(plugin.rules).sort(), "no orphan examples");
});

test("rules that fix declare it, and fixes only appear where documented", () => {
  for (const [name, rule] of Object.entries(plugin.rules)) {
    const fixes = examples[name].invalid.some((example) => example.output !== undefined);
    assert.equal(rule.meta.fixable === "code", fixes, `${name}: meta.fixable matches its examples`);
  }
});

test("the recommended config enables every rule, with severities that follow the audit", () => {
  assert.deepEqual(Object.keys(recommendedRules).sort(), Object.keys(plugin.rules).map((n) => `mudara/${n}`).sort());
  assert.equal(recommendedRules["mudara/no-focus-outline-removal"], "error");
  assert.equal(recommendedRules["mudara/no-em-dash"], "warn");
});

test("a real ESLint run with the recommended config reports and fixes", async () => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: plugin.configs.recommended, fix: true });
  const source = `export const A = () => (
  <main>
    <p style={{ fontSize: 26 }}>Totals — this month</p>
    <input placeholder="Name" />
    <div onClick={save}>Save</div>
    <button style={{ outline: "none", minHeight: 44 }}>Go</button>
  </main>
);
`;
  const [result] = await eslint.lintText(source, { filePath: "App.jsx" });
  const left = result.messages.map((m) => m.ruleId).sort();
  assert.deepEqual(left, ["mudara/no-clickable-div", "mudara/no-em-dash", "mudara/no-placeholder-only-label"]);
  assert.match(result.output, /fontSize: "var\(--md-text-2xl, 24px\)"/);
  assert.match(result.output, /<button style=\{\{ minHeight: 44 \}\}>/);
  assert.match(result.output, /Totals — this month/, "copy is never rewritten");
});

test("the plugin ignores code that has no UI in it", async () => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: plugin.configs.recommended });
  const [result] = await eslint.lintText(`const x = { fontSize: 99, outline: "none" };\nfunction h() {}\nh(x);\nconst note = "a — b";\n`, { filePath: "lib.js" });
  assert.deepEqual(result.messages, []);
});

import { Window } from "happy-dom";

import { nearestSteps } from "../eslint-plugin/shared.mjs";

test("the plugin's type scale agrees with the audit's for every size from 8px to 40px", async () => {
  const window = new Window({ url: "http://localhost" });
  Object.assign(globalThis, { window, document: window.document, Node: window.Node, Element: window.Element, HTMLElement: window.HTMLElement });
  const { auditUI } = await import("../dist/index.js");
  const disagreements = [];
  for (let size = 8; size <= 40; size += 0.5) {
    const host = document.createElement("div");
    host.innerHTML = `<p style="font-size: ${size}px">x</p>`;
    const auditSays = auditUI(host).some((issue) => issue.code === "font-size-off-scale");
    const steps = nearestSteps(size);
    const pluginSays = !(steps.length === 1 && steps[0] === size);
    if (auditSays !== pluginSays) disagreements.push({ size, auditSays, pluginSays });
  }
  assert.deepEqual(disagreements, []);
});

import { readFile } from "node:fs/promises";

import { render } from "../scripts/gen-eslint-docs.mjs";

test("docs/eslint.md is generated from the tested examples and is up to date", async () => {
  const docs = await readFile(new URL("../docs/eslint.md", import.meta.url), "utf8");
  assert.equal(docs, render(), "run: node scripts/gen-eslint-docs.mjs");
  for (const [name, spec] of Object.entries(examples)) {
    assert.ok(docs.includes(`## ${name}`));
    for (const example of [...spec.valid, ...spec.invalid]) assert.ok(docs.includes(example.code), `${name}: ${example.code}`);
  }
});

test("every rule's documented limitations section is present, and audit codes are real", async () => {
  const { AUDIT_RULES } = await import("../dist/audit.js");
  const docs = await readFile(new URL("../docs/eslint.md", import.meta.url), "utf8");
  for (const [name, rule] of Object.entries(plugin.rules)) {
    const section = docs.split(`## ${name}\n`)[1].split("\n## ")[0];
    assert.match(section, /### Limitations\n\n- /, `${name} documents limitations`);
    if (rule.meta.docs.auditCode) assert.ok(AUDIT_RULES.includes(rule.meta.docs.auditCode), `${name} maps to a real audit code`);
  }
});

test("the plugin loads through the package's public entry point", async () => {
  const entry = await import("mudara/eslint");
  assert.equal(entry.default.meta.name, "eslint-plugin-mudara");
  assert.deepEqual(Object.keys(entry.default.rules).sort(), Object.keys(plugin.rules).sort());
});

test("a well-written component produces no reports", async () => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: plugin.configs.recommended });
  const source = `
import { useState } from "react";

export function Settings({ user, onSave }) {
  const [name, setName] = useState(user.name);
  return (
    <form onSubmit={onSave} className="settings">
      <h1 style={{ fontSize: "var(--md-text-2xl)" }}>Team settings</h1>
      <label htmlFor="name">Name</label>
      <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" />
      <label>
        Email
        <input type="email" placeholder="you@example.com" />
      </label>
      <input type="search" placeholder="Search" aria-label="Search" />
      <select aria-label="Channel" style={{ paddingRight: 36 }}>
        <option>Email</option>
      </select>
      <button type="submit" style={{ minHeight: 44, fontSize: 16, outline: "2px solid blue" }}>Save: all changes</button>
      <div role="button" tabIndex={0} onClick={onSave} onKeyDown={onSave}>Fallback</div>
      <p className="text-sm text-gray-700">Pages 3-5, updated daily.</p>
      <p style={{ fontSize: size, fontFamily: "inherit" }}>Dynamic</p>
    </form>
  );
}
`;
  const [result] = await eslint.lintText(source, { filePath: "Settings.jsx" });
  assert.deepEqual(result.messages.map((m) => `${m.ruleId}: ${m.message}`), []);
});
