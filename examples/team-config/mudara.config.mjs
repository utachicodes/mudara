import { defineConfig } from "mudara/config";

// An example team config. Run it against the sample page:
//   mudara audit examples/team-config/index.html --config examples/team-config/mudara.config.mjs
export default defineConfig({
  // Brand type scale and fonts. Anything else is reported.
  typeScale: [14, 16, 20, 32],
  fontFamilies: ["Inter"],

  // Stricter than the default 40px and 4.5:1.
  minTargetHeight: 48,
  minContrast: 7,

  // Copy the team does not ship. Strings match literally, ignoring case.
  bannedCopy: ["lorem ipsum", { pattern: "\\bsynergy\\b", message: "Say what the product does instead." }],

  // Patterns every page must have.
  required: [{ selector: "main h1", severity: "error", message: "Every page needs one h1 inside main." }],

  // Change how built-in rules count. This team allows em dashes and treats skipped headings as errors.
  rules: { "no-em-dash": "off", "heading-order": "error" },

  // A rule of the team's own. `check` runs in the page, so keep it self-contained.
  customRules: [
    {
      code: "no-all-caps-buttons",
      severity: "warning",
      check(root) {
        return [...root.querySelectorAll("button")]
          .filter((button) => {
            const label = (button.textContent ?? "").trim();
            return label.length > 2 && label === label.toUpperCase() && label !== label.toLowerCase();
          })
          .map((button) => ({
            message: "A button label is in all caps.",
            element: button,
            expected: "sentence case",
            observed: (button.textContent ?? "").trim(),
            fix: "Write the label in sentence case, like \"Submit\".",
          }));
      },
    },
  ],
});
