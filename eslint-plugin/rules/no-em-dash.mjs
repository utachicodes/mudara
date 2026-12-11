import { describeElement, staticString } from "../shared.mjs";

const EM_DASH = "—";
const COPY_PROPS = ["placeholder", "alt", "title", "aria-label", "label"];

export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow em dashes in UI copy. Use a colon, comma, period, or hyphen.",
      auditCode: "no-em-dash",
    },
    schema: [],
    messages: {
      emDash: "Replace the em dash with a colon, comma, period, or hyphen. Em dashes in UI copy read as generated filler.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const reportAt = (node, text) => {
      const index = text.indexOf(EM_DASH);
      if (index === -1) return;
      const start = node.range[0] + (node.type === "JSXText" ? 0 : 1) + index;
      context.report({ loc: { start: sourceCode.getLocFromIndex(start), end: sourceCode.getLocFromIndex(start + 1) }, messageId: "emDash" });
    };
    const checkValue = (node) => {
      const text = staticString(node);
      if (text !== undefined) {
        const target = node.type === "JSXExpressionContainer" ? node.expression : node;
        reportAt(target, text);
      }
    };
    return {
      JSXText: (node) => reportAt(node, node.value),
      "JSXElement > JSXExpressionContainer": (node) => checkValue(node),
      JSXOpeningElement(node) {
        const element = describeElement(node);
        for (const name of COPY_PROPS) if (element?.props.has(name)) checkValue(element.props.get(name));
      },
      CallExpression(node) {
        const element = describeElement(node);
        if (!element) return;
        for (const name of COPY_PROPS) if (element.props.has(name)) checkValue(element.props.get(name));
        for (const child of node.arguments.slice(2)) checkValue(child);
      },
    };
  },
};
