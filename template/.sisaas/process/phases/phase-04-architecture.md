# `architecture` — Architecture

## Purpose

Define the complete technical stack and generate the base infrastructure files for the code harness. No code is written yet — only the infrastructure that will constrain the agent during `implementation`.

## Session inputs
`docs/strategy/Project Definition.md`

## Step 0 — Self-hosted cascade (before any stack decision)

Read `.sisaas/process/stack-default.md` and answer the cascade question first:

> **Do you need self-hosted infrastructure?**
> (cost control at scale · data sovereignty · ERP/heavy automation · container workloads · compliance)

- **NO** → Use managed stack from `.sisaas/process/stack-default.md`
- **YES** → Use VPS-anchored stack from `.sisaas/process/stack-default.md`

Document in `docs/operations/Architecture.md`: `Infrastructure: Managed | VPS-anchored — Reason: [why]`

## Step 1 — Archetype classification

Classify the product into exactly one archetype before picking any specific tool.

| Archetype | Characteristics |
|-----------|-----------------|
| **SaaS / Web App** | Multi-tenant, subscriptions, user accounts |
| **Marketing Site** | Static content, no auth, lead capture |
| **Mobile App** | Native UX required, offline-first, device APIs |
| **Web + Mobile** | Both web and native app from day one |
| **API / Backend** | Headless service, consumed by other systems |
| **Internal Tool** | Single-tenant, internal users, admin-heavy |
| **Content Platform** | Publishing, SEO-first, high read volume |

Document in `docs/operations/Architecture.md`: `Archetype: [name] — Reason: [why]`

## Step 2 — Stack decisions

For each category below, consult `.sisaas/process/stack-default.md` for the default, then `.sisaas/process/stacks.md` if the default doesn't fit. Document every choice with the reason.

**Required decisions:**
- Frontend framework + design system
- BaaS or pure backend approach
- Database + ORM (if not using Supabase)
- Auth provider
- Payments (if MVP includes payments)
- Email (transactional + lifecycle)
- AI models + frameworks (if AI is in product)
- Background jobs approach
- Monitoring + analytics
- Storage
- Deploy platform
- Secret management
- Monorepo or single app

**Additional decisions:**
- Mobile: web-only MVP or native app? If native → document in `Mobile Strategy.md`
- Multi-SaaS: shared infrastructure with other products?
- Design system: treat as architecture constraint — changing mid-build is expensive
- Data schema: main entities and relationships (draft)
- API design: REST vs collocated (Next.js/TanStack) vs pure backend
- Monthly cost estimate at: 0 / 100 / 1,000 users — must be ≤ 20% of runway
- Environment variables: initial list
- Branching strategy: trunk-based or git flow
- Rollback plan for `implementation` (must be documented before first commit)

## Payments schema pattern (when MVP includes payments)

```sql
profiles (id, user_id FK, stripe_customer_id, plan, created_at)
products (id, stripe_product_id, name, active)
prices (id, stripe_price_id, product_id FK, currency, unit_amount, interval, active)
subscriptions (id, user_id FK, stripe_subscription_id, price_id FK, status, current_period_end, cancel_at_period_end)
payments (id, user_id FK, stripe_payment_intent_id, amount, currency, status, created_at)
```

All writes from webhooks only — never from client-side code.

## Step 3 — Build order

Identify the 3–5 stories that unblock all others. These become mandatory first stories in `implementation`.

Typical order for SaaS:
1. Auth + user creation
2. Database schema + RLS
3. Billing + subscription status (if payments in MVP)
4. Core data model CRUD
5. Core feature MVP

Document in `docs/operations/Architecture.md` as `Build Order: [story IDs]`.

## Step 3.5 — MVP stack self-check

Now that the build order exists, go back over every "MVP" column decision from
Step 2. For each service/tool in the MVP stack, name the build-order story (or
another MVP backlog story) that requires it. If none does:
- Move it to the Scale column with a note on when it gets added, or
- Add an ADR in `docs/operations/Architecture Decisions.md` explicitly deferring it (with the
  phase/story that will introduce it), or
- Only if truly needed for MVP, add the story that requires it to the build order.

This is the concrete check for the `ss-architecture` anti-pattern "adding a
service to the MVP stack 'for future scale' without an immediate story that
requires it." Step 2 happens before the build order exists, so this check
cannot happen during Step 2 — it must happen here, after Step 3.

## Step 4 — AI/automation harness flags

If `docs/strategy/Project Definition.md` describes any feature that calls an LLM or automates a
multi-step process (summaries, classifiers, agents, n8n flows, etc.), list those
stories here as `AI/Automation harness candidates: [story IDs]`. Each one needs
`/ss-solution-design` run during `implementation` (or `refinement` if discovered later) to decide
which of the 14 building blocks it needs — Full/Lite/skip — before implementation
starts.

## Files generated IN THE PROJECT REPO

### `AGENTS.md` — max 100 lines
Stack summary, test command, references to docs/. Never duplicates content.

### `init.sh`
Validates environment before each session: runtime versions, dependencies, tests passing, .env present.

### `docs/operations/conventions.md` — min 10 conventions
File naming, component structure, state management, error handling, test location, import order, TypeScript settings, database patterns, API response format, git commit format.

### `docs/operations/Environment Setup.md` — development section
Stack-specific checklist: CLI tools, accounts, API keys, domain, env vars. Reference `.sisaas/process/tooling-by-phase.md` for what to install before `implementation`.

## Output
`docs/operations/Architecture.md` · `AGENTS.md` · `init.sh` · `docs/operations/conventions.md` · `docs/operations/Environment Setup.md` (dev section)

## Gate
Self-hosted cascade answered ✅ · Archetype classified ✅ · All stack decisions documented with reasons ✅ · Data schema drafted ✅ · Monthly cost ≤20% runway ✅ · Build order defined ✅ · MVP stack cross-checked against build order (Step 3.5 — every MVP service cited by a story or deferred via ADR) ✅ · `AGENTS.md` ≤100 lines ✅ · `init.sh` runs without errors ✅ · `conventions.md` ≥10 conventions ✅ · `docs/operations/Environment Setup.md` dev section complete ✅

## Skills to activate
Primary: `ss-architecture`, `ss-clean-arch`, `writing-plans`, `obsidian-markdown`
Conditional: `supabase-postgres-best-practices`*, `vercel-react-best-practices`*, `claude-api`*, `using-git-worktrees`*, `ss-solution-design`*
MCPs: Context7, Sequential Thinking — see `.sisaas/process/tooling-by-phase.md`
