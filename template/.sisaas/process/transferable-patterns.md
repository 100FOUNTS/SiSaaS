# Transferable patterns — from the harness to the product

> **For the `architecture` agent.** This is not background reading: it is the input to
> Step 5b of `ss-architecture`. Every pattern demands a recorded decision, and
> **"does not apply" is a valid and complete answer** as long as it says why.

---

## Why this file exists

SiSaaS solved a couple of dozen hard engineering problems **for itself**, and it
solved them in production, with the failures documented. That is worth more than
any list of best practices read on a blog: these are patterns that already paid
their learning cost here.

Until Sprint 14O, `ss-architecture` proposed **none** of them to the product.
It defined stack, data/API, costs and build order. The transfer was zero — not by
decision, by omission.

**What this file is NOT:** a list of things that must be done. A product carrying
a pattern it does not need is worse off than without it: complexity with no real
failure scenario. The filter is literal — *if it needs it and it is applicable*.

**The mechanism is the same as the AI-native consideration gate** (CATEDRA §65):
consider, decide, and record the decision **including the no and its reason**.
What makes this project's documentation valuable is precisely the trail of what
was discarded.

---

## The master pattern

One generates almost all the others:

> *"Telling an agent 'follow our standards' is **probabilistic** compliance.
> Wiring a linter that blocks the PR is a **deterministic constraint**."*

Swap "agent" for "user", "developer" or "external integration" and it is the same
sentence. The question that every product inherits:

**Is this written in a guide, or wired so it cannot happen?**

| In the harness | Its shape in the product |
|---|---|
| Transition Gate → exit 2 | `CHECK`, `NOT NULL`, FK in the DB — not validation in the form only |
| Scope guard blocks the Write | RLS — not "the query filters by `tenant_id`" |
| `frozen_paths` | a state machine enforced in the DB, not in the frontend |
| `check-destructive-command.js` | soft delete · confirmation on irreversible actions · limits on bulk operations |

Applies to **100%** of projects. It is not optional: it is the yardstick the
others are judged by.

---

## Catalogue

Every pattern carries **when it applies** and **when it does not**. The second
column matters as much as the first.

### P1 · Single source and silent drift

**The problem:** two editable copies of the same truth. They have already drifted
or they are going to. It is this project's recurring defect — it appeared **four
times** — and the most common product bug there is.

**Concrete shapes:** centralised constants · types generated from the DB schema
rather than hand-written · **the price defined once** · the metric defined once
in the semantic layer.

| Applies | Does not apply |
|---|---|
| Always. No known exception. | — |

**Test:** are there two places where somebody could edit the same fact?

---

### P2 · Explicit, auditable state

**The problem:** the real business state lives implicitly in loose boolean flags,
and nobody can say which transitions are valid.

**Concrete shapes:** a declared state machine with the valid transitions
enumerated · an invalid transition is **rejected**, not hidden by hiding the
button · a transition history with who and when.

| Applies | Does not apply |
|---|---|
| Orders, approvals, work orders, sales pipelines, case files | CRUD with no lifecycle — a content catalogue has no states |

**Cores:** strong in `business` and `hardware` (a production order is a state
machine with money inside it).

---

### P3 · Content-bound seal (witness manifest)

**The problem:** an approval that cannot be verified afterwards. `updated_at`
says something changed; it does not say **what was approved**.

**Concrete shapes:** a sha256 of the artefact at the moment of signing, alongside
the signer and the timestamp · re-verifiable months later.

| Applies | Does not apply |
|---|---|
| Health, fintech, legal, GDPR consent, physical product certification, anything with external audit | A product with no obligation to prove what was approved. It is cryptography nobody will ever look at |

**Cores:** close to mandatory in `hardware` (certification *is* compliance) and in
`research` (traceability of data and method).

---

### P4 · Degrade instead of block

**The problem:** an external dependency going down leaves the product unusable
when it could still serve 80%.

**Concrete shapes:** offline-first with a local queue · circuit breaker ·
fallback · last-known-good with its timestamp visible · feature flag.

**And the decision almost nobody makes explicit: fail-open vs fail-closed, case
by case.** Payments fail-closed. Analytics fail-open. Writing it in the ADR
avoids the accidental default — which is almost always the wrong one for one of
the two.

| Applies | Does not apply |
|---|---|
| IoT, mobile, anything with critical external dependencies | Internal app with no external deps. It would add complexity with no real failure scenario |

---

### P5 · Whoever verifies cannot be whoever did it

**The problem:** self-validation. The same context that produced something
approves it, and it cannot see its own blind spot.

**Concrete shapes:** the LLM judge is **not** the model that generated · tests are
not validated only by whoever wrote them (that is what mutation testing is for) ·
review in a clean context · separation of permissions: whoever requests does not
approve.

