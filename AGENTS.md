<!-- Generated from CLAUDE.md by `node scripts/sync-agents-md.js` — edit CLAUDE.md, not this file. -->
# Working ON SiSaaS

For people and agents changing this repo. `template/` is the opposite: files SiSaaS installs into a founder's project. Do not
edit it to give yourself instructions. (`AGENTS.md` here is generated from this file; `template/AGENTS.md` is a different file.)

## What it is

A Claude Code plugin plus the TypeScript CLI `sisaas`. The plugin is the agents (`agents/ss-*.md`), the skills (`skills/*/SKILL.md`,
roster in `skills-manifest.json`) and the hooks (`hooks/*.js`, registered in `hooks/hooks.json`). The CLI is `cli/` (commander,
tsup, Node >= 18). Project state is `.sisaas/state.json`; `PHASE_ORDER` and the gate keys live in `cli/src/lib/state.ts`.

- **Harness 1, Estrategia:** documents only, no code. Ends at the Transition Gate.
- **Harness 2, Construcción:** spec-driven, per story: EXPLORE, PROPOSE, SPEC, IMPLEMENT, MUTATE, VERIFY.
- **Gates a human always signs:** `definition`, `refinement` and `transition` (`ALWAYS_HUMAN_GATES`). No `gate_mode` removes them
  and `sisaas gate approve --by-agent` refuses them. `hooks/check-transition-gate.js` blocks code writes until `transition`
  is signed; signing also freezes the MVP backlog.

## Repo map

| Path | What |
|---|---|
| `agents/`, `skills/`, `commands/` | Plugin prompts. `ss-leader` is the orchestrator. |
| `hooks/` | The hooks. `hooks/README.md` says what `hooks.json` registers and why. `hooks/lib/` is shared code. |
| `.claude-plugin/` | `plugin.json`, `marketplace.json`. |
| `cli/src/` | `index.ts`, `commands/` (one file per command group), `lib/`, `panel/index.html` (founder panel). |
| `cli/scripts/copy-template.js` | The build step that bundles `template/` and `hooks/` into the gitignored `cli/template/`. Holds the copy lists. |
| `template/` | What `sisaas init` installs: `.sisaas/` (process, checkpoints), `.claude/settings.json`, `docs/`, `specs/`. |
| `scripts/` | `check-*.js` (the tests), `lib/`, the two ratchet baselines, `ss-memory.js`, `postinstall.js`. |
| `.github/workflows/harness-checks.yml` | CI: every check is a step here. |
| `docs/ARQUITECTURA.md` | The module map (C4) and which section lands in which module. |
| `docs/INTERFAZ.md` | The interface per harness: panel, signing, import, distribution. |
| `docs/PENDING.md` | What is still missing. `ROADMAP.md` is what was done. |
| `docs/CATEDRA.md` | Doctrine index. `CATEDRA-APLICADA.md` (§56-§120) and `CATEDRA-CORRIDAS.md` (§121 on) hold the sections. |
| `README.md`, `SOUL.md`, `CONTRIBUTING.md` | Public surface and contributor guide. Their counts are checked. |
| `packaging/`, `install.sh` | brew, scoop, git-clone install. |

## Build and test

- Build: `cd cli && npx tsc --noEmit -p tsconfig.json && npm run build`. The checks read `cli/dist`; rebuild after any `cli/src`
  change (`check-cli-smoke.js` compares mtimes).
- Tests are `scripts/check-*.js`, one CI step each. Run one with `node scripts/check-<name>.js`.
- `npm test` (root) runs every CI step locally; `cd cli && npx vitest run` runs the unit tests.
- Never pipe a build or test through `| tail` or any filter: the pipe's exit status replaces the gate's (`scripts/check-piped-gate.js`).
  Capture the status first, show the output second.
- A check that finds no subjects must fail, not pass: use `requireScope` from `scripts/lib/scope.js`.

## Rules that bite

- **Red first.** A new behaviour comes with a check you saw fail before the change. Convention, not a script; reviewers look for
  it, and the CATEDRA-CORRIDAS entries record it ("rojo primero").
- **Counts in docs are measured.** A number in README, CONTRIBUTING, SOUL or ARQUITECTURA is anchored in `scripts/check-surface-claims.js`
  against the source. A new count claim needs a new anchor; an anchor that stops matching is an error.
- **A refusal names a way out.** Every `process.exit(<non-zero>)` in `hooks/` and `cli/src/` must name a runnable `sisaas ...`
  command (or a human action, or carry `// refusal:by-design <shape>: <reason>`). `check-refusals.js` freezes the debt in
  `scripts/refusals-baseline.txt`, which may only shrink; `check-named-commands.js` requires the named command to exist with
  those flags; `check-refusal-journeys.js` runs it.
- **Prompts do not grow unrecorded.** `scripts/check-prompt-size.js` holds each agent and skill under its size in
  `scripts/prompt-size-baseline.txt` plus 256 bytes. Raise it with an `allow` line and a reason. `--update` only lowers.
- **A new hook is wired twice.** In `hooks/hooks.json` and in `template/.claude/settings.json` (or loaded by
  `post-write-dispatch.js`). `scripts/check-hooks-wiring.js` fails on an orphan, a ghost, and on a hook that can exit 2 but is
  not in `NEVER_DEFER` in `hooks/lib/defer-to-project.js`. Advisory hooks ask `defer-to-project`; blocking guards never do.
- **Parallel lists stay in sync.** The `init` and `upgrade` copy lists, the `copy-template.js` lists, `PHASE_ORDER` and its
  copy in the pre-commit hook, the skill rosters: `scripts/check-parallel-lists.js` parses them from the sources. Do not
  restate a list inside a checker. `check-duplication.js` fails on content copied between files that do not name each other.
- **Hooks never crash the session.** An internal error exits 0 (fail open); only a deliberate refusal exits 2.
  `scripts/check-guard-integrity.js` runs each blocking hook from outside the project and requires it to hold.
- **Never log a secret.** Redact with `hooks/lib/secret-shapes.js`, the one credential-shape list. Enforced by
  `check-learning-redaction.js` and `check-mcp-secrets.js`.
- **Doctrine moves with the code.** A structural change (a phase, a gate, the state model) updates `docs/CATEDRA.md` and
  `docs/ARQUITECTURA.md` in the same commit. Check with `node scripts/check-docs.js`. Section numbers are IDs: never reassign.
- **Everything else here is a check too.** Conflict markers, NUL bytes, shared blocks, gate outputs, doctrine claims, state
  claims: read the step comments in the workflow before adding a convention a script could hold instead.

## Language

Code, comments, CLI output, agent and skill prompts, README and SOUL: English. Doctrine (`docs/CATEDRA*.md`, `ARQUITECTURA.md`,
`INTERFAZ.md`, `PENDING.md`, `ROADMAP*.md`) and the founder-facing panel: Spanish. Comments say why, not what.

## Where decisions are recorded

- What was learned or decided: a new section in `docs/CATEDRA-CORRIDAS.md` (indexed and stubbed in `docs/CATEDRA.md`).
- What is not done yet, and what unblocks it: `docs/PENDING.md`.
- Sprint history: `docs/ROADMAP.md`. Hook rationale: `hooks/README.md`. A declared limit goes in a comment at the code.
- A new check is a new step in `.github/workflows/harness-checks.yml` with a comment on what it catches. A shipped doc
  that names a `sisaas` command or states a count is held to it by `check-named-commands.js` and `check-surface-claims.js`.
