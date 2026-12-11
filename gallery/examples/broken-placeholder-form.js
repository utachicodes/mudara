// Broken on purpose. Hand-written markup, not Mudara primitives: the placeholder is
// the only label, so it disappears as soon as someone types. The audit flags it as
// control-label. The fixed version uses Field and TextInput (see the Task form).
import { h } from "/dist/index.js";

export function render() {
  return h(
    "main",
    { class: "md-screen" },
    h("h1", { class: "md-heading md-text--xl" }, "Create an account"),
    h("form", { class: "md-stack", style: { "--md-stack-gap": "var(--md-space-4)" } }, [
      h("input", { class: "md-input", type: "text", placeholder: "Full name" }),
      h("input", { class: "md-input", type: "email", placeholder: "Email address" }),
      h("button", { class: "md-button md-button--primary", type: "submit" }, "Create account"),
    ]),
  );
}
