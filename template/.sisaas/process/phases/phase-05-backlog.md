# `backlog` — Backlog

## Purpose

Create the complete product backlog with EARS acceptance criteria, effort estimates, dependencies, tier classification, and a formal MVP definition of done.

## Session inputs
`docs/strategy/Project Definition.md` · `docs/operations/Architecture.md` · `docs/strategy/PRD.md`

## Required backlog structure

### Epics first
Group stories before prioritizing. Standard epics: Auth & Onboarding, Core Feature, Billing & Subscription, Settings, Infrastructure. Infrastructure is non-negotiable.

### EARS acceptance criteria (per MVP story)
```
When [trigger condition], the system must [expected behavior]
If [precondition], when [trigger], the system must [response]
The system must [continuous invariant]
```
Each criterion maps 1:1 to a test assertion.

### Per-story fields
- ID (epic prefix + number)
- Priority: MVP / Post-MVP
- Tier: Free / Premium / Pro
- Effort: hours or story points
- Dependencies: story IDs that must complete first
- Acceptance criteria in EARS format
- AI/automation flag: does this story call an LLM or automate a multi-step process
  (summary, classifier, agent, n8n flow, etc.)? If yes, mark it for `/ss-solution-design`
  — that skill scopes which of the 14 harness building blocks the story needs (Full/
  Lite/skip) before it reaches `implementation`.

### 80/20 discipline
MVP = minimum that a real user would pay for. Ask for each story: "Can we launch without this?" If yes → Post-MVP. Fewer MVP stories is always better.

### Required story types
- Feature stories (user-facing)
- Technical stories (CI/CD, testing infra, env config, monitoring) — not optional
- Non-functional: performance targets, security requirements, scalability

### MVP definition of done
"The MVP is launched when stories [IDs] are done AND a real user confirms it solves their problem."

## Feature Tier Audit
For every MVP feature: which plan (Free/Premium/Pro) and why. Free = acquisition hook. Premium = upgrade incentive. Pro = power user differentiator. Every feature in exactly one tier.

## Output
`docs/operations/backlog.md` · `docs/strategy/Feature Tier Audit.md`

## Gate
Stories in named epics ✅ · EARS criteria on all MVP stories ✅ · Effort estimates ✅ · Dependencies explicit ✅ · MVP definition of done ✅ · Technical stories present ✅ · Tier Audit complete ✅ · Real user identified for UAT ✅

## Skills to activate
Primary: `ss-backlog`, `writing-plans`, `obsidian-markdown`
Conditional: `brainstorming`, `dispatching-parallel-agents`, `ss-solution-design`*

## Archetype epic templates

Loaded from `backlog` (`ss-backlog`) only when `state.json.archetype_hint` names one of
these specialty archetypes — read only the section for your archetype. The default epic
set (SaaS / Web App / Internal Tool / API / Content Platform) lives in the agent itself.

### E-commerce
```
1. Product Catalog       — browse, search, filter, product detail, variants, images
2. Shopping Cart         — add/remove, persist across sessions, quantity, apply coupon
3. Checkout & Payments   — address, shipping, payment (Stripe + LATAM), confirmation
4. Order Management      — order history, tracking, cancellation, returns
5. Inventory             — stock levels, low-stock alerts, SKU management
6. Customer Account      — signup, login, profile, saved addresses, order history
7. Admin Dashboard       — product management, order management, analytics
8. Infrastructure        — CI/CD, testing, monitoring, environment setup
```
**Key difference from SaaS:** no subscription billing — orders are one-time or repeat.
Cart persistence, shipping logic, and inventory management are core, not optional.

### Agencia / White-label
```
1. Client Onboarding     — workspace creation, invitations, initial setup wizard
2. Multi-tenant Core     — tenant isolation, organization_id on all tables, RLS policies
3. Domain & Branding     — custom domain routing, CSS variables from DB, logo upload
4. Client Dashboard      — each client sees only their data and their users
5. Billing Pass-through  — track usage per client, generate invoices or connect Stripe Connect
6. Admin (Agency)        — manage all clients, impersonate, support tools
7. Infrastructure        — CI/CD, testing, monitoring
```
**Key difference:** every feature must be scoped by `organization_id`. Test with two
separate tenants to verify isolation before marking any story done.

