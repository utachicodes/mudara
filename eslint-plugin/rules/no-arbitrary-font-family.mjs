import { classText, declarationValue, describeElement, styleDeclarations } from "../shared.mjs";

const KEYWORDS = /^(inherit|initial|unset|revert)/i;

export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow one-off font families. Use var(--md-font-sans) or var(--md-font-mono), or inherit.",
      auditCode: "font-family-off-scale",
    },
    schema: [{ type: "object", properties: { tailwind: { type: "boolean" } }, additionalProperties: false }],
    messages: {
      oneOff: "{{family}} is a one-off font family. Use var(--md-font-sans) or var(--md-font-mono), or let it inherit.",
    },
  },
  create(context) {
    const tailwind = context.options[0]?.tailwind !== false;
    const check = (node) => {
      const element = describeElement(node);
      if (!element) return;
      for (const declaration of styleDeclarations(element)) {
        if (declaration.name !== "fontFamily") continue;
        const value = declarationValue(declaration);
        if (typeof value !== "string" || value.includes("var(") || KEYWORDS.test(value.trim())) continue;
        context.report({ node: declaration.valueNode, messageId: "oneOff", data: { family: value } });
      }
      const classes = tailwind ? classText(element) : undefined;
      if (classes) {
        for (const match of classes.text.matchAll(/(?:^|[\s:])font-\[([^\]]+)\]/g)) {
          // font-[600] and font-[number] set a weight, not a family.
          if (/^[\d.]+$/.test(match[1]) || /^(?:length|number|weight):/.test(match[1])) continue;
          context.report({ node: classes.node, messageId: "oneOff", data: { family: match[1].replace(/_/g, " ") } });
        }
      }
    };
    return { JSXOpeningElement: check, CallExpression: check };
  },
};
