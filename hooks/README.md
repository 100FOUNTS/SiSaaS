# SiSaaS hooks — what `hooks.json` registers, and why

This file holds the documentation that used to live inside `hooks/hooks.json` as `_doc` / `_note`
keys. Claude Code logged those as unknown keys on every load ("unknown keys … ignored", measured
by `scripts/check-e2e-claude.js` against 2.1.289) — harmless, but noise in every debug log and a
schema the host never promised to tolerate. Moved here on 2026-10-05; the registration itself is
unchanged. `scripts/check-hooks-wiring.js` checks the registration against the files — never
against this prose.

## The whole file

SiSaaS plugin hooks. Paths use `${CLAUDE_PLUGIN_ROOT}` so they resolve wherever the plugin is
installed. Every hook here self-guards on a `state.json` existing in the working directory — with
the plugin enabled globally these fire in EVERY project, and only SiSaaS projects should be
affected. Do not remove those guards.

**One hook, one run (2026-10-05).** A project made by `sisaas init` registers its own copies
(`.claude/settings.json` → `node .claude/hooks/<hook>.js`), and Claude Code ran both copies: in 7 of
7 hooked e2e sessions every hook fired twice. The project copy is authoritative; a plugin copy that
finds the same file registered by the project for the same event and tool exits 0 without acting
(`lib/defer-to-project.js`, which states what it cannot see). Outside a project, or where the
project's registration does not cover the call, the plugin copy acts as before.

**Except a guard (A3, 2026-10-05).** The helper cannot see whether Claude Code loaded the project's
settings at all — an untrusted workspace or `--setting-sources user` skips them — and a guard that
defers to a copy that never ran guards nothing. So the BLOCKING guards (`NEVER_DEFER` in
`lib/defer-to-project.js`: check-secret-read, check-transition-gate, check-freeze, check-spec-freeze,
check-destructive-command, check-bash-write, check-heavy-command, check-human-gate,
check-local-browser, insaits-security-wrapper) never ask the helper and run from both copies.
A refusal can arrive twice with the same verdict.
`check-heavy-command` keys its lease and its suite spend on `tool_use_id`, so the twin copy of one
call passes on its own lease and is billed once. The advisory and recording hooks defer: session-start, record-delegation,
post-write-dispatch (and the sub-hooks it loads), check-leader-idle — whose exit 2 holds a Stop
once with one sentence and refuses no tool call — and check-report-cap, whose exit 2 holds one
SubagentStop once to shorten a report (`ADVISORY_EXIT2`).
`scripts/check-hooks-wiring.js` refuses a hook that can exit 2 and is in neither list, a guard that
asks the helper, and an advisory hook that does not; `scripts/check-e2e-claude.js` asserts, in the
real Claude Code, that the guards acted from every copy present with one verdict and every advisory
hook exactly once.

## Founder switch

Run `sisaas guards mode` to see the current setting, disabled hooks, and the floor. In your
own terminal, run `sisaas guards mode <normal|light|off> --reason "<why>"`. Light skips the
process guards and advisories, including the source-file rule in `check-bash-write`. Off also
skips heavy-command checks, NUL-byte checks, and bookkeeping. Frozen paths and harness control
files stay protected in both modes. The dispatcher still runs to release a heavy-command lock
and each sub-hook decides whether to run.

Use `sisaas guards disable <hook> --reason "<why>"` and `sisaas guards enable <hook>` for
individual non-floor hooks. The disabled list persists across mode changes. Session start and
`sisaas status` show the effective mode. Each change appends a SHA-256 of the mode file to
`.sisaas/logs/guard-mode.jsonl`. A missing or unreadable mode defaults to normal. The reader also
falls back to normal when the latest audit hash differs or an older file requests relaxed guards
without an audit record. Session start reports a read failure. The CLI requires terminal input
and output for changes. Agents can query the effective mode through the CLI.

## PreToolUse — `check-secret-read.js` (Read|Grep|Edit|MultiEdit|Write|NotebookEdit|Bash|PowerShell|Monitor)

The secret-read guard covers both file reads and shell commands. The first Read matcher
in the hook registration handles common file reads using string comparisons.

