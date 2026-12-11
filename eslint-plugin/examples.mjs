// The single source of truth for each rule's valid and invalid examples. The tests run
// them through ESLint's RuleTester, and docs/eslint.md is generated from them, so what
// the docs show is what is tested.

const jsx = (code) => code;

export const examples = {
  "no-arbitrary-font-size": {
    valid: [
      { code: jsx(`<p style={{ fontSize: 16 }}>Revenue</p>`), note: "On the scale." },
      { code: jsx(`<p style={{ fontSize: "var(--md-text-sm)" }}>Revenue</p>`), note: "A token." },
      { code: jsx(`<p style={{ fontSize: "1.25rem" }}>Revenue</p>`), note: "rem, em and % are not judged: they depend on context." },
      { code: jsx(`<p className="text-sm">Revenue</p>`), note: "A named utility class." },
      { code: jsx(`<p style={{ fontSize: size }}>Revenue</p>`), note: "A dynamic value cannot be known." },
    ],
    invalid: [
      {
        code: jsx(`<p style={{ fontSize: 26 }}>Revenue</p>`),
        output: jsx(`<p style={{ fontSize: "var(--md-text-2xl, 24px)" }}>Revenue</p>`),
        errors: ["offScale"],
        note: "26 is closest to 24, so the fix is safe.",
      },
      {
        code: jsx(`<p style={{ fontSize: "11px", color: "red" }}>Revenue</p>`),
        output: jsx(`<p style={{ fontSize: "var(--md-text-xs, 12px)", color: "red" }}>Revenue</p>`),
        errors: ["offScale"],
      },
      { code: jsx(`<p style={{ fontSize: 17 }}>Revenue</p>`), errors: ["tie"], note: "17 is exactly between 16 and 18, so there is no autofix." },
      { code: jsx(`<p className="text-[15px] font-bold">Revenue</p>`), errors: ["tie"], note: "Tailwind arbitrary values are read too, and never autofixed." },
      { code: `h("p", { style: { fontSize: 32 } }, "Revenue")`, output: `h("p", { style: { fontSize: "var(--md-text-3xl, 30px)" } }, "Revenue")`, errors: ["offScale"], note: "Mudara h() calls are read like JSX." },
    ],
  },
  "no-arbitrary-font-family": {
    valid: [
      { code: jsx(`<p style={{ fontFamily: "var(--md-font-mono)" }}>x</p>`), note: "A token." },
      { code: jsx(`<p style={{ fontFamily: "inherit" }}>x</p>`), note: "Inherit is fine." },
      { code: jsx(`<p className="font-bold font-[600]">x</p>`), note: "font-[600] is a weight, not a family." },
      { code: jsx(`<p style={{ fontFamily: family }}>x</p>`), note: "Dynamic values cannot be known." },
    ],
    invalid: [
      { code: jsx(`<p style={{ fontFamily: "Papyrus, fantasy" }}>x</p>`), errors: ["oneOff"] },
      { code: jsx(`<p className="font-['Comic_Sans_MS']">x</p>`), errors: ["oneOff"], note: "Tailwind arbitrary families are read." },
      { code: `h("p", { style: "font-family: Georgia, serif" }, "x")`, errors: ["oneOff"] },
    ],
  },
  "no-placeholder-only-label": {
    valid: [
      { code: jsx(`<label>Email <input placeholder="you@example.com" /></label>`), note: "Wrapped in a label." },
      { code: jsx(`<input placeholder="Search" aria-label="Search" />`), note: "Has an accessible name." },
      { code: jsx(`<input id="email" placeholder="you@example.com" />`), note: "An id may match a label in another file, which this rule cannot see." },
      { code: jsx(`<input type="checkbox" placeholder="x" />`), note: "Checkboxes and buttons need no placeholder label." },
      { code: jsx(`<input placeholder="Search" {...props} />`), note: "Spread props may carry a label." },
    ],
    invalid: [
      { code: jsx(`<input type="text" placeholder="Name of the digest" />`), errors: ["placeholderOnly"] },
      { code: jsx(`<textarea placeholder="Notes" />`), errors: ["placeholderOnly"] },
      { code: `h("input", { placeholder: "Email" })`, errors: ["placeholderOnly"] },
    ],
  },
  "no-clickable-div": {
    valid: [
      { code: jsx(`<button onClick={save}>Save</button>`), note: "A real button." },
      { code: jsx(`<div role="button" tabIndex={0} onClick={save}>Save</div>`), note: "An explicit role is a decision about semantics." },
      { code: jsx(`<div>Static</div>`), note: "No handler." },
      { code: jsx(`<div onClick={save} {...rest} />`), note: "Spread props may carry a role." },
    ],
    invalid: [
      { code: jsx(`<div onClick={save}>Save</div>`), errors: ["clickable"] },
      { code: jsx(`<span onClick={() => go()}>Settings</span>`), errors: ["clickable"] },
      { code: `h("div", { onclick: save }, "Save")`, errors: ["clickable"] },
    ],
  },
  "no-focus-outline-removal": {
    valid: [
      { code: jsx(`<button style={{ minHeight: 44 }}>Go</button>`), note: "No outline change." },
      { code: jsx(`<button style={{ outline: "none", boxShadow: "0 0 0 3px blue" }}>Go</button>`), note: "A replacement focus indicator." },
      { code: jsx(`<button className="outline-none focus-visible:ring-2">Go</button>`), note: "Tailwind with a ring replacement." },
      { code: jsx(`<button style={{ outline: "2px solid blue" }}>Go</button>`), note: "A visible outline." },
    ],
    invalid: [
      { code: jsx(`<button style={{ outline: "none", minHeight: 44 }}>Go</button>`), output: jsx(`<button style={{ minHeight: 44 }}>Go</button>`), errors: ["removed"] },
      { code: jsx(`<button style={{ minHeight: 44, outline: 0 }}>Go</button>`), output: jsx(`<button style={{ minHeight: 44 }}>Go</button>`), errors: ["removed"] },
      { code: jsx(`<button style={{ outline: "none" }}>Go</button>`), output: jsx(`<button style={{}}>Go</button>`), errors: ["removed"], note: "The property is removed. An empty style object is harmless." },
      { code: jsx(`<input className="px-3 outline-none" />`), errors: ["tailwind"], note: "Tailwind is reported, not autofixed." },
    ],
  },
  "no-em-dash": {
    valid: [
      { code: jsx(`<p>Revenue grew: costs stayed flat.</p>`), note: "A colon." },
      { code: jsx(`<p>Pages 3-5</p>`), note: "A hyphen." },
      { code: `const note = "a — b"; // not UI copy`, note: "Strings outside JSX and h() are not UI copy." },
    ],
    invalid: [
      { code: jsx(`<p>Revenue grew — costs stayed flat.</p>`), errors: ["emDash"] },
      { code: jsx(`<input placeholder="Email — work only" aria-label="Email" />`), errors: ["emDash"], note: "Copy attributes are read: placeholder, alt, title, aria-label, label." },
      { code: jsx(`<p>{"Total — due now"}</p>`), errors: ["emDash"] },
      { code: `h("p", null, "Total — due now")`, errors: ["emDash"] },
    ],
  },
};
