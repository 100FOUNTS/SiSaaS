#!/usr/bin/env node
// PreToolUse hook — SHELL WRITE GUARD (implementation phase only)
//
// Finding §C, made concrete. Every write guard in this plugin hangs off the
// `Write|Edit|MultiEdit|NotebookEdit` matcher:
//
//     check-transition-gate.js   the transition gate
//     check-freeze.js            frozen_paths
//     check-spec-freeze.js       SPEC freeze + the scope guard
//     check-nul-bytes.js         (PostToolUse; re-checks the tool name itself)
//
// A shell command writes files without matching any of them:
//
//     cat > src/lib/billing/refund.ts <<'EOF'   ← four guards, none of them consulted
//
// The scope guard's own header says an out-of-scope edit "never lands at all".
// Through the shell it lands every time. So this hook does not re-adjudicate scope
// from a command line — parsing shell to guess which story owns a file would be a
// second, weaker copy of a parser that has already been wrong four times this run.
// It enforces the one rule that makes the other four guards true:
//
//     inside a SiSaaS project, during implementation, source files are written
//     with Write/Edit — the tools the guards can see.
//
// Deliberately narrow, because a guard that blocks ordinary work gets switched off:
//   · only `Bash`;
//   · only when the resolved target sits inside a project with a state.json;
//   · only in the `implementation` phase (init.sh scaffolds code from the shell in
//     `architecture`, and that is legitimate);
//   · only for source extensions, via the same isCodeFile predicate the scope guard
//     uses — so `> docs/run/NOTES.md`, `> report.json`, `> .sisaas/…` stay allowed,
//     which is most of what a leader actually redirects.
//
// Escape hatch, deliberate and visible — prefix the command:
//     SISAAS_ALLOW_SHELL_WRITE=1 supabase gen types … > src/types/db.ts
// Codegen is a real need. Making it say so is the whole point: the bypass becomes a
// sentence in the transcript instead of the default path.
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to the user as the reason)

'use strict';
const fs = require('fs');
const path = require('path');

const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)$/i;

/** Identical to check-spec-freeze.js's predicate — same duplication rationale as findProjectRoot. */
function isCodeFile(filePath) {
  if (!filePath) return false;
  if (/[/\\]specs[/\\]/.test(filePath) && filePath.endsWith('.md')) return false;
  if (/[/\\](docs|templates|progress|\.claude|\.skills|\.sisaas|hooks)[/\\]/.test(filePath)) return false;
  return CODE_EXT.test(filePath);
}

function isFixtureState(statePath) {
  try {
    return Object.prototype.hasOwnProperty.call(
      JSON.parse(fs.readFileSync(statePath, 'utf-8')), '_fixture');
  } catch { return false; }
}

/**
 * Resolve the project from the FILE, not from the shell.
 * Copied verbatim from check-spec-freeze.js, which explains why these hooks duplicate
 * it rather than share it: standalone scripts, no build step, nothing to import from.
 */
