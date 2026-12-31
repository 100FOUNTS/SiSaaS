# Changelog

All notable changes to SiSaaS are recorded here. The format follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/)
and the project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

There are two version lines, and they move independently:

- **The harness version** is the `version` in `.claude-plugin/plugin.json` (the root `package.json` agrees with it). It versions
  the plugin: the agents, skills, hooks and the template `sisaas init` installs. It is the version this changelog is organised
  by, and the one SiSaaS stamps on each signed gate in `state.json` (`harnessVersions` in `cli/src/lib/state.ts`), so a run can be
  reproduced.
- **The CLI package version** is the `version` in `cli/package.json`, and what `sisaas --version` prints. It versions the `sisaas`
  build only. Each release below says which CLI version it carries.

Most of the project's design record is in Spanish (`docs/`); section references such as "Sprint 22" and "§183" point into
[`docs/ROADMAP.md`](docs/ROADMAP.md) and [`docs/CATEDRA.md`](docs/CATEDRA.md).

## [Unreleased]

### Changed

- **The default profile, `fast`, now runs with `gate_mode: auto`** (it was `assisted`). You sign `definition`, `refinement`, the
  Transition Gate and the build-first close; an agent signs the rest, `legal`, `viability` and `security` included, and `init`
  says so. The first promotion to production still needs your yes, asked at the close. Existing projects keep their
  `gate_mode` and may read `fast*`. To sign everything: `sisaas axis set gate_mode human --reason "…"`.
- `sisaas init --gate-mode` asks for a `--reason` only when it removes human signatures from the profile.
- **Stage 0 holds the Transition Gate** (§187). When the backlog has a validation stage, its result is a founder question
  for the crossing. Under `gate_mode: human` the gate waits for the answer; under `assisted` and `auto` it adds no stop, and
  `gate review` and the signature print the assumed position being accepted.
- In `autonomous`, a blocked story or an `ai: true` eval set waits alone while the other startable stories keep running.
- `ss-leader` dispatches the human walkthrough when an epic is finished, instead of leaving it for the `testing` phase.
- `.sisaas/process/phases/` holds only the reference sections an agent opens. Thirteen files no agent read are gone; existing
  projects keep their copies.
- `test-driven-development` and `requesting-code-review` are no longer required skills: no agent activated them.

### Fixed

- `ss-leader` and `AGENTS.md` told `gate_mode: auto` to wait for a human at every phase. It now stops only at `definition`,
  `refinement` and the Transition Gate, as `ss-run` already said.
- A viability score below 75 no longer reads as a hard stop in `ss-leader`; the founder decides, as the hook already said.
- `ss-refinement` asks for a reconciled backlog, not a frozen one, and `ss-spec-author` pauses at PROPOSE only in `supervised`.
- Breach notification deadlines are stated per jurisdiction. The deploy notes gave 72 hours for Australia.

## [1.1.0] - 2026-12-18

CLI package version: 0.2.0 (was 0.1.0).

This is the first release after 1.0.0 (2026-07-28), so it carries everything built since: the work summarized in the roadmap from 2026-08-04 to 2026-11-18 and the interface and hardening batches of 2026-12-08 to 2026-12-18.

### Added

