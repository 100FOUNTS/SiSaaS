---
name: ss-status
description: >
  Show SiSaaS project status — current phase, gate approvals, viability score
  with staleness, open founder questions, token cost vs baseline, pending
  revisions. Informational only, does not run anything.
  Trigger: "status", "where are we", "what phase am I on", "show gates",
  "check progress", "how is the project".
model: sonnet
standalone: false
---

# Skill: SS Status — Show Project Health

## Trigger conditions

Activate this skill when:
- User says `/ss-status` or "ss-status"
- User asks "what phase are we on", "where are we", "what's the status"
- User asks "what's next" without a specific action in mind
- User opens a SiSaaS project and wants orientation

Works from inside a SiSaaS project directory (requires `state.json`).

## What to do

**Run `sisaas status` and present its output. Do not re-render state.json by hand.**

Until 2026-08-22 this skill specified its own ASCII rendering — a hand-drawn
duplicate of the command, with different icons, and strictly less information:
it omitted the open founder questions with their age, the token cost against
baseline, the harness version each gate was signed with, and the viability
score's staleness. Two renderers of one state, and the one users saw through
this skill was the degraded one. The command is the renderer; this skill's job
is to run it, relay it faithfully, and add the guidance below.

```bash
sisaas status
```

If the CLI is not installed (command not found), fall back to reading
`state.json` and `.sisaas/progress/current.md` directly and summarize: current phase,
gate states (keys ARE phase names — render them as stored), skipped tools,
missing keys, viability score, backlog state. Say explicitly that this is the
fallback view and `sisaas status` shows more.

## After displaying status

Always close with a clear next action:
"Say **'run <phase name>'** to continue, or **'run <other phase name>'** to jump to a specific phase."

If the output shows open founder questions, surface them — they are the things
a phase is waiting on, and they age silently.

If there are missing keys that would block the current phase, highlight them:
"⚠️ `STRIPE_SECRET_KEY` is missing and is needed for implementation story BIL-001.
   Add it to `.env.local` and run `sisaas keys available STRIPE_SECRET_KEY`."

## Patterns and rules

- Display is read-only — this skill never modifies state.json
- Always show the "Next action" line — never leave the user without a clear next step
- If `state.json` is not found, say: "No SiSaaS project found here. Run `/ss-new <name>` to create one."

## Anti-patterns

- ❌ Modifying state or running any phase as part of status display
- ❌ Showing status without the "Next action" guidance
- ❌ Re-implementing the render by hand — that is how this skill spent months
  showing users less than the command they already had
