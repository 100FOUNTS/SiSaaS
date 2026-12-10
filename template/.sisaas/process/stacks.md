# SiSaaS — Stack Catalog

`architecture` selects from this file. `implementation` verifies everything is installed. `deploy` confirms deploy.
Every choice made in `architecture` must be fully installed and configured before `implementation` starts.

---

## Self-hosted cascade — decide this first in `architecture`

Self-hosting one service changes the optimal choice for every other service.

```
Do you need self-hosted infrastructure?
  - Cost control: managed services becoming expensive at scale
  - Data sovereignty: data must stay in specific region or infrastructure
  - ERP or heavy automation at scale (Odoo, n8n with many workflows)
  - Container workloads or persistent services beyond managed cloud
  - Compliance requiring own infrastructure (not AWS/GCP compliance — that uses Cloud Variants section)

NO  → Managed stack (MVP default)
      Deploy:   Cloudflare Pages (free, commercial) or Vercel Pro ($20)
      DB:       Supabase Cloud (free → $25/mo)
      Auth:     Supabase Auth (included with Supabase)
      n8n:      n8n Cloud Starter ($24/mo)
      Secrets:  Platform env vars (Cloudflare/Vercel dashboard — free, built-in)
                → Doppler when: multiple teams, complex rotation, or >3 environments
      Cache:    Add Upstash when rate limiting abuse starts or caching needed
      Cost:     $0–24/mo

YES → VPS-anchored stack (Mid-size default)
      VPS:      Hetzner Singapore ~€10-15/mo (APAC default) · BinaryLane Sydney AUD $60/mo (AU latency-critical)
      Coolify:  free PaaS on VPS → replaces Cloudflare/Vercel ($0 marginal)
      Redis:    self-hosted on VPS → replaces Upstash ($0 marginal)
      n8n:      self-hosted on VPS → replaces n8n Cloud ($0 marginal)
                Queue Mode: Redis as message broker
      Infisical: self-hosted on VPS → replaces Doppler ($0 marginal)
      Supabase: keep on Cloud — self-hosting = 8+ Docker containers, high ops cost
      Cost:     VPS only (~€10-60/mo), saves $50–100/mo vs managed
```

---

## Cloud Provider Variants

Use this section when the project must run on AWS or GCP instead of the default independent stack (Supabase + Cloudflare + Railway). Typical triggers: existing enterprise contract, compliance requirement (FedRAMP, GovCloud), or team already certified on a cloud.

```
Must run on AWS? → AWS variant below
Must run on GCP? → GCP variant below
Independent / no constraint? → Default stack (as documented throughout this file)
```

### Service equivalencies

| Category | Default Stack | AWS | GCP |
|----------|-------------|-----|-----|
| **Database** | Supabase (PostgreSQL) | RDS Aurora Postgres | Cloud SQL (Postgres) |
| **Auth** | Supabase Auth (included) → Better Auth if no Supabase | Cognito | Firebase Auth / Identity Platform |
| **Storage** | Supabase Storage → R2 (independent) | S3 | Google Cloud Storage (GCS) |
| **Deploy (static/edge)** | Cloudflare Pages → Vercel Pro (PPR/Edge) | Lambda + API Gateway | Cloud Run |
| **Deploy (containers)** | Railway / Fly.io / Coolify on VPS | ECS Fargate | Cloud Run / GKE |
| **CDN** | Cloudflare | CloudFront | Cloud CDN |
| **Email** | Resend (MVP transactional) → Brevo (all-in-one) | SES (Simple Email Service) | No native — use SendGrid |
| **Monitoring** | Sentry | CloudWatch + X-Ray | Cloud Monitoring + Cloud Trace |
| **Secret Management** | Platform env vars → Infisical (VPS) / Doppler | Secrets Manager / Parameter Store | Secret Manager |
| **Queue / Jobs** | Supabase pg_cron / Edge Functions → Inngest / Trigger.dev | SQS + Lambda | Pub/Sub + Cloud Tasks |
| **Cache** | Upstash Redis (add when needed, not from day 1) | ElastiCache | Memorystore |
| **AI models** | Gemini 2.5 Flash (free/default) → Claude Sonnet 4.6 (paid) | Bedrock (Claude, Llama, Titan) | Vertex AI (Gemini) |
| **DNS** | Cloudflare DNS | Route 53 | Cloud DNS |
| **Analytics** | PostHog | No direct equivalent — use PostHog + AWS | BigQuery (data warehouse) + PostHog |

### When to choose each

```
AWS:
  - Existing AWS contracts or credits
  - Need Bedrock (Claude hosted on AWS)
  - Compliance: FedRAMP, GovCloud, HIPAA on AWS
  - Team already AWS-certified

GCP:
  - Google Workspace integration required
  - BigQuery for data warehouse / analytics
  - Vertex AI / Gemini ecosystem
  - Firebase already in use
  - Google Maps Platform required
  - Google Cloud credits (startup program)
```

---

## Stack tiers

| Tier | Users | Devs | Cost |
|------|-------|------|------|
| MVP | 0–1K | 1 | $0–35/mo |
| Mid-size | 5K–50K | 1–3 | $100–200/mo |
| Large | 100K+ | team | $300–500/mo |

---

## Package manager

Use **pnpm** for all projects.

```bash
npm install -g pnpm
```

Exception: use **npm workspaces** for monorepos where Turbopack (web) + Metro (mobile) share packages — different hoisting requirements.

---

## Monorepo

```
Web + mobile in same repo, <50 packages? → Turborepo
>10 packages, need code generators or architectural rules? → Nx
2–3 packages, no build caching needed? → npm workspaces
```

| Tool | When to use |
|------|-------------|
| **Turborepo** | web + mobile in same repo, shared packages, <50 packages — default |
| **Nx** | >10 packages, need code generators, architectural rules, cross-repo coordination |
| **npm workspaces** | 2–3 packages, no build caching needed |

```bash
npx create-turbo@latest          # new monorepo
pnpm add turbo --save-dev        # add to existing project
```

`turbo.json` baseline:
```json
{
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": [".next/**", "dist/**"] },
    "dev": { "cache": false, "persistent": true },
    "lint": {},
    "typecheck": {}
  }
}
```

```bash
turbo run dev --filter=web      # web only
turbo run dev --filter=mobile   # mobile only
turbo run build                 # all apps
```

---

## 1. Frontend

```
SaaS, marketing site, content platform? → Next.js 16
Mobile-first, native APIs, offline? → Expo / React Native
Content-heavy, SEO-first, minimal JS, blog? → Astro
Full-stack React, type-safe, TanStack ecosystem? → TanStack Start
```

| Option | When to use | Cost |
|--------|-------------|------|
| **Next.js 16 + App Router** | SaaS, marketing sites, content platforms — default | Free |
| **Expo / React Native** | Mobile-first, native device APIs, offline-first | Free → EAS plans |
| **Astro** | Content-heavy, SEO-first, minimal JS, blogs | Free |
| **TanStack Start** | Full-stack React, type-safe end-to-end, unified ecosystem with TanStack Query | Free |

```bash
pnpm create next-app@latest --typescript --tailwind --app --src-dir
npx create-expo-app@latest && npm install -g expo-cli eas-cli
npm create astro@latest
npx create-tsrouter-app@latest --add-ons start
```

Default: **Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui**

**Tailwind v4 — breaking from v3:**
```bash
pnpm add tailwindcss @tailwindcss/postcss
# postcss.config.mjs: { plugins: { '@tailwindcss/postcss': {} } }
# globals.css: @import "tailwindcss"; — no tailwind.config.js needed
# @theme { --color-brand: #6366f1; }
```
Content detection is automatic. CSS output ~70% smaller than v3.

