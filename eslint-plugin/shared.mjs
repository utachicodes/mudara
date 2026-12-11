// Helpers shared by the rules: reading JSX and Mudara h() calls as one shape, and
// reading style objects and CSS text.

export const TYPE_SCALE_PX = [12, 13, 14, 16, 18, 20, 24, 30, 36];
export const FONT_SIZE_TOKENS = { 12: "--md-text-xs", 14: "--md-text-sm", 16: "--md-text-base", 18: "--md-text-lg", 20: "--md-text-xl", 24: "--md-text-2xl", 30: "--md-text-3xl" };

/** The scale steps closest to `size`: one, or two when the size is exactly between them. */
export function nearestSteps(size) {
  let best = [];
  let bestDistance = Infinity;
  for (const step of TYPE_SCALE_PX) {
    const distance = Math.abs(step - size);
    if (distance < bestDistance - 1e-9) {
      best = [step];
      bestDistance = distance;
    } else if (Math.abs(distance - bestDistance) < 1e-9) best.push(step);
  }
  return best;
}

export function sizeReplacement(step) {
  const token = FONT_SIZE_TOKENS[step];
  return token ? `var(${token}, ${step}px)` : `${step}px`;
}

const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function propName(property) {
  if (property.type !== "Property" || property.computed) return undefined;
  if (property.key.type === "Identifier") return property.key.name;
  if (property.key.type === "Literal") return String(property.key.value);
  return undefined;
}

export function staticString(node) {
  if (!node) return undefined;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
  if (node.type === "JSXExpressionContainer") return staticString(node.expression);
  return undefined;
}

/**
 * Describe an element-like node: a JSX opening element, or a Mudara/hyperscript
 * `h("tag", props, ...children)` call. Returns undefined for anything else.
 * `props` maps a prop name to its value node (JSX attribute value or property value).
 */
export function describeElement(node) {
  if (node.type === "JSXOpeningElement") {
    if (node.name.type !== "JSXIdentifier") return undefined;
    const props = new Map();
    let spread = false;
    for (const attribute of node.attributes) {
      if (attribute.type === "JSXSpreadAttribute") spread = true;
      else if (attribute.name.type === "JSXIdentifier") props.set(attribute.name.name, attribute.value ?? null);
    }
    return { tag: node.name.name, props, spread, jsx: true, node };
  }
  if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "h") {
    const [tag, second] = node.arguments;
    if (!tag || tag.type !== "Literal" || typeof tag.value !== "string") return undefined;
    const props = new Map();
    let spread = false;
    if (second?.type === "ObjectExpression") {
      for (const property of second.properties) {
        if (property.type === "SpreadElement") spread = true;
        else if (propName(property)) props.set(propName(property), property.value);
      }
    } else if (second && !(second.type === "Literal" && second.value === null)) spread = true; // props we cannot read
    return { tag: tag.value, props, spread, jsx: false, node };
  }
  return undefined;
}

/**
 * The style declarations on an element: `{ name, css, value, node, property?, object? }`.
 * `name` is the camelCase JS name. Reads `style={{...}}`, and `style="a: b"` text.
 * For text, `value` is a string and `node` the whole string node.
 */
export function styleDeclarations(element) {
  const style = element.props.get("style");
  const node = style?.type === "JSXExpressionContainer" ? style.expression : style;
  if (!node) return [];
  if (node.type === "ObjectExpression") {
    const found = [];
    for (const property of node.properties) {
      const name = propName(property);
      if (name) found.push({ name, css: kebab(name), valueNode: property.value, property, object: node });
    }
    return found;
  }
  const text = staticString(node);
  if (text === undefined) return [];
  return text
    .split(";")
    .map((part) => part.split(":"))
    .filter((pair) => pair.length >= 2)
    .map(([key, ...rest]) => {
      const css = key.trim().toLowerCase();
      return { name: css.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), css, text: rest.join(":").trim(), valueNode: node, textStyle: true };
    });
}

/** A declaration's static value as a string or number, or undefined if it is dynamic. */
export function declarationValue(declaration) {
  if (declaration.textStyle) return declaration.text;
  const node = declaration.valueNode;
  if (node.type === "Literal" && (typeof node.value === "string" || typeof node.value === "number")) return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return undefined;
}

/** Class names from `className` or `class`, as one string, when static. */
export function classText(element) {
  for (const name of ["className", "class"]) {
    if (element.props.has(name)) {
      const text = staticString(element.props.get(name));
      if (text !== undefined) return { name, text, node: element.props.get(name) };
    }
  }
  return undefined;
}

/** Remove `property` from its object, with one adjacent comma, and nothing else. */
export function removeProperty(fixer, sourceCode, property, object) {
  if (object.properties.length === 1) return fixer.replaceText(object, "{}");
  const tokenAfter = sourceCode.getTokenAfter(property);
  if (tokenAfter && tokenAfter.value === ",") return fixer.removeRange([property.range[0], tokenAfter.range[1] + (sourceCode.text[tokenAfter.range[1]] === " " ? 1 : 0)]);
  const tokenBefore = sourceCode.getTokenBefore(property);
  if (tokenBefore && tokenBefore.value === ",") return fixer.removeRange([tokenBefore.range[0], property.range[1]]);
  return fixer.remove(property);
}

export function elementVisitors(visit) {
  return {
    JSXOpeningElement: (node) => visit(describeElement(node)),
    CallExpression: (node) => visit(describeElement(node)),
  };
}
