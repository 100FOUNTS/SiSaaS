# `testing` — Testing Suite

## Purpose

Generate and execute the complete project testing plan. Every acceptance criterion from `backlog` becomes a test.

## Session inputs
`docs/operations/backlog.md` · `docs/operations/Testing Plan.md` (template)

## Automated tests

### Vitest (unit/integration) — `src/__tests__/`
Cover: core business logic, billing/tier permissions, data validations.
Command: `npx vitest run`

### Playwright (E2E) — `e2e/`
Required files:
- `smoke.spec.ts` — public routes load, private routes block, login works
- `auth.spec.ts` — login, signup, signout, session persistence
- `happy-path.spec.ts` — main product flow end to end
- `tier-gating.spec.ts` — features blocked/unblocked by plan
- `mobile.spec.ts` — 390px viewport, no horizontal scroll, bottom nav functional

Commands: `npx playwright test e2e/smoke.spec.ts` then `npx playwright test`

### Lighthouse
Command: `npx lhci autorun`
Minimums: Performance ≥80 · SEO ≥95 · Accessibility ≥90

## Evidence rule
Show actual command output for every test run — never summarize results.

## Manual UAT
- User A (max plan + admin): full product flow
- User B (free plan): upgrade gates visible, limits applied
- No session: public routes load, private routes block

## Output
`docs/operations/Testing Plan.md` — complete plan with documented results (actual output, not summaries)

## Gate
`vitest run` passes ✅ · `playwright test` passes ✅ · Lighthouse ≥80/95/90 ✅ · Manual UAT with real users ✅

## Skills to activate
Primary: `systematic-debugging`, `verification-before-completion`
Conditional: `agent-browser`, `obsidian-markdown`