| Applies | Does not apply |
|---|---|
| Everything with `ai: true` · approval flows · anything with review | A single-person product with no approvals and no AI |

---

### P6 · What gets written but never read

**The problem:** the most transferable of them all, because in product it is
epidemic. Logs nobody looks at, analytics nobody queries, notifications nobody
opens, audit trails that exist only for the audit that never comes.

> *"The problem was never that memory was missing — it is that what gets written
> does not get read."*

**The fix is not more write capacity: it is a defined consumer, at a defined
step.** If nobody reads it at a concrete moment in the flow, do not write it — or
explicitly accept that it is forensic evidence, not a signal.

**Corollary:** most *"we need embeddings / a vector DB"* are badly framed text
search. Ask which concrete query fails today before adding a semantic retrieval
layer.

| Applies | Does not apply |
|---|---|
| Whenever the design includes logs, metrics, notifications or auditing | — |

---

### P7 · Mandatory UI states

**The problem:** mockups show the happy path and hide exactly the work that gets
underestimated.

**Concrete shapes:** every component that loads data defines **loading, empty and
error** in addition to the normal state · contrast is measured in the token, not
audited at the end.

| Applies | Does not apply |
|---|---|
| Anything with an interface | A product with no UI (pure API, data pipeline) |

---

### P8 · Correction cascade

**The problem:** changing a decision and not knowing what else was left
inconsistent.

**Concrete shapes:** an explicit map of what depends on what. Changing a price
touches tiers, billing, emails, the landing page and live contracts. Writing it
once costs a paragraph; discovering it in production costs an incident.

| Applies | Does not apply |
|---|---|
| A product with plans, prices or configurable business rules | A single-price product with no derived rules |

---

### P9 · Proportional rigour

**The problem:** applying the same process to everything, and the process getting
abandoned for being heavy exactly where it was needed.

**Concrete shapes:** not every feature deserves the same level of test · not every
customer the same onboarding · not every endpoint the same review. **Explicit, not
by omission.**

> *Skipping something on purpose is an honest decision. Approving it without
> looking is self-deception.*

| Applies | Does not apply |
|---|---|
| A product that will grow and be maintained by several people | An MVP that is one single batch of work |

---

### P10 · Requirement → test traceability

**The problem:** nobody can say why a test exists, and therefore nobody can
delete it safely.

**Concrete shapes:** global ids in the acceptance criteria, present verbatim in
the test · a matrix in both directions.

| Applies | Does not apply |
|---|---|
| Regulated, certifiable, contracted with verifiable deliverables | A throwaway prototype |

**Note:** the harness already does this for the product via `backlog` → `implementation` →
`sisaas trace`. The pattern here is whether **the delivered product** keeps the
chain after handoff.

---

### P11 · Progressive disclosure

**The problem:** loading everything up front, and the user or the maintainer
getting lost in what they do not need right now.

**Concrete shapes:** layered onboarding · documentation with pointers and an
**explicit trigger condition** · UI that reveals complexity on demand.

**The risk of the pattern, which has to be said:** if the pointer is not followed
when it should be, behaviour degrades **silently**. That is why every pointer
carries its condition, not just the link.

| Applies | Does not apply |
|---|---|
| A product with a large surface · extensive docs · onboarding | A single-screen tool |

---

## Filter by core

A starting point, not a rule. The agent decides with the project in front of it.

| Core | Start with | Almost certainly not |
|---|---|---|
| `software` | P1 · P2 · P5 · P6 | — |
| `hardware` | **P3** · P2 · P10 · P4 | P11 |
| `model` | **P5** · P6 · P1 | P2 |
| `research` | **P10** · P3 · P6 | P8 |
| `business` | P2 · P8 · P1 | P5 |
| `concept` | P1 | almost all of them — the core is validating, not building |

---

## How it gets recorded

In `docs/operations/Architecture Decisions.md`, one ADR per pattern considered:

```markdown
### ADR-0NN — [P3] Witness manifest for approvals

**Considered:** a sha256 seal of the artefact at the moment of signing.
**Applies:** yes — it is an ERP with approvals that an external audit reviews.
**Decision:** `approval_log` with the sha256 of the PDF, the signer and a timestamp.
**Accepted cost:** one column and one hash per approval.
```

```markdown
### ADR-0NN — [P4] Degraded mode

**Considered:** circuit breaker and last-known-good.
**Applies:** no.
**Why not:** internal app, no critical external dependencies. It would add
complexity with no real failure scenario. Revisit if a payment provider or an
external service gets integrated.
```

**A "no" with its reason is worth as much as a "yes".** Six months from now, the
question nobody will be able to answer is not *"why is this here?"* but *"why is
this not here?"* — and that is where somebody either adds it wrong, or discards
it when it had finally started to matter.
