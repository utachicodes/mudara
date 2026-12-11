// Documentation for every audit rule, served to agents as MCP resources.
// test/mcp.test.mjs fails if a rule in AUDIT_RULES has no entry here, so adding
// a rule without documenting it breaks the build.

/** `autofix`: "safe" when `mudara fix` can fix it, otherwise "hint" (reported, never applied). */
export const RULES = {
  "no-em-dash": {
    severity: "warning",
    summary: "Em dashes in UI copy read as generated filler and break scanning.",
    flags: "An em dash (U+2014) in rendered text.",
    fix: "Rewrite with a colon, comma, period, or hyphen.",
    autofix: "hint",
    whyNotAutofix: "Which punctuation replaces the dash changes the copy, so a person should choose.",
  },
  "duplicate-id": {
    severity: "error",
    summary: "Duplicate ids break label and ARIA references.",
    flags: "Two elements with the same id.",
    fix: "Give one element a different id and update any for= or aria-* references that should point to it.",
    autofix: "hint",
    whyNotAutofix: "Other markup or scripts may refer to the id.",
  },
  "font-family-off-scale": {
    severity: "warning",
    summary: "One-off font families drift from the type tokens.",
    flags: "A font-family that is not var(--md-font-sans) or var(--md-font-mono). Read from inline styles and stylesheet rules that differ from the page's base family.",
    fix: "Remove the font-family so the element inherits var(--md-font-sans), or use var(--md-font-mono) for code.",
    autofix: "hint",
    whyNotAutofix: "Changing the font changes the design.",
  },
  "font-size-off-scale": {
    severity: "warning",
    summary: "Font sizes outside the type scale make hierarchy inconsistent.",
    flags: "A px font size not in the scale: 12, 13, 14, 16, 18, 20, 24, 30, 36.",
    fix: "Use the nearest scale step, for example var(--md-text-sm).",
    autofix: "safe",
    autofixNote: "Inline styles only. A size exactly between two steps (13.5px, 17px) is left as a hint.",
  },
  "focus-outline-removed": {
    severity: "error",
    summary: "Removing the focus outline makes keyboard focus invisible.",
    flags: "outline: none or 0 with no replacement focus indicator.",
    fix: "Remove the outline declaration, or replace it with a :focus-visible style such as outline: 2px solid var(--md-accent).",
    autofix: "safe",
    autofixNote: "Inline styles only: the outline declaration is removed.",
  },
  "heading-order": {
    severity: "warning",
    summary: "Skipped heading levels confuse the document outline.",
    flags: "A heading more than one level deeper than the previous one.",
    fix: "Use the next heading level, or restructure the sections.",
    autofix: "hint",
    whyNotAutofix: "Retagging a heading changes the document outline.",
  },
  "img-alt": {
    severity: "error",
    summary: "Images without alt text are invisible to screen readers.",
    flags: "An img with no alt attribute.",
    fix: "Add alt text describing the image, or alt=\"\" if it is purely decorative.",
    autofix: "hint",
    whyNotAutofix: "Alt text has to describe the image, or be empty if it is decorative.",
  },
  "control-label": {
    severity: "error",
    summary: "A placeholder is not a label.",
    flags: "A form control with no associated visible label.",
    fix: "Add a label element with for= matching the control id, or wrap the control in a label.",
    autofix: "hint",
    whyNotAutofix: "The label text has to come from a person.",
  },
  "select-chevron-space": {
    severity: "error",
    summary: "Text collides with the dropdown arrow when a select has too little right padding.",
    flags: "A select with less than 36px of right padding.",
    fix: "Set padding-right to at least 36px, or use Mudara's Select, which reserves 44px.",
    autofix: "safe",
    autofixNote: "Inline padding only: padding-right becomes 36px.",
  },
  "touch-target-size": {
    severity: "warning",
    summary: "Small targets are hard to tap.",
    flags: "A button, link, or control shorter than 40px (half a pixel of rounding is allowed).",
    fix: "Set min-height: 40px (Mudara primitives use 44px), or add vertical padding.",
    autofix: "safe",
    autofixNote: "An inline px height becomes min-height: 44px. Heights from a stylesheet are hints.",
    needsBrowser: true,
  },
  "control-name": {
    severity: "error",
    summary: "Icon-only controls need an accessible name.",
    flags: "A button or link with no text, aria-label, aria-labelledby, or title.",
    fix: "Add an aria-label that says what the control does.",
    autofix: "hint",
    whyNotAutofix: "The accessible name has to come from a person.",
  },
  "text-contrast": {
    severity: "warning",
    summary: "Low contrast text is hard to read.",
    flags: "Text below the WCAG ratio (4.5:1, or 3:1 for large text). Translucent backgrounds are composited. Text over images or gradients is skipped.",
    fix: "Darken the text or lighten the background until the ratio passes.",
    autofix: "hint",
    whyNotAutofix: "Colors are a design decision.",
  },
  "layout-overflow": {
    severity: "error",
    summary: "Content spills out of its box.",
    flags: "An in-flow child or text running past its container by more than 1px where the overflow is visible.",
    fix: "Let the content wrap, constrain its width, or give the container room.",
    autofix: "hint",
    whyNotAutofix: "Fixing a layout bug needs layout judgment.",
    needsBrowser: true,
  },
  "text-clipped": {
    severity: "warning",
    summary: "Text is cut off by overflow: hidden.",
    flags: "Text clipped by more than 1px horizontally or half a line vertically. Ellipsis and line-clamp count as deliberate.",
    fix: "Allow the text to wrap or grow the container, or use text-overflow: ellipsis on purpose.",
    autofix: "hint",
    whyNotAutofix: "Fixing clipped text needs layout judgment.",
    needsBrowser: true,
  },
  "layout-overlap": {
    severity: "error",
    summary: "Elements overlap each other.",
    flags: "Sibling elements with text or controls overlapping by at least 4px on both axes, or fixed or sticky elements covering content.",
    fix: "Remove the negative margin or absolute positioning, or add space between the elements.",
    autofix: "hint",
    whyNotAutofix: "Fixing an overlap needs layout judgment.",
    needsBrowser: true,
  },
  "select-text-collision": {
    severity: "error",
    summary: "A select's text runs under an element layered over it, such as a custom chevron.",
    flags: "Selected text overlapping a layered element by at least 2px.",
    fix: "Increase the select's right padding past the layered element.",
    autofix: "hint",
    whyNotAutofix: "Fixing the collision needs layout judgment.",
    needsBrowser: true,
  },
};

