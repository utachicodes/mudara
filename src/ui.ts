import { Fragment, h, type Child, type Props } from "./dom.js";

/** Primitives accept one child or an array of children. */
function toList(children: Child | Child[]): Child[] {
  return Array.isArray(children) ? children : [children];
}

type Maybe<T> = T | (() => T);

function resolve<T>(value: Maybe<T> | undefined): T | undefined {
  return typeof value === "function" ? (value as () => T)() : value;
}

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export interface StackProps extends Props {
  gap?: string;
  align?: "stretch" | "start" | "center" | "end";
  class?: string;
  inline?: boolean;
}

export function Stack(props: StackProps, children: Child | Child[] = []): Node {
  const gap = props.gap ?? "3";
  const gapValue = /^\d+$/.test(gap) ? `var(--md-space-${gap})` : gap;
  return h(
    "div",
    {
      class: cx("md-stack", props.inline && "md-stack--inline", props.class),
      "data-align": props.align ?? "stretch",
      style: { "--md-stack-gap": gapValue },
    },
    ...toList(children),
  );
}

export type TextSize = "xs" | "sm" | "base" | "lg" | "xl";

export interface TextProps extends Props {
  as?: string;
  size?: TextSize;
  tone?: "default" | "muted" | "danger" | "success";
  weight?: "regular" | "medium" | "semibold" | "bold";
  class?: string;
}

export function Text(props: TextProps, children: Child | Child[] = []): Node {
  return h(
    props.as ?? "p",
    {
      class: cx(
        "md-text",
        `md-text--${props.size ?? "base"}`,
        props.tone && props.tone !== "default" && `md-text--${props.tone}`,
        props.weight && `md-text--${props.weight}`,
        props.class,
      ),
    },
    ...toList(children),
  );
}

export function Heading(
  props: { level?: 1 | 2 | 3 | 4; size?: TextSize; class?: string },
  children: Child | Child[] = [],
): Node {
  const level = props.level ?? 2;
  const size = props.size ?? (level === 1 ? "xl" : level === 2 ? "lg" : "base");
  return h(
    `h${level}`,
    { class: cx("md-heading", `md-text--${size}`, props.class) },
    ...toList(children),
  );
}

export interface ButtonProps extends Props {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  type?: string;
  disabled?: Maybe<boolean>;
  onClick?: (event: Event) => void;
  /** Use when the visible text is not enough, such as "View" repeated in every table row. */
  "aria-label"?: string;
  class?: string;
}

export function Button(props: ButtonProps, children: Child | Child[] = []): Node {
  return h(
    "button",
    {
      type: props.type ?? "button",
      class: cx(
        "md-button",
        `md-button--${props.variant ?? "primary"}`,
        props.size === "sm" && "md-button--sm",
        props.class,
      ),
      disabled: props.disabled,
      "aria-label": props["aria-label"],
      onClick: props.onClick,
    },
    ...toList(children),
  );
}

export function Card(
  props: { class?: string },
  children: Child | Child[] = [],
): Node {
  return h("section", { class: cx("md-card", props.class) }, ...toList(children));
}

export function Badge(
  props: { tone?: "neutral" | "success" | "warning" | "danger"; class?: string },
  children: Child | Child[] = [],
): Node {
  return h(
    "span",
    {
      class: cx("md-badge", props.tone && `md-badge--${props.tone}`, props.class),
    },
    ...toList(children),
  );
}

export interface FieldProps {
  label: Child;
  htmlFor?: string;
  hint?: Child;
  error?: Maybe<string | null | undefined>;
  required?: boolean;
  class?: string;
}

export function Field(props: FieldProps, children: Child | Child[] = []): Node {
  const hintId = props.htmlFor ? `${props.htmlFor}-hint` : undefined;
  const errorId = props.htmlFor ? `${props.htmlFor}-error` : undefined;
  return h(
    "div",
    { class: cx("md-field", props.class) },
    h(
      "label",
      { class: "md-field__label", for: props.htmlFor },
      props.label,
      props.required ? " *" : "",
    ),
    ...toList(children),
    props.hint
      ? h("p", { class: "md-field__hint", id: hintId }, props.hint)
      : null,
    h(
      "p",
      {
        class: "md-field__error",
        id: errorId,
        role: "alert",
        hidden: () => !resolve(props.error),
      },
      () => resolve(props.error) ?? "",
    ),
  );
}

export interface TextInputProps extends Props {
  id?: string;
  name?: string;
  type?: string;
  placeholder?: string;
  value?: Maybe<unknown>;
  disabled?: Maybe<boolean>;
  required?: boolean;
  describedBy?: string;
  invalid?: Maybe<boolean>;
  class?: string;
}

