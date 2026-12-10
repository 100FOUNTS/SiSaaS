# `deploy` — Production Deploy

## Purpose

Orchestrate the complete production deploy. Generate the project-specific Launch Checklist and execute it step by step.

## Session inputs
`docs/operations/Launch Checklist.md` (template) · `docs/operations/Environment Setup.md` · `docs/operations/Architecture.md`

## Step 0 — Deploy platform selection

Confirm the deploy platform from `.sisaas/process/stack-default.md` or `.sisaas/process/stacks.md → section 21 (Deploy)`.

```
Uses PPR / cacheComponents / advanced Edge Functions? → Vercel Pro
No advanced features + commercial? → Cloudflare Pages (default)
VPS exists? → Coolify ($0 marginal)
```

Adjust the deploy sequence below based on the selected platform.

## Non-negotiable rules

1. Never deploy directly to production — a verified preview deploy must come first.
2. Never log secrets, tokens, or PII — not in monitoring tools, not in application logs.
3. Never deploy with a failing smoke test — fix the failure or roll back.
4. Never skip the backup verification — it must be actually executed, not assumed.
5. Never deploy with unresolved Critical security findings from `security`.
6. Never enable a payment feature in live mode without a verified webhook signature check.
7. If any step produces unexpected output or hesitation — STOP and escalate to the founder. Do not improvise.
8. Rollback plan must be documented and tested before the first production deploy.

## Preview → Production flow

1. Push branch to GitHub → deploy platform auto-creates a preview URL
2. Run smoke test against the preview URL using the E2E testing tool from `docs/operations/Architecture.md`
3. Manual spot-check: auth flow · main feature · payments (test mode)
4. All checks green → promote to production
5. Run smoke test again against the production URL
6. Only after production smoke test passes: mark deploy complete

Never skip the preview step even for hotfixes.

## Deploy sequence (execute in order)

1. **Deploy platform** — project connected to GitHub, production env vars configured, custom domain + DNS, SSL active
2. **Database (production)** — separate project from dev (mandatory), migrations run, RLS verified, scheduled jobs
3. **Payments (live mode)** — products/prices in live mode, webhook → production endpoint, webhook secret, Customer Portal, taxes
4. **Auth providers** — OAuth production domains configured (⚠️ Apple takes 1–3 days — start early)
5. **External services** — monitoring prod token, analytics prod token, email API key, AI APIs with spending caps
6. **SEO & Monitoring** — Search Console property + sitemap submitted, monitoring alerts configured

## Post-deploy smoke test

Use the E2E testing framework defined in `docs/operations/Architecture.md`. Run against production URL.
Manual verification: auth works · main feature loads · payments open · monitoring shows zero errors.

## Operational Playbook (generate before go-live)

Document in `docs/operations/playbook.md`:

### Incident response
- Who does what when something breaks (roles + contacts)
- Escalation path: engineer → founder → users

### NDB runbook (Australia — mandatory)
- Notifiable Data Breach: notify OAIC within 72 hours of discovering a breach
- Template: who to notify, what information to include, how to assess risk

### Operations runbook
- Rotate API keys: step-by-step for each provider
- Deploy hotfix: process without skipping preview
- Rollback: exact commands to revert to previous version

### Support procedure
- How to respond to users with problems
- SLA: response time targets per severity

### Alert thresholds
- Error rate spike → page on-call
- Conversion drop → notify founder
- Spending cap approaching → notify founder

## Backup & Recovery

- Database Point-in-Time Recovery configured (if applicable)
- Restore procedure tested (actually executed — not assumed)
- `SUPABASE_BACKUP_PROD.md` (or equivalent) generated with exact recovery steps

## Output
`docs/operations/Launch Checklist.md` · `docs/operations/playbook.md`

## Gate
Smoke test passes in production ✅ · Monitoring shows zero errors ✅ · Main business flow works end to end ✅ · Backup procedure tested ✅ · `docs/operations/playbook.md` generated ✅

## Skills to activate
Primary: `verification-before-completion`, `obsidian-markdown`, `init`
Conditional: `agent-browser`*, `run`*
MCPs: Vercel*, GitHub — see `.sisaas/process/tooling-by-phase.md`
