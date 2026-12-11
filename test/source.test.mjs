import assert from "node:assert/strict";
import test from "node:test";

import { planFixes } from "../cli/fixes.mjs";
import { MARKER, applyEdits, findStartTags, instrument, isTemplated, planStyleEdits } from "../cli/source.mjs";

const edit = (source, tagName, changes) => {
  const tag = findStartTags(source).find((t) => t.name === tagName);
  const plan = planStyleEdits(source, tag, changes);
  return plan.reason ? { reason: plan.reason } : applyEdits(source, plan.edits);
};

test("findStartTags skips comments, doctype, raw text, and closing tags", () => {
  const source = `<!doctype html><!-- <b> --><p>a</p><script>if (a<b) { x = "<i>" }</script><style>p>i{}</style><textarea><u></textarea><em>x</em>`;
  assert.deepEqual(findStartTags(source).map((t) => t.name), ["p", "script", "style", "textarea", "em"]);
});

test("findStartTags reads quoted, single-quoted, bare, and valueless attributes, even with > inside", () => {
  const source = `<a href="/x?a>b" title='it"s' data-n=5 hidden style="color: red">`;
  const [tag] = findStartTags(source);
  const value = (name) => source.slice(tag.attrs[name].valueStart, tag.attrs[name].valueEnd);
  assert.equal(value("href"), "/x?a>b");
  assert.equal(value("title"), 'it"s');
  assert.equal(value("data-n"), "5");
  assert.equal(tag.attrs.hidden.valueStart, null);
  assert.equal(value("style"), "color: red");
  assert.equal(tag.end, source.length);
});

test("instrument tags every start tag with its index and changes nothing else", () => {
  const source = `<ul class="a"><li>x</li><!-- <li> --></ul>`;
  const marked = instrument(source);
  assert.equal(marked, `<ul ${MARKER}="0" class="a"><li ${MARKER}="1">x</li><!-- <li> --></ul>`);
  assert.equal(marked.replace(new RegExp(` ${MARKER}="\\d+"`, "g"), ""), source);
});

test("planStyleEdits replaces, removes, and appends while keeping other declarations exactly", () => {
  assert.equal(
    edit(`<p style="font-size: 13.5px; color:red;">`, "p", [{ property: "font-size", set: "var(--md-text-sm, 14px)" }]),
    `<p style="font-size: var(--md-text-sm, 14px); color:red;">`,
  );
  assert.equal(edit(`<b style="outline:none; margin: 0">`, "b", [{ property: "outline", remove: true }]), `<b style="margin: 0">`);
  assert.equal(
    edit(`<i style="height: 24px">`, "i", [{ property: "height", remove: true }, { property: "min-height", set: "44px" }]),
    `<i style="min-height: 44px">`,
  );
  assert.equal(edit(`<a style="color:red">`, "a", [{ property: "padding", set: "1px" }]), `<a style="color:red; padding: 1px">`);
});

test("planStyleEdits drops the whole attribute when nothing is left, and keeps !important", () => {
  assert.equal(edit(`<button type="button" style="outline: none">`, "button", [{ property: "outline", remove: true }]), `<button type="button">`);
  assert.equal(edit(`<p style="font-size: 15px !important">`, "p", [{ property: "font-size", set: "16px" }]), `<p style="font-size: 16px !important">`);
});

test("planStyleEdits is a no-op when nothing changes, and refuses what it cannot edit safely", () => {
  assert.deepEqual(findStartTags(`<p style="color: red">`).length, 1);
  assert.equal(edit(`<p style="color: red">`, "p", [{ property: "color", set: "red" }]), `<p style="color: red">`);
  assert.match(edit(`<p class="a">`, "p", [{ property: "x", set: "1" }]).reason, /stylesheet/);
  assert.match(edit(`<p style=color:red>`, "p", [{ property: "color", set: "blue" }]).reason, /not quoted/);
  assert.match(edit(`<p style="color: {{ tone }}">`, "p", [{ property: "color", set: "blue" }]).reason, /template/);
  assert.equal(isTemplated("color: red"), false);
  assert.equal(isTemplated("width: ${w}px"), true);
});

test("applyEdits rejects overlapping edits", () => {
  assert.throws(() => applyEdits("abcdef", [{ start: 1, end: 4, text: "x" }, { start: 3, end: 5, text: "y" }]), /overlapping/);
  assert.equal(applyEdits("abcdef", [{ start: 4, end: 5, text: "Y" }, { start: 1, end: 2, text: "X" }]), "aXcdYf");
});

const issue = (code, observed, extra = {}) => ({ code, severity: "warning", selector: "x", observed, fix: "do it", ...extra });

test("planFixes fixes unambiguous sizes and refuses a size exactly between two steps", () => {
  const source = `<p style="font-size: 26px">a</p><p style="font-size: 17px">b</p>`;
  const tags = findStartTags(source);
  const { fixes, hints, edits } = planFixes(source, tags, [
    { issue: issue("font-size-off-scale", "26px"), src: 0 },
    { issue: issue("font-size-off-scale", "17px"), src: 1 },
  ]);
  assert.equal(fixes.length, 1);
  assert.equal(fixes[0].after, `<p style="font-size: var(--md-text-2xl, 24px)">`);
  assert.match(hints[0].reason, /exactly between 16px and 18px/);
  assert.equal(applyEdits(source, edits).includes("17px"), true, "the ambiguous size is left alone");
});

test("planFixes merges two fixes on one tag and never guesses beyond the inline style", () => {
  const source = `<button style="outline: none; font-size: 26px">x</button><button class="b">y</button>`;
  const tags = findStartTags(source);
  const plan = planFixes(source, tags, [
    { issue: issue("focus-outline-removed", "outline: none", { severity: "error" }), src: 0 },
    { issue: issue("font-size-off-scale", "26px"), src: 0 },
    { issue: issue("touch-target-size", "height: 20px"), src: 1 },
    { issue: issue("img-alt", "no alt"), src: 1 },
    { issue: issue("select-chevron-space", "padding-right: 4px"), src: null },
  ]);
  assert.equal(plan.fixes.length, 1);
  assert.deepEqual(plan.fixes[0].codes, ["focus-outline-removed", "font-size-off-scale"]);
  assert.equal(plan.fixes[0].after, `<button style="font-size: var(--md-text-2xl, 24px)">`);
  assert.equal(plan.hints.length, 3);
  assert.match(plan.hints.find((h) => h.code === "touch-target-size").reason, /plain inline px height/);
  assert.match(plan.hints.find((h) => h.code === "select-chevron-space").reason, /created at runtime/);
  assert.match(plan.hints.find((h) => h.code === "img-alt").reason, /alt text has to describe/);
});

test("planFixes needs an inline padding to fix the chevron space, and an inline height for the target", () => {
  const source = `<select style="min-height: 44px"></select><select style="padding: 0 4px"></select>`;
  const tags = findStartTags(source);
  const plan = planFixes(source, tags, [
    { issue: issue("select-chevron-space", "padding-right: 4px", { severity: "error" }), src: 0 },
    { issue: issue("select-chevron-space", "padding-right: 4px", { severity: "error" }), src: 1 },
  ]);
  assert.equal(plan.fixes.length, 1);
  assert.equal(plan.fixes[0].after, `<select style="padding: 0 4px; padding-right: 36px">`);
  assert.match(plan.hints[0].reason, /stylesheet/);
});
