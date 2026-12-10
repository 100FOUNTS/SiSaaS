---
name: ss-run
description: >
  Execute a SiSaaS phase — run, continue, or start a specific phase by name.
  Enforces gate checks, handles degraded mode and phase-jump. In standalone
  mode (no state.json) invokes phase skills directly on any codebase.
  Trigger: "run <phase name>", "continue", "next phase", "proceed", "resume building".
model: sonnet
standalone: false
---

# Skill: SS Run — Run a SiSaaS Phase

## Trigger conditions

Activate this skill when:
- User says `/ss-run` or `/ss-run <phase name>`
- User says "run <phase name>" (e.g. "run market"), "continue", "next phase"
- User says "resume" or "what's next" in a SiSaaS project
- User opens a new session in a SiSaaS project directory

**Two modes:**

| Mode | Trigger | Requires |
|------|---------|----------|
| **Full mode** | `state.json` found in current dir | SiSaaS project with gates and state machine |
| **Standalone mode** | No `state.json` | Just invoke the phase skill directly |

**Standalone mode** — if `state.json` is NOT found:
- Do NOT require a SiSaaS project
- Ask the user: "Which phase pattern do you want to apply?"
- Invoke the corresponding phase skill directly (no gate check, no state):
  - "SDD / code a feature" → invoke `ss-sdd`
  - "choose a stack" → invoke `ss-architecture`
  - "write stories" → invoke `ss-backlog`
  - "research competitors" → invoke `ss-market-research`
  - "security audit" → invoke `ss-security` · "SEO audit" → invoke `ss-seo`
- These skills work on any codebase with no setup required

## Execution

### Step 1 — Read state

Read `state.json` from the current directory. Extract:
- `current_phase`
- `start_phase`
- **`gate_mode`** — `human` · `assisted` · `auto` (`supervised` is the pre-2026-10-04 name of `human`). **This axis governs Step 6.**
  It was missing from this list, and from this whole skill, until 2026-08-12: the skill drove
  every phase of Harness 1 while blind to the field that decides who signs. A founder running
  `auto` had to correct the same behaviour three times in one session before anyone looked.
- **`rigor`** — `reduced` · `light` · `full`. Decides which phases run at all (`reduced`
  runs 8) and which agents apply their "If rigor is reduced or light" section. Same class
  of omission as `gate_mode` above — patched field by field until 2026-08-22, when the
  class was: this list must carry every axis that changes behaviour, not the last one
  that bit.
- **`core`** — `software` (default) · `hardware` · `model` · `research` · `business` ·
  `concept`. A non-software core makes eight phases read their core's column in
  `.sisaas/process/cores.md`; a skill blind to it drives a hardware project down the
  software column.
- `archetype_hint` and `story_risk_default` — pass through to the phase agent; they change
  `architecture` classification and the `implementation` cycle depth respectively.
- `skipped_tools`
- `missing_keys`
- `gates` — identify the first gate that is not "approved" or "skipped"

Also read `.sisaas/progress/current.md` to recover context from the last session.

### Step 2 — Determine which phase to run

```
If user specified a phase name:
  → Run that phase (validate it is not earlier than start_phase in PHASE_ORDER —
    `sisaas status` shows where the project is; never compute order yourself)
  → If the user typed a legacy number, translate it to the name and confirm

If user said "continue" or "next phase" or "resume":
  → Find current_phase from state.json (a name, e.g. "market"; legacy projects
    may still hold a number — migrateGateKeys/the CLI translate on read)
  → Verify the previous gate is "approved" or "skipped"
  → Run current_phase

If user said "what's next":
  → Read state, show a summary (invoke /ss-status behavior)
  → Ask: "Should I start <phase name>?"
```

### Step 3 — Gate check

Before invoking a phase agent, verify the prerequisite gate:

```
Phase to run: <name>
Required gate: the previous phase's gate (gate keys ARE phase names — e.g. the
  gate for "definition" work is "market") must be "approved" or "skipped".
  `sisaas status` shows which gate is next — never compute the order yourself.
The "transition" gate must be "approved" or "skipped" before implementation.

If gate is "pending":
  → Stop. Show what is missing from .sisaas/CHECKPOINTS.md for that phase.
  → Tell the user: "Approve the gate first: sisaas gate approve --phase <previous phase name>"
  → Or: "Tell me what was decided/generated in <previous phase name> and I'll approve it for you."
```

### Step 4 — Degraded mode awareness

Before invoking the phase agent, check state.json for degraded mode:

```
skipped_tools: ["Firecrawl", "DataForSEO"]
→ Tell the phase agent: "Skip Firecrawl/DataForSEO requirements. Use agent-browser instead — do not
   fall back to WebFetch/WebSearch for competitor/ad-library research, they return 403s on Meta Ad
   Library and similar pages."

missing_keys: { "STRIPE_SECRET_KEY": "missing" }
→ Tell the phase agent: "STRIPE_SECRET_KEY is not yet available. Defer payment-related tasks."
```

