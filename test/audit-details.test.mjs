import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";

import { loadFixtures, runFixtures } from "../scripts/fixtures.mjs";

const window = new Window({ url: "http://localhost" });
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;
globalThis.Element = window.Element;
globalThis.HTMLElement = window.HTMLElement;

const { auditUI } = await import("../dist/index.js");

function audit(html) {
  const root = document.createElement("div");
  document.body.append(root);
  root.innerHTML = html;
  const issues = auditUI(root);
  root.remove();
  return issues;
}

function only(issues, code) {
  const matches = issues.filter((issue) => issue.code === code);
  assert.equal(matches.length, 1, `expected one ${code}, got ${matches.length}`);
  return matches[0];
}

test("every issue in the fixture corpus carries expected, observed, and a fix", async () => {
  const summary = await runFixtures(await loadFixtures());
  const issues = summary.results.flatMap((result) => result.issues);
  assert.ok(issues.length >= 11);
  for (const issue of issues) {
    for (const field of ["expected", "observed", "fix"]) {
      assert.equal(typeof issue[field], "string", `${issue.code} is missing ${field}`);
      assert.ok(issue[field].length > 0, `${issue.code} has an empty ${field}`);
    }
  }
});

test("existing fields keep their shape", () => {
  const issue = only(audit('<img src="x.png" />'), "img-alt");
  assert.equal(issue.severity, "error");
  assert.equal(issue.selector, "img");
  assert.match(issue.message, /missing alt text/);
});

test("font-size issues point at the nearest size and its token", () => {
  const cases = [
    ["15px", "16px", "--md-text-base"],
    ["13.5px", "14px", "--md-text-sm"],
    ["17px", "18px", "--md-text-lg"],
  ];
  for (const [size, expected, token] of cases) {
    const issue = only(audit(`<p style="font-size: ${size}">Text</p>`), "font-size-off-scale");
    assert.equal(issue.observed, size);
    assert.equal(issue.expected, expected);
    assert.match(issue.fix, new RegExp(`var\\(${token}\\)`));
  }
  const untokened = only(audit('<p style="font-size: 35px">Text</p>'), "font-size-off-scale");
  assert.equal(untokened.expected, "36px");
  assert.match(untokened.fix, /36px, the nearest size/);
});

test("heading-order names the level the heading should have", () => {
  const issue = only(audit("<h1>Title</h1><h4>Section</h4>"), "heading-order");
  assert.equal(issue.expected, "h2");
  assert.equal(issue.observed, "h4");
  assert.match(issue.fix, /<h2>/);
});

test("select-chevron-space reports the padding it found and the minimum", () => {
  const issue = only(
    audit('<label for="s">Status</label><select id="s" style="padding-right: 4px"><option>A</option></select>'),
    "select-chevron-space",
  );
  assert.equal(issue.observed, "padding-right: 4px");
  assert.equal(issue.expected, "padding-right >= 36px");
});

test("text-contrast reports the measured ratio and the colors", () => {
  const issue = only(
    audit('<div style="background-color: #ffffff"><p style="color: #999999">Faint</p></div>'),
    "text-contrast",
  );
  assert.match(issue.observed, /^2\.85:1 \(/);
  assert.equal(issue.expected, ">= 4.5:1");
});

test("control-label fixes reference the control id when there is one", () => {
  const withId = only(audit('<input id="email" placeholder="Email" />'), "control-label");
  assert.equal(withId.observed, 'placeholder "Email" only');
  assert.match(withId.fix, /<label for="email">/);
  const withoutId = only(audit("<textarea></textarea>"), "control-label");
  assert.equal(withoutId.observed, "no label");
  assert.match(withoutId.fix, /Give the control an id/);
});

test("em-dash issues quote the offending copy", () => {
  const issue = only(audit("<p>Saved — you can close this tab.</p>"), "no-em-dash");
  assert.ok(issue.observed.includes("—"));
});

test("box is omitted without layout and present when the element has one", () => {
  const unlaid = only(audit('<img src="x.png" />'), "img-alt");
  assert.equal("box" in unlaid, false);

  const root = document.createElement("div");
  document.body.append(root);
  root.innerHTML = '<button type="button">Go</button>';
  const button = root.querySelector("button");
  button.getBoundingClientRect = () => ({ x: 10.04, y: 20, width: 80, height: 24, top: 20, left: 10.04, right: 90.04, bottom: 44 });
  const issue = only(auditUI(root), "touch-target-size");
  root.remove();
  assert.deepEqual(issue.box, { x: 10, y: 20, width: 80, height: 24 });
  assert.equal(issue.observed, "height: 24px");
  assert.equal(issue.expected, "height >= 40px");
});

test("layout rules stay silent without layout", async () => {
  const fixtures = await loadFixtures();
  const layoutCodes = ["layout-overflow", "text-clipped", "layout-overlap", "select-text-collision"];
  for (const fixture of fixtures.filter((candidate) => candidate.requiresLayout)) {
    const codes = audit(fixture.html).map((issue) => issue.code);
    assert.deepEqual(codes.filter((code) => layoutCodes.includes(code)), [], fixture.name);
  }
});
