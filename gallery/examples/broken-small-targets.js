// Broken on purpose. The row actions are 24px tall, below the 40px minimum a finger
// can hit reliably. The audit flags them as touch-target-size. Mudara's Button keeps
// 44px (40px for size "sm"), which is why the Orders table example passes.
import { h } from "/dist/index.js";

const tiny = { height: "24px", padding: "0 8px", font: "inherit", cursor: "pointer" };

export function render() {
  return h(
    "main",
    { class: "md-screen" },
    h("h1", { class: "md-heading md-text--xl" }, "Recent orders"),
    h("div", { class: "md-table-wrap" },
      h("table", { class: "md-table" },
        h("thead", null, h("tr", null,
          h("th", { scope: "col" }, "Order"),
          h("th", { scope: "col" }, "Customer"),
          h("th", { scope: "col" }, "Actions"),
        )),
        h("tbody", null,
          ...[["#1042", "Amina Diallo"], ["#1041", "Jonas Weber"], ["#1040", "Priya Nair"]].map(([order, customer]) =>
            h("tr", null,
              h("td", null, order),
              h("td", null, customer),
              h("td", null,
                h("button", { type: "button", style: tiny, "aria-label": `View ${order}` }, "View"),
                " ",
                h("button", { type: "button", style: tiny, "aria-label": `Refund ${order}` }, "Refund"),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