export function TextInput(props: TextInputProps): Node {
  const describedBy = props.id
    ? [props.describedBy, `${props.id}-hint`, `${props.id}-error`]
        .filter(Boolean)
        .join(" ")
    : props.describedBy;
  return h("input", {
    id: props.id,
    name: props.name,
    type: props.type ?? "text",
    class: cx("md-input", props.class),
    placeholder: props.placeholder,
    value: props.value,
    disabled: props.disabled,
    required: props.required,
    autocomplete: props.autocomplete,
    "aria-describedby": describedBy || undefined,
    "aria-invalid": () =>
      resolve(props.invalid) ? "true" : undefined,
    onInput: props.onInput,
    onChange: props.onChange,
  });
}

export function Textarea(
  props: TextInputProps & { rows?: number },
): Node {
  const describedBy = props.id
    ? [props.describedBy, `${props.id}-hint`, `${props.id}-error`]
        .filter(Boolean)
        .join(" ")
    : props.describedBy;
  return h("textarea", {
    id: props.id,
    name: props.name,
    class: cx("md-input", props.class),
    placeholder: props.placeholder,
    value: props.value,
    disabled: props.disabled,
    required: props.required,
    rows: props.rows ?? 4,
    "aria-describedby": describedBy || undefined,
    "aria-invalid": () =>
      resolve(props.invalid) ? "true" : undefined,
    onInput: props.onInput,
    onChange: props.onChange,
  });
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Props {
  id?: string;
  name?: string;
  value?: Maybe<unknown>;
  options?: Array<string | SelectOption>;
  placeholder?: string;
  disabled?: Maybe<boolean>;
  required?: boolean;
  invalid?: Maybe<boolean>;
  describedBy?: string;
  class?: string;
}

export function Select(props: SelectProps, children: Child | Child[] = []): Node {
  const describedBy = props.id
    ? [props.describedBy, `${props.id}-hint`, `${props.id}-error`]
        .filter(Boolean)
        .join(" ")
    : props.describedBy;
  const optionNodes: Child[] = [];
  if (props.placeholder) {
    optionNodes.push(
      h("option", { value: "", disabled: props.required ? true : undefined }, props.placeholder),
    );
  }
  for (const option of props.options ?? []) {
    if (typeof option === "string") {
      optionNodes.push(h("option", { value: option }, option));
    } else {
      optionNodes.push(
        h(
          "option",
          { value: option.value, disabled: option.disabled },
          option.label,
        ),
      );
    }
  }
  optionNodes.push(...toList(children));

  const select = h(
    "select",
    {
      id: props.id,
      name: props.name,
      class: cx("md-select", props.class),
      value: props.value,
      disabled: props.disabled,
      required: props.required,
      "aria-describedby": describedBy || undefined,
      "aria-invalid": () =>
        resolve(props.invalid) ? "true" : undefined,
      onInput: props.onInput,
      onChange: props.onChange,
    },
    ...optionNodes,
  );
  return h(
    "span",
    { class: "md-select-wrap" },
    select,
    h("span", { class: "md-select-chevron", "aria-hidden": "true" }),
  );
}

export interface CheckboxProps extends Props {
  id?: string;
  label?: Child;
  checked?: Maybe<boolean>;
  disabled?: Maybe<boolean>;
  invalid?: Maybe<boolean>;
  class?: string;
}

export function Checkbox(
  props: CheckboxProps,
  children: Child | Child[] = [],
): Node {
  const labelChildren: Child[] = [
    h("input", {
      id: props.id,
      type: "checkbox",
      class: "md-checkbox__input",
      checked: props.checked,
      disabled: props.disabled,
      "aria-invalid": () =>
        resolve(props.invalid) ? "true" : undefined,
      onInput: props.onInput,
      onChange: props.onChange,
    }),
    h("span", { class: "md-checkbox__label" }, props.label ?? children),
  ];
  return h("label", { class: cx("md-checkbox", props.class) }, ...labelChildren);
}

export function Spinner(props: { label?: string; class?: string }): Node {
  return h(
    "span",
    {
      class: cx("md-spinner", props.class),
      role: "status",
      "aria-label": props.label ?? "Loading",
    },
  );
}

export function Skeleton(props: { class?: string }): Node {
  return h("div", {
    class: cx("md-skeleton", props.class),
    "aria-hidden": "true",
  });
}

export function EmptyState(
  props: { title: Child; description?: Child; class?: string },
  children: Child | Child[] = [],
): Node {
  return h(
    "div",
    { class: cx("md-empty", props.class) },
    h("h3", { class: "md-text--lg md-heading" }, props.title),
    props.description
      ? h("p", { class: "md-text--muted md-text--sm" }, props.description)
      : null,
    ...toList(children),
  );
}

export { Fragment };