### Design system — choose one in `architecture`, changing mid-build is expensive

| Library | When to use |
|---------|-------------|
| **shadcn/ui** | Next.js, full ownership of components — default |
| **MUI** | Enterprise admin panels, Google-style design |

```bash
npx shadcn@latest init
pnpm add @mui/material @emotion/react @emotion/styled
```

### UI utilities

| Package | Purpose |
|---------|---------|
| `motion` | Animations (Framer Motion v11) |
| `sonner` | Toast notifications |
| `next-themes` | Dark/light mode |
| `recharts` | Charts and data visualization |
| `@react-pdf/renderer` | PDF generation — invoices, reports |
| `date-fns` | Date formatting, tree-shakeable |
| `lucide-react` | Icons, consistent with shadcn/ui |
| `sharp` | Server-side image processing |
| `browser-image-compression` | Client-side compression before upload |
| `embla-carousel-react` | Lightweight carousel |

```bash
pnpm add motion sonner next-themes recharts @react-pdf/renderer date-fns lucide-react sharp browser-image-compression embla-carousel-react
```

### Rapid prototyping (pre-MVP validation)

| Tool | When |
|------|------|
| **Claude Design** (Anthropic) | Prompts → prototypes, pitch decks, landing pages, dashboards. Reads your codebase and applies your design system. Included in Pro/Max/Team/Enterprise. |
| **Google Stitch** | Design-to-code from prompts, wireframes → code. Alternative when Claude Pro is not available. |

---

## 2. Backend

```
Default for most SaaS → Supabase (BaaS) handles DB + Auth + Storage + Realtime
Need custom business logic on top of Supabase → Next.js API Routes (collocated)
Multi-platform (web + mobile sharing same API) → Pure backend (Hono / NestJS / FastAPI)
No Supabase, headless API → Pure backend
```

### Collocated (within the framework)

| Option | When to use |
|--------|-------------|
| **Next.js API Routes** | Custom logic on top of Supabase, collocated with Next.js |
| **TanStack Start Server Functions** | Collocated with TanStack Start — type-safe end-to-end |

```bash
# Next.js API Routes: incluido en Next.js, no instalar nada extra
# TanStack Start Server Functions: incluido en TanStack Start
```

---

### BaaS — Backend as a Service

| Option | When to use | Cost |
|--------|-------------|------|
| **Supabase** | PostgreSQL + Auth + Storage + Realtime + Vector — default | Free → $25/mo |
| **Firebase** | Mobile-first, Google ecosystem, FCM, Firestore real-time | Free → pay per use |
| **Convex** | TypeScript-native, real-time reactive, unified DX with TanStack | Free → $25/mo |

```bash
pnpm add @supabase/supabase-js @supabase/ssr
pnpm add firebase
pnpm add convex
```

Decision:
```
Mobile-first + Google ecosystem → Firebase
Real-time is core + TypeScript-first → Convex
Default SaaS web, PostgreSQL, vector → Supabase
```

---

### Pure Backend

| Option | Runtime | When to use |
|--------|---------|-------------|
| **Hono** | Node · Bun · Deno · Cloudflare Workers | Edge, serverless, headless API — multi-runtime, 20M downloads/week |
| **NestJS** | Node · Bun | Enterprise, large teams, structured architecture — Angular-inspired, DI, modules |
| **FastAPI** | Python | AI-integrated, LLM APIs, native async — 40M downloads/month |

```bash
pnpm add hono
npm install -g @nestjs/cli && nest new my-project
pip install fastapi uvicorn
```

---

## State Management

```
Data from API or Supabase? → TanStack Query (always)
URL state — filters, tabs, pagination? → nuqs
Cross-component client state, clear store? → Zustand
```

| Tool | Use for |
|------|---------|
| **TanStack Query v5** | All server state — fetching, caching, sync. Always install. |
| **Zustand** | Client UI state with clear store boundaries (auth, cart, UI) |
| **nuqs** | URL state for filters, pagination, tabs — shareable links |

Rules: never fetch in `useEffect`. Never Redux. Never store derived state.

```bash
pnpm add @tanstack/react-query @tanstack/react-query-devtools
pnpm add zustand
pnpm add nuqs
```

---

## 3. Database

| Option | When to use | Cost at 100 users |
|--------|-------------|-------------------|
| **Supabase** | PostgreSQL + Auth + Storage + Realtime + Vector — default | Free → $25/mo |
| **Neon** | Serverless Postgres, Vercel-native, no BaaS layer needed | Free → $19/mo |
| **MongoDB Atlas** | Document-heavy, flexible schema, no complex relations | Free → $57/mo |

**Self-hosted (VPS exists):** PostgreSQL directly via Coolify = $0 marginal, no limits, full control. You lose Supabase Auth/Storage/Realtime — replace with Better Auth + Uploadthing separately.

```bash
# Supabase
pnpm add @supabase/supabase-js @supabase/ssr
npm install -g supabase && supabase login && supabase init
supabase link --project-ref YOUR_PROJECT_REF
supabase gen types typescript --local > src/types/database.types.ts

pnpm add @neondatabase/serverless          # Neon
pnpm add @planetscale/database             # PlanetScale
curl -sSfL https://get.tur.so/install.sh | bash && turso auth login && pnpm add @libsql/client  # Turso
pnpm add mongodb                           # MongoDB
```

AU projects: select region **`ap-southeast-2 (Sydney)`** — Cloudflare PoPs in Sydney, Melbourne, Perth, Brisbane → <10ms latency.

Critical RLS pattern (10–100x faster than `auth.uid()` directly):
```sql
CREATE POLICY "user_data" ON table_name
  USING ((SELECT auth.uid()) = user_id);
```

Neon vs Supabase: choose Supabase when you need auth + storage + realtime. Choose Neon when you only need Postgres and are on Vercel — Neon powers Vercel Postgres natively, eliminates connection pooling issues.

### ORM

```
Using Supabase? → No ORM needed — use @supabase/supabase-js directly
Using Neon / Turso / raw Postgres? → Drizzle (default)
Team new to SQL or need global connection pooling? → Prisma
```

| ORM | When to use |
|-----|-------------|
| **None** | Supabase — use `@supabase/supabase-js` directly, types generated via CLI |
| **Drizzle** | Neon / Turso / raw Postgres — serverless, SQL-like syntax, default |
| **Prisma** | Team new to databases, need Prisma Accelerate for global connection pooling |

```bash
pnpm add drizzle-orm drizzle-kit
pnpm add prisma @prisma/client && npx prisma init
```

---

## 4. Auth

```
Using Supabase (default)? → Supabase Auth (included, zero extra cost, 30+ OAuth providers)
Using Firebase? → Firebase Auth (included)
Using Convex? → Convex Auth (included)
New project without Supabase? → Better Auth
B2B enterprise, SSO + feature flags? → Kinde
B2C, fastest setup? → Clerk (watch pricing after 10K MAU)
```

| Option | When to use | Cost |
|--------|-------------|------|
| **Supabase Auth** | Supabase already in stack — default, included, 30+ OAuth providers | Included |
| **Better Auth** | No Supabase — TypeScript-first, 2FA, passkeys, RBAC, full ownership | Free |
| **Firebase Auth** | Firebase already in stack — included, mobile SDKs | Included |
| **Convex Auth** | Convex already in stack — 80+ OAuth providers via Auth.js | Included |
| **Clerk** | B2C, fastest setup, managed UI — watch pricing after 10K MAU ($0.02/MAU) | Free → $0.02/MAU |
| **Kinde** | B2B enterprise — SSO, SCIM, multi-tenancy, RBAC + feature flags built-in | Free → pay per use |

