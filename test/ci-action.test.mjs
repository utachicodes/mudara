import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { MARKER, buildArgs, commentBody, postComment } from "../scripts/ci-audit.mjs";

const action = readFileSync(new URL("../action.yml", import.meta.url), "utf8");

test("buildArgs turns environment into CLI flags", () => {
  const args = buildArgs(
    {
      MUDARA_TARGETS: "a.html  b.html\nhttps://x.test",
      MUDARA_FAIL_ON: "warning",
      MUDARA_ROOT: "#app",
      MUDARA_EXCLUDE: "#demo\n  .skip  \n\n",
      MUDARA_WIDTH: "390",
    },
    "out",
  );
  assert.deepEqual(args.slice(0, 4), ["audit", "a.html", "b.html", "https://x.test"]);
  assert.ok(args.includes("--markdown-output"));
  assert.equal(args[args.indexOf("--fail-on") + 1], "warning");
  assert.equal(args[args.indexOf("--root") + 1], "#app");
  assert.deepEqual(args.filter((_, i) => args[i - 1] === "--exclude"), ["#demo", ".skip"]);
  assert.equal(args[args.indexOf("--width") + 1], "390");
  assert.ok(!args.includes("--height"));
});

test("buildArgs refuses to run without targets, and never puts input through a shell", () => {
  assert.throws(() => buildArgs({ MUDARA_TARGETS: "  " }, "out"), /targets is required/);
  // Shell metacharacters stay inside one argument, they are never interpreted.
  const args = buildArgs({ MUDARA_TARGETS: "page.html", MUDARA_ROOT: "$(touch pwned); `id`" }, "out");
  assert.equal(args[args.indexOf("--root") + 1], "$(touch pwned); `id`");
});

test("every input the action reads is declared, and no secret is required", () => {
  const declared = new Set([...action.matchAll(/^  ([a-z-]+):\n    description:/gm)].map((m) => m[1]));
  const used = new Set([...action.matchAll(/\$\{\{ inputs\.([a-z-]+) \}\}/g)].map((m) => m[1]));
  for (const name of used) assert.ok(declared.has(name), `inputs.${name} is used but not declared`);
  assert.ok(!/secrets\./.test(action), "the action must not read secrets");
  assert.match(action, /github-token:[\s\S]*?default: \$\{\{ github\.token \}\}/);
});

test("the gate step runs only after the report is uploaded", () => {
  assert.ok(action.indexOf("upload-artifact") < action.indexOf("Apply the gate"));
  assert.match(action, /upload-artifact@v4\n\s+if: always\(\)/);
});

test("commentBody carries the marker and the outcome", () => {
  assert.match(commentBody("# Mudara audit\n", 0, "error"), new RegExp(`^${MARKER}\\n\\*\\*Mudara audit passed\\*\\*`));
  assert.match(commentBody("x", 1, "warning"), /failed \(issues at warning or worse\)/);
  assert.match(commentBody("x", 2, "error"), /could not run/);
});

function fakeGitHub(existing = []) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body && JSON.parse(init.body) });
    if ((init.method ?? "GET") === "GET") return { ok: true, status: 200, json: async () => existing };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  return { calls, fetchImpl };
}

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function envFor(pullRequest) {
  const dir = mkdtempSync(join(tmpdir(), "mudara-event-"));
  const event = join(dir, "event.json");
  writeFileSync(event, JSON.stringify(pullRequest ? { pull_request: { number: 7 } } : {}));
  return { GITHUB_EVENT_PATH: event, GITHUB_REPOSITORY: "o/r", GITHUB_TOKEN: "t", GITHUB_API_URL: "https://api.test" };
}

test("postComment creates a comment, then updates it on the next run", async () => {
  const first = fakeGitHub([]);
  assert.equal(await postComment(envFor(true), "body", first.fetchImpl), "posted comment");
  assert.equal(first.calls.at(-1).method, "POST");
  assert.equal(first.calls.at(-1).url, "https://api.test/repos/o/r/issues/7/comments");

  const second = fakeGitHub([{ id: 5, body: "other" }, { id: 9, body: `${MARKER}\nold` }]);
  assert.equal(await postComment(envFor(true), "body", second.fetchImpl), "updated comment");
  assert.equal(second.calls.at(-1).method, "PATCH");
  assert.equal(second.calls.at(-1).url, "https://api.test/repos/o/r/issues/comments/9");
});

test("postComment skips quietly outside pull requests and when GitHub refuses", async () => {
  const none = fakeGitHub();
  assert.match(await postComment(envFor(false), "b", none.fetchImpl), /^skipped: not a pull request/);
  assert.equal(none.calls.length, 0);
  assert.match(await postComment({ ...envFor(true), GITHUB_TOKEN: "" }, "b", none.fetchImpl), /^skipped/);

  const forbidden = async (_url, init = {}) =>
    (init.method ?? "GET") === "GET" ? { ok: true, json: async () => [] } : { ok: false, status: 403 };
  assert.match(await postComment(envFor(true), "b", forbidden), /skipped: HTTP 403/);
  const broken = async () => {
    throw new Error("network down");
  };
  assert.equal(await postComment(envFor(true), "b", broken), "skipped: network down");
});