- **An interface per harness** (§183, [`docs/INTERFAZ.md`](docs/INTERFAZ.md)). Harness 2 stays in Claude Code; Harness 1 can also
  be driven from other clients, and both can be watched in a local panel.
  - `sisaas panel` serves a local panel on `127.0.0.1` behind a tokenised link. The Estrategia tab reads the Strategy documents,
    takes comments per paragraph, answers open questions and signs gates. Signing needs a typed phrase (for example
    "apruebo definition") and a one-time six-character code that the panel prints only in an interactive terminal; five wrong codes
    lock signing until the panel restarts. The Construcción tab is read-only: stories, review verdicts, receipts, token cost per
    story, the guard refusals that fired and recent delegations.
  - `sisaas mcp` is an MCP server over stdio that exposes Harness 1: status, the current phase's instructions, the Strategy
    documents, comments and open questions. It has no signing tool.
  - `sisaas setup <agent>` registers that server in Claude Code, Claude Desktop, Codex or OpenCode, keeping a snapshot of the
    previous configuration. Options: `--list`, `--dry-run`, `--remove`, `--global`.
  - `sisaas import --prd <file> --architecture <file> --backlog <file>` (optional `--design <file>`, `--dry-run`) runs Harness 2
    without Harness 1. It validates the documents, records their provenance with a sha256 per file, and marks the Strategy gates
    `skipped` with the reason `imported`. It signs nothing: the Transition Gate stays with a human.
  - Token cost per story in Harness 2, attributed by `hooks/track-token-usage.js` and shown in `sisaas story list`, `sisaas status --json`
    and the panel. `sisaas status --json` now declares `schema: "sisaas.status/v1"` and `capabilities`, and the four public states
    (working, checking, ready, needs your decision) include the Harness 2 triggers: a blocked story, a rejected review, a guard
    that fired.
  - Persistent logs of guard refusals and delegations in `.sisaas/logs/guard-blocks.jsonl` and `.sisaas/logs/delegations.jsonl`,
    read with `sisaas guards` (`--json`, `--limit <n>`) and cleared from view with `sisaas guards ack`.
  - Distribution files, not yet published: a plugin marketplace (`.claude-plugin/marketplace.json`, installed with
    `/plugin marketplace add 100FOUNTS/SiSaaS`), the MCP server declared in the plugin, the `/sisaas:panel` command, and npm,
    Homebrew and Scoop packaging (`cli/package.json`, `packaging/`).
