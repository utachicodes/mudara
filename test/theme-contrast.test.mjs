import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// Mudara's default stylesheet has a light theme and a prefers-color-scheme: dark theme.
// Every text color it ships must reach 4.5:1 on the surface it is drawn on, in both.

const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");

function tokens(block) {
  return Object.fromEntries([...block.matchAll(/--(md-[a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(([, name, value]) => [name, value]));
}

const light = tokens(css.match(/:root\s*\{([^}]*)\}/)[1]);
const dark = { ...light, ...tokens(css.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/)[1]) };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [text token, background token]: the pairs the stylesheet draws.
const PAIRS = [
  ["md-text", "md-surface"],
  ["md-text", "md-surface-muted"],
  ["md-text-muted", "md-surface"],
  ["md-text-muted", "md-surface-muted"],
  ["md-danger", "md-surface"],
  ["md-danger", "md-danger-surface"],
  ["md-success", "md-surface"],
  ["md-success", "md-success-surface"],
  ["md-warning", "md-surface"],
  ["md-warning", "md-warning-surface"],
  ["md-accent-text", "md-accent"],
  ["md-danger-text", "md-danger"],
];

for (const [name, theme] of [["light", light], ["dark", dark]]) {
  test(`${name} theme: every text color reaches 4.5:1 on its surface`, () => {
    for (const [text, background] of PAIRS) {
      assert.ok(theme[text] && theme[background], `${text} and ${background} are defined`);
      const value = ratio(theme[text], theme[background]);
      assert.ok(value >= 4.5, `${text} ${theme[text]} on ${background} ${theme[background]} is ${value.toFixed(2)}:1`);
    }
  });
}

test("the warning badge and the danger button use the theme tokens, not fixed colors", () => {
  assert.match(css, /\.md-badge--warning\s*\{[^}]*color:\s*var\(--md-warning\)/);
  assert.match(css, /\.md-button--danger\s*\{[^}]*color:\s*var\(--md-danger-text\)/);
});