The ONE deliberate exception to the self-guard rule above: its MACHINE tier (`~/.ssh` keys,
`~/.aws/credentials` and the other credential stores, private keys proven by content, environment
dumps) fires in every repository, because a machine credential is never an agent's business
anywhere; its PROJECT tier (`.env*`, `credentials.json`, `secrets.*`) self-guards on a `state.json`
like every other hook. Glob is not matched on purpose: it lists names, never content. The escape is
`SISAAS_ALLOW_SECRET_READ=1` in the environment that launches Claude Code — typed into a command it
does nothing.

## PreToolUse — `check-transition-gate.js` + `check-freeze.js` (Write|Edit|MultiEdit|NotebookEdit)

The Write/Edit and shell guards resolve symlinks before comparing control paths and compare
hardlinked targets with protected files in the owning project. They protect the upgrade journal,
mode audit log, and mode and receipt lock directories alongside the existing control files.
The shell guard also refuses literal link operations that touch `.sisaas/` or `.claude/`.

## PreToolUse — `check-destructive-command.js`, `check-bash-write.js`, `check-heavy-command.js` (Bash|PowerShell|Monitor)

`check-heavy-command` WAITS (up to `SISAAS_HEAVY_WAIT_MS`, default 60 s) for the machine-wide heavy
lock before letting a test/build/install run, so its timeout is deliberately long. When the wait
runs out the refusal names the holder (command, directory, pid, how long it has held the lock). Light commands
exit immediately. `check-bash-write` closes finding §C: every other write guard hangs off the
Write|Edit matcher, so `cat > src/x.ts <<EOF` consulted NONE of them — it must run BEFORE
`check-heavy-command`, or a blocked write still waits on the heavy lock first.

PowerShell is in every matcher Bash is in (2026-10-04): on Windows Claude Code offers a PowerShell
tool with the same `command` field, and with `Bash` alone an agent on it met none of these guards —
`Remove-Item -Recurse -Force`, `Set-Content src/app.ts`, `npm test` beside a running suite and
`Get-Content .env.local` all exited 0. Each hook also parses the PowerShell forms. Monitor joined
the set on 2026-10-05: it runs a `command` in the Bash shell and streams its stdout into the
conversation, and an adversarial review streamed a planted `.env.local` through it past every
guard. `scripts/check-hooks-wiring.js` refuses a matcher that sees one of Bash/PowerShell/Monitor
and not all three.

## PreToolUse — `check-human-gate.js` (Bash|PowerShell|Monitor)

Added 2026-12-09 with the panel (`docs/INTERFAZ.md` §3, CATEDRA §183). Before it, an agent could
run `sisaas gate approve --phase definition` through Bash and none of the guards above noticed: the
messages of `check-freeze` and `check-transition-gate` name the command, which is not the same as
refusing it. This one refuses `sisaas gate approve` and `sisaas gate reject` — also as `npx sisaas`
or `node dist/index.js`, behind common shell wrappers and package runners, or in a literal
`bash -c` or `eval` — when the phase is one of `ALWAYS_HUMAN_GATES` (`definition`, `refinement`, `transition`;
`check-parallel-lists.js` compares this copy with `cli/src/lib/state.ts`). Without `--phase` it reads
the current phase from the nearest `.sisaas/state.json`, and refuses when it cannot read it. With
`gate_mode: auto` the other gates stay signable by an agent, as before.

It reserves guard-mode changes for the founder (see Founder switch).

It also refuses `sisaas panel` when the command runs inside a pty wrapper (`script`, `unbuffer`,
`expect`, `socat ... pty`, Python `pty`): the panel prints its signing code only when it runs in an
interactive terminal, and an agent's Bash is not one, so a wrapper that fakes a terminal would hand
the agent the code. The inspection is static and bounded (it parses the words of the command, never
executes them); a quoted commit-message heredoc is data and stays allowed. A human typing the
command in their own terminal never reaches a hook. The message is static — arguments and paths can
carry secrets — and it is a NEVER_DEFER guard: it runs from the plugin and the project copy. Panel signing codes
are issued at runtime in the terminal.

## PreToolUse — `check-local-browser.js` (browser automation MCP tools)

