import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";

import { ConfigError, defineConfig, functionSource, serializeOptions, validateConfig } from "../config/index.mjs";

const window = new Window({ url: "http://localhost" });
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;
globalThis.Element = window.Element;
globalThis.HTMLElement = window.HTMLElement;

const { auditUI, AUDIT_RULES, CONFIGURED_RULES } = await import("../dist/index.js");

function audit(html, options) {
  const root = document.createElement("div");
  document.body.append(root);
  root.innerHTML = html;
  const issues = auditUI(root, options);
  root.remove();
  return issues;
}
const codes = (issues) => issues.map((issue) => issue.code);

// ---- zero config ------------------------------------------------------------------

test("with no options, or empty ones, the audit is exactly what it was", () => {
  const html = `<p style="font-size: 15px; font-family: Papyrus">a &#8212; b</p><img src="x.png"><button style="outline: none">go</button>`;
  const plain = audit(html);
  assert.ok(plain.length >= 4, "the sample page really has issues");
  assert.deepEqual(audit(html, {}), plain);
  assert.deepEqual(audit(html, { rules: {}, bannedCopy: [], required: [], customRules: [], fontFamilies: undefined }), plain);
});

test("the configured rules are separate from the built-in list and never run by default", () => {
  for (const code of CONFIGURED_RULES) assert.ok(!AUDIT_RULES.includes(code));
  assert.deepEqual(codes(audit(`<p>lorem ipsum</p>`)), []);
});

// ---- type scale, fonts, severity ----------------------------------------------------

test("typeScale replaces the default scale, in the verdict and in the message", () => {
  const html = `<p style="font-size: 18px">hello</p>`;
  assert.deepEqual(codes(audit(html)), [], "18px is on the default scale");
  const [issue] = audit(html, { typeScale: [14, 16, 20] });
  assert.equal(issue.code, "font-size-off-scale");
  assert.match(issue.message, /\(14, 16, 20\)/);
  assert.equal(issue.expected, "20px", "ties go to the larger step");
  assert.deepEqual(codes(audit(`<p style="font-size: 15px">hello</p>`, { typeScale: [15, 30] })), [], "15px is allowed once the team says so");
});

test("fontFamilies allows the team's fonts and still reports others, and Mudara's tokens stay allowed", () => {
  const options = { fontFamilies: ["Inter", "JetBrains Mono"] };
  assert.deepEqual(codes(audit(`<p style="font-family: 'Inter', sans-serif">x</p>`, options)), []);
  assert.deepEqual(codes(audit(`<p style="font-family: var(--md-font-sans)">x</p>`, options)), []);
  const [issue] = audit(`<p style="font-family: Papyrus, fantasy">x</p>`, options);
  assert.equal(issue.code, "font-family-off-scale");
  assert.match(issue.message, /team list \(Inter, JetBrains Mono\)/);
  assert.deepEqual(codes(audit(`<p style="font-family: 'Inter'">x</p>`)), ["font-family-off-scale"], "without the team list it is a one-off font");
});

test("rules can be turned off or re-leveled, built-in and custom alike", () => {
  const html = `<p>a &#8212; b</p><img src="x.png">`;
  assert.deepEqual(codes(audit(html)).sort(), ["img-alt", "no-em-dash"]);
  assert.deepEqual(codes(audit(html, { rules: { "no-em-dash": "off" } })), ["img-alt"]);
  const imgAlt = audit(html, { rules: { "img-alt": "warning" } }).find((i) => i.code === "img-alt");
  assert.equal(imgAlt.severity, "warning");
  const emDash = audit(html, { rules: { "no-em-dash": "error" } }).find((i) => i.code === "no-em-dash");
  assert.equal(emDash.severity, "error");
});

// ---- banned copy, required patterns ---------------------------------------------------

test("bannedCopy reports each match once per element, with the team's message as the fix", () => {
  const options = { bannedCopy: [{ pattern: "\\bsynergy\\b", message: "Say what it does." }] };
  const issues = audit(`<p>Synergy here and synergy there</p><p>fine</p><script>var synergy = 1;</script>`, options);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, "banned-copy");
  assert.equal(issues[0].fix, "Say what it does.");
  assert.match(issues[0].message, /"Synergy"/);
  assert.equal(issues[0].selector, "p");
});

test("required reports a missing pattern once, at its own severity, and is quiet when present", () => {
  const options = { required: [{ selector: "h1", severity: "error", message: "Add a page title." }] };
  const missing = audit(`<p>no title</p>`, options);
  assert.equal(missing.length, 1);
  assert.deepEqual([missing[0].code, missing[0].severity, missing[0].fix], ["required-pattern", "error", "Add a page title."]);
  assert.deepEqual(codes(audit(`<h1>Title</h1>`, options)), []);
  assert.deepEqual(codes(audit(`<p>x</p>`, { required: [{ selector: "h1" }] })), ["required-pattern"]);
  assert.equal(audit(`<p>x</p>`, { required: [{ selector: "h1" }] })[0].severity, "warning");
});

test("a bad regex or selector is reported as an issue instead of crashing the audit", () => {
  assert.deepEqual(codes(audit(`<p>x</p>`, { bannedCopy: [{ pattern: "(" }] })), ["banned-copy"]);
  assert.deepEqual(codes(audit(`<p>x</p>`, { required: [{ selector: "p[" }] })), ["required-pattern"]);
});

