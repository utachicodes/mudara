import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { parseCli } from "../cli/args.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path) => readFileSync(resolve(root, path), "utf8");

const FILES = {
  guide: "docs/agents.md",
  snippet: "agents/AGENTS.snippet.md",
  skill: "agents/skills/mudara/SKILL.md",
};

test("the skill has valid front matter that matches its folder", () => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(read(FILES.skill));
  assert.ok(match, "SKILL.md starts with front matter");
  const fields = Object.fromEntries(match[1].split("\n").map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]));
  assert.equal(fields.name, "mudara");
  assert.ok(fields.description.length > 80 && fields.description.length <= 1024, "a description long enough to trigger on, short enough to load");
  assert.match(fields.description, /after creating or changing/i, "says when to use it");
});

test("the snippet and the skill carry the safety rules, not just the commands", () => {
  for (const file of [FILES.snippet, FILES.skill]) {
    const text = read(file);
    for (const [pattern, why] of [
      [/--exclude/, "do not hide issues with --exclude"],
      [/--fail-on/, "do not lower --fail-on"],
      [/alt=""/, "alt text rules"],
      [/unverified/, "what to do when verification fails"],
      [/dry run|without `--write`/i, "dry run first"],
      [/judgment|judgement/, "what is never auto-fixed"],
    ]) {
      assert.match(text, pattern, `${file}: ${why}`);
    }
  }
});

/** Every `npx mudara ...` command in a code block or inline code, with placeholders filled in. */
function commandsIn(text) {
  const found = [];
  for (const match of text.matchAll(/`?npx mudara ([^`\n]+?)`?(?=\s*(?:\n|$|`|#|then|and\b|\.|,|\)))/g)) {
    found.push(match[1].trim());
  }
  return found;
}

test("every mudara command in the guide, snippet and skill parses with the real CLI", () => {
  let checked = 0;
  for (const file of Object.values(FILES)) {
    for (const command of commandsIn(read(file))) {
      const argv = command
        .replace(/<[^>]+>/g, "page.html")
        .replace(/\s+#.*$/, "")
        .split(/\s+/)
        .filter(Boolean);
      // A bare subcommand name in prose ("`npx mudara audit` prints...") is not a full command.
      if (argv[0] === "--version" || argv.length === 1) continue;
      assert.doesNotThrow(() => parseCli(argv), `${file}: npx mudara ${command}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `checked ${checked} commands`);
});

test("every file the guide links to exists", () => {
  const text = read(FILES.guide);
  for (const match of text.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    const target = match[1];
    if (/^https?:/.test(target)) continue;
    assert.ok(existsSync(resolve(dirname(resolve(root, FILES.guide)), target)), `docs/agents.md links to ${target}`);
  }
});

test("the setup guide points at files that ship in the package", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.files.includes("agents"), "agents/ is published");
});
