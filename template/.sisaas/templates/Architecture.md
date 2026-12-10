---
phase: architecture
generated_by: ss-architecture
---

# Architecture

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## Archetype

**Classification:** <!-- SaaS/Web App · Marketing Site · Mobile App · API/Backend · Internal Tool · Content Platform -->
**Reason:** <!-- why this archetype fits -->

---

## Design System

**Component library:** <!-- shadcn/ui / Radix / MUI / Chakra / other -->
**Color palette:** <!-- primary, neutral, semantic tokens -->
**Typography:** <!-- font family + scale -->

---

## Stack

| Layer | MVP | Scale (3–5 years) |
|-------|-----|-------------------|
| Frontend | | |
| Backend | | |
| Database | | |
| Auth | | |
| Payments | | |
| Email | | |
| File storage | | |
| AI/ML | | |
| Deploy | | |
| CI/CD | | |
| Monitoring | | |
| Analytics | | |

---

## Mobile Strategy

<!-- web-only / PWA / React Native / Expo — with rationale -->

---

## Data Schema (draft)

### Main entities

```
[Entity] {
  id: uuid
  created_at: timestamp
  ...
}
```

### Relationships

```
[Entity A] → [Entity B]: [relationship type]
```

---

## API Design

**Style:** REST / GraphQL
**Auth:** JWT via [provider]

### External APIs required
| API | Purpose | Monthly cost estimate |
|-----|---------|----------------------|
| | | |

---

## Monthly Cost Estimate

| Service | 0 users (dev) | 100 users | 1,000 users |
|---------|---------------|-----------|-------------|
| | $0 | | |
| **Total** | $0 | | |

**Runway check:** Monthly cost at 100 users = [X]% of monthly runway (must be ≤ 20%)

---

## Environment Variables

```
# Database
DATABASE_URL=
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Auth
NEXTAUTH_SECRET=
NEXTAUTH_URL=

# Payments
STRIPE_SECRET_KEY=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
STRIPE_WEBHOOK_SECRET=

# Email
RESEND_API_KEY=

# Monitoring
NEXT_PUBLIC_SENTRY_DSN=
SENTRY_AUTH_TOKEN=
NEXT_PUBLIC_POSTHOG_KEY=

# AI
[AI_PROVIDER]_API_KEY=
```

---

## Branching Strategy

**Strategy:** trunk-based / git flow
**Main branch:** main
**Deploy trigger:** push to main

---

## Security Decisions

**Auth strategy:** 
**RLS:** enabled on all tables with user data
**Sensitive data:** [how it's handled]
**Secrets:** never committed — always via environment variables

---

## Build Order

Stories that must be completed first because they unblock all others:

1. <!-- story ID + title -->
2. <!-- story ID + title -->
3. <!-- story ID + title -->
4. <!-- story ID + title (optional) -->
5. <!-- story ID + title (optional) -->

---

## Rollback Plan

<!-- How to roll back if something fails in production — must be documented before `implementation` -->