**Re-check "pending restart" tools for research-heavy phases (market, viability, security's SEO pass):**
If `Environment Setup.md` or `state.json` notes a Tier 1 MCP (e.g. Tavily, Firecrawl) as "configured, pending restart", use `ToolSearch` to check whether it's actually connected now before starting the phase:
- If now connected → tell the phase agent to use it normally, and update `Environment Setup.md`'s "Connected this session" column.
- If still not connected → remind the user once that a restart would unlock it, then proceed in degraded mode (`agent-browser` fallback) without blocking. Don't ask again later in the same session.

Pass this context to the phase agent invocation.

### Step 5 — Invoke the phase agent

| Phase | Agent to invoke |
|-------|----------------|
| `preflight` | ss-preflight |
| `intake` | ss-intake |
| `market` | ss-market |
| `definition` | ss-definition |
| `architecture` | ss-architecture |
| `design` | ss-design — skip when the product has no UI surface or `core: concept` |
| `legal` | ss-legal |
| `backlog` | ss-backlog |
| `marketing` | ss-marketing + ss-seo |
| `business` | ss-business |
| `refinement` | ss-refinement |
| `viability` | ss-viability |
| `implementation` | ss-leader (SDD orchestration) |
| `testing` | ss-testing |
| `security` | ss-security |
| `deploy` | ss-deploy |
| `delivery` | ss-delivery |
| `growth` | ss-growth (optional — founder self-declares completion) |

This is a name→agent map, NOT an ordering. The execution order lives in
PHASE_ORDER (`sisaas status` shows the next phase) — never compute it here.

**Read and activate the phase agent's own "Skills to activate" section before starting work.** Each `ss-NN-*.md` agent declares `Primary` and `Conditional` skills (e.g. `market` declares `ss-market-research` and `dispatching-parallel-agents` as Primary). These are not optional flavor text — they encode the intended methodology (e.g. `market`'s `dispatching-parallel-agents` means competitor research should be split across parallel subagents per the "Research strategy" section, not done serially via ad-hoc WebSearch). Concretely:
- Invoke each `Primary` skill via the Skill tool (or, for skills like `dispatching-parallel-agents` that describe a pattern rather than a runnable skill, follow that pattern explicitly — e.g. actually dispatch the parallel Agent calls the phase agent's "Research strategy" describes).
- Invoke `Conditional` skills when their stated condition is met (e.g. `defuddle` when the founder brings URLs of existing products).
- If a declared skill cannot be used (missing/degraded), note it the same way as a skipped MCP — don't silently substitute an ad-hoc approach without saying so.
- **If the invoked skill's own guidance is written for software-implementation work** (e.g. `writing-plans` and `brainstorming` from the Superpowers skill set describe worktrees, `docs/superpowers/plans/` or `docs/superpowers/specs/`, git commits, and code-implementation hard-gates) **and the current phase produces strategy/business documents, not code** (intake, market, definition, legal, marketing, business, refinement, viability, security's SEO pass, delivery, growth): extract only the applicable guidance — formatting/structure conventions (e.g. `obsidian-markdown`'s frontmatter and wikilink conventions) and decision-making patterns (e.g. `brainstorming`'s "propose 2-3 options with trade-offs and a recommendation, flag for founder confirmation" pattern) — and skip the code-project ceremony (worktrees, plan/spec files under `docs/superpowers/`, git commits, implementation hard-gates). Note in `.sisaas/progress/current.md` which parts were skipped and why, same as a skipped MCP.

Invoke via the Agent tool with the phase agent as the subagent.

**Three rules for that invocation, each of which cost a real run:**
- **Never `subagent_type: "fork"`, for the phase agent or for any helper it spawns.** A fork
  inherits the caller's whole context — a `legal` agent dispatched one to research four narrow
  claims and it re-executed the ENTIRE phase concurrently, two passes writing `facts.json`,
  the checklist, `EVIDENCE.md` and the handoff at once, with duplicate fact ids to reconcile
  afterwards. Most of that phase's 418k tokens went to cleaning it up. Helpers are
  `general-purpose` or `Explore` with a self-contained prompt.
- **Tell the agent it may not sign its own gate, and that the refusal it will meet is expected.**
  Under `auto` the orchestrator signs `--by-agent` after RE-EXECUTING the agent's commands. The
  permission classifier refuses `sisaas gate approve` to a subagent even on non-floor phases;
  an agent that does not know this spends tokens deciding whether it is broken.
- **Be precise about hooks when the session cwd is not the project root.** The PLUGIN's hooks
  (post-write marker check) fire from anywhere and do catch unregistered markers; the PROJECT's
  own `.claude/` hooks (session-start, checkpoint, token tracking, transition guard) do not.
  Saying "hooks do not fire" is half wrong and the agent will find out the hard way.
