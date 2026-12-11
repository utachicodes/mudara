import { describeElement } from "../shared.mjs";

const FIELDS = new Set(["input", "textarea", "select"]);
const NO_LABEL_NEEDED = new Set(["hidden", "submit", "button", "reset", "image", "checkbox", "radio", "range", "color", "file"]);
const NAMES = ["aria-label", "ariaLabel", "aria-labelledby", "ariaLabelledby", "ariaLabelledBy", "title"];

export default {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow form fields whose only label is a placeholder.",
      auditCode: "control-label",
    },
    schema: [],
    messages: {
      placeholderOnly: "A placeholder is not a label: it disappears when the user types. Add a visible <label>, wrap the field in one, or give it aria-label.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;
    const check = (node) => {
      const element = describeElement(node);
      if (!element || !FIELDS.has(element.tag) || element.spread) return;
      if (!element.props.has("placeholder")) return;
      const type = element.props.get("type");
      const typeText = type?.type === "Literal" ? type.value : type?.expression?.type === "Literal" ? type.expression.value : undefined;
      if (typeof typeText === "string" && NO_LABEL_NEEDED.has(typeText)) return;
      if (NAMES.some((name) => element.props.has(name))) return;
      // An id may be matched by a <label> in another file, which this rule cannot see.
      if (element.props.has("id")) return;
      if (element.jsx) {
        const inLabel = sourceCode
          .getAncestors(node)
          .some((ancestor) => ancestor.type === "JSXElement" && ancestor.openingElement.name.type === "JSXIdentifier" && ancestor.openingElement.name.name === "label");
        if (inLabel) return;
      }
      context.report({ node, messageId: "placeholderOnly" });
    };
    return { JSXOpeningElement: check, CallExpression: check };
  },
};