```bash
pnpm add better-auth
# Supabase Auth: included in @supabase/supabase-js
# Firebase Auth: included in firebase
# Convex Auth: included in convex
pnpm add @clerk/nextjs
pnpm add @kinde-oss/kinde-auth-nextjs
```

Decision:
```
Using Supabase? → Supabase Auth (included)
Using Firebase? → Firebase Auth (included)
Using Convex?  → Convex Auth (included)
New project, any stack → Better Auth
B2C, fastest setup → Clerk
B2B enterprise, SSO + feature flags → Kinde
```

OAuth apps to create per provider:

| Provider | Console | Notes |
|----------|---------|-------|
| Google | console.cloud.google.com → OAuth 2.0 | Instant |
| Apple | developer.apple.com → Sign in with Apple | ⚠️ 1–3 days — start early |
| Facebook | developers.facebook.com | Requires app review for production |
| Microsoft | portal.azure.com → App registrations | Instant — B2B/Office 365 users |

---

## 5. Payments

| Option | When to use | Cost |
|--------|-------------|------|
| **Stripe** | B2B/B2G, complex subscriptions, enterprise — not MoR, you handle tax compliance | 2.9% + 30¢/transaction |
| **Polar** | Developer tools, indie SaaS, open-source monetization — MoR, used by Tailwind Labs | 4% + 40¢/transaction |
| **Paddle** | B2B global scale, enterprise contracts — most established MoR | 5% + 50¢/transaction |

Decision:
```
Developer tools / indie SaaS / open-source? → Polar
B2B global scale, enterprise contracts? → Paddle
Everything else (B2B/B2G, complex billing) → Stripe
```

```bash
pnpm add stripe @stripe/stripe-js
# Stripe CLI — Windows: winget install Stripe.StripeCLI · macOS: brew install stripe/stripe-cli/stripe
stripe login && stripe listen --forward-to localhost:3000/api/webhooks/stripe
pnpm add @polar-sh/sdk
pnpm add @paddle/paddle-node-sdk
pnpm add @lemonsqueezy/lemonsqueezy.js
```

Stripe setup checklist:
- [ ] Account activated at stripe.com
- [ ] Publishable key + secret key in `.env`
- [ ] Webhook endpoint configured, webhook secret in `.env`
- [ ] Spending cap set in Stripe Dashboard
- [ ] Products and prices created in test mode
- [ ] Customer Portal enabled in Stripe Dashboard

### LATAM Payments

Stripe works in MX, BR, CL, CO, PE, AR but with friction (local tax compliance on you).
For LATAM-first products, native gateways convert better and handle local compliance.

| Option | Countries | When to use |
|--------|-----------|-------------|
| **MercadoPago** | AR, BR, MX, CO, CL, PE, UY | Default LATAM — best brand recognition, handles cuotas (installments), local tax | 2.99%–4.99% |
| **Wompi** | CO | Colombia only — best UX, lowest friction, PSE + cards + Nequi | 2.95% + COP 900 |
| **PayU** | CO, MX, PE, BR, AR, CL | Multi-country LATAM, enterprise contracts, stronger in CO + MX | 3.49%–4.49% |

```
Selling across LATAM (2+ countries)?       → MercadoPago
Colombia only?                             → Wompi (UX) or PayU (enterprise)
Global product with LATAM market?          → Stripe global + MercadoPago for LATAM
```

```bash
pnpm add mercadopago          # MercadoPago official SDK
# Wompi — REST API, no official npm package
# PayU — REST API, no official npm package
```

---

## 6. CMS

| Option | When to use | Cost |
|--------|-------------|------|
| **Keystatic** | Technical team + non-devs, lightweight content, git-based. Devs-only → use MDX directly. | Free |
| **Sanity** | Non-tech editors, real-time collaboration, marketing sites | Free → $15/mo |
| **Payload CMS 3.0** | Complex data models + Supabase already in stack — embeds in Next.js, uses your existing DB | Free (self-host) |

Decision:
```
Devs only edit content → MDX in repo (no CMS needed)
Technical team + some non-devs, lightweight → Keystatic
Non-tech editors, marketing site → Sanity
Complex data models + already using Supabase → Payload 3.0
```

```bash
pnpm add @keystatic/core @keystatic/next
npm create sanity@latest
npx create-payload-app@latest
```

---

## 7. AI / ML

### Model routing

```
Default (start here) → Gemini 2.5 Flash (~$0)
Quality needed, paid feature → Claude Sonnet 4.6 + prompt_caching
Complex agents, max quality → Claude Opus 4.7
High-volume at scale → DeepSeek V4 Flash
```

| Task | Model | Cost per 1M tokens (in/out) |
|------|-------|-----------------------------|
| **Default — all queries, free tier** | **Gemini 2.5 Flash** | **~$0** |
| Core paid feature, reasoning | Claude Sonnet 4.6 + `prompt_caching` | $3 / $15 |
| Complex agents, max quality | Claude Opus 4.7 | $15 / $75 |
| Frontier benchmarks, cheapest frontier | Gemini 3.1 Pro | $2 / $12 |
| Everyday tasks, vision | GPT-5.5 | $5 / $30 |
| High-volume, cost-sensitive | DeepSeek V4 Flash | $0.14 / $0.28 |

Enable `prompt_caching` on Claude from day 1 — 78% cost reduction on repeated context.
Configure spending cap in each provider dashboard before `implementation`.

AI framework decision:
```
Next.js streaming UI, tool-calling → Vercel AI SDK
TypeScript agents, built-in tracing/evals/workflows → Mastra
Complex RAG, multi-step orchestration, 200+ integrations → LangChain/LangGraph
Production pattern: Vercel AI SDK (frontend) + Mastra or LangGraph (backend)
```

```bash
pnpm add @anthropic-ai/sdk
pnpm add openai
pnpm add @google/generative-ai
pnpm add ai                           # Vercel AI SDK — Next.js streaming, tool-calling, 100+ models
pnpm add @mastra/core                 # Mastra — TypeScript-native agents, tracing, evals, workflows
pnpm add langchain @langchain/core @langchain/langgraph  # LangChain — RAG, complex orchestration
pnpm add replicate                    # image/video/audio open models
pnpm add langchain @langchain/core @langchain/langgraph  # agent chains
```

### AI Observability

| Tool | When to use | Cost |
|------|-------------|------|
| **Langfuse** | AI is core to the product — traces, costs, latency, compliance audit | Free (self-host) → $59/mo |

```bash
pnpm add langfuse
# Self-host: docker run -d --name langfuse -p 3000:3000 langfuse/langfuse
```

---

## 8. Vector DB / RAG

Decision tree:
```
Vectors expected?
  <10M → pgvector in Supabase with HNSW index ($0 — matches dedicated DBs at 1M scale)
  <10M, best hybrid search (vector + keyword) needed → Weaviate ($25/mo managed)
  >10M, zero ops → Pinecone (managed)
  >10M, self-hosted, best filtered search → Qdrant on VPS ($30–50/mo)
```

| Option | When to use | Cost |
|--------|-------------|------|
| **pgvector + HNSW** | Default — up to 10M vectors, outperforms dedicated DBs at 1M scale | $0 (Supabase) |
| **Weaviate** | Best native hybrid search (vector + keyword), cheapest managed tier | $25/mo managed |
| **Pinecone** | >10M vectors, zero ops, managed infrastructure | Free → pay per use |
| **Qdrant** | >10M vectors, self-hosted on VPS, best filtered search performance | Free (self-host) |

