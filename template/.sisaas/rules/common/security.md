# Security Rules — SiSaaS

> Always-follow security guidelines for SiSaaS projects.
> Applies to all phases but is enforced most strictly in `implementation` (implementation) and `security` (security audit).
> Source: adapted from ECC rules/common/security.md + SiSaaS-specific additions.

---

## Mandatory checks before every commit

- No hardcoded secrets (API keys, passwords, tokens, JWTs)
- All user inputs validated and sanitized at the boundary
- SQL injection prevented via parameterized queries (Supabase client only — no raw SQL in app code)
- XSS prevented — never render unsanitized HTML
- CSRF protection active on all state-changing endpoints
- Authentication verified on every protected route
- Rate limiting on all public API endpoints
- Error messages generic to the user, detailed only in server logs

---

## Secret management

- NEVER hardcode secrets in source code — not even in comments
- ALWAYS use environment variables or a secret manager
- Validate that required env vars exist at startup — fail fast if missing
- API keys must have spending caps configured in the provider dashboard
- `.env*` files are in `.gitignore` — verify before every push
- If a secret is exposed: rotate immediately, audit git history, notify affected services

---

## Supabase-specific (SiSaaS default database)

- RLS enabled on every table that contains user data — no exceptions
- RLS policies use `auth.uid()` — never trust client-supplied user IDs
- Service role key used only in server-side code, never in client bundles
- Migrations are immutable once applied — never edit a committed migration
- Use generated TypeScript types (`createClient<Database>`) — no untyped queries

---

## Stripe-specific (when payments are in scope)

- Webhook signature verified with `stripe.webhooks.constructEvent` before processing
- Never fulfill orders based on client-side payment status — always verify server-side
- Stripe secret key never exposed to the client bundle
- Idempotency keys used for all charge operations

---

## Security incident response

When a vulnerability is found during `security` or any phase:

1. Stop current work immediately
2. Document the finding in `Security Audit.md` with severity (Critical / High / Medium / Low)
3. For Critical/High: fix before proceeding — do not defer
4. Rotate any exposed credentials
5. Audit the codebase for similar patterns
6. Re-run `security` checks after the fix

---

## `security` checklist reference

These items map directly to CHECKPOINTS.md `security` gate:

| Check | Tool |
|---|---|
| Security headers (CSP, HSTS, X-Frame-Options) | Lighthouse / curl |
| Private routes block without auth (307 or 403) | Playwright smoke test |
| RLS active on all user-data tables | Supabase dashboard |
| No secret in client-side bundle | grep + bundle analysis |
| API keys with spending caps | Provider dashboard |
| No `console.log` with sensitive data in production | grep |
| Dependencies without known CVEs | `npm audit` |
