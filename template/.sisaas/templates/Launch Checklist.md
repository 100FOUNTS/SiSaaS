---
phase: deploy
generated_by: ss-deploy
---

# Launch Checklist

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## 1. Vercel

| Item | Status | Who | When |
|------|--------|-----|------|
| Project connected to GitHub repo | ⬜ | | |
| Production env variables configured | ⬜ | | |
| Custom domain configured | ⬜ | | |
| DNS propagated | ⬜ | | |
| SSL/TLS active | ⬜ | | |

## 2. Supabase Production

| Item | Status | Who | When |
|------|--------|-----|------|
| Production project created (separate from dev) | ⬜ | | |
| Migrations run in production | ⬜ | | |
| RLS verified in production | ⬜ | | |
| Cron jobs configured | ⬜ | | |
| Edge Functions deployed | ⬜ | | |

## 3. Stripe — Live Mode

| Item | Status | Who | When |
|------|--------|-----|------|
| Products and prices created in live mode | ⬜ | | |
| Webhook registered → production endpoint | ⬜ | | |
| STRIPE_WEBHOOK_SECRET from live mode configured | ⬜ | | |
| Customer Portal activated | ⬜ | | |
| Taxes configured | ⬜ | | |

## 4. Auth Providers — Production

| Item | Status | Who | When |
|------|--------|-----|------|
| Google OAuth: production domain in Authorized Origins | ⬜ | | |
| Other providers: Live mode activated | ⬜ | | |

## 5. External Services

| Item | Status | Who | When |
|------|--------|-----|------|
| Sentry: production DSN configured | ⬜ | | |
| PostHog: production project token | ⬜ | | |
| Resend: API key for transactional emails | ⬜ | | |
| AI API: spending cap configured in production | ⬜ | | |

## 6. SEO & Monitoring

| Item | Status | Who | When |
|------|--------|-----|------|
| Google Search Console: property verified | ⬜ | | |
| sitemap.xml submitted | ⬜ | | |
| Sentry alerts configured | ⬜ | | |
| PostHog dashboard configured | ⬜ | | |

## 7. Post-Deploy Smoke Test

```bash
PLAYWRIGHT_BASE_URL=https://[prod-domain] npx playwright test e2e/smoke.spec.ts
```

**Result:** 

| Check | Status |
|-------|--------|
| Playwright smoke test passes in production | ⬜ |
| Auth works in production | ⬜ |
| Main feature loads | ⬜ |
| Stripe Checkout opens | ⬜ |
| Sentry shows zero errors | ⬜ |

## 8. Backup & Recovery

| Item | Status |
|------|--------|
| Supabase Point-in-Time Recovery configured | ⬜ |
| Restore procedure tested (actually executed) | ⬜ |
| SUPABASE_BACKUP_PROD.md generated | ⬜ |

---

## Operational Playbook

### Incident procedure
<!-- Who does what when something breaks in production -->

### Operations runbook
<!-- How to: rotate API keys / deploy hotfixes / rollback -->

### Support procedure
<!-- How to respond to users with problems -->

### Alert thresholds
<!-- What triggers Sentry / PostHog alerts and at what threshold -->