```bash
# pgvector: CREATE EXTENSION IF NOT EXISTS vector; (Supabase SQL editor)
# Create HNSW index: CREATE INDEX ON items USING hnsw (embedding vector_cosine_ops);
pnpm add weaviate-client
pnpm add @pinecone-database/pinecone
pnpm add @qdrant/js-client-rest   # self-host: docker run -p 6333:6333 qdrant/qdrant
```

---

## 9. Cache, Rate Limiting & Background Jobs

Decision tree:
```
Background jobs — start here (Supabase built-in, free):
  Simple scheduled DB tasks? → Supabase pg_cron (built-in, no install)
  Event-triggered serverless? → Supabase Edge Functions (built-in, no install)

When Supabase isn't enough:
  Complex step functions, retries, observability? → Inngest (<100K jobs/day)
  Long-running jobs (AI, video, large imports)? → Trigger.dev
  VPS exists + high volume? → BullMQ + Redis self-hosted ($0 marginal)

Cache / Rate Limiting (add only when needed):
  No VPS → Upstash Redis (free tier)
  VPS exists → Redis self-hosted ($0 marginal)

n8n:
  VPS exists → self-hosted, Queue Mode with Redis ($0 marginal)
  No VPS, <2,500 executions/mo → n8n Cloud Starter ($24/mo)
  No VPS, >2,500 → dedicated VPS
```

| Tool | When to use | Cost |
|------|-------------|------|
| **Upstash Redis** | Serverless rate limiting + cache — no VPS | Free → $0.2/100K commands |
| **Inngest** | Serverless background jobs, step functions, <100K jobs/day | Free → $50/mo |
| **Trigger.dev v3** | Long-running jobs (AI, video, imports), >100K/day, self-hostable | Free (self-host) |
VPS cascade: Redis self-hosted + BullMQ replaces Upstash + Inngest entirely ($0 marginal).
If n8n is already installed for business automation (section 19), use Queue Mode with Redis for background jobs at $0 marginal.

```bash
pnpm add @upstash/redis @upstash/ratelimit
pnpm add inngest
pnpm add @trigger.dev/sdk
pnpm add bullmq ioredis        # only when Redis on VPS
```

---

## 10. Email

```
MVP, only transactional (confirmations, resets)? → Resend (free, 3K/mo)
MVP, need transactional + lifecycle/marketing in one tool? → Brevo (free tier, all-in-one)
Scaling SaaS, best DX per layer? → Resend (transactional) + Loops (lifecycle)
Critical deliverability, <10s? → Postmark
```

| Option | Type | When to use | Cost |
|--------|------|-------------|------|
| **Resend** | Transactional | Default — React Email, 3K/mo free, best DX | Free → $20/mo |
| **Postmark** | Transactional | Critical deliverability, <10s delivery, highest inbox placement | $15/mo |
| **Loops** | Lifecycle/marketing | SaaS user lifecycle — unlimited transactional on paid plans | Free → $49/mo |
| **Brevo** | Both | All-in-one: transactional + marketing + CRM + SMS, most generous free tier | Free → $25/mo |
Verify sending domain after install — DNS takes up to 48h, do this early.

```bash
pnpm add resend react-email @react-email/components
pnpm add loops
pnpm add postmark
pnpm add @brevo/brevo
```

---

## 11. Monitoring & Error Tracking

| Option | When to use | Cost |
|--------|-------------|------|
| **Sentry** | Default — error tracking, performance, session replay, Next.js wizard | Free → $26/mo |
| **Pino** | Always — structured JSON logging in production, never `console.log` | Free |
| **SigNoz** | VPS exists — OpenTelemetry-native, correlates errors + traces + logs + metrics ($0 marginal) | Free (self-host) |

VPS cascade: SigNoz replaces Sentry cloud entirely.

```bash
pnpm add @sentry/nextjs && npx @sentry/wizard@latest -i nextjs
pnpm add pino pino-pretty
# SigNoz: docker run -d --name signoz signoz/signoz
```

---

## 12. Analytics

```
Engineering-led team, need flags + replay + surveys? → PostHog
PM-led team, need polished funnels + cohorts? → Mixpanel
Privacy-first, GDPR, simple traffic only? → Plausible
Need Google Ads attribution? → Add GA4 script tag (no replacement for above)
```

| Option | When to use | Cost |
|--------|-------------|------|
| **PostHog** | Default — analytics + session replay + feature flags + A/B testing + surveys. Engineering-led teams. 1M events/mo free. | Free (self-host) → cloud |
| **Mixpanel** | PM-led teams — polished UI, session replay + feature flags + experiments | Free (1M events) → $28/mo |
| **Plausible** | Privacy-first, GDPR, simple traffic metrics — no product analytics needed | $9/mo |

Note: add GA4 script tag if Google Ads attribution is needed — not a full analytics replacement.

```bash
pnpm add posthog-js posthog-node
pnpm add mixpanel-browser
# Plausible: <Script src="https://plausible.io/js/script.js" data-domain="yourdomain.com" />
```

> **Analytics ≠ data platform.** This section is *product* analytics — how users
> behave in your app. If the product IS the data (dashboards for customers, an
> internal BI layer, reporting over multiple sources), that is Section 12b.

---

## 12b. Data Platform — BI, warehouse, ETL

For the **Dashboards & Data** archetype: the product is reporting over data, or
the business needs a real analytics layer over multiple sources. PostHog above
does not cover this — it answers "what do users do in my app", not "join these
five sources and let finance slice it".

### The five layers

Ingestion → Warehouse → Transformation → BI → Orchestration. Decide the warehouse
first; everything else follows from it.

### Warehouse

```
Data fits on one machine (< ~100GB) or embedded in the app? → DuckDB ($0)
Already on Supabase and volume is modest?                   → Postgres, don't add a warehouse yet
Real-time analytics on event data, strict latency budget?   → ClickHouse
Big, spiky, want zero ops and pay-per-query?                → BigQuery
```

| Option | When to use | Cost |
|--------|-------------|------|
| **Postgres (Supabase)** | **Start here.** Modest volume, one source. Adding a warehouse before you need one is the classic over-build | $0 marginal |
| **DuckDB** | Single machine or embedded analytics, < ~100GB. Free, fast, no server. MotherDuck adds a hosted tier from $0 (10GB) | $0 |
| **ClickHouse** | Real-time analytics on event data with latency budgets. Predictable cost once provisioned | Self-host on VPS → managed cloud |
| **BigQuery** | Spiky workloads, zero ops, pay per query scanned. Watch the scan bill | Free tier → pay per query |

Deliberately **not** the default: Snowflake. Credit-based pricing scales with
compute and is hard to predict at the stage SiSaaS projects are at.

### Transformation

**dbt Core** is the default and is free. It gives you version-controlled SQL
models, tests, lineage and docs — the difference between a data platform and a
folder of queries nobody trusts. dbt Cloud adds a hosted IDE, scheduler and
semantic layer from ~$100/developer/month; skip it until the scheduler is the
actual bottleneck.

### BI / dashboards

```
Internal dashboards, fastest to value?        → Metabase (self-host, < 1h setup)
Embedding dashboards in YOUR product?         → build them (Recharts/Tremor) — see Section 1
Heavy modelling, many stakeholders, budget?   → Looker / Omni
```

| Option | When to use | Cost |
|--------|-------------|------|
| **Metabase** | Default for internal BI. Open-source, deployable in under an hour, covers ~80% of dashboards a growth-stage company needs | Free (self-host) → cloud |
| **In-app charts** | The dashboards ARE the product — do not embed a BI tool, build them | $0 (library) |
| **Grafana** | Ops/metrics dashboards rather than business BI | Free (self-host) |