- **Free text with `$` goes in SINGLE quotes or through Write/Edit.** `"A$0.30"` in double
  quotes reaches the registry as `A/usr/bin/bash.30`. Every `sisaas ask …` subcommand and `facts set` now refuse
  the artifact, which turns a corrupted record into a retry — but only if the agent re-quotes
  rather than retrying identically.
Pass: current state, skipped_tools, missing_keys, context from .sisaas/progress/current.md, and the Primary/Conditional skills list extracted above.

For `implementation`: always invoke `ss-leader` (not the individual spec/implement/review agents directly).

### Step 6 — After phase completes

**Branch on `gate_mode`. It is the axis the founder set to say how often they want to be
stopped, and until 2026-08-12 this step ignored it.**

| `gate_mode` | What Step 6 does |
|---|---|
| `human` | Present the checklist, **wait for explicit human approval**, then approve |
| `assisted` | Pre-check the checklist against the evidence and flag gaps, then **the human still signs** |
| `auto` | **Verify, sign, and start the next phase without asking.** Report in the past tense afterwards |

**Under `human` or `assisted`:**
1. Present the .sisaas/CHECKPOINTS.md checklist for that phase to the human
2. Wait for explicit human approval ("looks good", "approved", etc.)
3. On approval: run `sisaas gate approve --phase <phase name>`
4. Report: "<phase name> complete. Next: <next phase name per `sisaas status` — never compute it>. Say 'continue' to proceed."

**Under `auto`:**
1. **Verify the phase agent's work by re-executing it**, not by reading its report — re-run the
   commands it says it ran, and recompute every figure derived from another figure. Measured:
   agent self-reports carry false claims, and every arithmetic error found in a real run was in
   a derived figure (CATEDRA §123). This is the step `auto` trades the human's reading for; it
   is not optional.
2. `sisaas gate approve --phase <name> --by-agent --reason "<what you verified, by executing>"`
3. **Start the next phase immediately.** Do not ask "shall I proceed?" — `auto` already answered
   that. Report what you did afterwards, in the past tense.

**The floor binds in `auto` and nowhere else.** `definition`, `refinement` and `transition` are
`ALWAYS_HUMAN_GATES`: `--by-agent` exits 1 on each, in every mode. Run the phase, stop, present
the closing report, and wait. That is not asking permission — it is the one place the harness
requires a signature no agent can give.

**Asking for input a phase needs is never "asking permission".** If a phase requires a fact only
the founder has, stop and ask, in any mode. Cadence: under `human`/`assisted` ask as the
question appears; under `auto` batch open questions to the next human gate — unless leaving one
open would force a later phase to write something *false* rather than merely branch, in which
case ask immediately.

**In all modes:** `sisaas gate approve` now updates `.sisaas/progress/current.md` itself — header,
resume pointer and audit line — and appends to `.sisaas/progress/history.md`. Do not hand-maintain them.

## Phase-jump handling

If the user wants to run a phase that has skipped prerequisites:

```
User: "run architecture" — but intake, market, and definition are skipped

→ Acknowledge: "intake, market, and definition were skipped at project init."
→ Ask for minimum context needed:
   - intake skipped: "Briefly describe the product you're building."
   - market skipped: "Do you have market research I should know about?"
   - definition skipped: "What stack preference do you have, if any?"
→ Proceed with architecture using that context.
```

## Patterns and rules

- Never run a phase without checking the prerequisite gate first
- **Never approve a gate without evidence behind it** — under `human`/`assisted` that means
  presenting the checklist and waiting for a human; under `auto` it means having re-executed the
  checks yourself and saying so in `--reason`. **Signing an unevaluated section is what is
  forbidden, not signing.** (`gate approve` now refuses outright on a section with nothing
  ticked unless `--reason` is given.)
- Never sign `definition`, `refinement` or `transition` as an agent — `--by-agent` exits 1 there
  in every mode, including `auto`
- Read `.sisaas/progress/current.md` at the start of every session to avoid repeating completed work
- If the phase requires human input mid-execution (e.g., `intake` Q&A), PAUSE and wait
- Degraded mode is not an error — it is a documented constraint, proceed normally

## Anti-patterns

- ❌ Skipping the gate check and running a phase whose predecessor is "pending"
- ❌ Approving a gate whose section has nothing ticked and no `--reason` — the CLI refuses this
- ❌ **Asking "shall I proceed?" under `gate_mode: auto`** — the founder set that axis precisely
  to stop being asked, and re-introducing the stop by hand decides for them something they
  already decided
- ❌ Reading a phase agent's report instead of re-executing it, in any mode
- ❌ Running implementation without verifying the "transition" gate is approved/skipped
- ❌ Ignoring skipped_tools or missing_keys — they must be read and passed as context
- ❌ Starting a new phase when the current one has unresolved blockers in .sisaas/progress/current.md
