// Mudara's guarded primitives for React.
//
// These render the same markup and the same md-* classes as the primitives in "mudara", so
// the stylesheet (mudara/styles.css) and the audit treat them identically. They are thin on
// purpose: no state, no effects, no framework tricks. What they add over raw elements is the
// part that goes wrong in generated UI: a visible label on every field, a select that reserves
// room for its chevron, controls that stay tall enough to tap, and described-by wiring.
//
//   import { Field, Select, Button } from "mudara/react";
//   import "mudara/styles.css";

import { createElement as h } from "react";

const cx = (...parts) => parts.filter(Boolean).join(" ");
const describedBy = (props) =>
  props.id ? [props["aria-describedby"], `${props.id}-hint`, `${props.id}-error`].filter(Boolean).join(" ") : props["aria-describedby"];
const invalid = (flag) => (flag ? "true" : undefined);

export function Stack({ gap = "3", align = "stretch", inline, className, style, children, ...rest }) {
  const value = /^\d+$/.test(gap) ? `var(--md-space-${gap})` : gap;
  return h(
    "div",
    { ...rest, className: cx("md-stack", inline && "md-stack--inline", className), "data-align": align, style: { "--md-stack-gap": value, ...style } },
    children,
  );
}

export function Text({ as = "p", size = "base", tone, weight, className, children, ...rest }) {
  return h(
    as,
    { ...rest, className: cx("md-text", `md-text--${size}`, tone && tone !== "default" && `md-text--${tone}`, weight && `md-text--${weight}`, className) },
    children,
  );
}

export function Heading({ level = 2, size, className, children, ...rest }) {
  const resolved = size ?? (level === 1 ? "xl" : level === 2 ? "lg" : "base");
  return h(`h${level}`, { ...rest, className: cx("md-heading", `md-text--${resolved}`, className) }, children);
}

export function Button({ variant = "primary", size, type = "button", className, children, ...rest }) {
  return h("button", { ...rest, type, className: cx("md-button", `md-button--${variant}`, size === "sm" && "md-button--sm", className) }, children);
}

export function Card({ className, children, ...rest }) {
  return h("section", { ...rest, className: cx("md-card", className) }, children);
}

export function Badge({ tone, className, children, ...rest }) {
  return h("span", { ...rest, className: cx("md-badge", tone && `md-badge--${tone}`, className) }, children);
}

export function Field({ label, htmlFor, hint, error, required, className, children }) {
  return h(
    "div",
    { className: cx("md-field", className) },
    h("label", { className: "md-field__label", htmlFor }, label, required ? " *" : ""),
    children,
    hint ? h("p", { className: "md-field__hint", id: htmlFor ? `${htmlFor}-hint` : undefined }, hint) : null,
    h("p", { className: "md-field__error", id: htmlFor ? `${htmlFor}-error` : undefined, role: "alert", hidden: !error }, error ?? ""),
  );
}

export function TextInput({ type = "text", className, invalid: isInvalid, ...rest }) {
  return h("input", { ...rest, type, className: cx("md-input", className), "aria-describedby": describedBy(rest) || undefined, "aria-invalid": invalid(isInvalid) });
}

export function Textarea({ rows = 4, className, invalid: isInvalid, ...rest }) {
  return h("textarea", { ...rest, rows, className: cx("md-input", className), "aria-describedby": describedBy(rest) || undefined, "aria-invalid": invalid(isInvalid) });
}

export function Select({ options = [], placeholder, required, className, invalid: isInvalid, children, ...rest }) {
  const items = [];
  if (placeholder) items.push(h("option", { key: "", value: "", disabled: required ? true : undefined }, placeholder));
  for (const option of options) {
    const item = typeof option === "string" ? { value: option, label: option } : option;
    items.push(h("option", { key: item.value, value: item.value, disabled: item.disabled }, item.label));
  }
  return h(
    "span",
    { className: "md-select-wrap" },
    h("select", { ...rest, required, className: cx("md-select", className), "aria-describedby": describedBy(rest) || undefined, "aria-invalid": invalid(isInvalid) }, items, children),
    h("span", { className: "md-select-chevron", "aria-hidden": "true" }),
  );
}

export function Checkbox({ label, className, invalid: isInvalid, children, ...rest }) {
  return h(
    "label",
    { className: cx("md-checkbox", className) },
    h("input", { ...rest, type: "checkbox", className: "md-checkbox__input", "aria-invalid": invalid(isInvalid) }),
    h("span", { className: "md-checkbox__label" }, label ?? children),
  );
}

export function EmptyState({ title, description, className, children }) {
  return h(
    "div",
    { className: cx("md-empty", className) },
    h("h3", { className: "md-text--lg md-heading" }, title),
    description ? h("p", { className: "md-text--muted md-text--sm" }, description) : null,
    children,
  );
}
