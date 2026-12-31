# `architecture` — reference sections

> Reference sections only, opened by `ss-architecture`. The phase itself is defined by its agent and by
> `.sisaas/CHECKPOINTS.md`; if this file and either of them disagree, they win.

## Payments schema pattern (when MVP includes payments)

```sql
profiles (id, user_id FK, stripe_customer_id, plan, created_at)
products (id, stripe_product_id, name, active)
prices (id, stripe_price_id, product_id FK, currency, unit_amount, interval, active)
subscriptions (id, user_id FK, stripe_subscription_id, price_id FK, status, current_period_end, cancel_at_period_end)
payments (id, user_id FK, stripe_payment_intent_id, amount, currency, status, created_at)
```

All writes from webhooks only — never from client-side code.

## Step 3.5 — MVP stack self-check

Now that the build order exists, go back over every "MVP" column decision of
the stack. For each service/tool in the MVP stack, name the build-order story (or
another MVP backlog story) that requires it. If none does:
- Move it to the Scale column with a note on when it gets added, or
- Add an ADR in `docs/operations/Architecture Decisions.md` explicitly deferring it (with the
  phase/story that will introduce it), or
- Only if truly needed for MVP, add the story that requires it to the build order.

This is the concrete check for the `ss-architecture` anti-pattern "adding a
service to the MVP stack 'for future scale' without an immediate story that
requires it." The stack is chosen before the build order exists, so this
check cannot happen while choosing it: it runs after the build order is written.
