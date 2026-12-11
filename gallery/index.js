import { auditUI, Badge } from "/dist/index.js";
import { EXAMPLES, renderExample } from "/gallery/examples.js";

const grid = document.getElementById("grid");

// Audit each example in an off-canvas box as wide as the example page's stage.
const stage = document.createElement("div");
stage.setAttribute("aria-hidden", "true");
stage.inert = true;
stage.style.cssText = "position:absolute;left:-10000px;top:0;width:1000px;";
document.body.append(stage);

function card(example) {
  const li = document.createElement("li");
  li.className = "example-card";
  li.dataset.example = example.id;
  li.innerHTML = `
    <div class="meta"><span class="eyebrow"></span><span data-status></span></div>
    <h2></h2>
    <p class="summary"></p>
    <div class="actions"><a class="card-link" data-open>Open example</a></div>`;
  li.querySelector(".eyebrow").textContent = example.kind;
  li.querySelector("h2").textContent = example.title;
  li.querySelector(".summary").textContent = example.summary;
  const open = li.querySelector("[data-open]");
  open.href = `/gallery/${example.id}/`;
  open.setAttribute("aria-label", `Open example: ${example.title}`);
  grid.append(li);
  return li;
}

const cards = EXAMPLES.map((example) => [example, card(example)]);

for (const [example, li] of cards) {
  const slot = li.querySelector("[data-status]");
  slot.append(Badge({ tone: "neutral" }, "Auditing"));
  try {
    stage.replaceChildren(await renderExample(example));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const codes = [...new Set(auditUI(stage).map((issue) => issue.code))].sort();
    const expected = (example.broken?.rules ?? []).slice().sort();
    const ok = codes.length === expected.length && codes.every((code, i) => code === expected[i]);
    const text = !example.broken
      ? codes.length === 0
        ? "Passes the audit"
        : `${codes.length} rule${codes.length === 1 ? "" : "s"} failing`
      : ok
        ? `Catches ${codes.join(", ")}`
        : `Unexpected: ${codes.join(", ") || "nothing found"}`;
    const tone = !example.broken ? (codes.length === 0 ? "success" : "danger") : ok ? "warning" : "danger";
    slot.replaceChildren(Badge({ tone }, text));
    li.dataset.audit = ok || (!example.broken && codes.length === 0) ? "expected" : "unexpected";
    li.dataset.codes = codes.join(",");
  } catch (error) {
    slot.replaceChildren(Badge({ tone: "danger" }, "Could not render"));
    li.dataset.audit = "error";
    console.error(example.id, error);
  }
}
stage.remove();
document.documentElement.dataset.galleryReady = "true";
