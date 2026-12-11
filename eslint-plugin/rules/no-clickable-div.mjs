import { describeElement, staticString } from "../shared.mjs";

const NON_INTERACTIVE = new Set(["div", "span", "li", "p", "section", "article", "td", "tr", "img", "i", "b"]);

export default {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow click handlers on non-interactive elements such as div and span. Use a button or a link.",
    },
    schema: [],
    messages: {
      clickable: "<{{tag}}> with a click handler is not reachable by keyboard and has no role. Use <button> (or <a href>), or add a role and keyboard handling.",
    },
  },
  create(context) {
    const check = (node) => {
      const element = describeElement(node);
      if (!element || !NON_INTERACTIVE.has(element.tag) || element.spread) return;
      const handler = ["onClick", "onclick", "onMouseDown", "onPointerDown"].find((name) => element.props.has(name));
      if (!handler) return;
      const role = staticString(element.props.get("role"));
      // A dynamic role, or any explicit role, means the author has made a choice about semantics.
      if (element.props.has("role") && (role === undefined || role !== "")) return;
      context.report({ node, messageId: "clickable", data: { tag: element.tag } });
    };
    return { JSXOpeningElement: check, CallExpression: check };
  },
};
