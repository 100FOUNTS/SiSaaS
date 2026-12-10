---
name: ss-security
description: >
  Security headers, RLS audit, auth guards, webhook verification on any live
  codebase. Validates HTTPS, CSP, route protection, Supabase RLS, API key caps.
  Trigger: "security audit", "check security", "security phase", "pre-launch check".
model: sonnet
standalone: true
---

# Skill: SS Security

> Split from `ss-security-seo` on 2026-08-23 — the agents (`ss-security` /
> `ss-seo`) were separated long before the skill was, and the two halves load
> together for no reason: the `security` phase never needs schema markup, the
> SEO pass inside `marketing` never needs RLS policies.

## Trigger conditions

Activate this skill when:
- Auditing security on any project (SiSaaS or not)
- Setting up security headers for a Next.js app
- Configuring RLS policies in Supabase
- Shipping a feature that touches public routes or user data
- Working on the SiSaaS `security` phase's audit

**Standalone mode:** Works on any project. No `state.json` required.
Point at an existing codebase → get a security checklist with findings.

## Patterns and rules

### Security headers — all required
Configure in `next.config.js` or middleware:
- `X-Frame-Options: DENY` — prevents clickjacking
- `X-Content-Type-Options: nosniff` — prevents MIME sniffing
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
- `Content-Security-Policy` — must be present and specific (not `unsafe-inline` for scripts)
- `Permissions-Policy` — disable unused browser features

### Route protection
- Private routes must return 307 or 403 without auth — never 200
- Middleware must check session on every protected route
- Never rely on client-side auth checks alone

### Supabase RLS
- Every table with user data must have RLS enabled
- Default policy: deny all, then add explicit allows
- Test RLS with a user token that should be denied before considering it done

### Webhook verification
- Stripe: always verify `stripe-signature` header with `whsec_` secret
- Never process a webhook without verifying the signature
- Supabase Edge Functions: validate JWT before processing

### API keys
- All AI API keys (OpenAI, Gemini) must have spending caps configured
- Never expose server-only keys to the client bundle
- Grep for key patterns in `public/` and client entry points before shipping

## Code examples

### Security headers in next.config.js
```js
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains; preload' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
]

module.exports = {
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaders }]
  },
}
```

### RLS policy pattern (Supabase)
```sql
-- Enable RLS
ALTER TABLE items ENABLE ROW LEVEL SECURITY;

-- Users can only read their own items
CREATE POLICY "users_read_own" ON items
  FOR SELECT USING (auth.uid() = user_id);

-- Users can only insert their own items
CREATE POLICY "users_insert_own" ON items
  FOR INSERT WITH CHECK (auth.uid() = user_id);
```

### Stripe webhook verification
```ts
import Stripe from 'stripe'
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)

export async function POST(req: Request) {
  const body = await req.text()
  const sig = req.headers.get('stripe-signature')!
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch {
    return new Response('Webhook signature verification failed', { status: 400 })
  }
  // process event...
}
```

## Anti-patterns

- ❌ CSP with `unsafe-inline` for scripts — defeats the purpose
- ❌ RLS enabled but no policies defined — blocks everything including legitimate access
- ❌ Webhook processing without signature verification
- ❌ Spending caps not set on AI APIs — runaway costs in production