// ---- custom rules -----------------------------------------------------------------------

test("a custom rule's findings become issues with its code, severity, and details", () => {
  const rule = {
    code: "no-lorem",
    severity: "error",
    check(root, { elements, describe }) {
      return elements
        .filter((el) => el.tagName === "P" && el.textContent.includes("lorem"))
        .map((el) => ({ message: `${describe(el)} has placeholder text.`, element: el, fix: "Write real copy." }));
    },
  };
  const issues = audit(`<p>lorem ipsum</p><p>real</p>`, { customRules: [rule] });
  assert.equal(issues.length, 1);
  assert.deepEqual([issues[0].code, issues[0].severity, issues[0].selector, issues[0].fix], ["no-lorem", "error", "p", "Write real copy."]);
  assert.deepEqual(codes(audit(`<p>lorem</p>`, { customRules: [rule], rules: { "no-lorem": "off" } })), [], "rules can switch a custom rule off");
});

test("a custom rule that throws, or returns nothing, cannot break the audit", () => {
  const issues = audit(`<p>x</p>`, { customRules: [{ code: "boom", check() { throw new Error("nope"); } }, { code: "quiet", check() {} }] });
  assert.deepEqual(codes(issues), ["rule-error"]);
  assert.match(issues[0].message, /"boom" threw: nope/);
});

// ---- validation ---------------------------------------------------------------------------

function problems(config) {
  try {
    validateConfig(config, { source: "test.mjs" });
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.problems;
  }
  return [];
}

test("a valid config passes, is normalised, and defineConfig returns it untouched", () => {
  const config = { typeScale: [20, 14, 16, 14], fontFamilies: [" Inter "], minContrast: 7, bannedCopy: ["a.b"], rules: { "no-em-dash": "off" } };
  assert.equal(defineConfig(config), config);
  const options = validateConfig(config);
  assert.deepEqual(options.typeScale, [14, 16, 20], "sorted and de-duplicated");
  assert.deepEqual(options.fontFamilies, ["Inter"]);
  assert.deepEqual(options.bannedCopy, [{ pattern: "a\\.b", flags: "i" }], "a plain string is matched literally, ignoring case");
  assert.deepEqual(validateConfig({}), {});
});

test("every problem is reported at once, each saying what to change", () => {
  const found = problems({
    fontFamily: ["Inter"],
    typeScale: [14, "big"],
    minTargetHeight: 5,
    minContrast: 30,
    bannedCopy: [{ pattern: "(" }, { pattern: "ok", flags: "x" }, 4],
    required: [{ selector: "" }, { selector: "h1", severity: "loud" }],
    rules: { "font-size-of-scale": "off", "text-contrast": "loud" },
    customRules: [{ code: "Bad Code", check() {} }, { code: "img-alt", check() {} }, { code: "fine" }],
  });
  const text = found.join("\n");
  assert.match(text, /unknown option "fontFamily"\. Did you mean "fontFamilies"\?/);
  assert.match(text, /typeScale\[1\] must be a number from 8 to 200/);
  assert.match(text, /minTargetHeight must be a number from 16 to 100/);
  assert.match(text, /minContrast must be a contrast ratio from 1 to 21/);
  assert.match(text, /bannedCopy\[0\]\.pattern is not a valid regular expression/);
  assert.match(text, /bannedCopy\[1\]\.flags/);
  assert.match(text, /bannedCopy\[2\] must be a non-empty string or an object/);
  assert.match(text, /required\[0\] must be an object with a "selector"/);
  assert.match(text, /required\[1\]\.severity must be "warning" or "error"/);
  assert.match(text, /rules\.font-size-of-scale: no rule has this code\. Did you mean "font-size-off-scale"\?/);
  assert.match(text, /rules\.text-contrast must be "off", "warning", or "error"/);
  assert.match(text, /customRules\[0\]\.code must be lowercase words joined by dashes/);
  assert.match(text, /customRules\[1\]\.code "img-alt" is already a built-in rule/);
  assert.match(text, /customRules\[2\]\.check must be a function/);
  assert.equal(found.length, 14, found.join("\n"));
  assert.throws(() => validateConfig("nope", { source: "x" }), /must be an object/);
});

test("rules may name a custom rule from the same config", () => {
  assert.deepEqual(problems({ customRules: [{ code: "no-x", check() {} }], rules: { "no-x": "error" } }), []);
  assert.equal(problems({ rules: { "no-x": "error" } }).length, 1);
});

test("custom rules travel as source text, whatever way the function was written", () => {
  for (const check of [
    function (root) { return root ? [] : null; },
    (root) => (root ? [] : null),
    async (root) => [],
    { check(root) { return [root]; } }.check,
    { async check(root) { return [root]; } }.check,
  ]) {
    const source = functionSource(check);
    const revived = new Function(`return (${source});`)();
    assert.equal(typeof revived, "function", source);
  }
  const wire = serializeOptions(validateConfig({ customRules: [{ code: "x-y", check(root) { return [root.tagName]; } }] }));
  assert.deepEqual(Object.keys(wire.customRules[0]).sort(), ["checkSource", "code", "severity"]);
  assert.deepEqual(new Function(`return (${wire.customRules[0].checkSource});`)()({ tagName: "DIV" }), ["DIV"]);
  assert.equal(serializeOptions(undefined), undefined);
});
