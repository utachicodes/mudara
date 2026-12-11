// The gallery registry. Every example is rendered live, audited live, and listed
// with the source it came from. Examples that are broken on purpose say which rule
// they teach, and the tests fail if the audit finds anything else.

export const REPO = "https://github.com/utachicodes/mudara/blob/main/";

export const EXAMPLES = [
  {
    id: "task-form",
    title: "Task form",
    kind: "Form",
    source: "examples/specs/task-form.json",
    summary: "A form with a required field, a select, a textarea and a checkbox, described as a UI spec.",
    patterns: [
      "Every field has a visible label. A placeholder is only an example, never the label.",
      "Required fields show an error below them and the first one takes focus on submit.",
      "One primary action, one quiet cancel.",
    ],
  },
  {
    id: "settings",
    title: "Workspace settings",
    kind: "Settings",
    source: "examples/specs/settings.json",
    summary: "Grouped settings with one save button, described as a UI spec.",
    patterns: [
      "Related fields are grouped in cards, each with its own heading.",
      "One save button for the whole screen, so nobody wonders which section it applies to.",
      "Hints sit under the field they explain and are linked to it for screen readers.",
    ],
  },
  {
    id: "orders-table",
    title: "Orders table",
    kind: "Table",
    source: "examples/specs/orders-table.json",
    summary: "A table with a right-aligned numeric column and a per-row action, described as a UI spec.",
    patterns: [
      "Column headers use scope so a screen reader announces the column for each cell.",
      "Numbers align to the end so they compare by eye.",
      "Row actions are named per row (View #1041), because \"View\" alone is ambiguous out of context.",
      "A table with no rows shows an empty state with a next step, not a bare header.",
    ],
  },
  {
    id: "ops-dashboard",
    title: "Operations dashboard",
    kind: "Dashboard",
    source: "examples/specs/ops-dashboard.json",
    summary: "Stat cards with status badges, and panels with ranked lists, described as a UI spec.",
    patterns: [
      "A big number, a label and a status badge: the status is text, never color alone.",
      "Cards sit in an auto-fitting grid, so the layout works from 320px up with no media queries.",
      "One h1, then h2 for each panel, with no skipped levels.",
    ],
  },
  {
    id: "support-queue",
    title: "Support queue",
    kind: "Internal tool",
    source: "gallery/examples/support-queue.js",
    summary: "Search, a status filter, a live table and a details panel, written with reactive state.",
    patterns: [
      "Filters and the table share one piece of state. Typing in the search box updates the table with no event wiring.",
      "each() keys rows by ticket id, so changing a status updates one row instead of rebuilding the table.",
      "The details panel appears with when() and is removed, not hidden, so it is never reachable by keyboard when closed.",
      "When no ticket matches, an empty state says what to do next.",
    ],
  },
  {
    id: "broken-placeholder-form",
    title: "Broken: placeholder as label",
    kind: "Broken on purpose",
    source: "gallery/examples/broken-placeholder-form.js",
    summary: "The same kind of form as the Task form, with the placeholder doing the label's job.",
    patterns: [
      "A placeholder vanishes as soon as someone types, so they cannot check what a field is for.",
      "Screen readers do not treat a placeholder as a reliable name.",
      "Fix: use Field and TextInput, which always render a visible label.",
    ],
    broken: { rules: ["control-label"] },
  },
  {
    id: "broken-small-targets",
    title: "Broken: tiny tap targets",
    kind: "Broken on purpose",
    source: "gallery/examples/broken-small-targets.js",
    summary: "A table whose row actions are 24px tall.",
    patterns: [
      "Fingers are about 40px wide. A 24px target is missed, or the wrong neighbour is hit.",
      "The buttons are named correctly, so only the size is wrong.",
      "Fix: use Button, which keeps 44px (40px for size sm).",
    ],
    broken: { rules: ["touch-target-size"] },
  },
];

export const byId = (id) => EXAMPLES.find((example) => example.id === id);

/** Render an example to a DOM node. Spec examples go through renderSpec. */
export async function renderExample(example) {
  if (example.source.endsWith(".json")) {
    const [{ renderSpec }, response] = await Promise.all([import("/dist/spec.js"), fetch(`/${example.source}`)]);
    return renderSpec(await response.json());
  }
  return (await import(`/${example.source}`)).render();
}