### Ingestion & orchestration

| Need | Pick |
|---|---|
| Pull from SaaS sources (Stripe, HubSpot, Postgres) | **Airbyte** (open-source connectors) |
| Simple, few sources, already using it | **n8n** — good enough below a handful of sources |
| Scheduling dbt + jobs | **dbt Cloud scheduler**, **Prefect**, or plain **cron/GitHub Actions** to start |

### Reference stacks by scale

| Scale | Stack | Cost |
|---|---|---|
| **Starting** | Supabase Postgres + dbt Core + Metabase + cron | ~$0 |
| **Startup volume** | Airbyte + BigQuery/DuckDB + dbt Core + Prefect + Metabase | $0–2K/mo |
| **Real-time or mid-scale** | + ClickHouse layer, managed services | $5–12K/mo |

### Anti-patterns

- **Adding a warehouse before Postgres hurts.** Most projects never need one.
  `architecture`'s MVP stack self-check applies with full force.
- **Dashboards with no semantic layer** — five dashboards each defining "active
  user" differently is worse than none. Define metrics in dbt, once.
- **No freshness contract** — every dashboard states how stale its data can be.
  A dashboard nobody trusts the timestamp of is decoration.
- **Charting a metric before anyone asked a question.** Start from the decision
  someone needs to make.

```bash
pip install dbt-core dbt-postgres      # or dbt-bigquery / dbt-duckdb
# Metabase:  docker run -d -p 3000:3000 --name metabase metabase/metabase
# ClickHouse: docker run -d -p 8123:8123 --name ch clickhouse/clickhouse-server
# DuckDB:    pnpm add @duckdb/node-api
```

---

## 13. Storage & Media

```
Already using Supabase? → Supabase Storage (included, RLS on files)
VPS exists? → MinIO self-hosted ($0 marginal)
High-download workloads, zero egress? → Cloudflare R2
Need image/video transformation + CDN? → Cloudinary
```

| Option | When to use | Cost |
|--------|-------------|------|
| **Supabase Storage** | Already using Supabase — RLS policies on files, integrated auth | Included |
| **Cloudflare R2** | High-download workloads, zero egress, S3-compatible — default independent storage | $0.015/GB stored |
| **MinIO** | VPS exists — S3-compatible self-hosted, same API as R2/S3 ($0 marginal) | Free (self-host) |
| **Cloudinary** | Image/video transformation + CDN — resize, crop, optimize on the fly | Free → $89/mo |

VPS cascade: MinIO replaces R2 and S3 entirely.

```bash
# Supabase Storage: included in @supabase/supabase-js
pnpm add @aws-sdk/client-s3 @aws-sdk/s3-request-presigner   # R2 or MinIO (same S3-compatible API)
pnpm add cloudinary next-cloudinary
# MinIO: docker run -p 9000:9000 -p 9001:9001 minio/minio server /data --console-address ":9001"
```

---

## 14. Mobile — Expo packages

Current: **SDK 56** (May 2026) · React Native 0.85 · React 19.2 · Hermes v1 · New Architecture default.

```bash
# Core
npx create-expo-app@latest my-app && cd my-app   # SDK 56, New Architecture by default

# Styling
npm install nativewind tailwindcss               # Tailwind for React Native

# UI Components — SDK 56: Expo UI now stable (use instead of community libs where possible)
# Built-in: Button, Switch, Slider, Checkbox, BottomSheet, TextInput, ScrollView, Row, Column
# Replaces: @gorhom/bottom-sheet, @react-native-community/slider, @react-native-picker/picker

# Component library (like shadcn/ui for RN)
npx gluestack-ui add --all

# High-performance lists — FlashList v2 (rewritten for New Architecture, no size estimates)
npm install @shopify/flash-list@^2

# Animations & Gestures
npm install react-native-reanimated react-native-gesture-handler

# Auth & Data
npm install @supabase/supabase-js
npx expo install expo-secure-store expo-apple-authentication
npm install @tanstack/react-query @tanstack/react-query-persist-client @tanstack/query-async-storage-persister @react-native-async-storage/async-storage

# Payments
npx expo install @stripe/stripe-react-native

# Maps & Location
npm install @maplibre/maplibre-react-native
npx expo install expo-location

# Media & Camera
npx expo install expo-camera expo-image expo-image-picker expo-image-manipulator

# Notifications & OTA updates
npx expo install expo-notifications expo-updates

# Native UX
npx expo install expo-haptics expo-linear-gradient expo-splash-screen expo-web-browser
```

---

## 15. Geospatial & Maps

### Rendering — Web

```
React/Next.js + shadcn/ui? → MapCN (copy-paste components built on MapLibre) — default
Full control, non-React, complex styling? → MapLibre GL JS directly
Simple embed, no WebGL, broad browser support? → Leaflet
GIS-heavy analytical apps? → OpenLayers
Mobile (Expo)? → MapLibre React Native
```

| Library | When to use |
|---------|-------------|
| **MapCN** | React/Next.js + shadcn/ui — copy-paste map components built on MapLibre GL JS | Free |
| **MapLibre GL JS** | Full control, 3D, large datasets, WebGL, non-React |
| **Leaflet** | Simple map embed, lightweight (~42KB), no WebGL |
| **OpenLayers** | GIS-heavy analytical apps, geospatial standards |

```bash
# MapCN (default for Next.js + shadcn/ui)
npx shadcn@latest add https://mapcn.dev/maps/map.json

pnpm add maplibre-gl        # MapLibre GL JS direct
pnpm add react-map-gl       # React wrapper for MapLibre
pnpm add leaflet            # Leaflet
pnpm add ol                 # OpenLayers
```

### Rendering — Mobile

| Library | When to use |
|---------|-------------|
| **MapLibre React Native** | Vector maps, same API as MapLibre GL JS |
| **react-native-maps** | Google Maps or Apple Maps native SDKs |

```bash
npm install @maplibre/maplibre-react-native
npm install react-native-maps
```

### Tile Providers

| Provider | When to use | Cost |
|----------|-------------|------|
| **OpenFreeMap** | Default — zero cost, unlimited, OSM-based, MVT format | Free |
| **MapTiler** | Commercial quality, official MapLibre reference styles, CDN global | Free → pay per use |
| **Protomaps / PMTiles** | Self-hosted on R2/S3/Cloudflare — native MapLibre v3 support | $0 storage only |

Note: MapLibre Tile (MLT) is MapLibre's own new format (Jan 2026), successor to MVT — better compression, only MapLibre supports it natively.

### Backend

```bash
# PostGIS — spatial queries in Supabase (polygons, distances, clusters)
# CREATE EXTENSION IF NOT EXISTS postgis; (Supabase SQL editor)
pnpm add wkx   # parse WKB/WKT geometry from PostGIS queries
```

---

## 16. PWA

```
Next.js → Serwist
Astro / Remix / TanStack Start → vite-plugin-pwa
```

```bash
pnpm add serwist @serwist/next     # Next.js
pnpm add -D vite-plugin-pwa        # Astro, Remix, TanStack Start
```

---

## 17. Push Notifications

| Tool | When to use | Cost |
|------|-------------|------|
| **FCM** | Engineering-first — zero cost, delivery pipe, own your marketing layer | Free |
| **OneSignal** | Managed — segmentation, campaign builder, 12B messages/day | Free → pay per subscriber |
| **Novu** | Open-source, self-hostable — push + email + SMS + in-app in one API | Free (self-host) |

