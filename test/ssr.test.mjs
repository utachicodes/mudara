// Server rendering in plain Node: no DOM library is loaded in this process.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { Button, Select, Stack, TextInput, each, h, state, text, when } from "../dist/index.js";
import { prerender, renderToString, serializeState } from "../dist/server.js";
import { renderPage } from "../examples/ssr/build.mjs";

test("there is no DOM in this process, and rendering does not need one", () => {
  assert.equal(typeof document, "undefined");
  assert.equal(typeof Node, "undefined");
  const html = renderToString(() => h("p", "hi"));
  assert.equal(html, '<p data-mh="0"><!--mh:1-->hi</p>');
});

test("text and attribute values are escaped", () => {
  const html = renderToString(() =>
    h("p", { title: 'a"b<c>&d', "data-x": "1\r2" }, "<script>alert(1)</script> & more"),
  );
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more"));
  assert.ok(html.includes('title="a&quot;b&lt;c&gt;&amp;d"'));
  assert.ok(html.includes("&#13;"));
});

test("event handlers are never serialized, props or inline strings", () => {
  const html = renderToString(() =>
    Stack({}, [
      Button({ onClick: () => {} }, "Go"),
      h("div", { onclick: "alert(1)", onClick: () => {}, onmouseover: "x()" }, "x"),
      TextInput({ id: "a", onInput: () => {}, onChange: () => {} }),
    ]),
  );
  assert.ok(!/\son[a-z]+=/i.test(html), html);
  assert.ok(!html.includes("alert(1)"));
});

test("unsafe tag and attribute names are refused", () => {
  assert.throws(() => renderToString(() => h("div><script>", {}, "x")), /not a valid tag name/);
  assert.throws(() => renderToString(() => h("div", { 'x" onload="y': "1" })), /not a valid attribute name/);
  assert.throws(() => renderToString(() => h("div", { "data-mh": "5" })), /reserved/);
});

test("input, select and textarea values are written so the page works before the client loads", () => {
  const html = renderToString(() =>
    h("form", {}, [
      h("input", { value: 'a"b', checked: true, type: "checkbox" }),
      Select({ id: "s", value: "b", options: ["a", "b"] }),
      h("textarea", { value: "\nline <1>" }),
    ]),
  );
  assert.ok(html.includes('value="a&quot;b"'));
  assert.ok(html.includes(" checked"));
  assert.match(html, /<option data-mh="\d+" value="b" selected>/);
  assert.ok(!/<option[^>]*value="a"[^>]* selected/.test(html));
  assert.ok(html.includes("</textarea>") && html.includes("\n\nline &lt;1&gt;"));
});

test("children of raw-text elements and void elements are refused with a clear message", () => {
  assert.throws(() => renderToString(() => h("style", {}, "a{}")), /style> children are not supported/);
  assert.throws(() => renderToString(() => h("textarea", {}, "x")), /Use the value prop/);
  assert.throws(() => renderToString(() => h("input", {}, "x")), /void element/);
});

test("when and each render their current branch, with the anchors the client needs", () => {
  const app = state({ on: true, items: ["a", "b"] });
  const html = renderToString(() =>
    h("div", {}, when(() => app.on, () => h("b", "yes"), () => h("i", "no")), h("ul", {}, each(() => app.items, (item) => h("li", item)))),
  );
  assert.ok(html.includes("<b ") && !html.includes("<i "));
  assert.equal((html.match(/<li /g) ?? []).length, 2);
});

test("a render leaks no effects: state changes after it do not run render code again", () => {
  const app = state({ n: 1 });
  let runs = 0;
  const html = renderToString(() =>
    h("div", {}, text(() => (runs++, `n=${app.n}`)), h("span", { title: () => (runs++, String(app.n)) })),
  );
  assert.ok(html.includes("n=1"));
  const after = runs;
  app.n = 2;
  app.n = 3;
  assert.equal(runs, after, "effects were disposed");
});

test("a render that throws restores everything: no host, no globals, no leaked effects", () => {
  const app = state({ n: 1 });
  let runs = 0;
  assert.throws(
    () =>
      renderToString(() => {
        const node = h("div", {}, text(() => (runs++, app.n)));
        void node;
        throw new Error("boom");
      }),
    /boom/,
  );
  const after = runs;
  app.n = 2;
  assert.equal(runs, after, "effects of the failed render were disposed");
  assert.equal(typeof document, "undefined");
  assert.equal(typeof Node, "undefined");
  // The host is cleared: client code goes back to the (missing) browser document.
  assert.throws(() => h("div"), ReferenceError);
  // And the server still works afterwards.
  assert.ok(renderToString(() => h("p", "ok")).includes("ok"));
});

test("a node created but never attached is reported, because hydration would drift", () => {
  assert.throws(
    () =>
      renderToString(() => {
        h("aside", "discarded");
        return h("p", "kept");
      }),
    /<aside> \(node #0\) was created during the render but never attached/,
  );
});

test("a render function may return text, arrays and null", () => {
  assert.equal(renderToString(() => "plain"), "<!--mh:0-->plain");
  assert.equal(renderToString(() => null), "");
  assert.equal(renderToString(() => [h("i"), "x"]), '<i data-mh="0"></i><!--mh:1-->x');
});

test("prerender embeds state as JSON that cannot close the script element", () => {
  const out = prerender(() => h("p", "x"), { state: { note: "</script><script>alert(1)</script>", n: 1, amp: "a&b " } });
  assert.equal((out.match(/<script/g) ?? []).length, 1);
  const json = /<script type="application\/json" id="mudara-state">(.*)<\/script>$/s.exec(out)[1];
  assert.deepEqual(JSON.parse(json), { note: "</script><script>alert(1)</script>", n: 1, amp: "a&b " });
  assert.ok(!json.includes("<") && !json.includes(" "));
  assert.equal(prerender(() => h("p", "x")), renderToString(() => h("p", "x")));
  assert.throws(() => prerender(() => h("p"), { state: 1, stateId: 'x"y' }), /safe id/);
  assert.throws(() => serializeState(undefined), /not JSON serializable/);
});

test("the committed example page is what the example renders today", () => {
  assert.equal(readFileSync(new URL("../examples/ssr/index.html", import.meta.url), "utf8"), renderPage());
});

test("the package exposes server and hydrate with types", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const name of ["server", "hydrate"]) {
    assert.deepEqual(pkg.exports[`./${name}`], { types: `./dist/${name}.d.ts`, import: `./dist/${name}.js` });
    assert.ok(existsSync(new URL(`../dist/${name}.d.ts`, import.meta.url)));
    assert.ok(existsSync(new URL(`../dist/${name}.js`, import.meta.url)));
  }
});
