---
phase: architecture
generated_by: ss-architecture
updated_by: correction cascade (any phase)
---

# Architecture Decisions

## Brief

> ≤2 KB. State: what this document concluded (its 3–5 load-bearing conclusions,
> with figures and evidence grade), what it needs from downstream, and — on a
> re-run — what changed. This is the only section a later phase is required to read.

Append-only log of architecture decisions. Each entry is immutable — if a decision
changes later, add a new entry that supersedes the old one (link back to it),
never edit or delete a past entry.

`architecture` seeds this file with one ADR per major stack decision (frontend, backend,
database, auth, payments, design system, deploy). After that, any correction that
touches architecture (`sisaas correct --phase 4 ...` or a cascade into `architecture`)
appends a new ADR here.

---

## ADR-001: <!-- short title, e.g. "Use Supabase for database + auth" -->

**Date:** <!-- YYYY-MM-DD -->
**Status:** Accepted
**Context:** <!-- what problem or decision point this addresses -->
**Considered:** <!-- the options actually weighed, INCLUDING the AI/LLM-based one — see note below -->
**Decision:** <!-- what was decided -->
**Why not the alternatives:** <!-- one line per rejected option -->
**Consequences:** <!-- trade-offs, what this enables, what it constrains -->

---

<!-- Next entry: ## ADR-002: ... -->

---

## Note on the `Considered:` line

`Considered:` exists to catch **omission**, not to push any particular answer.

An agent designing a solution reaches for the patterns it has seen most, which are
deterministic and CRUD-shaped. The AI/LLM-based option frequently never gets
*evaluated* — not because it lost the comparison, but because nobody ran it. This
line forces the comparison to happen and be recorded.

It is **not** a mandate to use AI. "Considered an LLM-based extractor; rejected —
the input is a fixed CSV schema, a parser is cheaper, deterministic and testable"
is a complete, correct, passing answer. So is "N/A — static marketing page".

The reverse failure is equally real and already documented in this harness: adding
a service to the MVP stack "for future scale" without a story that requires it
(see the MVP stack self-check in `architecture`). Adding AI because it sounds modern is
that same anti-pattern with a different noun. Both directions need a reason.

**Rule of thumb:** if removing the AI from a decision leaves the product working
fine, that is not a defect — it means the AI was decoration. Record it and move on.
