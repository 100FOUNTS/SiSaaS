# `implementation` — Implementation (SDD)

## Purpose

Implement each MVP story using Spec-Driven Development. The code harness enters operation. No story begins implementation without an approved spec.

## Session inputs
`docs/operations/Architecture.md` · `docs/operations/backlog.md` · `AGENTS.md` · `docs/operations/Environment Setup.md` · `docs/operations/playbook.md`

## Prerequisite — Skills, MCPs and environment validation

Before the first commit, verify in this order:

**1. Skills — Set B (Development)**
Check that all Set B skills are available. Reference: `.sisaas/process/tooling-by-phase.md`.

**2. MCPs — Tier 2 (project-specific)**
Add the MCPs required for this project's stack. Reference: `.sisaas/process/tooling-by-phase.md`.
Minimum: Context7 · Supabase (if in stack) · Playwright · Stripe (if payments in stack)

**3. Environment Setup**
Validate `docs/operations/Environment Setup.md` development section: ALL items must be ✅. Any ❌ blocks implementation.

## Step 0 — Tier check (per story)

Before starting the cycle, run `/ss-harness-apply` on the story to classify it into a
rigor tier (0-3):

- **Tier 3** → continue with the full SDD cycle below — this is the same level of rigor
  `ss-harness-apply` itself defers to.
- **Tier 0-2** → skip the full cycle and apply `ss-harness-apply`'s own scaled
  spec/TDD/gate process instead (a one-line EARS criterion + self-check for Tier 0, up
  to `requirements.md` + `.feature` for Tier 2). This avoids writing a full
  `requirements.md`/`design.md`/`tasks.md` set for a single endpoint or function.

If the story was flagged in `architecture`/`backlog` as an AI/automation harness candidate, run
`/ss-solution-design` first (if not already done) — its output decides which building
blocks the story needs, and `/ss-harness-apply` then decides how rigorously to build
each piece of that plan.

## The SDD cycle (per story, Tier 3)

```
EXPLORE → PROPOSE → SPEC → [human gate] → IMPLEMENT → VERIFY → DONE
```

### EXPLORE (Haiku — cheap)
- Read the codebase files relevant to this story
- Map: what changes, what must NOT change
- Follow existing patterns — never invent new ones
- Output: exploration summary in `.sisaas/progress/current.md`

### PROPOSE (Haiku — cheap)
- High-level technical approach before going deep
- Present to human — **PAUSE for feedback**
- Redirect here costs minutes; redirect after implementation costs hours

### SPEC (Opus — critical)
Generate 4 files in `specs/[story-id]/` — 5 when the story is `ai: true`:

**`requirements.md`** — EARS notation
```
R1. When [trigger], the system must [behavior]
R2. If [precondition], when [trigger], the system must [response]
R3. The system must [invariant]
```
Each requirement maps 1:1 to a test assertion.

**`design.md`** — scope boundary
- Files to CREATE
- Files to MODIFY (and what changes)
- Files that MUST NOT be modified
- `## Harness scope` — the per-block `ss-solution-design` decision (`ai: true` only)

**`tasks.md`** — atomic steps (alternating test → implement → verify)

**`[story-id].feature`** — Gherkin scenarios, one per EARS requirement minimum

**`evals.jsonl`** — *only when `specs/feature_list.json` marks the story `ai: true`*

10–20 cases with `{id, req, input, expect, why}`. Gherkin asserts deterministic
outcomes and mutation testing verifies that tests catch bugs in *code* — neither
verifies that a prompt returns correct output. That is what the eval set is for.
Must include adversarial cases (injection, out-of-scope, empty, wrong language):
a set of happy paths only always scores 100% and proves nothing. `testing` gates
against it — non-`judge` ≥ 90%, `judge` ≥ 80%, adversarial 100%, across 3 runs.

For `ai: true` stories, invoke `ss-solution-design` **before** writing the eval set —
it is mandatory here, not optional. Blocks 5 (success criteria), 7 (reviewer /
LLM-as-judge) and 8 (observability + cost) set how strict the set needs to be.

Update story status to `spec_ready`. **PAUSE — zero code until human approves every
spec file.**

### IMPLEMENT (Sonnet)
After human approval. Receives ONLY `tasks.md` + `design.md`.
- Test in RED first → implement → test in GREEN
- Show actual test output — never declare "done" with text alone
- If a story cannot be implemented as designed → STOP, escalate to human