- **Guard mode.** `sisaas guards mode normal|light|off` and `sisaas guards disable|enable <hook>` let the founder lower the
  process guards from their own terminal (§184). A floor never turns off in any mode (human-signed gates, frozen paths,
  destructive commands, secret reads and the other guards listed in the README's Security model). Every change is audited in
  `.sisaas/logs/guard-mode.jsonl`, and an unreadable setting reads as `normal`.
- **Human-gate hooks.** `check-human-gate` refuses an agent's `sisaas gate approve|reject` on `definition`, `refinement` and
  `transition`, and refuses `sisaas panel` under a pseudo-terminal wrapper. `check-local-browser` refuses browser-automation
  tools aimed at localhost, so an agent cannot reach the panel.
- **`npm test`** runs every CI check locally (`scripts/run-checks.js`), and `cd cli && npx vitest run` runs the first unit tests
  (`cli/test/`: state, gates, risk).
- **Contributor guide.** A root `CLAUDE.md` for people and agents changing this repo, with `AGENTS.md` generated from it
  (`scripts/sync-agents-md.js`) and checked in CI.
- **Phases identified by name** (Sprint 15). `PHASE_ORDER` in the CLI is the one authority; `--from-phase`, `phase skip`,
  `gate approve --phase` and the hooks all take names, and a number is rejected. `sisaas migrate-layout` and layout v2 (Sprint 22)
  move the harness machinery under `.sisaas/`, so a project's root holds only its deliverables. `sisaas init --in-place` brings the
  harness into an existing codebase without overwriting anything.
- **Process axes.** `sisaas profile set explore|fast|balanced|strict` sets every axis with one word, `sisaas axis set` overrides
  one, and `sisaas mode` sets the pauses per story or `build-first`. Rigor is `full`, `light` or `reduced`, and `gate_mode` is
  `human`, `assisted` or `auto`; the always-human gates never follow it.
- **Evidence and review commands.**
  - `sisaas trace`: the requirement-to-scenario-to-test matrix, exits 1 on an orphan.
  - `sisaas prove-red <story>`: proves every test file a story ships can fail without the story's code.
  - `sisaas receipt seal|verify|show`: story receipts that freeze the reviewed state of a story.
  - `sisaas review assess|record|status`: review depth taken from what changed, not from a setting.
  - `sisaas gate review|verify|revised` and rejections that persist.
  - `sisaas story list|start|tier|contract|outcome|gates`, `sisaas tweak start|done|status` (the direct lane for a change that
    needs no spec), `sisaas freeze add|remove|list`, `sisaas ask`, `sisaas facts`, `sisaas cost`, `sisaas trajectory`,
    `sisaas scratch` and `sisaas keys check`.
- **New guards.** `check-bash-write` stops shell writes that bypass the Write and Edit guards; `check-heavy-command` serialises
  heavy test, build and install commands per machine; `check-secret-read`, `check-nul-bytes`, `check-marker-ids` and
  `check-report-cap` cover secrets, NUL bytes in tool parameters, open `[NEEDS CLARIFICATION]` markers and oversized agent reports.
  The shell guards also cover the PowerShell and Monitor tools, not only Bash.
- **Learning and memory.** `ss-learn` resolves lessons and proposes harness changes with provenance, and `scripts/ss-memory.js` keeps
  cross-project memory that is queried instead of re-read (Sprints 25 and 28).
- **Harness checks in CI.** `.github/workflows/harness-checks.yml` (added 2026-08-10) runs the `scripts/check-*.js` checks on every
  push to `main` and every pull request. The harness had no CI of its own at 1.0.0.
- macOS and Windows CI on Node 22, plus an Ubuntu job for the Node 18 minimum.
- A shared support footer in the local panel with an HTTPS override and an option to hide it.
- A README support badge, GitHub Sponsors and Stripe funding links, and a CI check that keeps the donation URL in sync.
- Contributor Covenant Code of Conduct, a pull request checklist, and weekly Dependabot updates.
- README diagrams (Mermaid) of the two harnesses joined by the Transition Gate and of the per-story EXPLORE to VERIFY loop, replacing the text drawing.
- A one-page landing site in `site/`, deployed to GitHub Pages by `.github/workflows/pages.yml` when `site/` changes on `main`, and linked from the README.
- A release workflow: pushing a `vX.Y.Z` tag runs every check and publishes the GitHub release with that version's section of this file. `scripts/check-release.js` refuses a tag that disagrees with the versions or leaves entries under Unreleased.
- A screenshot of the local panel in the README.

### Changed

- **`sisaas upgrade` keeps what the project changed.** An installed manifest plus the hashes every harness file has ever shipped
  (`cli/src/data/shipped-hashes.json`) tell an outdated harness file from a founder's edit. Edited files are kept and listed;
  `--take <path>` replaces one, `--force` replaces all of them, `--dry-run` only classifies, and the before-images stay in
  `.sisaas/backups/` (the three most recent). An interrupted upgrade recovers from a journal on the next `upgrade`, `doctor` or
  `status`. Modified files under `.claude/hooks` and `.claude/settings*.json` are flagged loudly, with the `--take` command that
  restores them.
- **Story receipts live in `.sisaas/receipts.jsonl`**, an append-only ledger, instead of in `state.json`. `readState()` still
  returns `state.receipts`; `writeState()` no longer writes them back, and the first write migrates older receipts in order
  without duplicates. On a copy of a real project `state.json` went from 616 KB to 128 KB and `sisaas receipt verify` reported the
  same result before and after. The ledger merges with `merge=union` when two branches seal receipts in parallel. `gate_log` and
  `correction_log` stay in `state.json`, because the Transition Gate and `check-freeze` read `gate_log`.
- **The heavy-command lock waits 60 seconds, not 240**, and its refusal names the holder (command, directory, pid and how long it
  has held the lock). The command line stored in the lock file is redacted where it is written and where it is shown.
- **Phase order.** `legal` runs before `business`, and `refinement` runs before `viability`. Documents and manifests that said 17
  phases now say 18. A project has no `.claude/agents/`: the plugin's agents are the only executable copy, and the project records
  `harness_version` in `state.json`.
- **Blocking guards never defer.** Advisory hooks defer to an identical project copy, but a guard that can refuse runs from both
  copies with the same verdict, so a project whose settings Claude Code did not load is still guarded.
- **`.mcp.json` is committed with `${VAR}` references**, never literal keys.
- **`README.md` is rewritten** to current standards, and the contributor internals (repository layout, tests, architecture) moved
  to `CONTRIBUTING.md`.

### Fixed

- **`init --from-phase` and `phase skip` could skip the always-human gates.** A project started at `implementation` came out with
  the Transition Gate marked `skipped`, so code could be written with no signature. Both paths now leave `definition`,
  `refinement` and `transition` pending. The only exception is `sisaas import`, which records its provenance and still leaves the
  Transition Gate signature to a human. The first unit test that exercised a late start found it.
- **Guard bypasses.** The shell-write guard had been inert because of a tilde in its pattern; the PowerShell, Monitor and Grep
  tools skipped guards bound to the name "Bash"; a `cd` walked past the destructive-command and write guards; a shell redirect
  walked past every write guard; the Grep tool could read hidden files; and a scope guard fed a story with no declared contract failed open and now fails closed.
- **Adversarial-review fixes (2026-12-09).**
  - Protected paths are compared after resolving symlinks, hardlinks to protected files are refused by inode, and `ln` or
    `cp -l/-s` into `.sisaas` or `.claude` is refused.
  - `check-human-gate` strips wrappers (`timeout`, `nice`, `sudo`, `env`, `xargs`, `npx`, `pnpm dlx`, `bunx`, `yarn`, `npm exec`)
    before judging `gate approve`, `gate reject` and `guards`.
  - `sisaas guards mode|disable|enable` change nothing without a real terminal, and a guard-mode file that does not match the
    hash of the last audit line reads as `normal`.
  - An agent cannot start the panel with a test signing code, and per-hook disable reasons no longer overwrite the mode's reason.
  - `run-checks --only` with no match fails, no empty backups are written, and a symlink no longer aborts `upgrade --force`.
- **`sisaas upgrade` data loss.** It had deleted checklist ticks and the project's evidence record. Recovery now refuses a journal
  whose backup is not a real `.sisaas/backups/upgrade-<timestamp>` directory or whose paths leave the upgrade's scope, and deletes
  nothing in that case.
- **Gate and CLI defects found by running them.** `gate approve` could write the wrong phase into a project; `sisaas init` exited 1
  on its own default value; the pre-commit hook never applied the architecture-boundary rules in layout v2 projects; and several
  checks only turned green on a developer machine and red on a clean checkout. CI had never passed until Sprint 20.
- The CLI starts on Node 18, the stated minimum. `chalk` 5 and `ora` 8 are ESM only, so every command failed there; it now uses `chalk` 4 and `ora` 5.
- Windows: `sisaas setup` registers a command MCP clients can start when `sisaas` on PATH is an npm `.cmd` shim, `sisaas init --in-place` appends to a hidden `.gitignore` instead of failing, and `sisaas upgrade` can flush its journal.
- CI on `main`: the shipped-hash check rewrote a file in `cli/src`, so the end-to-end step refused the built CLI as stale.

### Security

- **The human floor holds against agents.** An agent can no longer sign `definition`, `refinement` or `transition` through Bash
  (including wrapped, chained and pseudo-terminal forms), through the panel, or through a browser tool aimed at localhost. The panel's signing code is
  printed only to an interactive terminal and changes after every signature.
- **Aliasing and journal forgery closed.** Symlink and hardlink aliases of protected files are refused, the upgrade journal, the
  guard-mode audit log and the lock directories are protected, and a forged upgrade journal can no longer make `upgrade` delete
  outside the project.
- **Secrets are not read.** `check-secret-read` refuses reading private keys, cloud credential stores and environment dumps, and
  `.env*`, `credentials.json` and `secrets.*` inside a project. `sisaas keys check` answers "is it set?" without printing a value.
  `check-mcp-secrets` rejects literal API keys in `.mcp.json`, `permissions.deny` covers credential files in the template, and an
  opt-in sandbox profile (`claude --settings .claude/sandbox-secrets.json`) is shipped off by default.
- **Redaction.** Guard-refusal logs, the heavy-command lock file and the learning store pass through one list of credential shapes
  (`hooks/lib/secret-shapes.js`).
- **Third-party skills are scanned** before they are trusted (`scripts/check-skill-security.js`).

Known limits of the guards are tracked in [`docs/PENDING.md`](docs/PENDING.md); the guard classes are not exhausted.

## 1.0.0 - 2026-07-28

The first release of the harness as a Claude Code plugin, in the official plugin layout: `.claude-plugin/plugin.json`, 24 agents,
11 hooks registered in `hooks/hooks.json`, and the skills, with a `sisaas` CLI beside it. It ran 17 phases in two halves. Strategy
produced documents only, and a pre-tool hook blocked code writes until a founder signed the Transition Gate. Execution then built
each story spec first: EXPLORE, PROPOSE, SPEC with a Gherkin `.feature` file, IMPLEMENT, MUTATE and VERIFY. It also shipped the
skill-dependency contract (`skills-manifest.json` and `scripts/check-skill-contract.js`), an eval gate for AI stories, a
project-core axis (`software`, `hardware`, `model`, `research`, `business`, `concept`), a Design System phase between Architecture
and Backlog, and the correction cascade that carries a change up and down the phases.

[Unreleased]: https://github.com/100FOUNTS/SiSaaS/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/100FOUNTS/SiSaaS/releases/tag/v1.1.0