```bash
pnpm add firebase            # FCM
pnpm add @novu/node          # Novu server SDK
# Novu self-hosted: docker run -d ghcr.io/novuhq/novu
```

⚠️ iOS: Web Push only works in installed PWAs, not browser tabs.
⚠️ EU (iOS 17.4): Apple removed standalone PWA under DMA — no push in EU.
⚠️ Subscriptions expire ~2 weeks on iOS — active bug in 2026.

Mobile (Expo): use `expo-notifications` — covered in section 14.

---

## 18. Voice AI

```
Enterprise compliance, HIPAA, flat pricing? → Retell AI
Maximum engineering control, 14+ providers? → Vapi
Consumer product, voice quality is #1? → ElevenLabs Conversational AI
```

| Tool | Latency | When to use | Cost |
|------|---------|-------------|------|
| **Retell AI** | ~620ms | Enterprise compliance, HIPAA, no-code builder + SDK — 30M calls/mo, 3K+ businesses | $0.07+/min all-in |
| **Vapi** | ~600ms | Engineering-first, maximum flexibility, 14+ providers — 62M calls/mo, 99.99% SLA | $0.05/min + provider costs |
| **ElevenLabs Conversational AI** | <100ms | Consumer products, branded voices, best voice quality — 11K+ voices, 70+ languages | $0.08–0.10/min |

```bash
pnpm add retell-sdk
pnpm add @vapi-ai/web
pnpm add @elevenlabs/client
```

---

## 19. Business Operations

### Workflow Automation

```
Default → n8n (VPS exists: $0 marginal · No VPS: $24/mo Cloud Starter)
Non-technical team preferring visual canvas? → Make ($9/mo)
```

| Tool | When to use | Cost |
|------|-------------|------|
| **n8n** | Technical teams — self-hostable, 70+ AI nodes, LangChain native, multi-agent (n8n 2.0). Also handles background jobs in Queue Mode with Redis. | $24/mo cloud → $0 self-hosted |
| **Make** | Non-technical teams — visual canvas, mid-market automation | $9/mo (10K ops) |

### ERP

```
5+ employees, need to replace Cal.com + HubSpot + QuickBooks + eCommerce? → Odoo 19
Fewer employees or only need 1-2 tools? → Use standalone tools from other sections
```

| Tool | When to use | Cost |
|------|-------------|------|
| **Odoo 19 Community** | Mid-size, 5+ employees — first version with native AI across all modules, replaces multiple SaaS tools | Free (self-host) |

| Odoo module | Replaces |
|-------------|---------|
| Appointments | Cal.com |
| eCommerce | Shopify |
| CRM + Pipeline | HubSpot |
| Invoicing + Accounting | QuickBooks / Xero |
| Inventory + HR + Payroll | Multiple tools |

### CRM / Marketing Automation

```
Using Odoo? → Odoo CRM module (included, replaces HubSpot)
Marketing automation IS the core product (agency, coach, consultant)? → GoHighLevel
Not using Odoo, light CRM needed? → HubSpot (free tier)
```

| Tool | When to use | Cost |
|------|-------------|------|
| **HubSpot** | Light CRM — contact management, pipeline, email sequences, free tier generous | Free → $20/mo |
| **GoHighLevel** | When marketing automation IS the core product — funnels, CRM, email/SMS, onboarding | $97/mo+ |

### Accounting

```
Using Odoo 19? → Odoo Accounting module (included, replaces Xero)
Not using Odoo, AU/NZ/UK? → Xero
```

| Tool | When to use | Cost |
|------|-------------|------|
| **Xero** | Not using Odoo — AU/NZ/UK standard, integrates with Stripe, banks, and ATO | $29/mo AU |

---

## 20. Security

### Secret Management

| Tool | When to use | Cost |
|------|-------------|------|
| **Infisical** | VPS exists — self-host alongside n8n ($0 marginal), 12K+ GitHub stars, Fortune 500 adoption | Free (self-host) |
| **Doppler** | No VPS — managed-only, developer-friendly UI, 3 projects free | Free → $10/mo |

```bash
docker run -d --name infisical -p 80:80 infisical/infisical
npm install -g @infisical/cli && infisical login
# Doppler — macOS: brew install dopplerhq/cli/doppler · Windows: winget install Doppler.doppler
doppler login
```

### Runtime Protection

| Tool | When to use | Cost |
|------|-------------|------|
| **Cloudflare WAF** | Real users with sensitive data — XSS, SQLi, DDoS, bot protection | Free (managed rules) |
| **Cloudflare Turnstile** | Bot abuse on forms — managed, no friction, same Cloudflare ecosystem | Free |
| **ALTCHA** | VPS exists — self-hosted CAPTCHA, no tracking, no cookies, no external calls | Free (self-host) |

```bash
pnpm add @marsidev/react-turnstile
# ALTCHA: self-hosted — embed script from altcha.org, no npm package needed
```

### Security Scanning

| Tool | When to use | Cost |
|------|-------------|------|
| **Betterleaks** | Always in CI — git secret scanning, 98.6% recall (drop-in replacement for Gitleaks) | Free |
| **Semgrep** | `security` — code vulnerability detection | Free |
| **Socket.dev** | `security` — supply chain security, detects malicious packages before install | Free tier |

```bash
# Betterleaks in GitHub Actions: - uses: zricethezav/betterleaks-action@v1
# Semgrep in GitHub Actions: - uses: returntocorp/semgrep-action@v1
npm install -g @socket/cli && socket scan .
# Also run: npm audit --audit-level=high (built-in, no install needed)
```

→ Full audit process, checklists, and domain audit (web-check.xyz): see **`security` documentation**.

---

## 21. Deploy

⚠️ **Vercel Hobby ($0) prohibits commercial use by ToS.**
⚠️ **Cloudflare Pages is in maintenance mode** — no new features. Workers is the forward path.

### Web Frontend

```
Next.js:
  Uses PPR / cacheComponents? → Vercel Pro ($20/mo/seat)
  No PPR + VPS exists?        → Coolify on VPS ($0 marginal)
  No PPR + no VPS?            → Cloudflare Pages ($0, commercial OK)
  Advanced Cloudflare?        → Cloudflare Workers via @opennextjs/cloudflare

Astro:
  Static (default)?           → Cloudflare Pages ($0)
  SSR routes?                 → Cloudflare Workers / Vercel

TanStack Start:
  Edge-first?                 → Cloudflare Workers
  Full-stack + DB together?   → Railway ($8-15/mo)
  VPS exists?                 → Coolify ($0 marginal)

Trend 2026: Vercel (frontend) + Railway (backend/DB) combined.
```

### Mobile

```
Expo → EAS Build (iOS + Android App Store) + EAS Update (OTA)

Requirements:
  Apple Developer Program: $99 USD/year
  Google Play: $25 USD one-time
```

```bash
npm install -g eas-cli && eas login
eas build --platform all --profile production
eas submit --platform all
eas update --branch production   # OTA update
```

### Backend

```
Hono (edge)  → Cloudflare Workers / Vercel Edge
Hono (Node)  → Railway / Fly.io / Coolify on VPS
NestJS       → Railway / Fly.io / Coolify on VPS (Docker)
FastAPI      → Railway / Fly.io / Coolify on VPS (Docker)
```

### BaaS

```
Supabase  → Managed cloud (always recommended — self-hosting = 8+ containers, high ops cost)
Firebase  → Managed cloud only
Convex    → Managed cloud only
```

### Deploy platforms

