# mudara — agent rules (workspace stub, 2026-12-13)

Guardrails for AI-generated UI. Canonical agent guidance ships in this repo:
`agents/AGENTS.snippet.md`, `agents/skills/mudara/SKILL.md`, `docs/agents.md`
— read those first; this file only points.

## Verify
- `npm run build && npm run typecheck && npm test`
- Browser suite (CI): `MUDARA_REQUIRE_BENCH=1 npm run test:browser`

## Rules
- Branch + PR. "Fix the UI, never the audit." Dry-run `fix` before `--write`.
- RFC required for new public APIs/breaking changes (`docs/rfcs/`).
- UI/copy (CONTRIBUTING): design tokens, visible labels, ≥40px targets
  (44px primitives), visible focus, no skipped headings, no em dashes.
  Commit prefixes `feat:/fix:/docs:/test:/chore:`.
