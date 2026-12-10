---
phase: backlog
generated_by: ss-backlog
---

# Backlog

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

## MVP Definition of Done

> The MVP is launched when the following stories are complete AND a real user (not the founder) has confirmed the product solves their original problem:
>
> Stories: [list story IDs]

---

## Epic: Auth & Onboarding

### [AUTH-01] User signs up with email and password
**Priority:** MVP | **Tier:** Free | **Effort:** Xh | **Dependencies:** none

**Acceptance criteria:**
- When [condition], the system must [behavior]
- When [condition], the system must [behavior]

---

## Epic: Core Feature

### [CORE-01] [Story title]
**Priority:** MVP | **Tier:** [Free/Premium/Pro] | **Effort:** Xh | **Dependencies:** [story IDs]

**Acceptance criteria:**
- When [condition], the system must [behavior]

---

## Epic: Billing & Subscription

### [BILLING-01] User upgrades to paid plan
**Priority:** MVP | **Tier:** Premium | **Effort:** Xh | **Dependencies:** AUTH-01

**Acceptance criteria:**
- When [condition], the system must [behavior]

---

## Epic: Infrastructure

### [INFRA-01] CI/CD pipeline
**Priority:** MVP | **Tier:** N/A | **Effort:** Xh | **Dependencies:** none

**Acceptance criteria:**
- When a PR is opened, the system must run all tests automatically
- When tests fail, the system must block the merge

### [INFRA-02] Error monitoring
**Priority:** MVP | **Tier:** N/A | **Effort:** Xh | **Dependencies:** none

**Acceptance criteria:**
- When an unhandled error occurs in production, the system must notify via Sentry within 60 seconds

---

## Post-MVP Stories

<!-- Stories not in the MVP scope — add here for future planning -->

---

<!--
## MVP BACKLOG RECONCILIATION

**Reconciled on:** [date]
**Reconciled by:** [founder name]
**Frozen:** `state.json.backlog_state` is the answer — `reconciled` until the Transition Gate is
signed, `frozen` from that moment (`sisaas gate approve --phase transition` stamps it).
**Do not restate it here, and do not come back to edit this line.** This block is inside
`refinement`'s signature, and the Transition Gate's FIRST criterion is `sisaas gate verify`
exit 0: editing it to record the freeze is what breaks the gate that performs the freeze.

The following stories constitute the complete MVP scope.
No new story enters the MVP without the Change Process, approved by the founder.

**MVP stories:** [list of story IDs]

**Explicitly NOT in the MVP:** [list, with the one-line reason each was deferred]
-->
