import { classText, declarationValue, describeElement, removeProperty, styleDeclarations } from "../shared.mjs";

/** Whether `name: value` switches the outline off. */
function removesOutline(name, value) {
  if (value === undefined) return false;
  const text = String(value).trim().toLowerCase();
  if (name === "outline") return /(^|\s)(none|0|0px)(\s|$)/.test(text);
  if (name === "outlineStyle") return text === "none" || text === "hidden";
  if (name === "outlineWidth") return /^0(px)?$/.test(text);
  return false;
}
const REPLACEMENT_PROPS = new Set(["boxShadow", "border", "borderColor", "background", "backgroundColor", "textDecoration"]);
const TAILWIND_REPLACEMENT = /^(?:focus|focus-visible):(?:ring|outline-(?!none)|shadow|border|underline|bg-)/;

export default {
  meta: {
    type: "problem",
    fixable: "code",
    docs: {
      description: "Disallow removing the focus outline without a replacement focus indicator.",
      auditCode: "focus-outline-removed",
    },
    schema: [],
    messages: {
      removed: "This removes the focus outline and adds no replacement. Keep a visible focus indicator, for example outline: 2px solid var(--md-accent) on :focus-visible.",
      tailwind: "`{{token}}` removes the focus outline. Add a replacement such as focus-visible:ring-2.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const check = (node) => {
      const element = describeElement(node);
      if (!element) return;
      const declarations = styleDeclarations(element);
      // A dynamic value could be anything, so it counts as a replacement: no false alarm.
      const hasReplacement = declarations.some((d) => {
        if (!REPLACEMENT_PROPS.has(d.name)) return false;
        const value = declarationValue(d);
        return value === undefined || !/^(none|0|0px|)$/i.test(String(value).trim());
      });
      for (const declaration of declarations) {
        if (!removesOutline(declaration.name, declarationValue(declaration)) || hasReplacement) continue;
        context.report({
          node: declaration.property ?? declaration.valueNode,
          messageId: "removed",
          fix: declaration.property ? (fixer) => removeProperty(fixer, sourceCode, declaration.property, declaration.object) : undefined,
        });
      }
      const classes = classText(element);
      if (classes) {
        const tokens = classes.text.split(/\s+/).filter(Boolean);
        if (tokens.some((token) => TAILWIND_REPLACEMENT.test(token))) return;
        const removed = tokens.find((token) => /^(?:(?:focus|focus-visible):)?outline-none$/.test(token));
        if (removed) context.report({ node: classes.node, messageId: "tailwind", data: { token: removed } });
      }
    };
    return { JSXOpeningElement: check, CallExpression: check };
  },
};