Matcher `mcp__claude-in-chrome__.*|mcp__Claude_Browser__.*|mcp__.*playwright.*|mcp__.*browser.*`.
The panel is a page on `127.0.0.1`, and an agent with a browser tool could open it, but it cannot
sign without the code from the human's terminal; this closes the rest of that road. It refuses a
tool call whose input carries a literal local destination (`localhost`, `*.localhost`, `127.*`,
`[::1]`, `0.0.0.0`), including bare hosts typed into an address bar. No DNS lookup, no JavaScript
execution, so a hostname that resolves to loopback is not seen. Its verdict covers the strings of
the current call only: it does not know where the page the agent already has open points. The
refusal is logged without a target, because the URL can carry the panel's token.

## Project logs — `.sisaas/logs/`

Every exit-2 refusal of a blocking guard appends one line to `.sisaas/logs/guard-blocks.jsonl`
(`ts`, `hook`, `tool`, `reason`, `target`), through `lib/record-block.js` and `lib/project-log.js`.
Before 2026-12-09 a refusal left nothing but stderr, so "a guard fired" could not be shown to
anyone afterwards. `target` is the command or path, redacted with `lib/secret-shapes.js`; a hook that
cannot write the log still refuses. Stop and SubagentStop holds use their event name as the `tool`.

Both copies of a blocking guard run (see "Except a guard" above), so the plugin's and the
project's copy can each append the same refusal. The log keeps both — it is append-only and written
by hooks that cannot see each other — and **the readers drop the second copy**: `sisaas guards`,
`sisaas status` and the panel treat two lines with the same hook, tool and target within two seconds
as one. `sisaas guards ack` stores the time up to which the refusals have been seen in
`guard-blocks.seen`; `status` reports only the ones after it.

## PreToolUse — `record-delegation.js` (Task|Agent)

Appends one line per delegation to `.sisaas/logs/delegations.jsonl`: `ts`, `subagent_type`, a
description cut to 200 characters and the `model` when the call names one. It never refuses and
exits 0 on any error. It is a recording hook, so the project's copy wins (`defer-to-project`) and a
call is recorded once. The Construcción tab of the panel and `status --json` read it.

Both logs are local to the project. When one passes 1 MiB it keeps its newest half; a corrupt or
half-written line is skipped by the readers without invalidating the rest.

## Stop — `check-leader-idle.js`

Every other guard in the file has a TOOL CALL for a subject. The leader's failure mode is the
ABSENCE of one — ending the turn with text while stories sit `in_progress` and nothing runs — so no
PreToolUse matcher could ever see it, and the rule stayed prose while every rule around it got a
gate. 2026-09-15: the founder measured the machine empty twice in one session and asked what was
structurally wrong. This is the answer. It blocks the stop ONCE (`stop_hook_active` is the loop
guard, checked first), names the stories in flight, and takes a sentence for an answer — because it
cannot see running subagents, and a guard that cannot see must ask rather than refuse.

## SubagentStop — `check-report-cap.js`