### VERIFY (Sonnet — CLEAN SESSION)
Independent reviewer in a separate agent invocation:
- Reads `requirements.md`, `design.md`, `architecture.md`, `conventions.md`, `docs/operations/playbook.md`
- Reviews the committed range `base_sha..head` (`sisaas story start` records `base_sha`);
  `sisaas review assess` on that range sets the depth, and evidence from the diff can only
  raise what the story's `risk` predicted
- Runs the candidate's tests independently — never trusts implementer's output; a failure
  blocks the story only if it is not red at the base too
- Checks: requirement traceability, scope compliance, conventions — and writes a findings ledger
- PASS (receipt sealed `approved`) → update story to `done`, archive it (`specs/[story-id]/`
  stays as the living spec), update `history.md`
- FAIL → ONE correction of the blocking findings (the implementer, or the leader when small),
  re-checked by the reviewer; a second FAIL goes to the founder as `sisaas ask add --closable-by founder` questions,
  never a second round. The reviewer never fixes

## Change size rule
If a story generates > 1000 lines of changes: STOP, propose splitting strategy to human.

## Payment story — reference spec

The payment integration story has a fixed structure. When the backlog includes a payment story, use this pre-built spec as the starting point — skip the SPEC phase only if the founder explicitly confirms the spec matches their requirements.

### Standard payment story scope
- Stripe Checkout (hosted page) → success/cancel redirect
- Webhook handler: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`
- Customer Portal (self-serve plan management and cancellation)
- Refund flow (admin-only, via Stripe Dashboard — not in app UI for MVP)

### Idempotency — mandatory pattern for all payment routes
Every payment route and webhook handler must implement idempotency keys:

```typescript
// Stripe API calls: pass idempotencyKey
await stripe.subscriptions.create(params, {
  idempotencyKey: `sub_create_${userId}_${priceId}`,
});

// Webhook handler: the DATABASE is the guarantee, never a prior read.
// A unique constraint on the id, and an insert that treats a duplicate as success:
//   ALTER TABLE payments ADD CONSTRAINT payments_pi_unique UNIQUE (stripe_payment_intent_id);
const { data } = await db.from('payments')
  .upsert(row, { onConflict: 'stripe_payment_intent_id', ignoreDuplicates: true })
  .select('id');
// data === [] means a replay: already recorded. Return 200 either way.
```

**Do not check-then-act.** `select(...)` followed by `insert(...)` is a race, and Stripe's own
retry behaviour is what loses it: a slow first delivery is retried *while it is still running*,
so both attempts read "absent" and both insert. The window is small and the failure is a double
charge — the one bug this section exists to prevent. Only a unique constraint closes it, because
only the database can decide two concurrent writers.

The same reasoning bans a `status: 'failed'` row keyed by the same id. A failed PaymentIntent
keeps its id when the buyer retries, so a failure row occupies the unique key and the later
success is silently swallowed as a duplicate: the buyer is charged and never gets the product.
Record failures somewhere that is not the success table's unique key.

Without idempotency keys, a Stripe webhook retry creates duplicate subscriptions or double
charges. This is not optional.

### Payment story security checklist (Reviewer must verify all 12)

1. Webhook signature verified with `stripe.webhooks.constructEvent` before any processing
2. Idempotency key present on every Stripe API write call
3. Webhook handler returns 200 immediately after signature check — heavy processing in background
4. No price or amount calculated client-side — always fetched from Stripe or DB
5. `stripe_customer_id` stored in `profiles` table, never exposed in client responses
6. Subscription status enforced server-side — never trust client claims of plan level
7. `cancel_at_period_end` handled correctly — user retains access until `current_period_end`
8. `invoice.payment_failed` triggers email notification (not silent failure)
9. Customer Portal URL generated server-side with `stripe.billingPortal.sessions.create` — never hardcoded
10. Refund endpoint is admin-only — protected by role check, not just auth
11. No Stripe secret key in client bundle — verify with `grep -r "sk_live" .next/`
12. Stripe spending cap configured in Stripe Dashboard before going live

## UAT
After all MVP stories are done: a real user (not the founder) validates the product solves the original problem from `intake`.

## Output
Code · `docs/history.md` updated · `specs/state.json` updated

## Gate
All MVP stories at `done` status ✅ · All tests pass ✅ · Independent reviewer approved each story ✅ · UAT with real user completed ✅ · Rollback plan documented in `docs/operations/Architecture.md` ✅

## Skills to activate
Primary: `ss-sdd`, `ss-harness-apply`, `ss-clean-arch`, `test-driven-development`, `verification-before-completion`, `requesting-code-review`
Conditional: `writing-plans`, `systematic-debugging`, `simplify`, `using-git-worktrees`, `supabase-postgres-best-practices`, `vercel-react-best-practices`
