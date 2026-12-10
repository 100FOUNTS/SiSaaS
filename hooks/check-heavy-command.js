#!/usr/bin/env node
// PreToolUse hook — Heavy Command Governor
//
// Why this exists (2026-08-27, the dogfood project Harness 2). After a rate-limit cut, the
// orchestrator relaunched three subagents at once; two of them ran `pnpm test` (vitest,
// 8 forked jsdom workers each) while a third ran `pnpm install` in a worktree — and three
// OTHER Claude Code sessions on the same machine were running their own subagents. Node
// process count went past forty, RAM ran out, and the machine froze. Nothing in the
// harness could have said no: the "one heavy thing at a time" rule was a convention
// in a prompt, and conventions do not survive a 429.
//
// This is the mechanism. For any Bash command that matches a HEAVY pattern (test runners,
// bundler builds, dev servers, type checks, package installs) it does two things:
//
//   1. Circuit breaker — if the machine is already overloaded (too many node processes,
//      or too little free RAM) the command is refused with exit 2 and a diagnosis.
//   2. Machine-wide lock — one heavy command at a time across EVERY SiSaaS session on
//      this host. The lock lives in the OS temp dir, not in the project, precisely
//      because the sessions that hurt each other were in different projects. A second
//      heavy command WAITS (polling) until the first releases or its lease expires,
//      then proceeds; if the wait runs out it is refused with exit 2 so the agent can
//      retry later instead of piling on.
//
// The lease expires at the Bash call's own `timeout` (default 120 s, max 600 s) plus
// slack, so a subagent that dies mid-command cannot hold the lock forever. The dispatcher
// sub-hook `heavy-lock-release.js` frees it early on PostToolUse.
//
// Light commands (ls, git, grep, node -e …) pay nothing: pattern miss → exit 0 before
// any process counting happens.
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to the agent as the reason)
//
// What the breaker counts (2026-08-29). Only node processes that can be WORKERS — test
// forks, bundlers, type checkers, dev servers, installs. Every Claude Code session also
// keeps ~20 resident, idle node processes alive for its whole life: one per MCP server
// plus its npx wrapper, the status line, Claude Code itself. Three open sessions read as
// 70+ node processes with 5 GB free, and PIPE-01 was refused before its first test. Those
// processes cost RAM — the RAM floor still sees them — but they are not what froze the
// machine, and counting them made the breaker measure "how many sessions are open"
// instead of "how much is running". `node check-heavy-command.js --classify` reads
// command lines on stdin and prints the split; the test proves the rule through it.
//
// Tunables (env): SISAAS_HEAVY_LOCK=0 disables the guard entirely ·
//   SISAAS_HEAVY_WAIT_MS (default 60000) · SISAAS_HEAVY_MAX_NODE (default 24, workers only) ·
//   SISAAS_HEAVY_MIN_FREE_MB (default 1536) · SISAAS_HEAVY_LOCK_PATH (test override) ·
//   SISAAS_HEAVY_ALIVE_PATTERN (test override: what counts as a live heavy process)

'use strict';

const fs = require('fs');
const path = require('path');

// The lock file and the refusal both carry the holder's command line, which can carry a credential
// (`curl -H "Authorization: …"`, `--token sk-…`). Redacted where it is written AND where it is shown
// (a lock file from an older version was never redacted). No redactor → no command text at all.
let redact = () => null;
try { ({ redact } = require('./lib/secret-shapes.js')); } catch { /* stale project copy without lib/ */ }

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }
const os = require('os');
const cp = require('child_process');

// A package manager's own options before the script (A2, 2026-10-05): `pnpm -C apps/web build`,
// `npm --prefix apps/web test`, `pnpm --filter web test`, `yarn --cwd x build`. The patterns wanted
// the script right after the manager, so a monorepo's per-package run walked past a held lock. An
// option may carry a value (`-C dir`, `--prefix=dir`); a value never starts with `-`.
const PM_OPTS = String.raw`(?:\s+--?[A-Za-z][\w-]*(?:=\S+|\s+(?!-)\S+)?)*`;

const HEAVY_PATTERNS = [
  { re: /\bvitest\b/i, label: 'vitest' },
  { re: /\bjest\b/i, label: 'jest' },
  { re: /\bplaywright\s+test\b/i, label: 'playwright' },
  { re: /\bstryker\b/i, label: 'stryker (mutation testing)' },
  { re: /\bnext\s+(build|dev|start)\b/i, label: 'next build/dev' },
  { re: /\btsc\b/i, label: 'tsc' },
  { re: /\bpytest\b/i, label: 'pytest' },
  { re: new RegExp(String.raw`\b(pnpm|npm|yarn|bun)` + PM_OPTS + String.raw`\s+(run` + PM_OPTS + String.raw`\s+)?(test|build|dev|typecheck|coverage|e2e|lint)(:[\w-]+)?\b`, 'i'),
    label: 'package script (test/build/dev/typecheck/lint)' },
  { re: new RegExp(String.raw`\b(pnpm|npm|yarn|bun)` + PM_OPTS + String.raw`\s+(install|ci|i|add)\b`, 'i'), label: 'package install' },
  { re: /\bnpx\s+(vitest|playwright|tsc|stryker|jest)\b/i, label: 'npx runner' },
  // R4-13 (2026-10-05): the task runners in front of the same scripts — `npm run --prefix cli build`
  // is above (options after `run`), and these run a build or a suite under another name.
  { re: /\bturbo(?:\s+run)?(?:\s+[\w:@./=-]+)*?\s+(?:build|test|lint|typecheck|dev|e2e)\b/i, label: 'turbo task' },
  { re: /\bnx\s+(?:run-many|affected|run|build|test|lint|e2e)\b/i, label: 'nx task' },
  { re: /\bmake(?:\s+-\S+)*\s+(?:test|tests|build|check|all|e2e|lint|ci)\b/i, label: 'make target' },
];

