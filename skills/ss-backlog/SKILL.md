---
name: ss-backlog
description: >
  Write, import, or refine a product backlog with EARS user stories, epic grouping,
  effort estimates, dependencies, and tier classification using the product's own
  pricing tiers (Free/Premium/Pro only as fallback when no pricing model exists).
  Three modes: CREATE from a product description, IMPORT from Jira/Linear/Notion/plain text
  (normalizes to SiSaaS format), REFINE an existing backlog (reprioritize, split epics,
  add missing EARS criteria, fix tier assignments).
  Trigger: "write stories", "create backlog", "define features", "phase 5", "user stories",
  "refine backlog", "improve backlog", "I have a backlog", "import from Jira/Linear/Notion",
  "backlog from another tool", "already have stories", "need to clean up my backlog",
  "tengo un backlog", "refinar backlog", "limpiar backlog".
model: sonnet
standalone: true
---

# Skill: SS Backlog

## Step 0 — Detect mode

Read the context and pick one mode:

- **create** — No backlog exists yet; user describes a product or feature set
- **import** — User has an existing backlog in another format (Jira export, Linear CSV, Notion table, bullet list, plain text) and wants it normalized
- **refine** — User has a `backlog.md` (or pasted SiSaaS-format backlog) and wants to improve it

If unclear, ask: "¿Tenés un backlog existente o necesitás crear uno desde cero?"

---

## Mode: CREATE

*From product description to structured backlog.*

### Epic structure first
- Group stories into epics before writing individual stories
- Every story belongs to exactly one epic
- Standard epics: Auth & Onboarding, Core Feature, Billing & Subscription, Settings, Infrastructure
- Infrastructure epic is non-negotiable — CI/CD, monitoring, and test infra are MVP stories

### EARS notation for acceptance criteria
Every MVP story must have acceptance criteria in EARS format (IEEE 2009):

```
When [trigger condition], the system must [expected behavior]
If [precondition], when [trigger], the system must [response]
The system must [continuous invariant — always true]
```

Each criterion maps 1:1 to a test assertion. Ambiguous criteria = untestable = not acceptable.

### 80/20 discipline
- MVP = the minimum that a real user would pay for
- If a story can wait until after first paying customer, it is Post-MVP
- Default: fewer MVP stories is better than more
- Ask: "Can we launch without this?" — if yes → Post-MVP

### Stage 0 — cut against the costliest unknown, not against the feature list

**Before any epic, ask whether there is an assumption that would make the whole thing pointless
if it is wrong, and whether it has any evidence behind it.** If it has none, **the MVP is not
where the work starts.** A Stage 0 goes above it: the cheapest thing that produces evidence on
that assumption, with its own entry trigger and an exit threshold **fixed before it runs**.

**The 80/20 rule above is necessary and not sufficient**, and the gap between them is expensive.
"The minimum a user would pay for" optimises the *feature list* and says nothing about *whether
anyone will pay at all*. A real project cut a clean, disciplined 37-story MVP — 328 hours, plus a
legal bill that consumed up to 100% of declared capital — and every hour of it was committed
**before** its highest-scoring risk received a single piece of evidence. The plan had four
stages, and all four were *after* the MVP: it staged its expansion and never staged its
validation.

What that Stage 0 needed was a landing page, one sample deliverable made by hand, and five
conversations. Tens of hours against 328, and in the worst outcome it saves the entire budget.

**What makes one real, and it is easy to fake:**
- It **resolves** the assumption. If it can come back "inconclusive", it is not the experiment.
- Its **threshold is written before it runs.** A result interpreted afterwards is a
  rationalisation, not evidence.
- It is **cheap against what it protects.** A third of the MVP's cost is not a validation stage,
  it is the first slice of the build wearing the label.
- It **does not need the product to exist.** If it does, the cheap version has not been found —
  a hand-made artifact and real conversations usually beat anything shippable.

**If there is no unresolved fatal assumption, say so explicitly and skip it.** A Stage 0 invented
to satisfy a checklist spends the founder's calendar to learn nothing.

### Effort estimation
- Use hours for small teams (1–2 devs)
- Include: implementation + tests + code review
- Never estimate 0 hours; technical stories often take longer than feature stories

### Feature Tier Audit rules
- Tier names come from **this product's own pricing model**; use Free/Premium/Pro only as
  the fallback when no pricing model exists (same rule as IMPORT Step 3)
- Whatever the names, three roles must be answered:
  - Acquisition-hook tier (usually free): enough value to create an account, not enough to stop needing more
  - Upgrade-incentive tier: the feature that makes free users pay
  - Top-plan differentiator: for power users or teams
- Every feature in exactly one tier; never put the core value proposition in the free tier

---

## Mode: IMPORT

*Normalize an existing backlog from any format into SiSaaS format.*

The goal is to preserve the original intent while adding the structure needed for implementation. Don't rewrite what already makes sense — add what's missing.

### Step 1 — Ingest
Accept any format: Jira CSV/text, Linear export, Notion table, plain bullet list, free-form text.
If the backlog hasn't been shared yet, ask the user to paste it or share the file.