| Platform | When to use | Cost |
|----------|-------------|------|
| **Cloudflare Pages** | Next.js/Astro static, commercial OK, unlimited bandwidth | Free |
| **Cloudflare Workers** | Edge-first, forward path for Cloudflare deployments | Free → pay per use |
| **Vercel Pro** | PPR, cacheComponents, advanced Edge Functions | $20/mo/seat |
| **Railway** | Full-stack + DB, predictable billing, $100M Series B, 2M users | $5/mo + usage |
| **Coolify on VPS** | VPS already running — v4, Docker Compose, multi-server | $0 marginal |
| **Fly.io** | Docker-based, persistent volumes, long-running, global | Free → ~$10/mo |

```bash
npm install -g vercel && vercel login && vercel --prod
# Cloudflare Pages: connect GitHub at cloudflare.com/pages · build: pnpm build · output: .next
pnpm add @opennextjs/cloudflare                             # Cloudflare Workers adapter
npm install -g @railway/cli && railway login && railway up
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | bash
curl -L https://fly.io/install.sh | sh && fly auth login && fly launch
```

### VPS

```
Default VPS (APAC, budget) → Hetzner Singapore (~€10-15/mo, ~65ms to AU)
Latency critical, AU-focused → BinaryLane Sydney (AUD $60/mo, <5ms)
EU/US users → Hetzner EU (~€9/mo)
Enterprise compliance AU → AWS EC2 Sydney
```

| Provider | Specs | Price | Latency to AU |
|----------|-------|-------|---------------|
| **BinaryLane Sydney** | 6vCPU/16GB/180GB NVMe | AUD $60/mo | <5ms |
| **Hetzner Singapore** | 4vCPU/8GB/160GB NVMe | ~€10-15/mo | ~65ms |
| **Hetzner EU** | 4vCPU/8GB/160GB NVMe | ~€9/mo | ~200ms |
| **AWS EC2 Sydney** | t3.large 2vCPU/8GB | ~$80/mo | <5ms |

`deploy` deploy checklist:
- [ ] Repo connected to deploy platform
- [ ] Production env vars configured (not dev values)
- [ ] Custom domain added, DNS propagated
- [ ] SSL certificate active
- [ ] Preview deploy verified before promoting to production
- [ ] Smoke test passing against production URL

---

## 22. Project setup sequence

Default stack: **Next.js + Supabase + shadcn/ui**. Auth via Supabase Auth (included). Adjust for other frameworks/BaaS choices.

```bash
# 1. Create project
pnpm create next-app@latest my-project --typescript --tailwind --app --src-dir
cd my-project

# 2. Design system
npx shadcn@latest init

# 3. Base dependencies
pnpm add @supabase/supabase-js @supabase/ssr @tanstack/react-query zustand nuqs zod
# Supabase Auth: included in @supabase/supabase-js — no extra install needed
pnpm add -D @types/node

# 4. Connect Supabase
supabase init && supabase link --project-ref YOUR_PROJECT_REF
supabase gen types typescript --local > src/types/database.types.ts

# 5. Monitoring — Sentry (default)
pnpm add @sentry/nextjs
npx @sentry/wizard@latest -i nextjs

# 6. Env
cp .env.example .env.local   # fill with real values

# 7. Deploy — pick one
# Cloudflare Pages (default): connect repo at cloudflare.com/pages · build: pnpm build · output: .next
# Vercel Pro (PPR/Edge Functions): vercel link && vercel env pull .env.local

# 8. First commit
git init && git add . && git commit -m "chore: initial project setup"
gh repo create my-project --private --push
```

### .env.example — always commit this, never commit .env.local

```bash
# App
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Supabase
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Auth (Supabase Auth — included, no extra vars needed beyond Supabase keys above)
# If using Better Auth instead: BETTER_AUTH_SECRET= · BETTER_AUTH_URL=

# Payments
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=

# Email
RESEND_API_KEY=
LOOPS_API_KEY=

# AI (add only the providers you use)
ANTHROPIC_API_KEY=           # Claude — for production reasoning features
GOOGLE_GENERATIVE_AI_API_KEY= # Gemini — default free tier model
OPENAI_API_KEY=              # GPT — for vision/moderation if needed

# Analytics
NEXT_PUBLIC_POSTHOG_KEY=
NEXT_PUBLIC_POSTHOG_HOST=https://app.posthog.com

# Error tracking
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
```

### Critical patterns

| Pattern | Why |
|---------|-----|
| `lib/env.ts` with Zod — never `process.env.X` directly | Misconfigured vars fail silently in production |
| `(SELECT auth.uid())` in RLS — not `auth.uid()` | 10–100x performance in Supabase RLS |
| `use cache` + `cacheTag()` + `cacheLife()` — stable in Next.js 16 | Granular cache by tag, replaces `fetch({ next: { revalidate } })` |
| `.env.example` always committed | Prevents "works on my machine" issues |
| `.nvmrc` with LTS Node version | Pins Node version across team and CI |

---

## 23. Multi-SaaS account structure

1 account per company, 1 resource per SaaS:

| Service | Account level | Per SaaS | Cost |
|---------|--------------|----------|------|
| GitHub | 1 Organization | 1 repo | Free |
| Cloudflare | 1 account | 1 zone per domain | Free |
| Supabase | 1 Organization | 1 **Project** — never share between SaaS | Free up to 2; Pro $25/mo for N |
| Cloudflare Pages | 1 account | 1 project per SaaS | Free (commercial OK) |
| Vercel | 1 Team | 1 Project (only if PPR/Edge needed) | Pro $20/mo |
| Stripe | 1 account | 1 Product (with `saas_id` metadata) | $0 + commission |
| n8n | 1 instance (VPS or Cloud) | Workflows tagged per SaaS | $0 VPS / $24/mo Cloud |
| VPS (Hetzner/BinaryLane) | 1 server | Shared across SaaS (n8n, Coolify, etc.) | €10–60/mo |
| Sentry | 1 Organization | 1 Project per SaaS | Free → $26/mo |
| PostHog | 1 account | 1 Project per SaaS | Free (1M events/mo) |
| Resend | 1 account | 1 verified domain per SaaS | Free → $20/mo |
| Google OAuth | 1 Google Cloud | 1 Client ID per SaaS | Free |
| Firebase | 1 account | 1 Project per SaaS (FCM push isolation) | Free |
| Kinde | 1 account | 1 Application per SaaS | Free → pay per use |
| Namecheap | 1 account | 1 domain | ~$10/yr |

Estimated fixed cost:

| Scenario | Monthly |
|----------|---------|
| Pre-revenue, no VPS, no n8n | ~$0 USD |
| Pre-revenue + n8n Cloud | ~$24 USD |
| 1–2 commercial SaaS + VPS | ~$50 USD |
| 3+ commercial SaaS | ~$75 USD |

---

## 24. Content creation stack (`marketing`)

| Tier | Cost/mo | Tools |
|------|---------|-------|
| 0 | $0 | ChatGPT free · CapCut · OBS Studio · Pexels/Pixabay · ElevenLabs free · Canva free · DaVinci Resolve |
| 1 | ~$30 | ElevenLabs Starter $5 · Canva Pro $15 · CapCut Pro $10 |
| 2 — AI video | ~$55 | Kling 3.0 $7 (Avatar 2.0 included) · Veo 3.1 $20 · Seedance 2.0 (alt. to Veo) · ElevenLabs $5 · Canva Pro $15 · CapCut free |
| 3 — Avatar | ~$44 | HeyGen $24 (integra Sora/Veo/Kling inside) · ElevenLabs $5 · Canva Pro $15 |
| 4 — Scale | $150+ | HeyGen Business $89 · Runway Gen-4.5 $28 · ElevenLabs Creator $22 · n8n $20 |