export function ruleMarkdown(code) {
  const rule = RULES[code];
  if (!rule) return undefined;
  const lines = [
    `# ${code}`,
    "",
    `Severity: ${rule.severity}${rule.needsBrowser ? ". Needs a real browser layout, so it runs in the CLI and MCP server but not in happy-dom or jsdom" : ""}.`,
    "",
    rule.summary,
    "",
    `**Flags:** ${rule.flags}`,
    "",
    `**Fix:** ${rule.fix}`,
    "",
    rule.autofix === "safe"
      ? `**Autofix:** yes, \`mudara_fix_dry_run\` proposes it and \`mudara_fix_apply\` applies it. ${rule.autofixNote}`
      : `**Autofix:** no. It is reported as a hint and never applied. ${rule.whyNotAutofix}`,
  ];
  return `${lines.join("\n")}\n`;
}

export function rulesIndexMarkdown() {
  const lines = ["# Mudara audit rules", "", "| Rule | Severity | Autofix | Summary |", "| --- | --- | --- | --- |"];
  for (const [code, rule] of Object.entries(RULES)) {
    lines.push(`| \`${code}\` | ${rule.severity} | ${rule.autofix === "safe" ? "safe" : "hint only"} | ${rule.summary} |`);
  }
  lines.push("", "Read `mudara://rules/<code>` for one rule.");
  return `${lines.join("\n")}\n`;
}
