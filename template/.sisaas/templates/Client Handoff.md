# Client Handoff — [Project Name]

> Generated at `deploy` completion.
> This document gives everyone — founders, team members, future developers,
> or clients — everything they need to operate the product independently.

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

---

## 1. Product overview

**What it does:** [One paragraph, no technical jargon]

**Primary users:** [Who uses it and for what]

**Live URL:** [production URL]

**Status:** In production as of [date]

---

## 2. Accesses and credentials

> All credentials should be in a password manager (1Password, Bitwarden).
> Never store plain passwords in this document — store references.

| Service | URL | Account / Login | Where to find credentials |
|---------|-----|-----------------|--------------------------|
| Vercel | vercel.com | [email] | [password manager entry] |
| Supabase | supabase.com | [email] | [password manager entry] |
| GitHub | github.com | [org/repo] | [password manager entry] |
| Stripe | dashboard.stripe.com | [email] | [password manager entry] |
| Sentry | sentry.io | [email] | [password manager entry] |
| Domain registrar | [registrar] | [email] | [password manager entry] |
| [Other services] | | | |

---

## 3. Architecture in plain language

**Where the product lives:**
- Frontend: Vercel — deploys automatically when `main` branch is updated on GitHub
- Database: Supabase — [project name], region [region]
- Payments: Stripe — [account name]

**How the main flow works:**
[3–5 sentences describing the core user journey at a high level. No code, no tech jargon.]

**What depends on what:**
- If Vercel goes down → the website is unreachable but data is safe
- If Supabase goes down → the website loads but users can't log in or access data
- If Stripe goes down → users can't pay but existing subscribers still have access

For full technical detail: see `docs/process/architecture.md`

---

## 4. Runbook — common operations

### Deploy a change
```bash
git push origin main
# Vercel auto-deploys. Watch: vercel.com → project → Deployments
# Smoke test passes automatically. Check Sentry for errors after deploy.
```

### Roll back to previous version
```
1. Vercel dashboard → project → Deployments
2. Find the last working deploy
3. Click "Promote to Production"
4. Done — takes ~30 seconds
```

### Restart if something is broken
```
1. Vercel serverless → no restart needed, stateless
2. Supabase Edge Functions → Supabase dashboard → Functions → Redeploy
3. If DB is unresponsive → Supabase dashboard → Settings → Restart
```

### Rotate an API key
```
1. Revoke old key in the provider's dashboard
2. Generate new key
3. Update in Vercel → Settings → Environment Variables
4. Trigger a new deploy (push an empty commit or click "Redeploy")
5. Update the password manager entry
6. Verify the feature that uses that key still works in production
```

### Add a new team member
```
1. GitHub → org → Invite collaborator
2. Vercel → Settings → Members → Invite
3. Supabase → Settings → Team → Invite
4. Share password manager vault or create individual entries
```

---

## 5. Monitoring and alerts

| What to watch | Where | Alert threshold |
|---------------|-------|-----------------|
| Errors | Sentry — [project URL] | Any new error in production |
| Uptime | [Uptime tool if configured] | Downtime > 1 min |
| Performance | Vercel Analytics | p95 > 3s |
| Payments | Stripe Dashboard | Failed charges, disputed payments |
| DB capacity | Supabase — Usage tab | > 80% of plan limit |

**What to do when an alert fires:**
1. Check Sentry for the error message and stack trace
2. Check if it's happening for all users or just some
3. If critical: roll back using the runbook above
4. Fix the root cause, test in preview, then re-deploy

---

## 6. Costs — monthly

| Service | Plan | Cost/month |
|---------|------|------------|
| Vercel | [plan] | $[X] |
| Supabase | [plan] | $[X] |
| Stripe | Per transaction | 2.9% + 30¢ |
| Domain | Annual | $[X]/12 |
| [Others] | | |
| **Total** | | **$[X]/month** |

---

## 7. Support contacts

| Role | Name | Contact | Response time |
|------|------|---------|---------------|
| Technical lead | [name] | [email/slack] | [hours] |
| Product owner | [name] | [email] | [hours] |
| Emergency (P0) | [name] | [phone] | 1 hour |

---

## 8. Training plan
*(Complete before handoff is signed off)*

- [ ] Product walkthrough completed with [person] — [date]
- [ ] Runbook reviewed and tested by [person] — [date]
- [ ] Access to all services verified by [person] — [date]
- [ ] First deploy executed by [person] with support — [date]
- [ ] First rollback practiced by [person] with support — [date]

---

## 9. Handoff sign-off

| Party | Name | Date | Signature |
|-------|------|------|-----------|
| Delivering team | | | |
| Receiving team | | | |

**By signing, both parties confirm:**
- The receiving team has access to all services listed in Section 2
- The training plan in Section 8 is complete
- The delivering team is available for [N] weeks of transition support