| Channel | Recommended | Tier |
|---------|-------------|------|
| Landing page hero | OBS + CapCut | 0 |
| Twitter / X | CapCut | 0 |
| LinkedIn / B2B demo | HeyGen | 3 |
| YouTube tutorial | OBS + ElevenLabs + CapCut | 1 |
| TikTok / Reels | CapCut + Veo | 2 |
| Product Hunt launch | OBS + CapCut | 0 |
| Investor pitch | HeyGen + Canva | 3 |

### Image Generation

| Tool | Best for | Cost |
|------|---------|------|
| **Nano Banana 2** (Google) | Free — character consistency, image blending, integrates Veo/Seedance | Free |
| **GPT Image 1.5** | Prompt adherence, text rendering — included in ChatGPT Plus | API pay-per-image |
| **Midjourney v8.1** | Best aesthetic quality, 2K HD, editorial, 4-5x faster than v6 | $10/mo |

---

## 25. IoT / Hardware-companion stack

For apps that accompany a physical device. The hardware itself is out of scope —
this covers the software layer: connectivity, data, and dashboard.

### MQTT Broker (device communication)

```
Default → Mosquitto self-hosted (free, on existing VPS)
>10K devices or managed cloud needed? → EMQX Cloud (free up to 10 connections)
Enterprise / AWS ecosystem? → AWS IoT Core (pay-per-message)
```

| Option | When to use | Cost |
|--------|-------------|------|
| **Mosquitto** | Self-hosted on Hetzner VPS — zero marginal cost, full control | $0 (on existing VPS) |
| **EMQX Cloud** | Managed MQTT, global clusters, built-in dashboard | Free up to 10 connections / ~$15/mo small |
| **AWS IoT Core** | Enterprise, large device fleets, AWS ecosystem | $0.08/million messages |

```bash
# Docker — add to existing Hetzner VPS
docker run -d -p 1883:1883 -p 9001:9001 eclipse-mosquitto
```

### Time-series database (sensor data)

```
Default → TimescaleDB as Supabase extension (zero new infrastructure)
Dedicated analytics, high write throughput? → InfluxDB Cloud (free 30-day trial)
```

| Option | When to use | Cost |
|--------|-------------|------|
| **TimescaleDB** | Supabase extension — enable in dashboard, no new infra | Included in Supabase |
| **InfluxDB Cloud** | High-frequency sensors (>1K writes/sec), time-series queries | Free tier → $250/mo |

```sql
-- Enable in Supabase: Extensions → timescaledb
CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE TABLE sensor_readings (
  time        TIMESTAMPTZ NOT NULL,
  device_id   TEXT NOT NULL,
  metric      TEXT NOT NULL,
  value       DOUBLE PRECISION
);
SELECT create_hypertable('sensor_readings', 'time');
```

### Real-time dashboard (live data to browser)

**Default: Supabase Realtime** — already in the stack, zero additional cost.
Subscribe to sensor_readings table changes from the Next.js frontend.

```typescript
const channel = supabase
  .channel('sensor-feed')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'sensor_readings' },
    payload => updateDashboard(payload.new))
  .subscribe()
```

### Device management

```
Simple (< 100 devices, no OTA updates needed) → Supabase (devices table + RLS)
Complex (OTA updates, device groups, remote commands) → AWS IoT Core
```

### Key IoT patterns for `implementation`

- **Offline-first:** device stores data locally, syncs when connection restored
- **Last-known-good:** always show last valid reading, never blank dashboard
- **Heartbeat:** device sends ping every N seconds — if missed × 3, mark as offline
- **Commands queue:** server writes command to DB, device polls and ACKs

```bash
pnpm add mqtt                  # MQTT client for Node.js/Next.js
pnpm add @supabase/realtime-js # Already included in @supabase/supabase-js
```

---

## 26. AR / XR / Spatial

For the **Immersive / AR-XR** archetype. The decision that determines everything
else is **web or native**, and it is a distribution decision before it is a
technical one.

### The first decision: install friction vs. capability

```
Marketing AR, product visualisation, try-on, browser training?
  → WebXR — a URL, no install. Install friction kills that funnel.
Headset app, hand tracking, passthrough, room-scale, store distribution?
  → Native engine — the store IS the distribution channel.
Phone AR with heavy tracking (SLAM, image/face anchors, occlusion)?
  → Native mobile AR, or 8th Wall if it must stay in the browser.
```

Ask it as: *does the user already want this enough to install something?* Marketing
answers no; enterprise training and games answer yes.

### Web — WebXR

| Option | When to use | Cost |
|--------|-------------|------|
| **Three.js / React Three Fiber** | Default for web 3D and WebXR. R3F fits a React/Next.js stack with no context switch | $0 |
| **A-Frame** | Declarative HTML for simple scenes — fastest to a working demo | $0 |
| **8th Wall** | Browser AR with commercial-grade tracking (SLAM, image/face targets) without an app | Paid, per-project |
| **model-viewer** | One 3D model on a page with AR quick-look. Not a scene — a component | $0 |

**Start with `model-viewer` if the requirement is "see the product in the room".**
Most "we need AR" requests are that, and it is one HTML tag.

### Native — engines and SDKs

| Option | When to use | Cost |
|--------|-------------|------|
| **Unity + XR Interaction Toolkit** | The de facto standard. Quest, Vision Pro (via PolySpatial), Pico, HTC, PSVR2 from one codebase | Free tier → Pro |
| **Unreal 5.5** | Photorealistic fidelity — architectural visualisation, high-end simulation | Free → royalty |
| **visionOS + RealityKit / SwiftUI** | A first-class Vision Pro experience using windows, volumes and immersive spaces as Apple intends. **Not** a Unity port | $0 (Apple toolchain) |
| **ARKit / ARCore** | Native phone AR, deepest tracking on each platform | $0 |

**`OpenXR` is the portability layer.** Targeting it means an app built for one
headset runs on others with minimal friction instead of a rewrite. Ask for it
explicitly; it is not always the default in a project template.

### The staffing reality — put this in `viability`

A strong Unity developer can carry Quest-first with a Vision Pro port. A
first-class Vision Pro experience needs a native engineer cross-trained on
RealityKit — that is a different hire, not a ramp-up. Custom XR applications
commonly land in the **$50k–$300k+** range and ship in **3–9 months**. If the
budget assumes web-app economics, that is a `viability` finding, not a `implementation`
surprise.

### What has no good answer yet

- **Content pipeline.** 3D assets are usually the real cost and the real
  schedule risk, not the code. Decide in `architecture` who makes them and in what
  format (glTF/USDZ), and budget it separately.
- **Testing.** There is no Playwright for headsets. `testing`'s visual QA does not
  transfer — plan for device testing on real hardware and say so at the gate.

### Anti-patterns

- **Choosing a native engine for a marketing experience.** An install is a funnel
  step; if the goal is reach, WebXR wins even at lower fidelity.
- **Building a scene when a component would do** — see `model-viewer` above.
- **Ignoring performance budgets.** Dropping frames in a headset causes actual
  nausea. This is a hard constraint, not a polish item: target the platform's
  frame rate from the first prototype.
- **Assuming the 3D assets exist.** They usually do not.

```bash
pnpm add three @react-three/fiber @react-three/drei @react-three/xr
pnpm add @google/model-viewer      # single-model AR quick-look
# A-Frame:  <script src="https://aframe.io/releases/1.5.0/aframe.min.js"></script>
# Unity / Unreal / visionOS: their own toolchains, not npm
```
