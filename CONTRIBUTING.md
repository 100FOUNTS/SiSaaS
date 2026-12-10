# Contributing to SiSaaS

Thanks for helping. This file is what a human contributor needs: setup, tests, the layout of the repo and how to propose a change. The rules for changing the harness (red first, measured counts, refusals that name a way out, and the rest) are in [`CLAUDE.md`](CLAUDE.md); read it before your first pull request. `AGENTS.md` in the repo root is generated from `CLAUDE.md`, so edit `CLAUDE.md`. The user-facing overview is the [README](README.md).

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

You need Node.js 18 or later and Git. Python 3.9 or later is optional (the InsAIts security scanner).

```bash
git clone https://github.com/100FOUNTS/SiSaaS
cd SiSaaS
(cd cli && npm ci && npm run build)    # the checks read cli/dist
node cli/dist/index.js --help          # the CLI, without installing it
claude --plugin-dir "$PWD"             # load the plugin from the repo
claude plugin validate "$PWD"          # check the manifest, agents and hooks
```

After editing an agent or skill, `/reload-plugins` picks it up without a restart. Rebuild the CLI after any change under `cli/src`.

## Test

- `npm test` runs every CI check locally (`scripts/run-checks.js`). Each check is also a step in [`.github/workflows/harness-checks.yml`](.github/workflows/harness-checks.yml).
- `node scripts/check-<name>.js` runs one check. `cd cli && npx vitest run` runs the unit tests.
- Do not pipe a build or test through `tail` or another filter: the pipe's exit status replaces the gate's.

## Propose a change

1. Open an issue or a branch that says what is wrong or missing.
2. Write the check first and watch it fail ("red first"), then make the change.
3. Run `npm test`. If you touched a structural part (a phase, a gate, the state model), update `docs/CATEDRA.md` and `docs/ARQUITECTURA.md` in the same commit; `node scripts/check-docs.js` checks it.
4. If a number in the README, `SOUL.md` or `docs/ARQUITECTURA.md` changes, its anchor in `scripts/check-surface-claims.js` measures it. A new count claim needs a new anchor.
5. Open a pull request. CI must be green.

Language: code, comments, CLI output, prompts, README and `SOUL.md` are in English. Doctrine under `docs/` and the founder-facing panel are in Spanish.

## Plugin layout (this repo)

```text
SiSaaS/
├── .claude-plugin/
│   └── plugin.json        # manifest: name, description, version
├── agents/                # 24 phase agents, the single source
├── skills/                # 15 SiSaaS skills, loaded as /sisaas:ss-*
├── hooks/
│   ├── hooks.json         # plugin hook registration (${CLAUDE_PLUGIN_ROOT} paths)
│   └── *.js, *.py         # the hooks themselves
├── scripts/
│   ├── check-*.js         # 77 harness checks, each exists because what it checks broke once
│   ├── e2e/               # fake-anthropic.js: the model API, scripted, so check-e2e-claude.js drives the real Claude Code for zero tokens
│   ├── lib/               # scope.js (vacuous-green guard), project-checks.js (what ships to projects), cli-surface.js (the built CLI's real commands)
│   └── fixtures/          # each project-scoped check is proven to exit 1 against these
├── skills-manifest.json   # skill dependency contract
├── cli/                   # the `sisaas` CLI (terminal, outside any session)
└── template/              # project scaffold; no agents or hooks source here
```

`CLAUDE.md` has the full repo map (docs, packaging, workflow). `hooks/README.md` says what `hooks.json` registers and why; `docs/ARQUITECTURA.md` is the module map; `docs/INTERFAZ.md` covers the interface per harness; `packaging/README.md` covers the brew and scoop manifests.

**One source, generated destinations.** `agents/`, `hooks/` and `template/` are the only editable copies. At build time `cli/scripts/copy-template.js` assembles `cli/template/` (hooks included; agents deliberately not, because the plugin's roster is the one that executes) so `sisaas init` can drop a self-contained scaffold into each generated project. `cli/template/` is generated and gitignored: editing it is lost work.

Every hook self-guards on a `state.json` existing in the working directory, with one deliberate exception. With the plugin enabled globally the hooks fire in every project, and only SiSaaS projects should be affected; `session-checkpoint.js` in particular makes git commits. The exception is the machine tier of `check-secret-read.js`: reading `~/.ssh` keys, `~/.aws/credentials` and the other credential stores, a private key anywhere, or an environment dump is refused in any directory, because a machine credential is never an agent's business anywhere. Its project tier (`.env*`, `credentials.json`, `secrets.*`) self-guards like every other hook.

## Architecture

**General harness** (infrastructure):

- `state.json`: state machine with named phases, gates, core, rigor, gate_mode and the correction log.
- `check-transition-gate.js` blocks Write and Edit on code until `gates.transition === approved`. It resolves the project from the file being written, not from the shell's working directory.
- `check-spec-freeze.js` blocks code in `implementation` without an active story.
- `session-start.js` injects phase and gate context and the harness instincts at session start.
- `ss-learn-capture.js` captures corrections and execution events for cross-project learning.
- `insaits-security-wrapper.js` and `insaits-security-monitor.py` are the AI security scanner (`implementation` onward).
- `ss-leader` is the orchestrator: gate enforcement, correction cascade, phase routing.

**Harness 1, Strategy** (`preflight` through `viability`) produces documents, no code. `backlog` and `refinement` are full cross-alignment passes.

**Harness 2, Execution** (`implementation` through `deploy`):

- `ss-spec-author`: EXPLORE, PROPOSE, SPEC.
- `ss-implementer`: tests-first implementation.
- `ss-reviewer`: independent review in a clean session.

**Post-launch** (`delivery`, `growth`): `ss-delivery` writes documentation, runbook and sign-off for all projects; `ss-growth` writes the content calendar, ads loop and retention plan (optional).

**Continuous learning** (`ss-learn`) captures corrections and gate events across projects. After 2 or more completed projects it proposes harness improvements; after 5 or more it proposes playbook additions from real execution patterns.

**Why a generated project has no `.claude/agents/`.** Until 2026-08-11 each project carried its own copy of the agents, which meant two executable rosters with nothing declaring which one ran. The plugin's roster is the one that executes; the project records `harness_version` in `state.json` and in every `gate_log` entry instead, so a run is reproducible by installing the sealed version.

**Layout v2 (2026-08-26).** The root of a project belongs to the deliverables and the engine lives under `.sisaas/`. A project is v2 when `.sisaas/state.json` exists, and every resolver falls back to the v1 root locations, so older projects keep working unmigrated. `sisaas migrate-layout` converts in place with pure renames, so gate seals (sha256 over document bytes in `docs/`) stay intact.

## Session rules the harness runs by

- One phase per session. Only generated documents pass between sessions.
- `progress/current.md` is the source of truth. Never rely on chat history.
- The human floor holds in every mode: `definition`, `refinement` and the Transition Gate are always founder-signed. Under `gate_mode: auto` the other gates may be signed `--by-agent`; under `human` every gate waits for the founder.
- Never write code before the Transition Gate. The hook enforces this.
