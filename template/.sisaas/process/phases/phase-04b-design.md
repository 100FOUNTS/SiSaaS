# `design` — Design System & Brand

**Agent:** `ss-design` · **Gate key:** `design` · **Model:** Sonnet
**Input:** `docs/strategy/PRD.md` · `docs/operations/Architecture.md` · `docs/operations/Architecture Decisions.md` (**read-only** — that file is sealed when the `architecture` gate is signed)
**Output:** `docs/strategy/Brand Guidelines.md` · `docs/operations/Design System.md` · `docs/operations/Design Decisions.md` · wireframes in `.sisaas/progress/design/flows/`

> **Design ADRs go in `Design Decisions.md`, never appended to `Architecture Decisions.md`.**
> `architecture` seals its file with sha256 at its gate and `design` runs after it, so an
> append — a correct action, instructed by this very phase until 2026-08-11 — made
> `sisaas gate verify` fail on a document nobody had corrupted. Re-sealing by agent was not
> the answer either: it would replace a human witness with a machine one over ADRs that
> human never read.

---

## Why it exists

Design was previously split across three places, in an order that could not work:

| Where | What | Problem |
|---|---|---|
| `architecture` | "design system decision (component library + palette + typography)" | Required the palette **four phases before** the brand existed |
| `marketing` | `Brand Guidelines.md` — palette, typography, voice | Arrived after `architecture` had already frozen a system, and after `backlog` wrote the backlog |
| `implementation` STEP 1.5 | 3-4 HTML mockup variants per story | No system to derive from, so each story reinvented the look |

`architecture`'s agent explicitly said *"Leave the design system undefined — it is an
architecture decision, changing it mid-build is expensive"*, and then the values it
needed showed up in `marketing`. That is an inverted dependency, and the correction
cascade would fire on it in every project with a UI.

`security`'s `Lighthouse Accessibility ≥ 90` had the same shape: accessibility audited
at the end of the harness, when fixing a contrast decision means re-touching every
component.

**This phase is not an addition.** `Brand Guidelines.md` moved here out of `marketing`,
which keeps GTM strategy and launch content. Net phase count unchanged.

---

## Numbering

It is 4.5, not 5, because renumbering 5–16 would break every gate key, document
reference and `--from-phase` invocation in existing projects.

- `state.json.current_phase` → `4.5`
- Gate key → `phase_04b`
- CLI accepts `--phase 4b` or `--phase 4.5`
- `sisaas init --from-phase 5` (or later) marks `phase_04b` skipped automatically

Anything converting between the two goes through `phaseGateKey` / `gateKeyToPhase` /
`parsePhaseArg` / `nextPhase` in `cli/src/lib/state.ts` — never `parseInt`, which
turns `"4.5"` and `"04b"` into `4` and silently collides with `architecture`.

---

## When to skip it

Legitimately skippable — record the reason:

- The product has no UI surface (`archetype: API/Backend` with no dashboard)
- `core: concept` — throwaway validation prototypes should not carry a design system
- An existing brand and design system already exist and are documented (still run
  the phase, but Step 1 documents rather than invents)

`sisaas phase skip 4b`

---

## The six steps

1. **Brand identity** — palette with hex, typography, voice/tone, logo direction.
   Document an existing brand rather than inventing a competing one.
2. **Design tokens** — colour, type scale, spacing scale, radius, shadow, motion.
   Every text colour pair carries its **measured contrast ratio**. This is where
   accessibility becomes a design constraint instead of a `security` finding.
3. **Component inventory and states** — only what the PRD flows need. Every
   component defines default · hover · focus · active · disabled · **loading ·
   empty · error · success**. The last four are the ones that get skipped and then
   invented inconsistently per story.
4. **Wireframes** for the 3 critical PRD flows — low fidelity, structure only.
   Finds missing states and dead ends when a fix costs minutes.
5. **`DESIGN.md`** via `impeccable` if installed — optional, never blocks the gate.
6. **ADRs** — component library, palette direction, type choice, mobile-first call.
   These become the "Design preference" ADRs that `implementation` STEP 1.5 reads.

---

## What changes downstream

| Phase | Before | After |
|---|---|---|
| **4** | Decided palette + typography + library | Decides the **technical** constraint only (library, styling approach, rendering) |
| **5** | — | Unchanged, but stories are written against a known component inventory |
| **8** | Generated `Brand Guidelines.md` as Step 1 | **Reads** it. A brand change needed by GTM is a correction to 4.5, not a silent rewrite |
| **11 STEP 1.5** | 3-4 variants exploring layout *and* colour *and* type | 2-3 variants exploring **layout and hierarchy only**, all on the same tokens. Must render loading/empty/error states |
| **13** | Accessibility audited at the end | Still audited, but against a system where contrast was decided at token level |

---

## Per-core scope

| Core | Scope |
|---|---|
| `software` | Full — the product UI |
| `hardware` | Companion app UI + device-side interaction if it has a display. Physical industrial design is out of harness scope |
| `model` | Product surface around the model, **plus** the states only probabilistic systems have: low-confidence, no-result, partial/streaming, and how the user corrects a wrong answer |
| `research` | Minimal brand. The real deliverable is figure/chart conventions and a plotting standard so results are comparable |
| `business` | Digital-presence surface — site, dashboards, internal tools |
| `concept` | **Skip** |
