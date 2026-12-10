# SiSaaS — Default Stack

> Read this first in `architecture`. If the project fits the default, no need to open stacks.md.
> Open stacks.md only when: deviating from default, need install commands, or need decision trees for alternatives.

---

## Step 1 — Self-hosted cascade (answer before picking any tool)

```
Do you need self-hosted infrastructure?
  - Cost control at scale (managed services becoming expensive)
  - Data sovereignty (data must stay in specific region/infrastructure)
  - ERP or heavy automation (Odoo, n8n with many workflows)
  - Container workloads or persistent services beyond managed cloud
  - Compliance requiring own infrastructure

NO  → Use managed stack below
YES → Use VPS-anchored stack below
```

---

## Managed stack (MVP default — no VPS)

| Category | Default | Cost |
|----------|---------|------|
| **Package manager** | pnpm | Free |
| **Frontend** | Next.js 16 + App Router + TypeScript + Tailwind v4 + shadcn/ui | Free |
| **BaaS** | Supabase (PostgreSQL + Auth + Storage + Realtime + Vector) | Free → $25/mo |
| **Auth** | Supabase Auth (included with Supabase) | Included |
| **ORM** | None — use `@supabase/supabase-js` directly | Free |
| **State** | TanStack Query (server) + Zustand (client) + nuqs (URL) | Free |
| **Payments** | Stripe | 2.9% + 30¢ |
| **Email** | Resend (MVP transactional only) or Brevo (transactional + marketing) | Free |
| **AI (default)** | Gemini 2.5 Flash | ~$0 |
| **AI (paid feature)** | Claude Sonnet 4.6 + `prompt_caching` | $3/$15 per 1M tokens |
| **Background jobs** | Supabase pg_cron / Edge Functions → Inngest when needed | Free |
| **Cache** | Add Upstash Redis only when rate limiting abuse starts | Free tier |
| **Monitoring** | Sentry | Free |
| **Analytics** | PostHog | Free (1M events/mo) |
| **Deploy** | Cloudflare Pages (commercial OK, unlimited bandwidth) | Free |
| **Secrets** | Platform env vars (Cloudflare/Vercel dashboard) | Free |
| **Monorepo** | Turborepo (only if web + mobile in same repo) | Free |
| **Estimated cost** | $0 without n8n · $24/mo with n8n Cloud | — |

---

## VPS-anchored stack (Mid-size — when self-hosting needed)

| Category | Default | Cost |
|----------|---------|------|
| **VPS** | Hetzner Singapore ~€10-15/mo (APAC) · BinaryLane Sydney AUD $60/mo (AU latency-critical) | €10-60/mo |
| **PaaS** | Coolify (free on VPS) → replaces Cloudflare Pages/Vercel | $0 marginal |
| **Cache** | Redis self-hosted → replaces Upstash | $0 marginal |
| **Automation** | n8n self-hosted (Queue Mode with Redis) → replaces n8n Cloud | $0 marginal |
| **Secrets** | Infisical self-hosted → replaces Doppler | $0 marginal |
| **Supabase** | Keep on Cloud (Free tier) until limits hit → then self-host via Coolify | Free → $0 self-hosted |
| **Estimated cost** | VPS only (~€10-60/mo) · saves $50-100/mo vs managed | — |

### Optional self-hosted add-ons (all $0 marginal on existing VPS)

| Service | Replaces | When to add |
|---------|---------|-------------|
| **SigNoz** | Sentry cloud ($26/mo+) | Always — biggest fixed cost saving on VPS |
| **Odoo 19** | Cal.com + HubSpot + QuickBooks + eCommerce | 5+ employees needing ERP |

---

## Cloud provider variants

Only if project must run on AWS or GCP (existing contract, compliance, team certification).
See **stacks.md → Cloud Provider Variants** for full equivalency table.

```
AWS: RDS + Cognito + S3 + ECS/Lambda + CloudFront + SES + Bedrock
GCP: Cloud SQL + Firebase Auth + GCS + Cloud Run + Cloud CDN + Vertex AI
Independent: Default stack above (Supabase + Cloudflare + Railway)
```

---

## Quick start

```bash
# Web only
pnpm create next-app@latest my-project --typescript --tailwind --app --src-dir

# Web + Mobile (monorepo — uses npm workspaces, not pnpm)
npx create-turbo@latest                                      # creates monorepo shell
cd my-project

# Add Next.js web app
cd apps && pnpm create next-app@latest web --typescript --tailwind --app --src-dir

# Add Expo mobile app
npx create-expo-app@latest mobile --template blank-typescript

# Create shared package
mkdir packages/shared && cd packages/shared && npm init -y

cd ../..   # back to monorepo root
```

For full setup sequence (shadcn, Supabase, Sentry, deploy): see **stacks.md → section 22**.

---

## When to open stacks.md

- Choosing between alternatives (e.g., Neon vs Supabase, Better Auth vs Clerk)
- Need install commands for any tool
- Decision trees for non-default choices
- Multi-platform (web + mobile), multi-SaaS, or enterprise requirements
- Any section not covered in this file
