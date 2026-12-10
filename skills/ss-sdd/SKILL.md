---
name: ss-sdd
description: >
  The standalone form of the SDD cycle, for any feature outside the harness's
  own `implementation`. In a project running the full harness (gates signed, `implementation`
  reached), ss-spec-author/ss-implementer/ss-mutation/ss-reviewer govern — do
  not use this skill there. In every other repo it applies, INCLUDING a
  project /ss-audit just initialized (its Project Audit.md backlog is this
  skill's Step 0). EXPLORE what the story touches, PROPOSE approach, SPEC
  requirements and design, IMPLEMENT tests-first, MUTATE to verify the tests
  catch bugs, VERIFY with independent review.
  Trigger: "implement feature", "build story", "code this", "spec and build".
model: sonnet
standalone: true
---

# Skill: SS SDD (Spec-Driven Development)

## Step 0 — Check for existing audit backlog (do this first)

If `Project Audit.md` exists in the project root:
- Read the "Recommended continuation backlog" section
- That backlog IS the story source — use it instead of deriving stories from scratch
- Start with Story 1 (highest priority) unless the founder specifies otherwise
- Do NOT re-run discovery or re-define stories that are already specified

If `Project Audit.md` does not exist: proceed normally — the founder describes the feature to build.

## Trigger conditions

Activate this skill when:
- Building any feature in a codebase that is NOT a SiSaaS project
- Writing spec files (requirements.md, design.md, tasks.md) before touching code
- Implementing a story or task following an approved spec
- Reviewing an implemented story as an independent reviewer

**This is the standalone form of the SDD cycle.** The boundary is whether the
project is RUNNING the harness's `implementation` — not whether a `state.json` exists.
In a project working through the phase flow (gates signed, `implementation`
reached), the `implementation` agents govern: do not activate this skill there. In any
other repo it applies — no `state.json` required — **including a project that
`/ss-audit` just initialized**: audit writes `state.json` with
`project_source: existing` and chains here deliberately, which is what Step 0
above exists for. (Until 2026-08-22 this paragraph said "inside a SiSaaS
project, never" — a rule that outlawed the exact handoff ss-audit's own text
promises, because audit's `state.json` made its target project "a SiSaaS
project" the moment it chained.)

## Patterns and rules

### The 7-phase SDD flow — never skip phases
```
EXPLORE → PROPOSE → SPEC → DESIGN → IMPLEMENT → MUTATE → VERIFY
                      ↑                                     ↑
               human approval gate                  human approval gate
```

The harness does not allow jumping directly to code.

### EXPLORE — understand before proposing
- Read the codebase files relevant to the story
- Map: what will change, what must NOT change
- Follow existing patterns — never invent a new pattern when one already exists
- Output: brief exploration summary (not spec files)

### PROPOSE — cheap redirect point
- High-level approach before going deep into design
- Present to human and wait for feedback
- Redirecting here costs minutes; redirecting after implementation costs hours

### SPEC — EARS notation only
Each requirement must follow one of these forms:
```
When [trigger], the system must [behavior]
If [precondition], when [trigger], the system must [response]
The system must [invariant]
```
- No ambiguous language ("should", "might", "ideally")
- Each requirement maps directly to one test assertion
- Give every requirement a GLOBAL id — `[STORY-ID-Rn]`, e.g. `AUTH-001-R1`, never a
  bare `R1`. The same literal id appears in the scenario name and the test
  (`// covers AUTH-001-R1`) so `sisaas trace` can link the three with a plain grep

### DESIGN — explicit scope boundary
- List files to CREATE (new files)
- List files to MODIFY (existing files and what changes)
- List files that MUST NOT be modified (the guard rails)
- Forbidden files list is as important as the allowed list

### IMPLEMENT — strict TDD, evidence required
```
1. Write test → run it → must be RED (show output)
2. Write minimal code → run test → must be GREEN (show output)
3. Refactor if needed → run tests → still GREEN
4. Move to next requirement
```
- Never declare "done" without showing actual test output
- Never skip the red phase — tests must fail first
- Never write code outside the scope of design.md

### MUTATE — verify the tests catch bugs
- After all tests are green, inject controlled faults with the stack's tool
  (Stryker for TS/JS, mutmut for Python, go-mutesting for Go)
- Score ≥ 80% proceeds to VERIFY; 100% required for auth, billing, and permission logic
- Survivors route back to IMPLEMENT with the specific list — add tests that kill them. ONE
  round: still under the threshold after the re-run, hand the survivors to the human instead
  of looping
- Equivalent mutations (log strings, unobservable reorderings) are documented with
  the reason, not chased

### VERIFY — independent review
(The flow declares seven phases and "never skip phases" — and until 2026-08-22 this
heading did not exist: VERIFY's content hung as bullets inside MUTATE, so a reader
following the structure skipped the independent-review phase in the skill that
mandates it.)
- Reviewer is a separate agent in a clean session
- Reviewer runs tests themselves — never trusts implementer's output
- Reviewer checks: requirement traceability, scope compliance, conventions
- Reviewer reads the change as committed (`git diff <base>..<head>`), never the working tree
- A test this change broke: FAIL, document the blocker, no fixes by the reviewer. A test that
  is also red at the base commit is pre-existing — report it; it does not fail this change
- After a FAIL: ONE correction of the blocking findings, re-checked by the reviewer; what is
  left after it goes to the human — never a second round

### Change size management
- Story generates > 1000 lines of changes → STOP
- Propose splitting strategy: chained PRs, feature flags, increments
- Never generate a change so large it cannot be reviewed by a human in 30 minutes

## Code examples

### requirements.md structure
```markdown
# Requirements: [story title]

**[SIGNUP-001-R1]** When the user submits a valid email, the system must send a confirmation email within 60 seconds
**[SIGNUP-001-R2]** When the user submits an invalid email format, the system must display "Invalid email address" inline
**[SIGNUP-001-R3]** If the email is already registered, when the user submits, the system must display "Email already in use"
**[SIGNUP-001-R4]** The system must never expose whether an email exists in the database in error messages
```

### design.md structure
```markdown
# Design: [story title]

## Files to CREATE
- `src/lib/email/send-confirmation.ts` — sends confirmation email via Resend

## Files to MODIFY
- `src/app/api/auth/signup/route.ts` — add email validation + confirmation trigger

## Files that MUST NOT be modified
- `src/lib/supabase/client.ts` — auth client, shared across the app
- `supabase/migrations/` — migrations are immutable once applied

## Key functions
### `sendConfirmationEmail(email: string): Promise<void>`
Calls Resend API, throws on failure, logs success.
```

### tasks.md structure
```markdown
# Tasks: [story title]

- [ ] T1. Write failing test: sendConfirmationEmail sends to correct address
- [ ] T2. Run test — confirm RED: "sendConfirmationEmail is not defined"
- [ ] T3. Implement sendConfirmationEmail in send-confirmation.ts
- [ ] T4. Run test — confirm GREEN
- [ ] T5. Write failing test: signup route calls sendConfirmationEmail on valid email
- [ ] T6. Run test — confirm RED
- [ ] T7. Update signup route to call sendConfirmationEmail
- [ ] T8. Run test — confirm GREEN
- [ ] T9. Run full test suite — all tests must pass
- [ ] T10. Update .sisaas/progress/history.md
```

## Anti-patterns

- ❌ Skipping EXPLORE — writing specs for code you haven't read
- ❌ Skipping PROPOSE — the human should approve the approach before you design it
- ❌ Vague requirements ("the system should work correctly") — untestable, not acceptable
- ❌ design.md without the forbidden files list — the guard rails are essential
- ❌ Skipping the RED phase — tests must fail before you write implementation code
- ❌ Implementer self-reviewing — structural conflict of interest
- ❌ Reviewer declaring pass without running tests
- ❌ Stories > 1000 lines without splitting
