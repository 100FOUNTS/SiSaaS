# SiSaaS

[![harness checks](https://github.com/100FOUNTS/SiSaaS/actions/workflows/harness-checks.yml/badge.svg?branch=main)](https://github.com/100FOUNTS/SiSaaS/actions/workflows/harness-checks.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](https://nodejs.org)
[![Claude Code plugin](https://img.shields.io/badge/Claude%20Code-plugin-D97757.svg)](#install)
[![Support SiSaaS](https://img.shields.io/badge/Support-SiSaaS-blue.svg)](https://buy.stripe.com/6oUeVfdzp4hCez50Ek4wM01)

> An idea goes in. A production-ready product comes out.

Site: <https://100founts.github.io/SiSaaS/>

<img src="docs/assets/panel.png" alt="The local panel: a red light that says it needs you, with the open question that blocks the definition gate; below, the Project Definition with a comment button beside each paragraph." width="900">

<sub>The local panel (<code>sisaas panel</code>), in Spanish, with a fictional project.</sub>

SiSaaS is a Claude Code plugin and a command-line tool (`sisaas`) that runs the decisions you should make before you build: who the product is for, whether they will pay, what the market already offers, the architecture, the legal exposure, the launch plan. Then it builds the product, one specified and tested feature at a time. It is a sequence of 18 named phases with gates between them.

It is for founders and small teams who build with AI agents. The failure it targets is common: a polished app for a product nobody needs, built fast. A hook blocks every code write until you sign a Transition Gate, so before that point each session produces documents, not code.

## Quick start

You need Node.js 18 or later, [Claude Code](https://claude.ai/code) and `bash` (on Windows, Git Bash).

```bash
git clone https://github.com/100FOUNTS/SiSaaS && cd SiSaaS
bash install.sh --cli        # the plugin, then the CLI; restart Claude Code afterwards
sisaas init my-startup       # a new project in ./my-startup
cd my-startup && sisaas status   # the state, and the exact next command
claude                       # then type: /ss-run
```

`/ss-run` starts the first phase. Skills also load namespaced, as `/sisaas:ss-run`. The npm, brew and scoop packages are not published yet, so the clone is the way in today; see [Install](#install).

## Contents

[Why SiSaaS](#why-sisaas) · [How it works](#how-it-works) · [Install](#install) · [Usage](#usage) · [Founder controls](#founder-controls) · [Security model](#security-model) · [Project layout](#project-layout) · [FAQ](#faq) · [Contributing](#contributing) · [Support](#support) · [License](#license)

## Why SiSaaS

Most founders start coding before they have validated anything. SiSaaS makes that order impossible to skip, and keeps going through implementation and launch.

- **18-phase harness** from a blank directory to a launched, growing product: market research, architecture, design, legal, go-to-market, brand, implementation and launch.
- **Gate enforcement.** A pre-tool hook blocks code writes until the Transition Gate is signed. Three gates are always signed by a human.
- **Spec-driven development.** Each feature goes through EXPLORE, PROPOSE, SPEC (with a Gherkin `.feature` file), IMPLEMENT, MUTATE and VERIFY. Mutation testing (Stryker, mutmut, go-mutesting) checks that the tests catch bugs, with a score of at least 80% before review.
- **6 project cores**: `software` (default), `hardware`, `model`, `research`, `business`, `concept`. Every phase runs for every core; what changes is the column each phase reads in `.sisaas/process/cores.md`.
- **3 rigor levels**: `full`, `light` (all 12 strategy phases at reduced depth) and `reduced` (8 phases; cannot cross into build). `sisaas profile set` sets rigor and the other process axes with one word.
- **12 product archetypes**: SaaS/Web App, Marketing Site, Mobile App, API, Internal Tool, Content Platform, E-commerce, Agency/White-label, IoT/Hardware, ERP/Odoo, Dashboards/Data, Immersive/AR-XR.
- **26 ecosystem skills** (n8n, Odoo, FastAPI, Go, Stripe, DevOps, brand, marketing and more), declared in `skills-manifest.json`.
- **Correction cascade, degraded mode, learning.** A correction in one phase propagates up and down the phases. A missing tool or API key is recorded and skipped, never a blocker. `ss-learn` captures cross-project patterns and proposes harness improvements.

## How it works

SiSaaS is two harnesses joined by one gate.

- **Harness 1, Strategy** (`preflight` to `viability`) produces documents only. No code is written in this half.
- **Harness 2, Execution** (`implementation` to `deploy`) builds the product spec first, story by story.
- **Gates a human always signs:** `definition`, `refinement` and the Transition Gate. No `gate_mode` removes them, and `sisaas gate approve --by-agent` refuses them. Signing the Transition Gate also freezes the MVP backlog.

Phases are identified by name. Two orderings are deliberate: `legal` runs before `business`, because compliance is a real line in the P&L and the business documents should read the legal checklist; and `refinement` runs before `viability`, so the documents are aligned first and then scored.

```mermaid
flowchart TD
  subgraph H1["Harness 1: Strategy (documents only, no code)"]
    direction TB
    subgraph R1[" "]
      direction LR
      pf[preflight] --> it[intake] --> mk[market] --> df["definition<br/>human-signed"] --> ar[architecture] --> ds[design]
    end
    subgraph R2[" "]
      direction LR
      lg[legal] --> bk[backlog] --> mg[marketing] --> bs[business] --> rf["refinement<br/>human-signed"] --> vb["viability<br/>score 75 or more"]
    end
    R1 --> R2
  end
  H1 --> TG(["TRANSITION GATE<br/>founder signs, always<br/>hook blocks code writes until then<br/>signing freezes the MVP backlog"])
  TG --> H2
  subgraph H2["Harness 2: Execution (spec first, story by story)"]
    direction LR
    im[implementation] --> te[testing] --> se[security] --> dp[deploy]
  end
  H2 --> dl["delivery<br/>docs, runbook, sign-off"]
  dl -.-> gr["growth<br/>optional"]
  classDef human fill:#fde68a,stroke:#b45309,color:#1f1300,stroke-width:2px
  class df,rf,TG human
```

The three highlighted gates are signed by a human in every `gate_mode`. Each `implementation` story runs this loop, and a story is done only after `VERIFY`:

```mermaid
flowchart LR
  E[EXPLORE] --> P[PROPOSE] --> S["SPEC<br/>+ Gherkin"] --> I[IMPLEMENT] --> M{"MUTATE<br/>score 80%+?"}
  M -- yes --> V[VERIFY]
  M -- "survivors" --> I
  V -- pass --> D([story done])
  V -- "fail: fix once" --> I
```

The per-story cycle is the `per-story` build shape. The default `fast` profile uses `build-first`: build everything, then test and review once. `sisaas profile show` lists every axis of the current project.

### The 18 phases

In execution order (`PHASE_ORDER` in the CLI is the single authority; `design` and `legal`, and `backlog` and `marketing`, may run as parallel pairs). An asterisk marks a gate that is human-signed in every `gate_mode`.

| Phase | Agent | Output |
|---|---|---|
| `preflight` | `ss-preflight` | `Environment Setup.md` |
| `intake` | `ss-intake` | `Idea Description.md` |
| `market` | `ss-market` | `Market Intelligence.md` |
| `definition` * | `ss-definition` | `Project Definition.md` + `PRD.md` |
| `architecture` | `ss-architecture` | `Architecture.md` + `Architecture Decisions.md` + `AGENTS.md` |
| `design` | `ss-design` | `Design System.md`: brand, tokens, wireframes, before any GTM copy exists |
| `legal` | `ss-legal` | `Legal Checklist.md` |
| `backlog` | `ss-backlog` | `backlog.md` + `Feature Tier Audit.md` |
| `marketing` | `ss-marketing` + `ss-seo` | `Brand Guidelines.md` + `Marketing GTM.md` + `Video Scripts.md` + `Launch Content.md` + `SEO Audit.md` |
| `business` | `ss-business` | One Pager, Lean Canvas, Business Plan, Risk Register |
| `refinement` * | `ss-refinement` | All documents aligned, MVP backlog reconciled |
| `viability` | `ss-viability` | `Viability Assessment.md` (score of 75 or more to proceed) |
| Transition Gate * | you | Signing freezes the MVP backlog |
| `implementation` | `ss-leader` and 4 sub-agents | Spec, code and tests per story |
| `testing` | `ss-testing` | `Testing Plan.md` |
| `security` | `ss-security` | `Security Audit.md` |
| `deploy` | `ss-deploy` | `Launch Checklist.md` |
| `delivery` | `ss-delivery` | `Client Handoff.md` + `Operational Runbook.md` |
| `growth` (optional) | `ss-growth` | `Growth Strategy.md` + `Growth Metrics.md` |
| grants (parallel) | `ss-grants` | `grants.md`, from `definition` onward |

## Install

SiSaaS is a Claude Code plugin (`.claude-plugin/plugin.json`, `agents/`, `skills/`, `hooks/`) and a CLI, `sisaas`. Requirements: [Claude Code](https://claude.ai/code), Node.js 18 or later, and optionally Python 3.9 or later for the InsAIts security scanner, which runs from `implementation` onward. On Windows, `install.sh` needs a bash shell such as [Git Bash](https://git-scm.com/downloads); PowerShell and cmd cannot run it.

**1. Plugin marketplace** installs the plugin without a clone:

```text
/plugin marketplace add 100FOUNTS/SiSaaS
/plugin install sisaas@sisaas
```

The plugin declares an MCP server that runs `sisaas mcp`, so it needs the `sisaas` CLI installed (way 2 or 3) to start. Skills are namespaced: `/sisaas:ss-run`, `/sisaas:ss-new`, and so on.

**2. The CLI from a package manager:**

```bash
npm i -g sisaas          # Node >= 18
brew install sisaas      # macOS / Linux
scoop install sisaas     # Windows
```

> npm, brew and scoop are prepared (`cli/package.json`, [`packaging/`](packaging/README.md)) but not published yet. Until the first release, use way 3.

**3. Clone and `install.sh`** installs the plugin alone, or the plugin and the CLI:

```bash
git clone https://github.com/100FOUNTS/SiSaaS
cd SiSaaS
bash install.sh          # plugin only
bash install.sh --cli    # plugin + CLI
```

This installs SiSaaS as a skills-directory plugin at `~/.claude/skills/sisaas/`, which Claude Code loads every session. Restart Claude Code afterwards, and run `sisaas doctor` to check the environment and MCP registrations.

To try the repo without installing, run `claude --plugin-dir /path/to/SiSaaS`. `claude plugin validate /path/to/SiSaaS` checks the manifest, agents and hooks.

## Usage

### Start a project

In Claude Code, `/ss-new my-startup` creates a project; in a terminal, `sisaas init my-startup` does the same. Useful options:

```bash
sisaas init my-startup --from-phase architecture   # start at a named phase
sisaas init my-startup --profile strict            # explore | fast (default) | balanced | strict
sisaas init my-startup --skip Firecrawl --missing-keys STRIPE_SECRET_KEY   # opt out of a tool; defer a key
sisaas init my-app --dir <path-to-the-code> --in-place   # an existing codebase; nothing already there is overwritten
```

`--core <core>`, `--rigor`, `--gate-mode`, `--mode <archetype>` and `--source new|existing` are also available. `--from-phase` never skips the human-signed gates. For an existing codebase, `/ss-audit` then maps what exists into `Project Audit.md` and `/ss-discover` defines the direction. If you already have a PRD, an architecture and a backlog, import them (see [Founder controls](#founder-controls)).

### Run phases

```text
/ss-run               run the current phase
/ss-run architecture  run a specific phase, by name
/ss-status            phase, gate status, and what is next
```

```bash
sisaas status [--json]       # one of four states, then "Next: <the exact command>"
sisaas phase list            # every phase with its gate status
sisaas phase skip <name>     # skip a phase already done elsewhere
sisaas correct --phase definition --what "..." --apply "architecture,design,backlog"
```

### Gates and building

```bash
sisaas gate review --phase <name>    # checklist against evidence, before signing
sisaas gate approve --phase <name>   # names only; numbers are rejected
sisaas gate verify                   # re-hash sealed outputs and detect edits after signing
sisaas story list                    # which stories can be built now, and what blocks the others
sisaas freeze add <path> --reason "..."   # "done, do not touch": agent writes under it are refused
sisaas upgrade --dry-run             # preview a harness update; then `sisaas upgrade`
```

`sisaas upgrade` keeps what the project changed. `--take <path>` replaces one modified file, `--force` replaces all of them, and the before-images go under `.sisaas/backups/` (the three most recent are kept). Run `sisaas --help` for every command.

### Standalone skills

These work on any project, with no `state.json`:

- `/ss-discover`: business discovery interview into `Client Brief.md`, or enriches `Project Audit.md`.
- `/ss-audit`: maps an existing codebase or platform (Wix, ERP) into `Project Audit.md` and `state.json`.
- `/ss-solution-design`: scopes a right-sized harness (sixteen modules, M-1 and M0 to M14, each sized Full, Lite or N.A.) for a feature or process.
- `/ss-harness-apply`: classifies a task into a rigor tier (0-3) and applies proportional spec, EARS, Gherkin, TDD and quality gates.
- `/ss-sdd`, `/ss-architecture`, `/ss-clean-arch`, `/ss-backlog`, `/ss-market-research`, `/ss-security`, `/ss-seo`: one phase's work, or a spec-driven cycle. `/ss-learn`: cross-project patterns and harness improvements.

## Founder controls

Each harness has its own interface. Harness 2 stays in Claude Code. Harness 1 can also be driven from other clients, and both can be watched in a local panel. Details are in [`docs/INTERFAZ.md`](docs/INTERFAZ.md).

**Harness 1 from Claude Desktop, Codex or OpenCode.** `sisaas mcp` is an MCP server over stdio. It exposes the project status, the current phase's instructions, the Strategy documents, comments on paragraphs and the open questions. It has no signing tool, so a chat client can never sign a gate. Register it from the project folder with `sisaas setup <agent>`:

```bash
sisaas setup --list                # clients, config paths, and whether this project is registered
sisaas setup claude-desktop        # also: claude-code, codex, opencode
sisaas setup codex --dry-run       # show the diff without writing
sisaas setup codex --remove        # undo it
```

Every write keeps a snapshot of the previous config. Restart the client afterwards.

**The panel.** Run `sisaas panel` from your own terminal, in the project folder. It serves `127.0.0.1` on a free port behind a tokenised link (`--no-open` skips the browser).

The Estrategia tab reads the documents, takes comments per paragraph (they reach the chat through MCP), answers open questions and signs gates. Signing needs the exact phrase (for example "apruebo definition") and a six-character code that `sisaas panel` prints only in an interactive terminal. An agent's Bash tool is not one, so an agent cannot start the panel and read the code. The code changes after every signature, and five wrong codes lock signing until the panel restarts. 
The Construcción tab is read-only: stories with status, review verdict, receipt and token cost, the guard refusals that fired, and recent delegations. `/sisaas:panel` only reminds you of this; it never starts the panel.

To sign from the terminal instead, run `sisaas gate approve --phase definition` (or `refinement`, `transition`) yourself. The `check-human-gate` hook refuses it to agents.

**Harness 2 without Harness 1.** In a fresh Strategy project, import your own documents:

```bash
sisaas import --prd PRD.md --architecture ARCHITECTURE.md --backlog specs/feature_list.json
sisaas import ... --design DESIGN.md --dry-run   # --design is optional; --dry-run prints the plan only
```

It validates the files and each story's acceptance criteria, records their origin with a sha256 per file, and marks the Strategy gates `skipped` with reason `imported`. It signs nothing: you still run `sisaas gate approve --phase transition`, or sign in the panel.

**Guard refusals and guard mode.** Every refusal by a blocking hook is appended, redacted, to `.sisaas/logs/guard-blocks.jsonl`, and `sisaas status` counts the ones you have not seen.

```bash
sisaas guards                  # recent refusals (--json, --limit <n>)
sisaas guards ack              # mark them as seen
sisaas guards mode             # current mode, disabled hooks, and the floor
sisaas guards mode normal|light|off --reason "..."   # your terminal only; the floor stays on
sisaas guards disable <hook> --reason "..."          # one non-floor hook; `sisaas guards enable <hook>` undoes it
```

`light` skips the process guards and advisories. `off` also skips heavy-command checks, NUL-byte checks and bookkeeping. The floor stays on in every mode (see below). The mode change is audited in `.sisaas/logs/guard-mode.jsonl`.

## Security model

SiSaaS guards are hooks that run before an agent's tool call. A refusal is deterministic: an agent's instructions cannot override it, and a refusal is written to name the command or human action that resolves it.

What the guards block:

- Writing code before `gates.transition` is approved, and writing code in `implementation` without an active story.
- Writes under a frozen path (`sisaas freeze add`), and shell writes that bypass the Write and Edit guards.
- Destructive commands (`rm -rf`, `git reset --hard`, forced pushes, `DROP TABLE` and similar), in Bash and in PowerShell.
- An agent approving or rejecting a human-signed gate, starting the panel through a pseudo-terminal wrapper, or opening the local panel with a browser tool.
- Reading secrets: private keys, cloud credential stores and environment dumps in any directory, and `.env*`, `credentials.json` and `secrets.*` inside a SiSaaS project.

What never turns off, in any guard mode or `gate_mode` (the floor): the human-signed gates and the Transition Gate, frozen paths, destructive commands, secret reads, the agent-signing and local-panel guards, the security scanner hook, and shell writes to the harness's control files. Two of the rules above are process rules and follow the guard mode: the active-story scope check in `implementation` and "write source with Write/Edit, not the shell" (both off in `light` and `off`). Guard mode changes need your terminal, and the hooks never crash a session: an internal error lets the call through, and only a deliberate refusal blocks it.

Known limits are tracked in [`docs/PENDING.md`](docs/PENDING.md). The hooks and their rationale are in [`hooks/README.md`](hooks/README.md). To report a vulnerability, follow [`SECURITY.md`](SECURITY.md): use GitHub's private reporting, not a public issue.

## Project layout

`sisaas init` creates this in a new project:

```text
my-startup/
├── AGENTS.md              # instructions for Claude Code
├── init.sh                # environment validation
├── docs/
│   ├── strategy/          # PRD, Market Intelligence, Viability, Business Plan, ...
│   └── operations/        # Architecture, backlog, Design System, playbook, conventions
├── specs/                 # feature_list.json (all stories, with status) and per-story specs
├── src/                   # the product, written after the Transition Gate
├── .github/workflows/     # sisaas-gates.yml: the project's own CI
├── .claude/               # hooks and settings.json (hook registration)
└── .sisaas/
    ├── state.json         # phase, gates, core, rigor, gate_mode, harness_version
    ├── EVIDENCE.md        # your gate record; `gate review` reads it
    ├── CHECKPOINTS.md     # Gate criteria for all 18 phases
    ├── progress/          # current.md and history.md: Claude's memory
    └── process/ · templates/ · rules/ · scripts/ · ...
```

Deliverables live at the root; the machinery is under `.sisaas/`. A project has no `.claude/agents/`: the plugin's agents are the only executable copy, and the project records `harness_version` in `state.json` so a run can be reproduced.

## FAQ

**Do I need the CLI if I only use the plugin?** Yes. The plugin's MCP server runs `sisaas mcp`, so the CLI has to be installed for it to start.

**Can an agent sign a gate for me?** Not the three human-signed gates, in any mode. Under `gate_mode: auto` the other gates may be signed by an agent; under `human` every gate waits for you.

**Can I start from a later phase, or from existing work?** Yes: `--from-phase`, `sisaas phase skip`, `/ss-audit` for an existing codebase, `sisaas import` for your own PRD, architecture and backlog.

**What if a tool or API key is missing?** Record it with `--skip` or `--missing-keys`. It is documented and skipped, and it does not block a gate.

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup, tests, the repo layout and the architecture, and [`CLAUDE.md`](CLAUDE.md) for the rules that bite. `npm test` runs every CI check locally. Release notes are in [`CHANGELOG.md`](CHANGELOG.md); security reports go through [`SECURITY.md`](SECURITY.md).

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Support

SiSaaS is free and open source. If it helped you, use the support badge above or [sponsor 100FOUNTS on GitHub](https://github.com/sponsors/100FOUNTS).

Set `SISAAS_SUPPORT_URL` before launching the local panel to override its donation link with an HTTPS URL, or set it to an empty string to hide the footer. Invalid values use the default link.

## License

MIT. See [LICENSE](LICENSE).
