---
name: ss-new
description: >
  Initialize a new SiSaaS project with the full 18-phase harness — agents, docs,
  hooks, skills, and state machine. Works from any directory, no prior setup needed.
  Use when starting a new product, SaaS, or digital project from scratch.
  Trigger: "new project", "initialize SiSaaS", "start building", "/ss-new <name>".
model: sonnet
standalone: true
---

# Skill: SS New — Initialize a SiSaaS Project

## Trigger conditions

Activate this skill when:
- User says `/ss-new` or "create a new SiSaaS project"
- User says "start a new project with SiSaaS" or "initialize sisaas"
- User mentions wanting to build a new SaaS product using the factory harness

This skill works from ANY directory — it does not require an existing project.

## What this skill does

Creates a complete SiSaaS project: all phase agents, docs, skills, templates,
state machine, and git repository — configured for the user's specific needs.

## Argument parsing

Extract from the user's message or ask if missing:

| Argument | Flag | Default | Ask if missing? |
|----------|------|---------|-----------------|
| Project name | positional | — | YES — always required |
| Start phase | `--from-phase <name>` | `preflight` | NO — default to `preflight` |
| Skipped tools | `--skip list` | none | NO — ask later if needed |
| Missing keys | `--missing-keys list` | none | NO — can be added after |

Phases are identified by NAME (the CLI rejects numbers): `preflight`, `intake`,
`market`, `definition`, `architecture`, `design`, `legal`, `backlog`, `marketing`,
`business`, `refinement`, `viability`, `implementation`, `testing`, `security`,
`deploy`, `delivery`, `growth`.

**Start phase selection guide** — suggest based on what the user already has:

```
User has nothing yet                  → --from-phase preflight       (full journey)
User has a validated idea             → --from-phase market          (skip intake)
User has idea + market research       → --from-phase definition
User has full strategy, needs code    → --from-phase architecture
User has architecture, needs backlog  → --from-phase backlog
User already has all docs, needs code → --from-phase implementation
```

## Execution — two paths

### Path A: CLI available (preferred)

Check if `sisaas` CLI is installed:
```bash
sisaas --version
```

If available, run:
```bash
sisaas init <project-name> \
  [--from-phase <name>] \
  [--skip "tool1,tool2"] \
  [--missing-keys "KEY1,KEY2"]
```

### Path B: CLI not available — install it, do NOT hand-write the project

Do NOT recreate the project file-by-file. Hand-writing state.json, gates, and the
directory tree duplicates what `copy-template.js` + `sisaas init` already do, and
drifts the moment either changes (this exact drift has bitten before).

Instead:
1. Tell the user the `sisaas` CLI is not installed.
2. Point them at the plugin install (see install.sh in the sisaas plugin repo),
   or run it for them if the plugin/repo is available locally.
3. Once installed, run the Path A command above.

## After initialization

Report a summary to the user:
```
✅ Project '<name>' ready

Start phase:  <phase name>
Location:     ./<project-name>/
Skipped:      <tools if any>
Missing keys: <keys if any>

Next:
  cd <project-name>
  # Say: "run <phase name>" to begin
```

If the start phase is not `preflight`, add:
```
⚠️  Phases before <phase name> are marked as skipped.
The ss-leader agent will ask for any context it needs from those phases.
```

## Patterns and rules

- Always confirm the project name before creating anything
- Never overwrite an existing directory — ask first
- If the user provides a `--from-phase` value, explain which phases are skipped and that definition, refinement, and transition still require human signatures
- If template not found: tell the user exactly how to install the plugin (see install.sh)
- Never start running a phase in the same response as init — let the user navigate to the project first

## Anti-patterns

- ❌ Starting without confirming the project name
- ❌ Overwriting an existing directory without explicit user confirmation
- ❌ Skipping the state.json — every SiSaaS project must have one
- ❌ Running a phase in the same turn as init — init and run are separate actions
