# `implementation` — reference sections

> Reference sections only, opened by `ss-leader`, `ss-spec-author`, `ss-reviewer` and `ss-backlog`.
> The phase itself is defined by its agents and by `.sisaas/CHECKPOINTS.md`; if this file and
> either of them disagree, they win.

## Step 0 — Tier check (per story)

Before starting the cycle, run `/ss-harness-apply` on the story to classify it into a
rigor tier (0-3):

- **Tier 3** → continue with the full SDD cycle in `ss-leader` — this is the same level of rigor
  `ss-harness-apply` itself defers to.
- **Tier 0-2** → skip the full cycle and apply `ss-harness-apply`'s own scaled
  spec/TDD/gate process instead (a one-line EARS criterion + self-check for Tier 0, up
  to `requirements.md` + `.feature` for Tier 2). This avoids writing a full
  `requirements.md`/`design.md`/`tasks.md` set for a single endpoint or function.

If the story was flagged in `architecture`/`backlog` as an AI/automation harness candidate, run
`/ss-solution-design` first (if not already done) — its output decides which building
blocks the story needs, and `/ss-harness-apply` then decides how rigorously to build
each piece of that plan.

## Eval set — stories marked `ai: true`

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

## Payment story — reference spec

The payment integration story has a fixed structure. When the
backlog includes a payment story, start the spec from this one. It does not replace the spec or its approval.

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
