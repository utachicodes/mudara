# RFC 0001: Compiler transform for bare local reactivity

- Status: Draft
- Author: Factory spike contribution for issue #18
- Related issues: #18 (blocked by #17, closed)

## Summary

Spike a build-time transform that turns plain `let` bindings into reactive
state, so a component can be written with bare locals (`let count = 0`) instead
of one wrapping object (`const ui = state({ count: 0 })`, then `ui.count`).
The spike built the smallest possible version of this transform outside the
repository, ran it on counter and list fixtures plus adversarial cases, and
measured bundle and runtime cost. The transform works. Object lowering (group
the scope's `let` bindings into one existing `state({...})` object) passes
every functional fixture at effectively zero bundle and runtime delta, because
its output is the code people already write by hand. Several common constructs
cannot be transformed silently: destructuring declarations, exported `let`
bindings, and `bindValue`/`bindChecked` called on a bare local. The spike
recommends deferring a production compiler. The reasons and the conditions
that would change the answer are in Recommendation.

## Motivation

Today the only authoring style is a reactive object:

```js
const ui = state({ count: 0 });
mount(root, () => h("button", { onClick: () => ui.count++ }, "Count: ", () => ui.count));
```

Issue #18 asks whether plain `let` bindings could be made reactive by a
compiler transform. The hoped-for gains are ergonomics for people and code
generators that think in locals: no wrapper object, no property prefix on every
read and write, and mutation syntax that matches plain JavaScript. The costs
are a build step for files that use the style, a parser dependency, and a
second way to write the same thing that must be debugged, documented, and kept
working across the Vite plugin, server rendering, and devtools. The README
positioning also matters: Mudara is not a bundler or a framework, and the
runtime today needs no build step and no file extension.

Who has the problem today? Nobody in this repository: the playground and the
gallery examples use `state({...})` and contain almost no bare `let` bindings
(the transform measurement below counts them). The demand case is therefore
unproven. It rests on a guess that generated code would be shorter or less
error-prone in bare style. The spike measured technical feasibility and cost.
It did not measure ergonomics, and it cannot settle that guess.

## Design

The spike tested two lowerings of the same bare source:

```js
let count = 0;
mount(root, () => h("button", { onClick: () => { count++; } }, "Count: ", () => count));
```

Object lowering groups one scope's `let` bindings into a single `state()`
object and rewrites identifiers to member accesses:

```js
const __md0 = state({ count: 0 });
mount(root, () => h("button", { onClick: () => { __md0.count++; } }, "Count: ", () => __md0.count));
```

Cell lowering turns each binding into a cell object with `get()` and `set()`
reads and writes. The spike's cell was backed by one `state({ v })` per cell.
A production cell would need new runtime code.

Spike scope rules, which a production version would need to formalize:

- Only `let` declarations that are direct statements of a function body (or
  of the module) become reactive. Parameters, nested-block `let` bindings,
  loop variables, and catch variables are ordinary locals and shadow reactive
  names inside their scope.
- Initializers and later `let` statements stay at their original position:
  the first `let` creates the state object, later ones assign into it. This
  preserves initializer evaluation order (proven by the order fixture below).
- `state` is added to the file's existing `import ... from "mudara"` if the
  transform emits it.
- Unsupported constructs produce a diagnostic and are left untransformed
  rather than silently miscompiled. The spike emits diagnostics for:
  destructuring `let` declarations, exported `let` bindings, logical compound
  assignment in cell mode, and `bindValue`/`bindChecked` whose first argument
  is a bare local.

If this RFC is ever accepted, the recommended shape is: object lowering only,
opt-in through the Vite plugin with an explicit option (the plugin is
serve-only today and would need a build-time transform hook), diagnostics on
every unsupported construct, and no change to the `state()` runtime API.

## Compatibility

None if the transform stays opt-in and off by default. Files that opt in gain
a build-step requirement: they no longer run as plain script tags, in the
playground's `node:http` dev server, or under a bare Node import for server
rendering, unless each of those paths also runs the transform. The
`state()` object style, the spec format (`src/spec.ts` renders from JSON and
is unaffected), and the framework adapters (which hold no state) do not change.

## Alternatives

Keep the runtime as-is. This is the recommendation for now. The object style
ships today, appears in every example, and needs no parser, no build option,
and no second authoring style to document. The only cost is the wrapper object
and the property prefix.

Macros through a runtime helper. A `cell()` export from `reactivity.ts` would
give per-binding reactivity with no build step. Reads become `count.get()`
(or `count()` if callable), writes become `count.set(...)`, and `count++` and
deep mutation through the local stop working in the familiar way. This is the
cell lowering without the compiler, and it keeps most of the ergonomic cost
while dropping the build-step cost. It also adds a public API, which itself
needs an RFC.

Framework adapters and native reactivity. React hooks, Vue `ref`, and Svelte
runes already solve bare-local reactivity inside those ecosystems. The
adapters here ship guarded primitives and hold no state by design. A Mudara
compiler would partly duplicate what those frameworks do, for the standalone
runtime only.

Cell lowering as the production design. Rejected by the spike data. It needs
new runtime code, rewrites every write form (`count = x`, `count += x`,
`count++`) into method calls, drops the expression value of `count++`, and
refuses logical compound assignment. Object lowering needs none of that: the
proxy already tracks dependencies per key, so granularity is the same, and
`count++`, `todos.push(...)`, and nested writes like `todo.done = true` keep
working unchanged.

## Experiment evidence

The experiment ran in a scratch directory outside the repository
(`/tmp/mudara-spike`, not committed). It used only dependencies already in the
repo: the TypeScript compiler API (5.9.3 installed, declared as a dev
dependency) for parsing and scope analysis, Vite for bundle measurement, and
happy-dom for DOM fixtures. Acorn (present transitively through ESLint) was
used only to syntax-check transformed output. No production code was changed.

Commands:

```sh
node run.mjs     # transform fixtures, run them in happy-dom, exercise the DOM
node bench.mjs   # vite bundle sizes, reactivity microbench, transform timing
```

Environment: Node v26.12.1, darwin/arm64. The microbench is a Node measurement
with no DOM rendering, so it says nothing about layout or paint costs. The
repository's browser runtime benchmarks in `docs/benchmarks/runtime.md` remain
the authority for rendered performance.

Functional fixtures, object lowering and cell lowering both:

| Fixture | Object | Cell | Notes |
| --- | --- | --- | --- |
| counter (`let count`, `count++`) | pass | pass | Cell emits a diagnostic that `count++` loses its expression value. |
| todos (`draft`, `filter`, `todos`; add, toggle deep `done`, filter, remove by reassignment) | pass | pass | All seven exercised steps pass in both modes. |
| shadowing (parameter named `count`, property `box.count`, shorthand `{ count }`) | pass | pass | Scope-aware rewriting is required; see the regex row below. |
| initializer order (`let y = x + 100` after `x = x + 10`) | pass | pass | Per-statement lowering preserves evaluation order. |
| loop `let` (`for (let i ...)` closures) | pass | pass | Loop variables are not reactive; buttons keep values 0, 1, 2. |

Expected failures, recorded honestly:

| Case | Outcome |
| --- | --- |
| Destructuring declaration (`let { a, b } = ...`) | Not transformed. Diagnostic `unsupported-destructuring-declaration`. Reactivity absent: clicking leaves the text at `1/2`. |
| Exported module `let` (`export let count`) | Not transformed. Diagnostic `unsupported-export-let`. Clicking leaves the text at `Count: 0`, because the live binding cannot become a state property. |
| `bindValue(draft, "value")` on a bare local | Fails in both lowerings: there is no object to mutate, the echo text stays `hi`, and the listener error is swallowed by DOM event dispatch, so the failure is silent. The spike added diagnostic `unsupported-bind-helper-bare-argument`; without it, this miscompiles quietly. A production transform must either rewrite such call sites or refuse them. |
| Naive regex baseline on the shadowing fixture | Rejected at parse time. Word-boundary replacement rewrites the parameter name and the property name, producing invalid code such as `map((__md.count) => ...)` and `{ __md.count: 99 }`. A regex transform is not viable. |

Real files in this repository, transformed with object lowering:

| File | Reactive vars found | Result |
| --- | --- | --- |
| `playground/main.js` (8311 bytes) | 1 (module-scope `let devtools`) | Transforms in 3.39 ms per file (average of 20), output parses, 4 identifier rewrites. |
| `gallery/examples/support-queue.js` | 0 | Nothing to transform. The file already uses `state({...})`. |

Bundle cost (Vite production build, minified, gzip level 9, same method as
`test/bundle.test.mjs`). Transformed entries retain a `mountApp` wrapper that
the hand-written entries do not, so the small positive delta is wrapper noise;
minification erases the generated identifier names.

| Entry | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| Hand-written counter (`state()` API) | 5249 | 2122 |
| Transformed counter, object | 5277 | 2129 (+7) |
| Transformed counter, cell | 5340 | 2157 (+35) |
| Hand-written todos (`state()` API) | 8613 | 3440 |
| Transformed todos, object | 8699 | 3462 (+22) |
| Transformed todos, cell | 8737 | 3480 (+40) |

Runtime microbench (50,000 writes, each re-runs one effect, best of 3 runs):

| Setup | Best time | Writes/sec |
| --- | ---: | ---: |
| One state object, 1 key | 29.6 ms | 1,689,249 |
| One state object, 3 keys read | 32.1 ms | 1,557,887 |
| Three state-backed cells | 26.3 ms | 1,902,340 |

All three sit within noise of each other. Object lowering emits exactly the
runtime calls that hand-written `state()` code makes, so its runtime cost is
identical by construction; the numbers only confirm that nothing unexpected
shows up. The cell numbers measure the spike's state-backed shim, not a
production cell.

Things the spike did not measure: ergonomics for humans or code generators,
sourcemap quality, memory use, transform behavior on TypeScript-heavy code
beyond stripping types through the TypeScript printer, and any browser
rendering cost.

## Testing

Spike testing is the fixture table above: happy-dom runs of transformed
counter, todos, shadowing, order, and loop fixtures in both modes, plus the
three expected-failure cases and the regex baseline. The repository test
suite was not modified and stays green (docs only).

If accepted later, production testing would need: a fixture corpus of bare
components exercised in the browser suite, diagnostic snapshot tests for every
unsupported construct, bundle-size assertions next to `test/bundle.test.mjs`,
sourcemap checks, and server-rendering and hydration tests for transformed
modules.

## Risks

- Silent miscompilation is the main risk. The spike found three constructs
  that fail quietly without diagnostics (destructuring declarations, exported
  bindings, bare arguments to binding helpers). A production transform must
  refuse or rewrite every construct it does not fully understand, including
  full scope analysis for shadowing, `var` hoisting, `eval`, and `with`.
  Incomplete analysis means wrong code with no error.
- Debugging gets harder. Stack traces and devtools would show generated names
  (`__md0`) and generated lines unless sourcemaps are correct. The devtools
  state panel and server-state serialization expect a named state object that
  the user passes in; bare locals have no such object to hand over.
- Dependency weight. A shipped transform needs a real parser as a dependency
  of the plugin entry. The spike borrowed TypeScript from devDependencies;
  production must choose and justify that weight, and keep it out of the
  client bundle.
- Integration surface. The Vite plugin is serve-only today. A build transform
  must also cover the playground dev server, plain script tags, and Node
  server-rendering imports, or the same source will behave differently per
  entry point. Module-scope reactive state under server rendering also raises
  the usual shared-state-between-requests question.
- Two authoring styles diverge. Docs, templates, generated code, and agent
  guidance would all need to accept both styles, and a `const` container
  mutated in place (`const todos = []`, then `todos.push`) works inside
  `state({...})` but would not be reactive as a bare binding. That asymmetry
  is a footgun a linter rule would have to cover.
- The benefit is unproven. The repository's own files contain essentially no
  bare `let` state. Building the compiler first and looking for demand second
  risks maintaining a second reactivity surface nobody asked for.

## Unresolved questions

- Is there demand? Evidence would be generated or user code that is shorter,
  clearer, or less error-prone in bare style. No such evidence exists yet.
- Which parser ships, and with what dependency budget for the Vite entry?
- How should `bindValue` and `bindChecked` on a bare local be handled: a
  call-site rewrite (they need a getter and a setter, not an object and key),
  a diagnostic-only refusal, or new binding helpers for bare style?
- What is the status of module-scope `let` bindings under server rendering,
  and how does transformed state participate in `prerender` serialization and
  hydration?
- How do `const` arrays and objects mutated in place get treated, and is a
  lint rule needed to steer authors to `let`?
- Where does the transform run besides Vite: the playground dev server, plain
  scripts, and Node imports all need an answer before the style is taught.
- What sourcemap guarantees does the transform make, and what do devtools
  show for generated state objects?

## Recommendation

Defer. Do not build a production compiler transform now.

Reasons: the transform is technically feasible and, in its object-lowering
form, nearly free at runtime and in bundle size. That is not enough. The
spike also shows a wide silent-failure surface, an unsolved binding-helper
story, open integration questions for every non-Vite entry point, and no
measured demand: the codebase itself writes zero bare-local components today.
The remaining work is a parser dependency, a sound scope analyzer, sourcemaps,
diagnostics for every unsupported construct, and build integration. That is a
large standing cost for an ergonomics hypothesis.

Revisit when all of the following hold:

1. There is concrete evidence that bare style reduces errors or improves
   generated code, from users or from agent-loop trials on real screens.
2. A design exists for binding helpers, destructuring, and exported bindings
   that either transforms them correctly or refuses them with a diagnostic.
3. The transform has one integration story covering Vite builds, the dev
   server, and server rendering, with a justified parser dependency.
4. Object lowering is the chosen design (cell lowering is rejected above),
   and the `state()` API stays the default style in docs and templates.

Until then, keep the runtime as-is. Issue #18 acceptance is this decision
record; no production compiler commitment is made.
