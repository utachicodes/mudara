import { classText, declarationValue, describeElement, nearestSteps, sizeReplacement, styleDeclarations } from "../shared.mjs";

function pxOf(value) {
  if (typeof value === "number") return value;
  const match = /^(-?\d*\.?\d+)px$/.exec(String(value).trim());
  return match ? Number(match[1]) : undefined;
}

export default {
  meta: {
    type: "suggestion",
    fixable: "code",
    docs: {
      description: "Disallow font sizes outside the Mudara type scale (12, 13, 14, 16, 18, 20, 24, 30, 36px).",
      auditCode: "font-size-off-scale",
    },
    schema: [{ type: "object", properties: { tailwind: { type: "boolean" } }, additionalProperties: false }],
    messages: {
      offScale: "{{size}}px is outside the type scale (12, 13, 14, 16, 18, 20, 24, 30, 36). Use {{suggestion}}.",
      tie: "{{size}}px is exactly between {{a}}px and {{b}}px. Pick one of them.",
    },
  },
  create(context) {
    const tailwind = context.options[0]?.tailwind !== false;
    const check = (node) => {
      const element = describeElement(node);
      if (!element) return;
      for (const declaration of styleDeclarations(element)) {
        if (declaration.name !== "fontSize") continue;
        const size = pxOf(declarationValue(declaration));
        if (size === undefined) continue;
        const steps = nearestSteps(size);
        if (steps.length === 1 && steps[0] === size) continue;
        report(declaration.valueNode, size, steps, !declaration.textStyle);
      }
      const classes = tailwind ? classText(element) : undefined;
      if (classes) {
        for (const match of classes.text.matchAll(/(?:^|[\s:])text-\[(\d*\.?\d+)px\]/g)) {
          const size = Number(match[1]);
          const steps = nearestSteps(size);
          if (!(steps.length === 1 && steps[0] === size)) report(classes.node, size, steps, false);
        }
      }
    };
    function report(node, size, steps, fixable) {
      if (steps.length > 1) {
        context.report({ node, messageId: "tie", data: { size, a: steps[0], b: steps[1] } });
        return;
      }
      const replacement = sizeReplacement(steps[0]);
      context.report({
        node,
        messageId: "offScale",
        data: { size, suggestion: replacement },
        fix: fixable ? (fixer) => fixer.replaceText(node, JSON.stringify(replacement)) : undefined,
      });
    }
    return { JSXOpeningElement: check, CallExpression: check };
  },
};
