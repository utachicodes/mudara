import { auditUI, AUDIT_RULES, Badge } from "/dist/index.js";
import { REPO, byId, renderExample } from "/gallery/examples.js";

const example = byId(document.body.dataset.example);
const stage = document.getElementById("example");
const status = document.getElementById("audit-status");
const copyButton = document.getElementById("copy-source");
const copyNote = document.getElementById("copy-note");

const source = await fetch(`/${example.source}`).then((response) => response.text());
document.getElementById("source-code").textContent = source;

stage.append(await renderExample(example));
await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

const issues = auditUI(stage);
const codes = [...new Set(issues.map((issue) => issue.code))].sort();
status.replaceChildren();
if (!example.broken) {
  status.append(
    Badge(
      { tone: issues.length === 0 ? "success" : "danger" },
      issues.length === 0 ? `Passes all ${AUDIT_RULES.length} audit rules` : `${issues.length} audit issues`,
    ),
  );
} else {
  status.append(Badge({ tone: "warning" }, `Broken on purpose: the audit reports ${codes.join(", ") || "nothing"}`));
  const list = document.getElementById("found");
  list.hidden = false;
  for (const issue of issues) {
    const item = document.createElement("li");
    item.textContent = `${issue.code}: ${issue.message}`;
    list.append(item);
  }
}

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(source);
    copyNote.textContent = "Copied to the clipboard.";
  } catch {
    copyNote.textContent = "Could not copy. Select the source below and copy it.";
    document.getElementById("source-details").open = true;
  }
});
document.getElementById("source-link").href = REPO + example.source;
document.documentElement.dataset.galleryReady = "true";