### IoT / Hardware-companion
```
1. Device Registry       — register device, auth token, device status (online/offline)
2. Data Ingestion        — MQTT subscriber → Supabase insert, batch handling
3. Real-time Dashboard   — Supabase Realtime subscription, last-known-good display
4. Device Commands       — command queue, device polling, ACK flow
5. Offline Sync          — local queue on device, flush on reconnect, conflict handling
6. Alerts & Monitoring   — heartbeat detection, threshold alerts, notification channels
7. Admin                 — device management, fleet overview, logs
8. Infrastructure        — CI/CD, testing, MQTT broker setup, monitoring
```
**Key difference:** offline-first is required, not optional. Every story must
account for the case where the device has no connection.

### ERP / Odoo
```
1. Module Structure      — __manifest__, models, views, security, data files
2. Core Business Object  — the main entity (sale order, project, employee, etc.)
3. User Roles & Access   — ir.model.access.csv, record rules, groups
4. Workflows & States    — state machine for the core object (draft→confirmed→done)
5. Reporting             — QWeb reports, dashboard views, pivot tables
6. External Integration  — RPC from Next.js or mobile, webhook triggers
7. Data Migration        — import from current system (CSV or API)
8. Infrastructure        — Docker deployment, backup, Nginx config
```
**Key difference:** stories map to Odoo concepts (models, views, wizards) not
React components. Test in a real Odoo 19 instance, not mocks.

### Dashboards / Data platform
```
1. Source Connections    — one story per source: auth, incremental sync, backfill
2. Warehouse & Schema    — landing/staging/marts layers, naming, partitioning
3. Transformations       — one story per dbt model group, each WITH its tests
4. Metric Definitions    — the semantic layer: each metric defined ONCE, with owner
5. Dashboards            — one per decision someone actually has to make
6. Freshness & Alerting  — SLA per dataset + alert when a sync or model fails
7. Access Control        — who sees which rows; row-level security if multi-tenant
8. Infrastructure        — orchestration, CI for dbt, environment separation
```
**Key differences:**
- **Every transformation story ships its dbt tests** (not null, unique,
  referential integrity, accepted values). An untested model is not done — this is
  the data equivalent of the tests-first rule.
- **Metric definitions are stories, not documentation.** Five dashboards each
  defining "active user" differently is worse than no dashboard.
- **Every dataset carries a freshness SLA.** A dashboard whose timestamp nobody
  trusts is decoration.
- **Start each dashboard story from the decision it supports**, not from the chart
  type. "Finance needs to decide X weekly" — if no decision, cut the story.

### Immersive / AR-XR
```
1. Scene Foundation       — camera/rig, lighting, coordinate space, comfort settings
2. Asset Pipeline         — source → optimised glTF/USDZ, LOD, texture budget
3. Core Interaction       — the one thing the user came to do (place, inspect, train)
4. Tracking & Anchoring   — surface/image/face anchors, occlusion, drift handling
5. Comfort & Accessibility— locomotion options, seated mode, motion-sickness mitigation
6. Performance Budget     — frame rate as a hard target, per scene
7. Onboarding             — first 30 seconds: how the user learns to use their hands
8. Distribution           — URL (WebXR) or store submission + review requirements
```
**Key differences:**
- **Frame rate is an acceptance criterion, not a polish item.** Dropped frames in
  a headset cause actual nausea. Every scene story states its frame target and is
  not done until it holds on the target device.
- **Asset stories are separate from code stories** and usually dominate the
  schedule. If the 3D assets do not exist, that is the critical path.
- **Test on real hardware.** No emulator reproduces tracking, comfort or hand
  ergonomics — say so at the `testing` gate rather than claiming coverage.
- **Onboarding is a story, not a nicety.** Users do not know how to use their
  hands in a new spatial UI; the first 30 seconds decide whether they continue.
