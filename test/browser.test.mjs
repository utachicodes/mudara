// Runs in real Chrome through playwright-core: `npm run test:browser`.
import assert from "node:assert/strict";
import test from "node:test";

import { loadFixtures } from "../scripts/fixtures.mjs";
import { runBrowserFixtures, withHarness } from "../scripts/fixtures-browser.mjs";

const summary = await runBrowserFixtures(await loadFixtures());

test("every fixture reports exactly its expected rules in a real browser", () => {
  const failed = summary.results.filter((result) => result.status === "failed");
  assert.deepEqual(
    failed.map(({ name, missing, unexpected }) => ({ name, missing, unexpected })),
    [],
  );
});

test("every rule, including the layout rules, is covered in a real browser", () => {
  assert.deepEqual(summary.missingRules, []);
  assert.deepEqual(summary.layoutOnly, []);
  for (const rule of ["layout-overflow", "text-clipped", "layout-overlap", "select-text-collision"]) {
    assert.ok(summary.covered.includes(rule), `${rule} is not covered`);
  }
});

test("each layout rule has a passing look-alike fixture that reports nothing", () => {
  const clean = new Set(
    summary.results.filter((result) => result.expect.length === 0 && result.status === "passed").map((result) => result.name),
  );
  for (const name of ["overflow-handled", "text-truncated-ok", "overlap-decorative-ok", "guarded-select"]) {
    assert.ok(clean.has(name), `${name} should pass with no issues`);
  }
});

test("browser issues carry expected, observed, fix, and a box", () => {
  const issues = summary.results.flatMap((result) => result.issues);
  assert.ok(issues.length > 0);
  for (const issue of issues) {
    for (const field of ["expected", "observed", "fix"]) {
      assert.ok(issue[field], `${issue.code} is missing ${field}`);
    }
    // The img-alt fixture points at a missing file, so the image renders 0x0 and has no box.
    if (issue.code !== "img-alt") assert.ok(issue.box && issue.box.width > 0, `${issue.code} is missing a box`);
  }
});

test("guarded primitives report no issues at narrow and wide widths", async () => {
  const issues = await withHarness((page) =>
    page.evaluate(() => {
      const {
        auditUI, Badge, Button, Card, Checkbox, EmptyState, Field, Heading, Select,
        Skeleton, Spinner, Stack, Text, TextInput, Textarea,
      } = window.mudara;
      const host = document.getElementById("host");
      const found = {};
      for (const width of [320, 960]) {
        const id = (name) => `${name}-${width}`;
        const gallery = Stack({}, [
          Heading({ level: 1 }, "Account settings for the whole organization"),
          Text({ tone: "muted" }, "Change how your team is billed and notified."),
          Card({}, [
            Heading({ level: 2 }, "Billing"),
            Field(
              { label: "Billing email address for invoices", htmlFor: id("email"), hint: "We send receipts here." },
              TextInput({ id: id("email"), type: "email" }),
            ),
            Field(
              { label: "Priority for new support requests", htmlFor: id("priority") },
              Select({
                id: id("priority"),
                options: [
                  { value: "high", label: "High priority, needs review soon by the finance team" },
                  { value: "low", label: "Low" },
                ],
              }),
            ),
            Field({ label: "Notes for the finance team", htmlFor: id("notes") }, Textarea({ id: id("notes") })),
            Checkbox({ id: id("terms"), label: "Send a copy of every invoice to the account owner" }),
            Stack({ inline: true }, [
              Button({ variant: "primary" }, "Save changes"),
              Button({ variant: "secondary" }, "Cancel"),
              Button({ variant: "ghost" }, "Reset"),
            ]),
            Badge({ tone: "success" }, "Paid"),
            Spinner({ label: "Saving" }),
            Skeleton({}),
          ]),
          EmptyState({ title: "No invoices yet", description: "Invoices appear here after the first charge." }),
        ]);
        const frame = document.createElement("div");
        frame.style.width = `${width}px`;
        frame.append(gallery);
        host.replaceChildren(frame);
        window.scrollTo(0, 0);
        found[width] = auditUI(host).map(({ code, message }) => ({ code, message }));
      }
      host.replaceChildren();
      return found;
    }),
  );
  assert.deepEqual(issues, { 320: [], 960: [] });
});

test("invalid inputs and selects get the danger border", async () => {
  const colors = await withHarness((page) =>
    page.evaluate(() => {
      const { Select, TextInput } = window.mudara;
      const host = document.getElementById("host");
      const input = TextInput({ id: "email", invalid: true });
      const select = Select({ id: "plan", invalid: true, options: ["Free", "Pro"] });
      const valid = TextInput({ id: "name" });
      host.replaceChildren(input, select, valid);
      const danger = getComputedStyle(document.documentElement).getPropertyValue("--md-danger").trim();
      const probe = document.createElement("span");
      probe.style.color = danger;
      host.append(probe);
      const result = {
        danger: getComputedStyle(probe).color,
        input: getComputedStyle(input).borderTopColor,
        select: getComputedStyle(host.querySelector("select")).borderTopColor,
        valid: getComputedStyle(valid).borderTopColor,
      };
      host.replaceChildren();
      return result;
    }),
  );
  assert.equal(colors.input, colors.danger);
  assert.equal(colors.select, colors.danger);
  assert.notEqual(colors.valid, colors.danger);
});
