// ESLint plugin: catch common generated-UI mistakes in source, before rendering.
//
//   import mudara from "mudara/eslint";
//   export default [mudara.configs.recommended];

import noArbitraryFontFamily from "./rules/no-arbitrary-font-family.mjs";
import noArbitraryFontSize from "./rules/no-arbitrary-font-size.mjs";
import noClickableDiv from "./rules/no-clickable-div.mjs";
import noEmDash from "./rules/no-em-dash.mjs";
import noFocusOutlineRemoval from "./rules/no-focus-outline-removal.mjs";
import noPlaceholderOnlyLabel from "./rules/no-placeholder-only-label.mjs";

export const rules = {
  "no-arbitrary-font-size": noArbitraryFontSize,
  "no-arbitrary-font-family": noArbitraryFontFamily,
  "no-placeholder-only-label": noPlaceholderOnlyLabel,
  "no-clickable-div": noClickableDiv,
  "no-focus-outline-removal": noFocusOutlineRemoval,
  "no-em-dash": noEmDash,
};

/** Severity follows the audit: rules that map to an audit error are errors. */
export const recommendedRules = {
  "mudara/no-arbitrary-font-size": "warn",
  "mudara/no-arbitrary-font-family": "warn",
  "mudara/no-placeholder-only-label": "error",
  "mudara/no-clickable-div": "error",
  "mudara/no-focus-outline-removal": "error",
  "mudara/no-em-dash": "warn",
};

const plugin = {
  meta: { name: "eslint-plugin-mudara", namespace: "mudara" },
  rules,
  configs: {},
};

plugin.configs.recommended = [
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: { mudara: plugin },
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: recommendedRules,
  },
];

export default plugin;