function num(v, dflt) {
  if (v === undefined || v === null || v === '') return dflt;
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

// ── Full-suite budget, per agent session ─────────────────────────────────────────────
//
// Why this exists (2026-09-11, the field run). Five stories closed at ~450k tokens and about an hour of
// agent time EACH; the worst was a twenty-line change at 619k across three agents. A large part
// of that is the whole offline suite — 330 files, 3600 tests — run again and again by one agent:
// between tasks, "to see where we are", after a gate that had not changed, and once more at the
// end. On a shared tree its number is not even attributable to the story running it.
//
// The agent briefs were told: run it ONCE, at the end. THE INSTRUCTION DID NOT HOLD. The very
// next reviewer, with the new brief installed, ran the full suite and the build anyway. That is
// this project's own doctrine arriving on schedule: an instruction becomes real when it has to
// leave a trace in an artifact something else verifies. This is the artifact.
//
// The budget is per SESSION, so an implementer's run and its reviewer's run do not compete — they
// are different sessions and each gets its own. It is 2 rather than 1 on purpose: a suite that
// comes back RED is a legitimate reason to fix and re-run, and a governor that punishes the
// honest second run teaches agents to stop running gates at all, which is far worse than the cost
// it saves. The THIRD is the one that is nearly always a re-measurement of something already
// known.
//
// What it does NOT touch: a scoped run. `vitest run src/lib/foo.test.ts` carries a path and is
// not a full suite, so the escape from this budget is the thing we wanted agents doing anyway.
/**
 * THE ESCAPE HATCH HAS TO BE REACHABLE FROM WHERE THE AGENT STANDS, and the first version's was
 * not. The refusal message said "set `SISAAS_SUITE_BUDGET=0` for that one command" — but this hook
 * reads its own `process.env` BEFORE the agent's command text is ever parsed, so an inline prefix
 * (`SISAAS_SUITE_BUDGET=0 npm test`) never reaches it. The instruction was impossible to follow,
 * and the agent that tried it reported so rather than concluding it had done something wrong.
 *
 * That is the same defect as telling a reviewer to pass a flag a command does not have: an
 * instruction that cannot be obeyed is worse than no instruction, because it spends the reader's
 * time and then makes them doubt their own reading.
 *
 * So the prefix in the COMMAND TEXT counts. It is deliberately not silent — the whole point of an
 * override is that the decision is visible in the transcript instead of a gate quietly not firing.
 */
const ENV_BUDGET = num(process.env.SISAAS_SUITE_BUDGET, 2);
const INLINE_OVERRIDE = /(?:^|[;&|]\s*)SISAAS_SUITE_BUDGET\s*=\s*(\d+)\b/;
// PowerShell's form of the same override (2026-10-04): a `VAR=0` prefix is not PowerShell syntax —
// it reads as a command named `SISAAS_SUITE_BUDGET=0` — so `$env:SISAAS_SUITE_BUDGET=0; npm test`
// is what a PowerShell agent can actually type, and what the refusal prints to one. A statement,
// like the Bash prefix — the name quoted inside an argument lifts nothing.
const INLINE_OVERRIDE_PS = /(?:^|[;&|\n{]\s*)\$env:SISAAS_SUITE_BUDGET\s*=\s*(['"]?)(\d+)\1/i;
function budgetFor(command) {
  const m = command.match(INLINE_OVERRIDE);
  if (m) return num(m[1], ENV_BUDGET);
  const p = command.match(INLINE_OVERRIDE_PS);
  return p ? num(p[2], ENV_BUDGET) : ENV_BUDGET;
}
const SUITE_PATH = process.env.SISAAS_SUITE_LEDGER_PATH || path.join(os.tmpdir(), 'sisaas-suite-budget.json');

// A full-suite command is a heavy runner with NO path-ish argument narrowing it. `npm test`,
// `pnpm test`, `npx vitest run`, `npm run build`, `npm run test:coverage` qualify; the same
// commands with a file, a directory or `-t <name>` do not.
// The manager's options (A2) belong to the runner: `pnpm -C apps/web test` is that package's whole
// suite, and its `apps/web` is where it runs, not a narrowing path.
const SUITE_RUNNER = new RegExp(String.raw`\b(?:(?:pnpm|npm|yarn|bun)` + PM_OPTS + String.raw`\s+(?:run\s+)?(?:test|build|coverage|test:coverage)\b|npx\s+(?:vitest|jest)\s+run\b|\bvitest\s+run\b)`, 'i');
const NARROWED = /(?:\s-t\s|--testNamePattern|--project\b|[\w@./~-]*[\w-]\/[\w@./~-]*|\.(?:test|spec)\.[jt]sx?\b)/i;

// What a segment may carry BEFORE the program it runs: environment assignments and launchers that
// hand off to another program. Anything else means the runner is an argument, not the program.
// Interleaved on purpose: a bare `VAR=1` puts the assignment FIRST, and `cross-env` puts it AFTER
// the launcher. Requiring one order dropped `cross-env CI=1 npm test`, which is a real suite run.
// PowerShell's call operator (`& npm test`) is a launcher too.
const SEGMENT_PREFIX = /^\s*(?:(?:&|[A-Za-z_][A-Za-z0-9_]*=\S*|npx|cross-env|dotenv|env|time|-\S+)\s+)*/;

function isFullSuite(command) {
  // Only the segment that RUNS matters: `cd "C:/x/y" && npm test` is a full suite, and the path
  // in the `cd` is not a narrowing argument. Splitting on the shell operators is what keeps this
  // from reading every subagent's own `cd` as a scope.
  //
  // And the runner has to be the PROGRAM the segment runs, not text the segment carries. Measured
  // 2026-09-15, before this anchor existed: `grep -n "npm test" out.txt`, `echo "npm test" >> notes`
  // and `grep vitest run out.log` were all counted as full suite runs. That is INF-32's form in the
  // other budget — a guard that cannot tell MENTION from USE — and the cost is not the refusal:
  // an agent whose budget is spent by a READ stops saving suite output to a file so it can read it
  // back, which is exactly the practice this harness recommends. Anchoring is also why `npmtest.txt`
  // never mattered: `\s+` already kept the runner from gluing to a filename. The reachable shape
  // was always the runner spelled correctly INSIDE an argument.
  return command
    .split(/&&|\|\||;|\|/)
    .some(seg => {
      const program = seg.replace(SEGMENT_PREFIX, '');
      if (!SUITE_RUNNER.test(program) || program.search(SUITE_RUNNER) !== 0) return false;
      return !NARROWED.test(program.replace(SUITE_RUNNER, ''));
    });
}

// A build and a test run are DIFFERENT gates and get different buckets. Sharing one budget would
// mean a legitimate sequence — suite, suite again after a real fix, then the build that closes the
// story — gets refused at the build, which is a gate the story actually needs. The failure this
// governor exists for is the same gate re-run, not three different ones.
function suiteKind(command) {
  return /\b(?:run\s+)?build\b/i.test(command) ? 'build' : 'test';
}

/**
 * WHOSE budget this is, and the first version got it wrong.
 *
 * Keyed on `session_id`, every subagent of one Claude Code session shares ONE allowance — so on
 * the field run, hours after this shipped, a story arrived to find its budget **already spent by a
 * different story on the same tree**, and said so in its report with the neighbouring history.md
 * entry as evidence. A governor that bills the wrong agent teaches agents that gates are a
 * lottery, which is worse than no governor at all.
 *
 * So: prefer the most specific identifier the host offers, and only fall back to the session. The
 * names are probed rather than assumed because the payload is the host's, not ours — and if none
 * of them is present the budget simply does not apply (see the `null` path below), which is the
 * right failure direction for a check that refuses work.
 */
function spenderId(event) {
  return event.agent_id || event.subagent_id || event.agentId
      || event.transcript_path || event.transcriptPath
      || event.session_id || event.sessionId || '';
}

/**
 * `commit` is false while we are only ASKING what the count would be.
 *
 * A refused command spends nothing — it never ran. The first version incremented before deciding,
 * so two blocked calls walked the counter from #3 to #4 and the agent was told a bigger number
 * each time it tried. Reported by the implementer it happened to, on the same day it shipped.
 */
function suiteSpend(sessionId, commit, callId) {
  if (!sessionId) return null;   // no id to key on — never guess, never block
  let ledger = {};
  try { ledger = JSON.parse(fs.readFileSync(SUITE_PATH, 'utf-8')); } catch {}
  const now = Date.now();
  // Sessions outlive a story but not a day. Pruning keeps this file from growing without bound
  // and keeps a long-lived session from carrying yesterday's count into today's work.
  for (const [k, v] of Object.entries(ledger)) {
    if (!v || typeof v.at !== 'number' || now - v.at > 12 * 3600 * 1000) delete ledger[k];
  }
  const entry = ledger[sessionId] || { n: 0, at: now };
  // A3 (2026-10-05): the plugin copy and the project copy of this guard both run for ONE call. The
  // call that already spent is answered with its own number and spends nothing more.
  if (callId && Array.isArray(entry.calls) && entry.calls.includes(callId)) return entry.n;
  const next = entry.n + 1;
  if (!commit) return next;   // only asking — a refusal must not move the counter
  entry.n = next;
  entry.at = now;
  if (callId) entry.calls = [...(Array.isArray(entry.calls) ? entry.calls : []), callId].slice(-20);
  ledger[sessionId] = entry;
  try { fs.writeFileSync(SUITE_PATH, JSON.stringify(ledger)); } catch { return null; }
  return entry.n;
}

const WAIT_MS     = num(process.env.SISAAS_HEAVY_WAIT_MS, 60000);
const MAX_NODE    = num(process.env.SISAAS_HEAVY_MAX_NODE, 24);
const MIN_FREE_MB = num(process.env.SISAAS_HEAVY_MIN_FREE_MB, 1536);
const POLL_MS     = 2000;
const LOCK_PATH   = process.env.SISAAS_HEAVY_LOCK_PATH || path.join(os.tmpdir(), 'sisaas-heavy.lock');

// ── Scope guard: only SiSaaS projects (same contract as check-destructive-command) ────
function isProjectStateAt(dir) {
  const v2 = path.join(dir, '.sisaas', 'state.json');
  const p = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
  if (!fs.existsSync(p)) return false;
  try {
    return !Object.prototype.hasOwnProperty.call(JSON.parse(fs.readFileSync(p, 'utf-8')), '_fixture');
  } catch { return true; }
}
function insideProject(dir) {
  let d;
  try { d = path.resolve(dir); } catch { return false; }
  for (let i = 0; i < 40 && d; i++) {
    if (isProjectStateAt(d)) return d;
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  return false;
}
// `cd <path> && pnpm test` is how every subagent runs — the shell stands elsewhere. PowerShell
// agents spell it `Set-Location -Path "<path>"; …` (or sl / pushd / Push-Location).
function skipHeavyGuard(projectRoot) {
  try { return require('./lib/guard-mode.js').isSkipped('check-heavy-command', projectRoot); }
  catch { return false; }
}

function commandTouchesProject(command) {
  const targets = [...command.matchAll(/\b(?:cd|chdir|set-location|sl|pushd|push-location)\s+(?:-(?:Path|LiteralPath|LP)\s+)?("([^"]+)"|'([^']+)'|([^\s;]+))/gi)]
    .map(m => m[2] || m[3] || m[4]).filter(Boolean);
  for (const t of targets.slice(0, 10)) {
    try { const root = insideProject(path.resolve(process.cwd(), t)); if (root) return root; } catch { /* ignore */ }
  }
  return false;
}

// ── Machine state ─────────────────────────────────────────────────────────────────────
// Ambient infrastructure: resident and idle for the life of a session, never a worker.
// MCP servers — most package names carry "mcp", but the reference servers live under
// `@modelcontextprotocol/…`, which does NOT contain that substring (the test caught it on
// the first run) — the npx/npm wrappers that launched them, the status line, Claude Code
// itself, editor language servers.
const AMBIENT_NODE = /mcp|modelcontextprotocol|ccstatusline|npx-cli\.js|npm-cli\.js|claude-code|language-server|\blsp\b/i;
function isAmbientNode(cmdline) { return AMBIENT_NODE.test(String(cmdline || '')); }

// One entry per node process: its command line ('' when the OS hides it — counted as a
// worker, because an unknown process is exactly what the breaker must not wave through).
function listNodeCommandLines() {
  if (process.platform === 'win32') {
    const script = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { if ($_.CommandLine) { $_.CommandLine -replace '\\s+',' ' } else { '?' } }";
    const out = cp.execFileSync('powershell', ['-NoProfile', '-Command', script],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000 });
    return out.split(/\r?\n/).filter(l => l.trim() !== '');
  }
  const out = cp.execSync("ps -eo args | awk '$1 ~ /(^|\\/)node$/'",
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 });
  return out.split('\n').filter(l => l.trim() !== '');
}

function classifyNodeProcesses(lines) {
  let workers = 0, ambient = 0;
  for (const l of lines) { if (isAmbientNode(l)) ambient++; else workers++; }
  return { workers, ambient, total: lines.length };
}

/**
 * The part of a Bash command the SHELL will execute, with the parts that are DATA removed.
 *
 * Why (2026-09-15, and it is the third recorded time). A `git commit` whose MESSAGE explained why
 * filesystem-wide searches are refused was itself refused: the rooted-search pattern matched the
 * prohibited form quoted inside the heredoc body. It had happened twice before to the implementer
 * of INF-15. The refusal is cheap to work around — reword the message — and that is exactly the
 * damage: it teaches agents not to NAME the thing in their reports, so the next reader loses the
 * one sentence that explained the rule. A guard that cannot tell MENTION from USE teaches people
 * not to mention.
 *
 * Two regions are data by construction:
 *
 *   heredoc bodies      `git commit -F - <<'EOF' … EOF` — the shell hands the body to the command's
 *                       stdin. IT DOES NOT RUN IT.
 *   -m / --message      a commit message, an annotation. Data with a flag in front of it.
 *
 * Everything else is left exactly as written. This is deliberately not "strip all quoted strings":
 * `npx vitest run "src/**"` is a real heavy command whose cost lives inside the quotes.
 *
 * THREE EXCEPTIONS, AND THE FIRST VERSION OF THIS FUNCTION SHIPPED WITH ONLY ONE OF THEM. An
 * independent review measured the other two the same day, against `7993f21~1` to prove they were a
 * REGRESSION of this very fix and not a pre-existing hole: the hook before it refused all four of
 * the commands below, and this fix let them through while it was closing the mention/use defect.
 *
 *   1. A body fed to an INTERPRETER (`bash <<EOF`, `node <<EOF`, and — missed the first time —
 *      `eval "$(cat <<EOF …)"`) is not data, it is the program.
 *   2. AN UNQUOTED DELIMITER. `<<'EOF'` is literal; `<<EOF` is NOT — the shell expands `$(…)` and
 *      backticks inside the body before the receiving command ever sees it. Verified against the
 *      real shell, not assumed.
 *   3. COMMAND SUBSTITUTION ANYWHERE IN THE REGION. `git commit -m "$(find / -name x)"` runs the
 *      search: `$(…)` inside double quotes is evaluated by the shell, and `git` receives the
 *      OUTPUT. The dropped region carried a live command.
 *
 * So a region is discarded only when it is quoted, not fed to an interpreter, AND carries no
 * substitution. That last clause is deliberately broader than cases 1 and 2 need: it is the
 * catch-all for the forms nobody has thought of yet, and it costs nothing, because prose that
 * explains a rule does not contain `$(`.
 *
 * THE GENERAL LESSON, which is why this comment is long: TELLING MENTION FROM USE IS NOT A
 * SYNTACTIC BOUNDARY. "Inside a heredoc" and "inside a quoted flag value" look like containers of
 * data, and the shell will happily execute parts of both. A guard that narrows its own scope has
 * to prove what it stopped looking at cannot run — and that proof is what the first version
 * skipped.
 */
function executablePart(command, ps) {
  const lines = String(command).split(/\r?\n/);
  const kept = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    kept.push(line);
    i++;
    // A PowerShell HERE-STRING (2026-10-04) is that shell's heredoc: `@'` (literal) or `@"`
    // (expandable) closing a line, its body up to a line that STARTS with `'@` / `"@`. `git commit
    // -m @'…'@` is how a PowerShell agent writes a multi-line message, and with the tool matched,
    // INF-32 came straight back: a message quoting a rooted listing was refused, one naming vitest
    // queued behind the machine lock. The same three exceptions as a heredoc, in PowerShell's terms:
    // a body something RUNS is kept — on the opener's line, on the closer's (`'@ | iex`), or
    // anywhere later when the here-string is first stored in a variable (`$s = @'…'@; iex $s`);
    // and an expandable `@"` body carrying `$(` is kept, because PowerShell runs it. A literal
    // `@'` expands nothing — not even `$(`. PowerShell ONLY: in Bash a line ending in `@"` (an
    // address in an echo) opens nothing, and reading it as an opener hid the next line's `find /`.
    const here = ps ? /@(['"])\s*$/.exec(line) : null;
    if (here) {
      const q = here[1];
      const body = [];
      while (i < lines.length && !lines[i].startsWith(q + '@')) { body.push(lines[i]); i++; }
      const closer = i < lines.length ? lines[i] : '';
      const rest = lines.slice(i + 1).join('\n');
      const runs = (t) => /(?:^|[\s|;&(])(?:iex|invoke-expression|invoke-command|icm|powershell|pwsh|cmd|bash|sh|node|deno|bun|python3?|py|ruby|perl|eval|start-process|saps)\b|\|\s*&/i.test(t);
      const stored = /^\s*\$[\w:]+\s*=\s*@['"]\s*$/.test(line);
      const keep = runs(line.slice(0, here.index)) || runs(closer.slice(2))
        || (stored && runs(closer.slice(2) + '\n' + rest))
        || (q === '"' && body.some(l => l.includes('$(')));
      if (keep) kept.push(...body);
      if (i < lines.length) { kept.push(closer); i++; }
      continue;
    }
    const tags = [];
    for (const m of line.matchAll(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/g)) {
      tags.push({ tag: m[2], quoted: m[1] !== '' });
    }
    if (tags.length === 0) continue;
    // A body piped into a shell or a language runtime IS executed — keep it, scan it. `eval` is on
    // this list because `eval "$(cat <<EOF … EOF)"` was measured getting through without it.
    const feedsInterpreter =
      /(?:^|[\s|;&(])(?:ba|z|k|da|a)?sh\b|(?:^|[\s|;&(])(?:node|deno|bun|python3?|ruby|perl|eval)\b/.test(line);
    for (const { tag, quoted } of tags) {
      const body = [];
      while (i < lines.length && lines[i].trim() !== tag) { body.push(lines[i]); i++; }
      // Keep the body unless all three are true: the delimiter was quoted (so the shell does not
      // expand it), nothing on the opener line runs it, and it carries no substitution of its own.
      if (!quoted || feedsInterpreter || body.some(expandsToACommand)) kept.push(...body);
      if (i < lines.length) { kept.push(lines[i]); i++; }   // the terminator line itself
    }
  }
  // `-m "…"` / `--message='…'`: keep the flag, drop the prose — but ONLY when the value cannot run
  // anything. `git commit -m "$(find / -name x)"` executes the search and hands git its output, so
  // that value is a command with a flag in front of it, not a message.
  return kept.join('\n').replace(
    /(^|\s)(-m|--message)(=|\s+)(['"])([\s\S]*?)\4/g,
    (whole, pre, flag, sep, quote, value) =>
      expandsToACommand(value) ? whole : `${pre}${flag}${sep}${quote}${quote}`,
  );
}

/** `$(…)` or a backtick — the shell runs these wherever they appear unquoted or in double quotes. */
function expandsToACommand(text) {
  return /\$\(|`/.test(text);
}

// { workers, ambient, total } — workers: -1 when the OS would not answer
// (could not count — do not block on a guess).
function countNodeProcesses() {
  try { return classifyNodeProcesses(listNodeCommandLines()); }
  catch { return { workers: -1, ambient: 0, total: -1 }; }
}
function freeMb() { return Math.round(os.freemem() / 1048576); }

function topNodeProcesses() {
  try {
    if (process.platform === 'win32') {
      const script = [
        "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\"",
        'Sort-Object WorkingSetSize -Descending',
        'Select-Object -First 8',
        "ForEach-Object { $c = ($_.CommandLine -replace '\\s+',' '); if ($c.Length -gt 110) { $c = $c.Substring(0,110) }; '{0,6} MB  pid {1,-6} ppid {2,-6} {3}' -f [int]($_.WorkingSetSize/1MB), $_.ProcessId, $_.ParentProcessId, $c }",
      ].join(' | ');
      return cp.execFileSync('powershell', ['-NoProfile', '-Command', script],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 }).trim();
    }
    return cp.execSync('ps -eo rss,pid,ppid,args --sort=-rss | grep -m 8 node',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 }).trim();
  } catch { return '(could not list processes)'; }
}

// ── Lock ──────────────────────────────────────────────────────────────────────────────
function readLock() {
  try { return JSON.parse(fs.readFileSync(LOCK_PATH, 'utf-8')); } catch { return null; }
}
function tryAcquire(entry) {
  try { fs.writeFileSync(LOCK_PATH, JSON.stringify(entry), { flag: 'wx' }); return true; }
  catch (e) { return !(e && e.code === 'EEXIST'); }   // tmp unwritable → fail open
}
function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
}
function sleep(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.
// Both copies running means two processes ask for the lease and the suite budget of ONE call: the
// lease and the spend are keyed on tool_use_id below, so the twin finds its own call and passes.

let raw = '';
process.stdin.on('data', c => { raw += c; });
process.stdin.on('end', () => {
  if (process.argv.includes('--print-wait')) {   // test seam: the effective wait, so the default is pinned
    process.stdout.write(WAIT_MS + '\n');
    process.exit(0);
  }
  if (process.argv.includes('--classify')) {   // test seam: command lines in, split out
    const lines = raw.split(/\r?\n/).filter(l => l.trim() !== '');
    process.stdout.write(JSON.stringify(classifyNodeProcesses(lines)) + '\n');
    process.exit(0);
  }
  let event;
  try { event = JSON.parse(raw); } catch { process.exit(0); }
  const tool = event.tool_name || event.tool || '';
  const input = event.tool_input || event.input || {};
  const command = input.command || '';
  let projectRoot;
  function block(msg) {
    process.stderr.write(msg);
    recordBlock({ hook: 'check-heavy-command', tool, reason: msg, target: command, cwd: event.cwd, projectRoot });
    process.exit(2);
  }
  // PowerShell (2026-10-04): Claude Code's Windows shell tool carries the same `command`, `timeout`
  // and `run_in_background`, and a governor that saw only `Bash` let a PowerShell `npm test` run
  // beside a held lock — measured. The heavy commands are the same text in both shells.
  // Monitor (R1-01, 2026-10-05) is the third shell: same Bash shell, and its call returns while the
  // command keeps streaming — see the lease below.
  if ((tool !== 'Bash' && tool !== 'PowerShell' && tool !== 'Monitor') || !command) process.exit(0);
  const ps = tool === 'PowerShell';

  // Every pattern below matches against what the shell will RUN, never against data the command
  // merely carries — a heredoc body, a commit message. See `executablePart`: a guard that cannot
  // tell mention from use teaches agents not to mention. `command` itself is still what gets
  // PRINTED in a refusal, because an agent needs to see what it actually typed.
  let scanned = executablePart(command, ps);
  projectRoot = insideProject(process.cwd()) || commandTouchesProject(scanned);
  if (skipHeavyGuard(projectRoot)) process.exit(0);

  // ── A search with no floor: refused outright, not queued ─────────────────────────────────
  //
  // THREE TIMES ON 2026-09-11, three different agents ran a filesystem-wide `find /`, abandoned
  // it after finding the answer another way, and left it walking the disk. They ran 2h52m, 58m
  // and 58m — all three still going hours after their stories had CLOSED, and all three killed by
  // hand only because the founder saw them in the task list and asked what they were.
  //
  // The concurrency governor below cannot help here, and adding this to HEAVY_PATTERNS would make
  // it WORSE: the machine-wide lock would then be held for an hour by a command that is not even
  // using the CPU. The cost of `find /` is WALL CLOCK and an agent's attention, and neither is
  // what that lock rations.
  //
  // So this is a refusal, not a queue. It is safe to be absolute about because the scoped
  // alternative always exists and is always better: an agent looking for a project file knows the
  // project root, and one looking for an installed module can ask the tool that installed it. All
  // three real cases were `find / -iname "trace.js"` hunting for a file the `sisaas` symlink
  // resolves in one command.
  //
  // Deliberately narrow: it matches a search ROOTED AT `/` (or a bare drive), not `find .` or
  // `find src/`, which are ordinary and cheap. A depth limit does not exempt it — one of the three
  // carried `-maxdepth 6` and still ran 58 minutes, because the breadth at depth 6 from `/` is the
  // whole machine.
  const ROOTED_SEARCH = /\b(?:find|fd|rg|grep\s+-[a-zA-Z]*r[a-zA-Z]*)\b[^;|&\n]*\s(?:\/|[A-Za-z]:[\\/])(?:\s|$)/;
  // PowerShell's `find /` (2026-10-04): Get-ChildItem with -Recurse (any abbreviation) from the
  // root of a drive. `find` there is FIND.EXE, a text filter, so the Bash pattern alone would guard
  // nothing on the PowerShell tool. `C:` without a slash is NOT the root — it means the current
  // directory on drive C — so only `C:\`, `C:/`, `\` and `/` count. `dir` and `ls` are Get-ChildItem
  // only in PowerShell: in Bash, `ls -r /` is GNU ls listing / in REVERSE, which costs nothing.
  const LISTING = String.raw`(?=[^;|&\n]*\s-r(?:e(?:c(?:u(?:r(?:se?)?)?)?)?)?(?::\$?true)?(?=[\s"']|$))` +
    String.raw`(?=[^;|&\n]*\s(?:-(?:Path|LiteralPath|LP)(?:\s+|:))?["']?(?:[A-Za-z]:)?[\\/]["']?(?=[\s;|&]|$))`;
  const ROOTED_LISTING = new RegExp(String.raw`(?:^|[\s;|&("'{])(?:Get-ChildItem|gci` + (ps ? '|dir|ls' : '') + String.raw`)\b` + LISTING, 'i');
  if (ROOTED_SEARCH.test(scanned) || ROOTED_LISTING.test(scanned)) {
    block(
      `\n⛔  A search rooted at the filesystem root — refused.\n\n` +
      `   ${command.trim().slice(0, 120)}\n\n` +
      `   This is not about load. It is about a command with no bounded cost and no owner:\n` +
      `   on 2026-09-11 three agents ran one, found their answer another way, and left it\n` +
      `   walking the disk for 2h52m, 58m and 58m — all three still running hours after their\n` +
      `   stories had closed. A depth limit does not help; one of them had -maxdepth 6.\n\n` +
      `   SEARCH WHERE THE ANSWER IS:\n` +
      (ps
        ? `     Get-ChildItem src -Recurse -Filter <name>   # this project\n` +
          `     node -p "require.resolve('<pkg>')"          # an installed module\n` +
          `     (Get-Command <cmd>).Source                  # what a command actually runs\n\n`
        : `     rg -n "<pattern>" src/ scripts/        # this project\n` +
          `     node -p "require.resolve('<pkg>')"     # an installed module\n` +
          `     readlink -f "$(which <cmd>)"           # what a command actually runs\n\n`) +
      `   If you genuinely need to sweep the machine, say so in your report and run it with\n` +
      `   an explicit root you have chosen — ` +
      (ps ? '`Get-ChildItem C:\\Users\\<you>\\Desktop -Recurse -Filter …`' : '`find /c/Users/<you>/Desktop -name …`') +
      ` — so the\n   cost is one you decided rather than one you inherited.\n`
    );
  }

  // R4-13: `Start-Process npm -ArgumentList 'test'` starts `npm test` — its program and words are
  // cmdlet parameters, so the line it starts is rebuilt and read too (PowerShell only).
  if (ps) {
    for (const m of scanned.matchAll(/(?:^|[;\n|{(&]\s*)(?:Start-Process|saps|start)\s+(?:-FilePath\s+)?(["']?)([^\s"';|]+)\1([^;\n|]*)/gi)) {
      const rest = m[3].replace(/-(?:Wait|NoNewWindow|PassThru)\b/gi, ' ').replace(/-(?:WorkingDirectory|WindowStyle|Verb|RedirectStandard\w+)\s+\S+/gi, ' ')
        .replace(/-ArgumentList\b|-Args\b/gi, ' ').replace(/['"]\s*,\s*['"]/g, ' ').replace(/['"]/g, ' ');
      scanned += `\n${m[2]} ${rest.replace(/\s+/g, ' ').trim()}`;
    }
  }
  const match = HEAVY_PATTERNS.find(p => p.re.test(scanned));
  if (!match) process.exit(0);
  // Start-Process can expose a project path only after its arguments are rebuilt.
  if (!projectRoot) {
    projectRoot = commandTouchesProject(scanned);
    if (!projectRoot || skipHeavyGuard(projectRoot)) process.exit(0);
  }

  // 0. Full-suite budget for THIS session. Checked before the machine-wide breaker because it is
  //    the cheap question, and because refusing here is about what the command COSTS rather than
  //    about what the machine can currently bear.
  const suiteBudget = budgetFor(scanned);
  if (suiteBudget > 0 && isFullSuite(command)) {
    const sid = spenderId(event);
    const kind = suiteKind(command);
    const key = sid ? `${sid}:${kind}` : '';
    const callId = event.tool_use_id || null;
    const n = suiteSpend(key, false, callId);                     // ask
    if (n !== null && n <= suiteBudget) suiteSpend(key, true, callId);   // only a run that PROCEEDS spends
    if (n !== null && n > suiteBudget) {
      // The key is printed, deliberately. When an agent reports "I have made exactly one run and
      // it says #5", the only useful next question is WHOSE counter that is — and the answer has
      // to be in the message, not in a later investigation. That exact report is how the
      // subagent-vs-session keying defect was found.
      const who = sid.length > 24 ? `…${sid.slice(-24)}` : sid;
      block(
        `\n⛔  Full ${kind} run #${n} — the budget is ${suiteBudget} per gate, per agent.\n\n` +
        `   ${command.trim().slice(0, 120)}\n` +
        `   counted against: ${who}\n\n` +
        `   This is not about the machine. It is about what the run COSTS: on the field run the whole\n` +
        `   offline suite is 330+ files, and five stories closed at ~450k tokens EACH, a large\n` +
        `   part of it the same suite run over and over by one agent.\n\n` +
        `   RUN YOUR OWN FILES INSTEAD — a scoped run is not budgeted:\n` +
        `     npx vitest run "path/to/your.test.ts"\n\n` +
        `   The budget is ${suiteBudget}, not 1, so a RED suite can be fixed and re-run. A later run is\n` +
        `   nearly always re-measuring something already known. If you genuinely need one —\n` +
        `   a final gate after a real change — PUT THE OVERRIDE IN THE COMMAND ITSELF, which\n` +
        `   this hook reads from the command text:\n\n` +
        (ps ? `     $env:SISAAS_SUITE_BUDGET=0; npm test\n\n` : `     SISAAS_SUITE_BUDGET=0 npm test\n\n`) +
        `   Then say in your report that you used it and why, so the decision is visible\n` +
        `   instead of a gate quietly not firing.\n\n` +
        `   If that count looks wrong to you — you have run fewer than it says — SAY SO with\n` +
        `   the key above. It has been wrong before, and it was an agent's report that found it.\n\n` +
        `   A failure outside your declared files is almost certainly not yours: other\n` +
        `   stories are on this tree. Confirm attribution on a worktree of your base_sha —\n` +
        `   \`git worktree add <dir> <base_sha>\`, run the failing test there, then remove it —\n` +
        `   not by re-running the whole suite.\n`
        // This line used to say "by stashing your files and reproducing on the bare tree", and
        // check-destructive-command.js refuses every `git stash` but list/show: the way out it
        // named was a second block (found by check-refusals.js's sweep, 2026-10-04). ss-implementer
        // carries the worktree recipe in full, including removing a node_modules link first.
      );
    }
  }

  // `SISAAS_HEAVY_LOCK=0` disables the CONCURRENCY half — the breaker and the machine-wide lock.
  // It deliberately no longer disables the budget above: they answer different questions (what
  // the machine can bear right now, versus what this session has already spent), and one escape
  // hatch silently turning off both is how a governor stops governing.
  if (process.env.SISAAS_HEAVY_LOCK === '0') process.exit(0);

  // 1. Circuit breaker — refuse to add load to a machine that is already drowning.
  const nodes = countNodeProcesses();
  const free = freeMb();
  if (nodes.workers > MAX_NODE || free < MIN_FREE_MB) {
    block(
      '\n⛔  HEAVY COMMAND — refused, machine overloaded\n\n' +
      `  ${command.slice(0, 200)}\n\n` +
      `node worker processes: ${nodes.workers} (limit ${MAX_NODE}; ${nodes.ambient} ambient excluded — ` +
      'MCP servers, npx wrappers, status line, Claude Code)' +
      ` · free RAM: ${free} MB (floor ${MIN_FREE_MB} MB)\n\n` +
      'This is the guard that stops the 2026-08-27 freeze from happening again.\n\n' +
      'STOP NOW. End your turn and report this block to whoever launched you.\n\n' +
      'Do not wait for the machine to free up, and do not retry — neither in a loop nor\n' +
      'patiently. You cannot fix this from inside your turn: only the founder decides what to\n' +
      'kill, and nothing you can run will tell you when they have. An agent that waits here\n' +
      'goes silent for as long as the machine stays busy, and the orchestrator reads that\n' +
      'silence as work in progress. That is exactly what happened on 2026-09-07: an\n' +
      'implementer sat on this refusal for TWO HOURS, wrote nothing, and reported nothing,\n' +
      'while the earlier wording of this very message told it to "retry once the count is\n' +
      'under the limit". Reporting a blocked turn costs one message. Waiting costs the run.\n\n' +
      'What is eating the machine (this list is the useful part of your report):\n\n' +
      topNodeProcesses() + '\n\n' +
      'Note for whoever reads this: `node worker processes` counts only the harness\'s own\n' +
      'workers. The ambient count and the free-RAM floor are usually the binding constraint,\n' +
      'and what fills a developer machine is normally an IDE and a browser, not this harness.\n');
  }

  // `process.kill(pid, 0)` sends no signal — it only asks the OS whether the pid is addressable.
  // ESRCH means no such process. EPERM means it EXISTS and belongs to someone else, which is
  // very much alive, so that case must not be read as dead. Works on Windows too.
  //
  // Deliberately conservative about pid reuse: an unrelated process that inherited the number
  // reads as alive, and the lock then waits out its lease exactly as it does today. The failure
  // this closes is the opposite one — waiting on nobody — and a stale wait is recoverable while
  // a wrongly-stolen lock would put two vitest runs on the machine at once, which is the thing
  // this whole file exists to prevent.
  function ownerAlive(pid) {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return err && err.code === 'EPERM';
    }
  }

  // Is a heavy run actually alive anywhere on the machine? Used ONLY for background leases (see
  // below). Any failure answers true — conservative, behaves exactly as before.
  function heavyProcessAlive() {
    const pattern = process.env.SISAAS_HEAVY_ALIVE_PATTERN   // test seam
      ? new RegExp(process.env.SISAAS_HEAVY_ALIVE_PATTERN)
      : /vitest|jest|playwright|next build|next-server|tsc( |.*)--noEmit|tsup|webpack|vite build|pnpm install|npm (ci|install)/i;
    try {
      const out = process.platform === 'win32'
        ? cp.execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }"',
            { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 })
        : cp.execSync('ps -eo args', { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
      return out.split(/\r?\n/).some(line => pattern.test(line) && !/check-heavy-command/.test(line));
    } catch { return true; }
  }

  // 2. Machine-wide lock — one heavy command at a time, across every session.
  const timeoutMs = Math.min(num(input.timeout, 120000), 600000);
  // A Monitor's call returns as soon as it starts and its command streams until `timeout_ms`
  // (default 5 min, capped at 30): a background run whose lease is its own deadline.
  // heavy-lock-release.js leaves it alone for the same reason it leaves run_in_background alone.
  const monitor = tool === 'Monitor';
  const background = !!input.run_in_background || monitor;
  const lease = monitor ? Math.min(num(input.timeout_ms, 300000), 1800000) + 30000
    : input.run_in_background ? 600000 : timeoutMs + 30000;
  const me = {
    tool_use_id: event.tool_use_id || null,
    command: redact(command)?.slice(0, 300) ?? null,
    label: match.label,
    cwd: redact(process.cwd()),
    pid: process.ppid,
    background,
    acquired_at: new Date().toISOString(),
    expires_at: Date.now() + lease,
  };

  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    if (tryAcquire(me)) process.exit(0);
    const held = readLock();
    // A3 (2026-10-05): the twin copy of THIS call (plugin and project both run a guard) holds the
    // lease already — the call is the one the lock admitted. Keyed on tool_use_id only: two calls
    // without one are never assumed to be the same call.
    if (held && me.tool_use_id && held.tool_use_id === me.tool_use_id) process.exit(0);
    if (!held || !held.expires_at || Date.now() > held.expires_at) {
      try { fs.unlinkSync(LOCK_PATH); } catch { /* raced — loop again */ }
      continue;
    }
    // An OWNER THAT NO LONGER EXISTS is garbage, not contention — and the two are
    // indistinguishable if you only read `expires_at`, which is a timestamp and knows nothing
    // about whether anybody is still working.
    //
    // Measured (2026-09-08, finding #66): a Track B agent lost 24 minutes and 122k tokens
    // waiting on a lease held by pid 14784, which `tasklist` showed did not exist. It ended its
    // turn still waiting and reported none of what it had already found; the work was recovered
    // only because a human-side leader thought to wake it and ask for the text.
    //
    // How a lock is orphaned: the lease is taken in PreToolUse — BEFORE the command exists. If
    // the permission classifier then blocks that command, there is no tool completion, so
    // `heavy-lock-release.js` never runs and the lease is held by a process that never spawned.
    // `run_in_background` reaches the same state by a different door: release is deliberately
    // skipped there (the command is still running when the call returns), so a background
    // process that dies any other way leaves its lease standing for the full ten minutes.
    // A BACKGROUND LEASE CANNOT TRUST ITS PID. `pid` is `process.ppid` — the Claude Code session,
    // not the command — and an interactive session stays alive, so `ownerAlive` says true long
    // after the command finished while the background lease runs its fixed ten minutes. Measured
    // on the field run 2026-09-18: two 4-minute waits on an `npm test` that had ended in 20. It was the hook
    // that got every hook in that project switched off. So ask the question the lock exists for:
    // if NO heavy process is alive, there is nothing to protect.
    if (held.background && !heavyProcessAlive()) {
      process.stderr.write(
        `\nℹ  Releasing a background heavy-command lease whose command already finished:\n` +
        `   ${String(held.command).slice(0, 120)}\n\n`);
      try { fs.unlinkSync(LOCK_PATH); } catch { /* raced — loop again */ }
      continue;
    }
    if (held.pid && !ownerAlive(held.pid)) {
      process.stderr.write(
        `\nℹ  Reclaiming a heavy-command lock whose owner (pid ${held.pid}) is gone:\n` +
        `   ${String(held.command).slice(0, 120)}\n` +
        `   held since ${held.acquired_at}. A dead owner is not contention.\n\n`);
      try { fs.unlinkSync(LOCK_PATH); } catch { /* raced — loop again */ }
      continue;
    }
    if (Date.now() >= deadline) {
      const cmd = held.command ? redact(String(held.command)) : null;
      const heldMs = Date.parse(held.acquired_at);
      // refusal:by-design world-action: the way out is time — another session's run must finish, then this same command runs
      block(
        '\n⏳  HEAVY COMMAND — another one is still running on this machine\n\n' +
        `  yours:  ${(redact(command) || '').slice(0, 160)}\n` +
        `  theirs: ${cmd ? cmd.slice(0, 80) : 'unknown command'}${held.label ? ` (${held.label})` : ''}\n` +
        `          in ${held.cwd ? redact(String(held.cwd)) : 'an unknown directory'}\n` +
        `          pid ${held.pid || 'unknown'} · holding the lock for ${Number.isFinite(heldMs) ? fmtDuration(Date.now() - heldMs) : 'an unknown time'}` +
        ` · lease ends ${new Date(held.expires_at).toISOString()}\n\n` +
        `Waited ${Math.round(WAIT_MS / 1000)} s. One test/build/install at a time is the rule — it is what\n` +
        'keeps eight-worker vitest runs from stacking. Do something light meanwhile (read, write\n' +
        'code, edit specs), then run this same command again. Do not retry in a tight loop.\n' +
        (held.pid
          ? `If pid ${held.pid} is not running, you do not have to do anything: the lock is released automatically\n` +
            'the next time this hook looks at it, and the command goes through. If it is running, wait: the\n' +
            'lease ends at the time above at the latest.' +
            (held.background ? ' (A background run records the Claude Code session\'s pid, which outlives the command.)' : '') + '\n'
          : 'This lock file does not record a pid, so it cannot be checked for a dead owner: it is released\n' +
            'when the holder finishes or the lease ends at the time above.\n'));
    }
    sleep(POLL_MS);
  }
});
