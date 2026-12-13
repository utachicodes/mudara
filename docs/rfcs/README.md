# RFCs

An RFC (request for comments) is a short design document for a change that is
hard to undo. Writing it first lets people agree on the shape before anyone
spends time on code.

## When you need one

- A breaking change to a public API.
- A change to the audit issue format, or renaming or removing a code in `AUDIT_RULES`.
- A new package, framework adapter, or integration, such as a Vite plugin or an MCP server.
- Anything the maintainer asks for an RFC on.

Bug fixes, docs, tests, and new audit rules that fit the existing format do
not need one. Open an issue instead.

## Process

1. Copy [0000-template.md](0000-template.md) to `docs/rfcs/0000-short-name.md`.
2. Fill it in. Short is fine; unanswered questions belong in the last section.
3. Open a pull request titled `RFC: short name` and link any related issue.
4. Discussion happens on the pull request. Update the document as it changes.
5. The maintainer accepts or declines it. On acceptance, the RFC gets the next
   number, its status changes to Accepted, and the pull request merges.
6. Implementation follows in separate pull requests that link the RFC.

A declined RFC can be merged with status Declined, so the reasoning stays on
record.

## Index

| Number | Title | Status |
| --- | --- | --- |
| 0001 | [Compiler transform for bare local reactivity](0001-compiler-transform.md) | Draft |
