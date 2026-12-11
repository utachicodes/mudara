// An internal tool: a support queue with search, a status filter, a table and a
// details panel. Written with Mudara's reactive state and guarded primitives.
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Heading,
  Select,
  Stack,
  Text,
  TextInput,
  each,
  h,
  state,
  when,
} from "/dist/index.js";

const STATUSES = [
  { value: "all", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "pending", label: "Pending" },
  { value: "resolved", label: "Resolved" },
];

const TONES = { open: "neutral", pending: "warning", resolved: "success" };

export function render() {
  const ui = state({
    query: "",
    status: "all",
    selected: null,
    tickets: [
      { id: "T-1042", subject: "Cannot reset password", customer: "Amina Diallo", status: "open", note: "Reset email never arrives. Checked spam." },
      { id: "T-1041", subject: "Invoice shows the wrong tax rate", customer: "Jonas Weber", status: "pending", note: "Waiting for the customer to confirm the billing country." },
      { id: "T-1040", subject: "Export times out on large projects", customer: "Priya Nair", status: "open", note: "Fails after 30 seconds on projects over 10,000 rows." },
      { id: "T-1039", subject: "Add a teammate to the workspace", customer: "Luis Ortega", status: "resolved", note: "Invite sent and accepted." },
      { id: "T-1038", subject: "Dark mode charts are hard to read", customer: "Mei Tanaka", status: "pending", note: "Screenshot requested." },
    ],
  });

  const visible = () =>
    ui.tickets.filter(
      (ticket) =>
        (ui.status === "all" || ticket.status === ui.status) &&
        `${ticket.id} ${ticket.subject} ${ticket.customer}`.toLowerCase().includes(ui.query.trim().toLowerCase()),
    );
  const current = () => ui.tickets.find((ticket) => ticket.id === ui.selected);

  return h(
    "main",
    { class: "md-screen" },
    Stack({ gap: "5" }, [
      Stack({ gap: "2" }, [
        Heading({ level: 1 }, "Support queue"),
        Text({ muted: true }, "Search the queue, filter by status and open a ticket to act on it."),
      ]),
      h(
        "div",
        { class: "md-grid" },
        Field(
          { label: "Search", htmlFor: "queue-search" },
          TextInput({
            id: "queue-search",
            type: "search",
            value: () => ui.query,
            placeholder: "Ticket, subject or customer",
            onInput: (event) => {
              ui.query = event.target.value;
            },
          }),
        ),
        Field(
          { label: "Status", htmlFor: "queue-status" },
          Select({
            id: "queue-status",
            options: STATUSES,
            value: () => ui.status,
            onChange: (event) => {
              ui.status = event.target.value;
            },
          }),
        ),
      ),
      Text({ muted: true, size: "sm" }, () => `${visible().length} of ${ui.tickets.length} tickets`),
      when(
        () => visible().length > 0,
        () =>
          h(
            "div",
            { class: "md-table-wrap", role: "region", "aria-label": "Tickets", tabindex: "0" },
            h(
              "table",
              { class: "md-table" },
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  h("th", { scope: "col" }, "Ticket"),
                  h("th", { scope: "col" }, "Subject"),
                  h("th", { scope: "col" }, "Customer"),
                  h("th", { scope: "col" }, "Status"),
                  h("th", { scope: "col" }, "Actions"),
                ),
              ),
              h(
                "tbody",
                null,
                each(
                  visible,
                  (ticket) =>
                    h(
                      "tr",
                      null,
                      h("td", null, ticket.id),
                      h("td", null, ticket.subject),
                      h("td", null, ticket.customer),
                      h("td", null, Badge({ tone: TONES[ticket.status] }, () => ticket.status)),
                      h(
                        "td",
                        null,
                        Button(
                          {
                            size: "sm",
                            variant: "secondary",
                            "aria-label": `Open ${ticket.id}`,
                            onClick: () => {
                              ui.selected = ticket.id;
                            },
                          },
                          "Open",
                        ),
                      ),
                    ),
                  (ticket) => ticket.id,
                ),
              ),
            ),
          ),
        () => EmptyState({ title: "No tickets match", description: "Clear the search or pick another status." }),
      ),
      when(current, () =>
        Card({}, [
          Stack({ gap: "3" }, [
            Heading({ level: 2 }, () => `Ticket ${current()?.id ?? ""}`),
            Text({}, () => current()?.subject ?? ""),
            Text({ muted: true, size: "sm" }, () => current()?.note ?? ""),
            h("div", { class: "md-actions" }, [
              Button(
                {
                  disabled: () => current()?.status === "resolved",
                  onClick: () => {
                    const ticket = current();
                    if (ticket) ticket.status = "resolved";
                  },
                },
                "Mark resolved",
              ),
              Button(
                {
                  variant: "ghost",
                  onClick: () => {
                    ui.selected = null;
                  },
                },
                "Close details",
              ),
            ]),
          ]),
        ]),
      ),
    ]),
  );
}