### Step 2 — Parse and map
For each item, extract what's there:
- Title (required)
- Epic/category (infer from context if missing)
- Priority/status (map to MVP / Post-MVP / Won't do)
- Any existing acceptance criteria (keep if already good)

### Step 3 — Normalize to SiSaaS format
For each story:
1. Assign an ID (EPIC-NN format)
2. Classify tier using this product's own tier names from `definition`, not a default set — explain the reasoning
3. Estimate effort if missing — mark as `[estimated]`
4. Write EARS acceptance criteria (minimum 2 per MVP story)
5. Identify dependencies with other stories

### Step 4 — Gap report
After normalizing, flag:
- Stories too vague to write acceptance criteria → list specific questions for the founder
- Stories too large (an epic masquerading as a story) → split recommendation
- Duplicate or overlapping stories
- Missing standard stories (no auth, no billing, no infrastructure epic)

Output two files:
- `backlog.md` — normalized in full SiSaaS format
- `import-gap-report.md` — issues to resolve before starting implementation

---

## Mode: REFINE

*Improve an existing backlog — surgical changes, not a rewrite.*

The original backlog represents decisions the founder already made. The job is to make it implementable, not to second-guess the product direction.

### Step 1 — Read the backlog
Read `backlog.md` or accept pasted content. Identify issues without touching anything yet.

### Step 2 — Audit for issues
Check for:
- Stories without EARS acceptance criteria → write them
- Epics with more than 8 MVP stories → split candidate
- MVP stories that should be Post-MVP (scope creep) → flag with reasoning
- Post-MVP stories that are actually hard blockers → flag
- Tier misclassification → correct with explanation
- Stories with implicit dependencies not made explicit → add
- Missing standard stories (CI/CD, monitoring, auth, billing) → add

### Step 3 — Write `refine-plan.md` before touching anything

Write this file first — before changing a single story:

```markdown
# Refine Plan — [Project Name]
Date: [date]

## What will change

### Acceptance criteria to write
- [Story title] — reason: [why current criteria are not EARS]
...

### Epics to split
- [Epic name] ([N] MVP stories → recommend split into [2 epics])

### MVP → Post-MVP moves
- [Story title] — reason: [why it can wait]
...

### Post-MVP → MVP moves
- [Story title] — reason: [why it's actually blocking]
...

### Tier corrections
- [Story title]: was [X] → should be [Y] — reason: [why]
...

### Missing stories to add
- [Story title] — reason: [why it was missing]
...

## What will NOT change
[N] stories are correct as-is and will be preserved with their original IDs and wording.
```

Then ask: "¿Aplicamos todos los cambios o querés ajustar alguno antes?"

### Step 4 — Apply only what was approved
Preserve all other stories exactly as they were — same wording, same order, same IDs.

Output three files:
- `refine-plan.md` — the plan (written in Step 3, before any changes)
- `backlog.md` — refined version
- `refine-changelog.md` — every change with before/after and reason

---

## Story format (all modes)

```markdown
**ID:** AUTH-01
**Title:** User signs up with email and password
**Epic:** Auth & Onboarding
**Priority:** MVP
**Tier:** Free (required to use the product)
**Effort:** 4h
**Dependencies:** none
**AI:** false

**Acceptance criteria (EARS) — each carries its global requirement id:**
- **[AUTH-01-R1]** When a user submits a valid email and password, the system must create an account and redirect to onboarding
- **[AUTH-01-R2]** When a user submits an already-registered email, the system must display "Email already in use" without revealing the password
- **[AUTH-01-R3]** When a user submits a password shorter than 8 characters, the system must display "Password must be at least 8 characters"
- **[AUTH-01-R4]** The system must send a verification email within 60 seconds of signup
```

Two fields the `backlog` agent mandates and downstream tooling consumes:
- **Requirement ids are global** — `AUTH-01-R1`, never a bare `R1`. `implementation`'s
  `requirements.md` inherits them verbatim and `sisaas trace` compares the two sets.
- **`AI:`** — `true` when the story's runtime behaviour depends on non-deterministic model
  output (LLM call, classifier, semantic search, agent); `false` otherwise, including
  stories that merely touch an AI feature. Carried into `specs/feature_list.json` as
  `"ai": true|false`. When unsure, mark `true`.

## Feature Tier Audit format (all modes)

```markdown
| Feature | Tier | Why |
|---------|------|-----|
| Basic search | Free | Acquisition hook — without search the product is unusable |
| Advanced filters | Premium | Upgrade incentive — power users need this daily |
| API access | Pro | Team differentiator — only developers need this |
| Export to CSV | Premium | High perceived value, low implementation cost |
```

## MVP Definition of Done (all modes)

```markdown
The MVP is launched when:
- Stories AUTH-01 through AUTH-03 are done
- Stories CORE-01 through CORE-05 are done
- Stories BILLING-01 through BILLING-02 are done
- Stories INFRA-01 through INFRA-03 are done
- A real user (not the founder) has completed the main flow end-to-end
```

## Anti-patterns (all modes)

- ❌ Stories without EARS acceptance criteria — "user can log in" is not a criterion
- ❌ All features in MVP — scope creep starts in the backlog
- ❌ Skipping infrastructure stories — CI/CD and monitoring are not optional
- ❌ Ambiguous tier assignments — every feature has exactly one tier
- ❌ Effort estimates without testing time
- ❌ No explicit story dependencies — hidden dependencies cause blocked sprints
- ❌ Import mode rewriting stories from scratch — preserve original intent, add structure
- ❌ Refine mode replacing the entire backlog — surgical changes only
