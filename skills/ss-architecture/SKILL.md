---
name: ss-architecture
description: >
  Stack selection and monthly cost estimation for any project. Classifies
  archetype, selects MVP and scale stack from stacks.md, estimates runway impact.
  Trigger: "choose stack", "what tech should I use", "architecture", "estimate cost".
model: sonnet
standalone: true
---

# Skill: SS Architecture

## Trigger conditions

Activate this skill when:
- Choosing a tech stack for any project (SiSaaS or not)
- Estimating monthly infrastructure costs
- Deciding between MVP stack and production scale stack
- Evaluating stack options for a new feature or integration
- Working on SiSaaS `architecture` (Architecture)

**Standalone mode:** Works on any project. No `state.json` required.
Describe the product type and constraints → get a stack recommendation with costs.

## Patterns and rules

### Stack decision framework
- Define TWO stacks: MVP (cheapest to build and run) and Scale (3–5 years)
- MVP stack must be deployable by one developer in one day
- Never add a service to the MVP stack that isn't required by an MVP backlog story —
  the self-check procedure (run AFTER the build order exists, not while picking the
  stack) lives in `.sisaas/process/phases/phase-04-architecture.md` Step 3.5
- Default stack: `.sisaas/process/stack-default.md` owns it (self-hosted cascade, managed
  and VPS-anchored tables) — do not restate it here; open stacks.md only when deviating

### Cost estimation
- Calculate monthly cost at: 0 users (dev), 100 users (soft launch), 1,000 users (growth)
- Must be concrete numbers — not "approximately" or "depends"
- Flag if cost exceeds 20% of monthly runway at 100 users
- Supabase free tier: 500MB DB, 1GB storage, 50MB edge functions — sufficient for MVP
- Vercel free tier: 100GB bandwidth — sufficient for MVP

### AGENTS.md and init.sh
The spec for both (the 100-line cap, required contents, exit codes, idempotency) lives in
`.sisaas/process/phases/phase-04-architecture.md` — one authoritative copy; do not restate it here.

### Security by design
- RLS on every Supabase table that contains user data — no exceptions
- Environment variables: never commit secrets, always use `.env.local`
- Auth: use Supabase Auth, never roll your own
- API keys: spending caps on all AI APIs from day one

## Cost estimation template

### Monthly cost template
```
| Service | Free tier | MVP (0 users) | 100 users | 1000 users |
|---------|-----------|---------------|-----------|------------|
| Vercel  | ✅        | $0            | $0        | $20/mo     |
| Supabase| ✅        | $0            | $0        | $25/mo     |
| Stripe  | —         | $0            | 2.9%+30¢  | 2.9%+30¢  |
| Sentry  | ✅        | $0            | $0        | $26/mo     |
| Total   |           | $0            | ~$0       | ~$71/mo    |
```

## Anti-patterns

- ❌ Adding a service to the MVP stack "for future scale" without an immediate story that requires it
- ❌ AGENTS.md longer than 100 lines — everything beyond 100 lines gets ignored
- ❌ No cost estimate — every stack decision must have a monthly cost attached
- ❌ Tables without RLS — security must be in the schema, not just the application layer
- ❌ Rolling your own auth — use Supabase Auth
- ❌ Hardcoding any API key or secret in the codebase
