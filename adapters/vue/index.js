// Mudara's guarded primitives for Vue 3.
//
// The same markup and md-* classes as the primitives in "mudara", written as render-function
// components so they need no compiler or build step. Inputs support v-model.
//
//   import { Field, Select, Button } from "mudara/vue";
//   import "mudara/styles.css";

import { defineComponent, h } from "vue";

const cx = (...parts) => parts.filter(Boolean).join(" ");
const describedBy = (attrs, id) => (id ? [attrs["aria-describedby"], `${id}-hint`, `${id}-error`].filter(Boolean).join(" ") : attrs["aria-describedby"]);
const invalid = (flag) => (flag ? "true" : undefined);

export const Stack = defineComponent({
  name: "MdStack",
  props: { gap: { type: String, default: "3" }, align: { type: String, default: "stretch" }, inline: Boolean },
  setup(props, { slots }) {
    return () => {
      const value = /^\d+$/.test(props.gap) ? `var(--md-space-${props.gap})` : props.gap;
      return h("div", { class: cx("md-stack", props.inline && "md-stack--inline"), "data-align": props.align, style: { "--md-stack-gap": value } }, slots.default?.());
    };
  },
});

export const Text = defineComponent({
  name: "MdText",
  props: { as: { type: String, default: "p" }, size: { type: String, default: "base" }, tone: String, weight: String },
  setup(props, { slots }) {
    return () =>
      h(props.as, { class: cx("md-text", `md-text--${props.size}`, props.tone && props.tone !== "default" && `md-text--${props.tone}`, props.weight && `md-text--${props.weight}`) }, slots.default?.());
  },
});

export const Heading = defineComponent({
  name: "MdHeading",
  props: { level: { type: Number, default: 2 }, size: String },
  setup(props, { slots }) {
    return () => {
      const size = props.size ?? (props.level === 1 ? "xl" : props.level === 2 ? "lg" : "base");
      return h(`h${props.level}`, { class: cx("md-heading", `md-text--${size}`) }, slots.default?.());
    };
  },
});

export const Button = defineComponent({
  name: "MdButton",
  props: { variant: { type: String, default: "primary" }, size: String, type: { type: String, default: "button" } },
  setup(props, { slots }) {
    return () => h("button", { type: props.type, class: cx("md-button", `md-button--${props.variant}`, props.size === "sm" && "md-button--sm") }, slots.default?.());
  },
});

export const Card = defineComponent({
  name: "MdCard",
  setup(_, { slots }) {
    return () => h("section", { class: "md-card" }, slots.default?.());
  },
});

export const Badge = defineComponent({
  name: "MdBadge",
  props: { tone: String },
  setup(props, { slots }) {
    return () => h("span", { class: cx("md-badge", props.tone && `md-badge--${props.tone}`) }, slots.default?.());
  },
});

export const Field = defineComponent({
  name: "MdField",
  props: { label: String, htmlFor: String, hint: String, error: String, required: Boolean },
  setup(props, { slots }) {
    return () =>
      h("div", { class: "md-field" }, [
        h("label", { class: "md-field__label", for: props.htmlFor }, [props.label, props.required ? " *" : ""]),
        slots.default?.(),
        props.hint ? h("p", { class: "md-field__hint", id: props.htmlFor ? `${props.htmlFor}-hint` : undefined }, props.hint) : null,
        h("p", { class: "md-field__error", id: props.htmlFor ? `${props.htmlFor}-error` : undefined, role: "alert", hidden: !props.error }, props.error ?? ""),
      ]);
  },
});

export const TextInput = defineComponent({
  name: "MdTextInput",
  inheritAttrs: false,
  props: { modelValue: [String, Number], type: { type: String, default: "text" }, invalid: Boolean },
  emits: ["update:modelValue"],
  setup(props, { attrs, emit }) {
    return () =>
      h("input", {
        ...attrs,
        type: props.type,
        class: cx("md-input", attrs.class),
        value: props.modelValue,
        "aria-describedby": describedBy(attrs, attrs.id) || undefined,
        "aria-invalid": invalid(props.invalid),
        onInput: (event) => emit("update:modelValue", event.target.value),
      });
  },
});

export const Textarea = defineComponent({
  name: "MdTextarea",
  inheritAttrs: false,
  props: { modelValue: String, rows: { type: Number, default: 4 }, invalid: Boolean },
  emits: ["update:modelValue"],
  setup(props, { attrs, emit }) {
    return () =>
      h("textarea", {
        ...attrs,
        rows: props.rows,
        class: cx("md-input", attrs.class),
        value: props.modelValue,
        "aria-describedby": describedBy(attrs, attrs.id) || undefined,
        "aria-invalid": invalid(props.invalid),
        onInput: (event) => emit("update:modelValue", event.target.value),
      });
  },
});

export const Select = defineComponent({
  name: "MdSelect",
  inheritAttrs: false,
  props: { modelValue: [String, Number], options: { type: Array, default: () => [] }, placeholder: String, required: Boolean, invalid: Boolean },
  emits: ["update:modelValue"],
  setup(props, { attrs, emit, slots }) {
    return () => {
      const items = [];
      if (props.placeholder) items.push(h("option", { value: "", disabled: props.required ? true : undefined }, props.placeholder));
      for (const option of props.options) {
        const item = typeof option === "string" ? { value: option, label: option } : option;
        items.push(h("option", { value: item.value, disabled: item.disabled }, item.label));
      }
      const { class: extra, ...rest } = attrs;
      return h("span", { class: "md-select-wrap" }, [
        h(
          "select",
          {
            ...rest,
            required: props.required,
            class: cx("md-select", extra),
            value: props.modelValue,
            "aria-describedby": describedBy(attrs, attrs.id) || undefined,
            "aria-invalid": invalid(props.invalid),
            onChange: (event) => emit("update:modelValue", event.target.value),
          },
          [...items, ...(slots.default?.() ?? [])],
        ),
        h("span", { class: "md-select-chevron", "aria-hidden": "true" }),
      ]);
    };
  },
});

export const Checkbox = defineComponent({
  name: "MdCheckbox",
  inheritAttrs: false,
  props: { modelValue: Boolean, label: String, invalid: Boolean },
  emits: ["update:modelValue"],
  setup(props, { attrs, emit, slots }) {
    return () =>
      h("label", { class: cx("md-checkbox", attrs.class) }, [
        h("input", { ...attrs, class: "md-checkbox__input", type: "checkbox", checked: props.modelValue, "aria-invalid": invalid(props.invalid), onChange: (event) => emit("update:modelValue", event.target.checked) }),
        h("span", { class: "md-checkbox__label" }, props.label ?? slots.default?.()),
      ]);
  },
});

export const EmptyState = defineComponent({
  name: "MdEmptyState",
  props: { title: String, description: String },
  setup(props, { slots }) {
    return () =>
      h("div", { class: "md-empty" }, [
        h("h3", { class: "md-text--lg md-heading" }, props.title),
        props.description ? h("p", { class: "md-text--muted md-text--sm" }, props.description) : null,
        slots.default?.(),
      ]);
  },
});