"Hard cap: 40 lines" sat in every `ss-*` agent as prose; `check-shared-blocks.js` checks only that
the sentence is THERE. A 300-line subagent report landed whole in the leader's context — the cost the
rule exists to prevent (adopted from gentle-shell's `agents-report-cap`: the child report that enters
the parent is capped, the full report stays recoverable). What a hook can do, measured against the
pinned 2.1.289 binary (`strings` on the native build, then a live session — see the sprint note): the
event `SubagentStop` exists and delivers `hook_event_name`, `stop_hook_active`, `agent_id`,
`agent_type`, `agent_transcript_path` and `last_assistant_message` (optional: the text that would be
returned to the parent), beside the common `session_id` / `transcript_path` / `cwd`. Exit 2 keeps the
subagent running and gives it stderr; its NEXT final message is what the parent receives. The host
caps consecutive blocks itself (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`, default 8). A hook cannot edit or
truncate the report on its way to the parent — so this asks, once.

For an `ss-*` agent in a SiSaaS project whose final message has more than 40 non-blank lines, the hook
writes it VERBATIM to `.sisaas/progress/reports/<utc>-<agent>-<id>-<hash>.md` itself (so the full text
survives even if the subagent never complies), then blocks with the path and a request for a summary
of at most 40 lines ending in `Full report: <path>`. `stop_hook_active` is the loop guard, checked
before anything else; on the retry an over-cap report is saved the same way and let through. It fails
open on every error, and it is advisory: a flow hook, never a tool-call refusal, deferring to the
project's own copy like `check-leader-idle`.

What it does NOT guarantee: shortening (a subagent that repeats the long report is let through after
one ask), a cap on anything but the final message, `ss-*` only (a general-purpose subagent in the
project is not held to a SiSaaS rule), and a physical line count (40 enormous lines pass).
`scripts/check-report-cap-hook.js` runs the hook on transcript fixtures: under the cap passes, over
the cap saves and blocks once, `stop_hook_active` passes.

## PostToolUse — `post-write-dispatch.js` (Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Monitor)

Runs the recorders (`post-write-phase11`, `ss-learn-capture`, `session-checkpoint`,
`track-token-usage`, `track-trajectory` and the rest of its `HOOKS` array) in ONE process instead of
one each. Each re-checks the tool name, so their original matchers are preserved.
`track-token-usage` previously used matcher `*` — ~78 ms of Node startup on every Read/Grep/Glob; it
is cursor-based so a lower frequency loses nothing. (The old note said "four" while the dispatcher
ran five — `track-trajectory` joined and the prose did not; `check-hooks-wiring` compares the
dispatcher list against the files, not against this sentence.)

**Tokens per story.** In a Build phase, `track-token-usage` also adds each delta to
`state.json.token_usage_by_story`, keyed by the story whose status in `specs/feature_list.json` is
`in_progress`. With none, with more than one, or with an unreadable feature list, the delta goes to
`_unattributed`. These are tokens, never dollars; `sisaas story list`, `sisaas cost`, `status --json`
and the panel's Construcción "Costo" column read them.

## PreToolUse — `warn-context-occupancy.js` (every tool)

Long leader sessions previously had no context measurement. This advisory reads
`transcript_path`, scans backwards to the latest `type: "assistant"` entry, and uses
`message.usage.input_tokens + cache_creation_input_tokens + cache_read_input_tokens`.
These are the fields already consumed by `track-token-usage.js` and emitted by
`scripts/e2e/fake-anthropic.js`; `scripts/fixtures/context-warning/` pins their transcript
shape. Unlike phase cost tracking, occupancy includes the cached prefix, once, from
one request. It neither sums turns nor adds output tokens to the input occupancy.

Defaults: a **200,000-token window** and **70% of that window** (140,000 tokens).
This is a configurable budgeting assumption, not model/window autodetection. It leaves
60,000 tokens for coordination, verification and compaction, while 15% would nudge at
30,000 tokens, long before this assumed window is pressured. No universal degradation
point is claimed. Set the actual model window when it differs.

Configuration (positive finite token counts, env before state before defaults):
`SISAAS_CONTEXT_WINDOW_TOKENS`, `SISAAS_CONTEXT_THRESHOLD_TOKENS`, or
`state.json.context_warning.window_tokens` / `threshold_tokens`. Invalid values fall
back; the threshold is capped at the configured window. Without an explicit threshold,
it follows 70% of the configured window. `.sisaas/state.json` takes precedence over
legacy root `state.json`; missing, invalid or `_fixture` state produces no advisory.

At or above threshold, PreToolUse `hookSpecificOutput.additionalContext` asks the agent
to delegate the next bounded unit to a subagent or compact. Exit is always 0, with no
permission decision: the current tool call stays allowed. `.claude/.context-warning.json`
remembers the above/below observation per absolute transcript path. Remaining above is
silent; observing a later input below the threshold rearms the next crossing. Missing
usage does not rearm. A compacted request must actually be observed below threshold;
a crossing entirely between hook invocations cannot be detected. A new transcript path
has independent memory. Concurrent invocations are best effort (no blocking lock).

The plugin defers to an identical registered project copy via `defer-to-project.js`,
as other advisories do; it is outside `NEVER_DEFER` and outside the post-write
`HOOKS` array. PreToolUse on every tool also covers sessions that only read. Transcript,
configuration or cursor I/O failures fail open. This is the latest reported input usage,
not a live count of pending tool results or the host's compaction overhead. It does not
aggregate subagent transcripts. Run `node scripts/check-context-warning.js` for fixtures.