function findProjectRoot(target) {
  let dir;
  try { dir = path.dirname(path.resolve(target)); }
  catch { return null; }
  for (let i = 0; i < 40 && dir; i++) {
    const v2 = path.join(dir, '.sisaas', 'state.json');
    const candidate = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
    if (fs.existsSync(candidate) && !isFixtureState(candidate)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function unquote(token) {
  const t = String(token || '').trim();
  if (t.length > 1 && ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'")))) {
    return t.slice(1, -1);
  }
  return t;
}

/**
 * Where do relative paths in this command resolve?
 *
 * Every agent in this harness is instructed to prefix `cd "<project>" &&`, so honouring a
 * leading cd is not a nicety — without it the common case resolves against the wrong root
 * and the guard silently stops finding a project. Same class of bug as CATEDRA §124: a guard
 * that answers "where am I standing?" instead of "what am I writing?".
 */
function resolveBase(command, cwd) {
  const m = /^\s*cd\s+("[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;)/.exec(command);
  if (!m) return cwd;
  const dir = unquote(m[1]);
  try {
    const abs = path.isAbsolute(dir) ? dir : path.resolve(cwd, dir);
    return fs.existsSync(abs) ? abs : cwd;
  } catch { return cwd; }
}

/**
 * Targets there is nothing to decide about.
 *
 * Deliberately NOT a list of directories. The first draft excluded /tmp, /var/tmp,
 * AppData/Local/Temp and any path containing /scratchpad/ — and every one of those was a
 * guess at "somewhere a real project would not live". The integrity test then wrote its
 * fixture project into the system temp dir, as test fixtures do, and four blocking cases
 * came back exit 0: the guard had disarmed itself on the shape of a path.
 *
 * findProjectRoot already answers the actual question. The scratchpad is excluded because
 * it holds no state.json, not because of how it is spelled — and a project that really does
 * sit under a temp path is still a project. Only things that are not filenames stay here.
 */
function isUninteresting(p) {
  const n = p.replace(/\\/g, '/').toLowerCase();
  return n.startsWith('/dev/')             // the bit bucket and friends
      || n.includes('$')                   // an unexpanded variable: nothing to resolve
      || n.includes('*') || n.includes('?');   // a glob is not a single write target
}

/**
 * Every path this command plausibly writes to.
 *
 * Detects the mechanical, common shapes, plus one non-mechanical one: an interpreter handed an
 * INLINE program that writes (`node -e "…writeFileSync…"`, `python -c`). It still does NOT see a
 * write inside a SCRIPT the command invokes (`node build.js`), and it cannot — the write is in
 * another file this hook never reads. That limit is stated rather than papered over: this hook
 * raises the cost of the accidental bypass, which is what §C actually was. It is not a sandbox and
 * must not be described as one.
 */
const WRITES_FILES = /\b(writeFileSync|appendFileSync|createWriteStream|writeFile|copyFileSync|renameSync|truncateSync|write_text|writelines|shutil\.(copy|move)|Files\.write)\b|open\s*\([^)]*['"][wax]/;

/**
 * An interpreter given a program on the command line, e.g. `node -e "…"`, `python3 -c '…'`.
 * `--eval=…` and `bun -e` count; a bare `node build.js` does not, because there is no inline
 * program here to read.
 */
const INLINE_INTERPRETER =
  /\b(?:node|nodejs|bun|deno|python3?|perl|ruby|php|osascript)\b[^;|&]*?\s(?:-e|-c|--eval|--eval=|eval)\b/;
function extractTargets(command) {
  const out = [];
  const push = (t) => { const v = unquote(t); if (v) out.push(v); };

  // Redirections: `> f`, `>> f`, `2> f`, `&> f`. `>&1` and `>&2` are descriptor dups, not files.
  const redirect = /(?:^|[\s;|&(])(?:\d+|&)?>{1,2}\s*(?!&)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g;
  for (const m of command.matchAll(redirect)) push(m[1]);

  // tee, with any number of flags before the file list.
  const tee = /(?:^|[\s;|&(])tee\s+((?:-[^\s]+\s+)*)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g;
  for (const m of command.matchAll(tee)) push(m[2]);

  // dd of=path
  for (const m of command.matchAll(/(?:^|[\s;|&(])of=("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g)) push(m[1]);

  // In-place edits and copies: take every trailing token that looks like a path.
  // Over-collecting is safe — each candidate still has to resolve into a project AND be a
  // source file before anything is blocked.
  const inPlace = /(?:^|[\s;|&(])(?:sed\s+[^;|&]*?-i|perl\s+[^;|&]*?-i|cp|mv|install|rsync)\s+([^;|&]+)/g;
  for (const m of command.matchAll(inPlace)) {
    for (const tok of m[1].split(/\s+/)) {
      if (!tok || tok.startsWith('-')) continue;
      const v = unquote(tok);
      if (CODE_EXT.test(v)) out.push(v);
    }
  }

  // An interpreter handed an inline program that writes. This does NOT parse the program —
  // parsing JavaScript from a shell string to find its write targets would be a second, weaker
  // copy of a parser that has already been wrong four times this run, which is the same reason
  // this hook refuses to re-adjudicate scope. It asks two much cheaper questions: is an
  // interpreter being given a program on the command line, and does that text contain a write
  // primitive? If both, every source-file-shaped literal in it becomes a candidate — and a
  // candidate still has to resolve inside a project AND be a source file before anything is
  // blocked, so a false positive costs a `SISAAS_ALLOW_SHELL_WRITE=1` prefix, not a lost session.
  //
  // Found 2026-09-09, by walking through the gap the comment above used to merely describe: a
  // leader session running under a directive to "make file changes with sed, heredocs, or short
  // scripts rather than the dedicated tools" wrote six `route.ts` files and ten `route.test.ts`
  // files of a live project through `node -e "fs.writeFileSync(…)"`. Every one of them passed
  // this guard, `check-spec-freeze`, `check-freeze` and `check-transition-gate` without being
  // seen. A documented limit that an instruction elsewhere turns into the DEFAULT path is no
  // longer a limit, it is the main road.
  if (INLINE_INTERPRETER.test(command) && WRITES_FILES.test(command)) {
    const candidates = [];
    for (const m of command.matchAll(/["'`]([^"'`\s]+)["'`]/g)) candidates.push(m[1]);
    // Template literals and concatenation assemble the path at runtime; the extension still shows
    // up as a literal fragment, so catch the tail after any quote, slash or operator.
    for (const m of command.matchAll(/[\s"'`/({[=,+]([A-Za-z0-9_./\\[\]$@{}-]*\.(?:ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp))\b/gi)) {
      candidates.push(m[1]);
    }

    // Normalisation, and it is the reason this branch works at all. `${route}/route.ts` and
    // `d+'/page.tsx'` are the SHAPES a real bypass takes — the session that motivated this wrote
    // sixteen files through the first one — and both defeat the plain path handling above:
    // `isUninteresting` drops anything containing `$` (correctly, for an unexpanded shell
    // variable), and a concatenated tail arrives with a leading slash that resolves to the
    // filesystem root instead of the project.
    //
    // So each candidate also enters as a resolvable variant: interpolations collapse to a literal
    // segment, and a leading slash is dropped. The variant is NOT a claim about which file gets
    // written — nothing here parses JavaScript. It only has to be enough to answer the one
    // question this guard asks: is an inline program writing a SOURCE file INSIDE a SiSaaS
    // project? The block message prints the command itself, so the reader sees the real target
    // even when the resolved candidate is a stand-in.
    // A script the interpreter RUNS is an argument, not a target. `node build.js` and
    // `node scripts/x.js && node -e "…writeFileSync…"` both put a `.js` path on the line, and
    // collecting it makes the guard report the file it is executing as the file it is writing.
    //
    // Measured 2026-09-10, on the author of this branch: `node <scratchpad>/close.js && node -e
    // "…"` was blocked with the message naming the scratchpad script. The DECISION to look was
    // right — the inline half really did write a project file — but the target it named was the
    // one thing on the line that was certainly not being written, so the reader is sent to the
    // wrong file.
    // KNOWN LIMIT, measured rather than assumed: when one command BOTH runs a script and writes
    // inline — `node a.js && node -e "…writeFileSync…"` — the block is correct but the message may
    // still name the script that was run. The exclusion below covers the inline branch's own
    // candidates; a path can also reach the target list through the generic extractors above,
    // where "is this being executed?" is not a question that has an answer. Seven decision cases
    // are exercised in the fixture; all seven decide correctly, and this one prints an extra name.
    // Left rather than chased: a wrong DECISION lets a write through, a wrong NAME costs a reader
    // one `git status`.
    const executed = new Set();
    for (const m of command.matchAll(/(?:node|nodejs|bun|deno|python3?|perl|ruby|php)((?:\s+-[^\s]+)*)\s+("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g)) {
      if (/(?:^|\s)(?:-e|-c|--eval)/.test(m[1])) continue;   // inline program, not a path
      executed.add(unquote(m[2]));
    }
    // Compare on the same normalised form the candidates take below, or the exclusion misses the
    // variant and the message still names the script being run: `C:/tmp/x/close.js` is collected
    // as `tmp/x/close.js`, a different string.
    const norm = (t) => t.replace(/^[A-Za-z]:/, '').split(String.fromCharCode(92)).join('/').replace(/^[/]+/, '');
    const executedNorm = new Set([...executed].map(norm));

    for (const c of candidates) {
      if (!CODE_EXT.test(c)) continue;
      if (executed.has(c) || executedNorm.has(norm(c))) continue;
      out.push(c);
      const resolvable = c.replace(/\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*/g, '_').replace(/^\/+/, '');
      if (resolvable && resolvable !== c) out.push(resolvable);
    }
  }

  return out;
}

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  let command = '';
  let cwd = process.cwd();

  // Stage 1 — reading the event. An error here means we do not know what was asked, and
  // blocking every Bash call on a malformed event would take the session down. Allow.
  try {
    const event = JSON.parse(raw);
    const tool = event.tool_name || event.tool || '';
    if (tool !== 'Bash') process.exit(0);
    const input = event.tool_input || event.input || {};
    command = String(input.command || '');
    if (event.cwd) cwd = event.cwd;
  } catch { process.exit(0); }

  if (!command) process.exit(0);
  if (process.env.SISAAS_ALLOW_SHELL_WRITE === '1') process.exit(0);
  if (/(?:^|[\s;|&])SISAAS_ALLOW_SHELL_WRITE=1\b/.test(command)) process.exit(0);

  // Stage 2 — deciding. Past this point a target has been identified, so an error is about
  // THIS write and failing open would be the §R mistake again: a guard that reports nothing
  // and allows everything. Block, and say why.
  try {
    const base = resolveBase(command, cwd);

    for (const target of extractTargets(command)) {
      if (isUninteresting(target)) continue;
      if (!CODE_EXT.test(target)) continue;

      const abs = path.isAbsolute(target) ? target : path.resolve(base, target);
      const projectRoot = findProjectRoot(abs);
      if (!projectRoot) continue;                    // not a SiSaaS project — none of our business

      const rel = path.relative(projectRoot, abs).replace(/\\/g, '/');
      if (!isCodeFile(rel)) continue;

      const v2State = path.join(projectRoot, '.sisaas', 'state.json');
      const statePath = fs.existsSync(v2State) ? v2State : path.join(projectRoot, 'state.json');
      const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
      const phase = state.current_phase;
      if (phase !== 'implementation' && phase !== 11) continue;

      process.stderr.write(
        '\n⛔  SHELL WRITE — blocked\n\n' +
        `This command writes "${rel}" from the shell:\n\n    ${command.slice(0, 300)}\n\n` +
        'Source files in a SiSaaS project are written with Write/Edit, because those are\n' +
        'the tools the guards can see. A shell redirect matches none of them:\n\n' +
        '  · check-transition-gate.js   the transition gate\n' +
        '  · check-freeze.js            frozen_paths\n' +
        '  · check-spec-freeze.js       SPEC freeze + the scope guard\n' +
        '  · check-nul-bytes.js         the byte nobody can see (7 incidents this run)\n\n' +
        'So this write would land with no scope check at all — including into a file the\n' +
        "active story's design.md forbids, or into another story's sealed work.\n\n" +
        'Use the Write or Edit tool instead. If this is genuinely codegen that must run in\n' +
        'the shell, say so on the command line and it will be allowed:\n\n' +
        `    SISAAS_ALLOW_SHELL_WRITE=1 ${command.slice(0, 120)}\n`
      );
      process.exit(2);
    }

    process.exit(0);
  } catch (err) {
    process.stderr.write(
      '\n⛔  SHELL WRITE GUARD — could not decide, so it blocked\n\n' +
      `This command looked like it writes a source file inside a SiSaaS project, and the\n` +
      `guard failed while checking it: ${err && err.message}\n\n` +
      'It fails closed on purpose. A guard that reports nothing and allows everything is\n' +
      'the failure mode this project has already shipped once (finding §R).\n\n' +
      'Write the file with Write/Edit, or re-run with SISAAS_ALLOW_SHELL_WRITE=1 if you have\n' +
      'read the command and it is safe.\n'
    );
    process.exit(2);
  }
});
