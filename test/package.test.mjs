import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("documented styles entry point resolves through package exports", () => {
  const resolved = import.meta.resolve("mudara/styles.css");
  assert.ok(resolved.endsWith("/dist/styles.css"));
  assert.ok(existsSync(fileURLToPath(resolved)));
});

test("package metadata matches the guardrail positioning", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.description, /UX guardrails for AI-generated interfaces/);
  assert.equal(pkg.exports["./styles.css"], "./dist/styles.css");
  assert.equal(pkg.exports["./package.json"], "./package.json");
  assert.ok(pkg.keywords.includes("accessibility"));
  assert.ok(pkg.keywords.includes("design-tokens"));
  assert.ok(pkg.keywords.includes("linting"));
});
