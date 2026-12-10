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
//   · only the shell tools, `Bash` and `PowerShell` (see below);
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
// PowerShell (2026-10-04). On Windows Claude Code offers a `PowerShell` tool beside `Bash`, and
// this hook returned on `tool !== 'Bash'` under a matcher that named Bash alone: measured before
// the fix, `Set-Content src/page.tsx 'x'` through that tool exited 0 — §C again, one tool over.
// The PowerShell writers are read with their parameters BOUND, not guessed from position:
// Set-Content/sc, Add-Content/ac, Out-File, Tee-Object, New-Item/ni (`-Path` + `-Name`),
// Copy-Item/Move-Item and their aliases (the DESTINATION only — the same rule as cp), the
// `>`/`>>`/`*>` redirections, `[IO.File]::WriteAllText` and its siblings, and a here-string piped
// into an interpreter. `Set-Content -Path notes.md -Value 'see src/a.ts'` writes a note, and a
// parser that guessed by position would refuse it. The hatch takes PowerShell's own form, because
// a `VAR=1` prefix is not PowerShell syntax and an instruction that cannot be typed is worse than
// none:
//     $env:SISAAS_ALLOW_SHELL_WRITE=1; supabase gen types … | Out-File src/types/db.ts
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to the user as the reason)

// Static local script inspection is shared with check-destructive-command.js; it checks
// frozen/control targets before the hatch, with bounded reads and one file level.
'use strict';
const { executableText, argumentList, localScripts } = require('./lib/shell-inspection');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { commandWords } = require('./lib/shell-wrapper');
const { controlOwner, GUIDANCE, hardlinkOwner, relativeTo, resolveTarget, stateFile, findProjectRootsForTarget, within } = require('./lib/protected-paths');
const { redact } = require('./lib/secret-shapes');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)$/i;

/**
 * A DERIVATIVE of a source file — `foo.test.ts.mut`, `bar.ts.bak`, `baz.py.orig`.
 *
 * `CODE_EXT` is anchored at the end, so one more suffix walks past it. Reported 2026-09-11 by the
 * implementer of INF-12, **about itself**: building a mutant it wrote
 * `scripts/check-comment-stripper-census.test.ts.mut` through a python heredoc — a shell write it
 * is explicitly forbidden — and this guard did not stop it. It deleted the file and redid the
 * mutation with Edit, then flagged the gap rather than keeping the convenience.
 *
 * That is the same hole that once put two NUL bytes into `trace.ts` through a heredoc, and the
 * shape is the same both times: **the guard asked what the file is NAMED rather than where it is
 * going.** A scratch copy of a source file sits in the source tree, is one `mv` from replacing the
 * original, and is exactly what a mutation harness produces — which is a thing agents now do
 * several times a night, because the reviewer doctrine tells them to.
 *
 * Deliberately narrow: one extra suffix of word characters after a real code extension. A
 * `notes.md`, a `run.log` and a `data.json` are still none of this guard's business.
 */
const CODE_DERIVATIVE = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)\.[A-Za-z0-9_-]+$/i;

/** Identical to check-spec-freeze.js's predicate — same duplication rationale as findProjectRoot. */
function isCodeFile(filePath) {
  if (!filePath) return false;
  if (/[/\\]specs[/\\]/.test(filePath) && filePath.endsWith('.md')) return false;
  if (/[/\\](docs|templates|progress|\.claude|\.skills|\.sisaas|hooks)[/\\]/.test(filePath)) return false;
  return CODE_EXT.test(filePath) || CODE_DERIVATIVE.test(filePath);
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
    // A v2 state file does not make .sisaas itself a v1 project.
    if (path.basename(dir).toLowerCase() !== '.sisaas' &&
        fs.existsSync(candidate) && !isFixtureState(candidate)) return dir;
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
 * A path as the SHELL will see it — the three spellings the guard used to read literally.
 *
 * Measured 2026-10-06 on the dogfood project, from a leader session whose cwd was the harness repo:
 * `cd C:/Users/…/project && echo x > src/a.ts` was blocked, but the same write behind
 * `cd ~/Desktop/project`, `cd $HOME/Desktop/project` or `cd /c/Users/…/project` exited 0.
 * Each of those failed `path.isAbsolute` or resolved to a directory that does not exist, so
 * `resolveBase` fell back to the session cwd — the harness, which is no project — and the write
 * was "none of our business". Every command that session ran was `cd ~/Desktop/<project> && …`,
 * the leader's and four implementers' alike, so the shell-write guard was inert for an entire
 * build and two implementers wrote source through the shell without anything noticing. Not
 * malice: a tilde.
 *
 * So, mirroring the shell: `~` and `$HOME` / `${HOME}` / `$USERPROFILE` expand to the home
 * directory; on Windows an MSYS drive path `/c/…` (or `/cygdrive/c/…`) is `C:/…`. HOME itself is
 * read from the environment first because that is what the shell expands — and in Git Bash it is
 * `/c/Users/…`, which is why the MSYS conversion runs after the expansion, not before. Any other
 * `$VAR` stays unexpanded on purpose: the guard cannot know its value and will not guess one.
 */
function msysToNative(p) {
  if (process.platform !== 'win32') return p;
  const m = /^\/(?:cygdrive\/)?([a-zA-Z])(?=\/|$)/.exec(p);
  return m ? `${m[1].toUpperCase()}:${p.slice(m[0].length) || '/'}` : p;
}

function expandShellPath(p) {
  const s = String(p);
  const home = () => msysToNative(process.env.HOME || os.homedir());
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) return msysToNative(home() + s.slice(1));
  const v = /^\$(?:\{(?:HOME|USERPROFILE)\}|HOME|USERPROFILE)(?=$|[\\/])/.exec(s);
  if (v) return msysToNative(home() + s.slice(v[0].length));
  return msysToNative(s);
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
  // PowerShell's spellings of the same move — `Set-Location -Path "<project>";` — count too.
  const m = /^\s*(?:cd|chdir|set-location|sl|pushd|push-location)\s+(?:-(?:Path|LiteralPath|LP)\s+)?("[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;|\r?\n)/i.exec(command);
  if (!m) return cwd;
  const dir = expandShellPath(unquote(m[1]));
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
  // Expanded first: `$HOME/…` and `${HOME}/…` are resolvable, so they must not be dropped by the
  // "unexpanded variable" test below — that test is for variables the guard cannot know.
  const n = expandShellPath(p).replace(/\\/g, '/').toLowerCase();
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

/**
 * The same thing with the program on STDIN instead of the command line — `python - <<'PY'`,
 * `node <<'JS'`, `ruby <<EOF`.
 *
 * `INLINE_INTERPRETER` looks for `-e` / `-c`, and a heredoc has neither: the interpreter is given
 * a bare `-` or nothing at all and reads the program from the shell's here-document. Same bypass,
 * one flag short of being seen.
 *
 * Found 2026-09-11 by INF-12's implementer reporting on ITSELF — it built a mutant by writing
 * `scripts/check-comment-stripper-census.test.ts.mut` through `python - <<'PY'`, a shell write it
 * is explicitly forbidden, and this guard let it through. It deleted the file and redid the
 * mutation with Edit rather than keeping the convenience.
 *
 * Two gaps in one command, which is why it got through: the heredoc form, and a derivative
 * extension. Both are closed; either alone would have left the door open.
 */
const HEREDOC_INTERPRETER =
  /\b(?:node|nodejs|bun|deno|python3?|perl|ruby|php|osascript)\b[^;|&\n]*<<-?\s*["']?\w+["']?/;

/** PowerShell's heredoc: a here-string piped into an interpreter — `@'…'@ | python -`. */
const HERESTRING_INTERPRETER =
  /@['"]\r?\n[\s\S]*?\r?\n['"]@\s*\|\s*&?\s*(?:node|nodejs|bun|deno|python3?|py|perl|ruby|php)\b/i;

// ── PowerShell, read as PowerShell ────────────────────────────────────────────────────────────
//
// Words per simple command, quoting-aware in each shell's own dialect: in PowerShell a backslash
// is an ordinary character (`"C:\tmp\"` ends at its second quote) and the escape is the backtick.
// Same splitter as check-destructive-command.js (standalone hooks duplicate rather than import).
// `powershell -Command "…"` inside a Bash command is split again as PowerShell, so a cmdlet that
// reaches the machine through either tool is read the same way.
function commandsIn(text, ps, depth = 0) {
  const out = [];
  if (!text || depth > 3) return out;
  let words = [];
  let cur = null;
  const flush = () => { if (cur !== null) { words.push(cur); cur = null; } };
  const end = () => { flush(); if (words.length) out.push({ words, ps }); words = []; };
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (c === "'") {
      const j = text.indexOf("'", i + 1);
      const e = j < 0 ? n : j;
      cur = (cur || '') + text.slice(i + 1, e);
      i = e;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let v = '';
      while (j < n && text[j] !== '"') {
        if (ps && text[j] === '`' && j + 1 < n) { v += text[j + 1]; j += 2; continue; }
        if (!ps && text[j] === '\\' && '"\\$`'.includes(text[j + 1] || '')) { v += text[j + 1]; j += 2; continue; }
        v += text[j];
        j++;
      }
      cur = (cur || '') + v;
      i = j;
      continue;
    }
    if (c === '#' && cur === null) { const j = text.indexOf('\n', i); i = (j < 0 ? n : j) - 1; continue; }
    if (c === '$' && text[i + 1] === '{') { const j = text.indexOf('}', i); const e = j < 0 ? n - 1 : j; cur = (cur || '') + text.slice(i, e + 1); i = e; continue; }
    if (ps && c === '`') {
      if (text[i + 1] === '\n' || (text[i + 1] === '\r' && text[i + 2] === '\n')) { flush(); i += text[i + 1] === '\r' ? 2 : 1; continue; }
      if (i + 1 < n) { cur = (cur || '') + text[i + 1]; i++; continue; }
    }
    if (!ps && c === '\\') {
      const d = text[i + 1];
      if (d === '\n' || (d === '\r' && text[i + 2] === '\n')) { flush(); i += d === '\r' ? 2 : 1; continue; }
      if (d !== undefined && ' \t"\';&|()<>'.includes(d)) { cur = (cur || '') + d; i++; continue; }
    }
    if (c === ' ' || c === '\t' || c === '\r') { flush(); continue; }
    if (c === '\n' || c === ';' || c === '|' || c === '&' || c === '(' || c === ')' || c === '{' || c === '}') { end(); continue; }
    cur = (cur || '') + c;
  }
  end();
  for (const { words: w } of out.slice()) {
    const verb = verbOf(w[0]);
    // `Start-Process powershell -ArgumentList '-Command','Set-Content src/x.ts …'` (A2, 2026-10-05):
    // the program and its words are cmdlet parameters; rebuilt into the line it starts.
    if (ps && START_PROCESS.has(verb)) {
      const line = startProcessLine(w);
      if (line) out.push(...commandsIn(line, true, depth + 1));
      continue;
    }
    // `cmd /c copy x.ts src\\page.tsx` (2026-10-05): cmd's copy/move take source then destination,
    // the same positions Copy-Item binds, so cmd's line is read with PowerShell's word rules.
    if (verb === 'cmd') {
      const k = w.findIndex(x => /^\/\/?[ck]$/i.test(x));
      if (k >= 0) out.push(...commandsIn(w.slice(k + 1).join(' '), true, depth + 1));
      continue;
    }
    if (verb !== 'powershell' && verb !== 'pwsh') continue;
    for (let k = 1; k < w.length; k++) {
      const v = w[k].toLowerCase();
      if (v === '-command' || v === '-c') { out.push(...commandsIn(w.slice(k + 1).join(' '), true, depth + 1)); break; }
      if (v === '-file' || v === '-f') break;
      if (/^-(executionpolicy|ep|windowstyle|w|workingdirectory|wd|version|v)$/.test(v)) { k++; continue; }
      if (!v.startsWith('-')) { out.push(...commandsIn(w.slice(k).join(' '), true, depth + 1)); break; }
    }
  }
  return out;
}

// `Start-Process <program> -ArgumentList …` → the command line it starts. Same reconstruction as
// check-destructive-command.js's startProcessLine (standalone hooks duplicate; change both or neither).
const START_PROCESS = new Set(['start-process', 'saps', 'start']);
const SP_SWITCHES = ['wait', 'nonewwindow', 'passthru', 'loaduserprofile', 'useshellexecute', 'usenewenvironment'];
const SP_VALUES = ['workingdirectory', 'verb', 'windowstyle', 'redirectstandardinput', 'redirectstandardoutput',
  'redirectstandarderror', 'credential', 'environment'];
function startProcessLine(w) {
  let file = null;
  let args = null;
  const positional = [];
  for (let k = 1; k < w.length; k++) {
    const p = /^-([a-z]+):?(.*)$/i.exec(w[k]);
    if (p) {
      const name = p[1].toLowerCase();
      const inline = p[2];
      const take = () => (inline ? inline : w[++k]);
      if ('filepath'.startsWith(name) || name === 'pspath' || name === 'lp') { file = take(); continue; }
      if ('argumentlist'.startsWith(name) || name === 'args') { const list = argumentList(w, k, inline); args = list.value; k = list.end; continue; }
      if (SP_SWITCHES.some(s => s.startsWith(name))) continue;
      if (SP_VALUES.some(s => s.startsWith(name))) { if (!inline) k++; continue; }
      continue;
    }
    positional.push(w[k]);
  }
  if (file === null) file = positional.shift() || null;
  if (args === null && positional.length) args = positional.join(',');
  if (!file) return null;
  const words = String(args || '').split(',').map(s => s.trim()).filter(Boolean);
  return [file, ...words].join(' ');
}

/** `C:\…\Set-Content` → set-content · `Microsoft.PowerShell.Management\Out-File` → out-file */
function verbOf(word) {
  const s = String(word || '').replace(/\\/g, '/');
  return s.slice(s.lastIndexOf('/') + 1).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
}

// Parameters each writer takes, as `name: [takesValue, ...aliases]`. Knowing which ones take a
// VALUE is the whole point: `-Encoding utf8` must not leave `utf8` to be bound as the path.
const COMMON = { erroraction: [1, 'ea'], warningaction: [1, 'wa'], informationaction: [1, 'infa'], errorvariable: [1, 'ev'], warningvariable: [1, 'wv'], informationvariable: [1, 'iv'], outvariable: [1, 'ov'], outbuffer: [1, 'ob'], pipelinevariable: [1, 'pv'], verbose: [0, 'vb'], debug: [0, 'db'], whatif: [0, 'wi'], confirm: [0, 'cf'] };
const CONTENT = { path: [1], literalpath: [1, 'pspath', 'lp'], value: [1], filter: [1], include: [1], exclude: [1], credential: [1], encoding: [1], stream: [1], passthru: [0], force: [0], nonewline: [0], usetransaction: [0, 'usetx'], asbytestream: [0] };
const OUTFILE = { filepath: [1, 'path'], literalpath: [1, 'pspath', 'lp'], encoding: [1], width: [1], inputobject: [1], append: [0], force: [0], noclobber: [0, 'nooverwrite'], nonewline: [0] };
const TEE = { filepath: [1, 'path'], literalpath: [1, 'pspath', 'lp'], variable: [1], inputobject: [1], encoding: [1], append: [0] };
const NEWITEM = { path: [1], name: [1], itemtype: [1, 'type'], value: [1], target: [1], credential: [1], force: [0], usetransaction: [0] };
const COPYMOVE = { path: [1], literalpath: [1, 'pspath', 'lp'], destination: [1], filter: [1], include: [1], exclude: [1], credential: [1], fromsession: [1], tosession: [1], container: [0], force: [0], recurse: [0], passthru: [0], usetransaction: [0] };

// verb → [parameter table, positional order, which bound names are WRITE targets]. Aliases that
// collide with a POSIX program (`cp`, `mv`, `tee`) count only when the command is PowerShell.
// Rename-Item (2026-10-05): the old name disappears and the new one appears beside it — both writes.
const RENAME = { path: [1], literalpath: [1, 'pspath', 'lp'], newname: [1], credential: [1], force: [0], passthru: [0], usetransaction: [0] };
const PS_WRITERS = {
  'rename-item': [RENAME, ['path', 'newname']],
  'set-content': [CONTENT, ['path', 'value']], 'add-content': [CONTENT, ['path', 'value']],
  'out-file': [OUTFILE, ['filepath', 'encoding']], 'tee-object': [TEE, ['filepath']],
  'new-item': [NEWITEM, ['path']],
  'copy-item': [COPYMOVE, ['path', 'destination']], 'move-item': [COPYMOVE, ['path', 'destination']],
};
const PS_ALIASES = { sc: 'set-content', ac: 'add-content', ni: 'new-item', cpi: 'copy-item', copy: 'copy-item', cp: 'copy-item', mi: 'move-item', move: 'move-item', mv: 'move-item', tee: 'tee-object', ren: 'rename-item', rni: 'rename-item' };

/** PowerShell parameter binding, abbreviations included: `-Dest x` is `-Destination x`. */
function bindPs(args, table) {
  const all = { ...COMMON, ...table };
  const names = [];
  for (const [canon, [, ...aliases]] of Object.entries(all)) { names.push([canon, canon]); for (const a of aliases) names.push([a, canon]); }
  const resolve = (typed) => {
    const exact = names.find(([n]) => n === typed);
    if (exact) return exact[1];
    const hits = new Set(names.filter(([n]) => n.startsWith(typed)).map(([, c]) => c));
    return hits.size === 1 ? [...hits][0] : null;      // ambiguous: PowerShell refuses to run it
  };
  const bound = {};
  const positional = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    const p = /^-([A-Za-z][\w-]*)(?::(.*))?$/.exec(a);
    if (!p) { positional.push(a); continue; }
    const canon = resolve(p[1].toLowerCase());
    if (!canon || !all[canon][0]) continue;              // a switch, or a name nothing here knows
    let value = p[2] !== undefined ? p[2] : (args[++k] || '');
    while (value.endsWith(',') && k + 1 < args.length) value += args[++k];   // `-Path a.ts, b.ts`
    bound[canon] = value;
  }
  return { bound, positional };
}

/** Every file a PowerShell writer in these commands targets. */
function psWriteTargets(cmds) {
  const out = [];
  const add = (v) => { for (const x of String(v || '').split(',')) if (x.trim()) out.push(x.trim()); };
  for (const { words, ps } of cmds) {
    let verb = verbOf(words[0]);
    if (PS_ALIASES[verb]) { if (!ps) continue; verb = PS_ALIASES[verb]; }
    const spec = PS_WRITERS[verb];
    if (!spec) continue;
    const [table, order] = spec;
    const { bound, positional } = bindPs(words.slice(1), table);
    for (const name of order) if (bound[name] === undefined && positional.length) bound[name] = positional.shift();
    if (verb === 'copy-item' || verb === 'move-item') { add(bound.destination); continue; }
    if (verb === 'rename-item') {
      const from = bound.path || bound.literalpath;
      add(from);
      if (from && bound.newname) add(path.join(path.dirname(from), bound.newname));
      continue;
    }
    if (verb === 'new-item') {
      if (/^d/i.test(bound.itemtype || '')) continue;       // a directory is not a source file
      if (bound.name) add(path.join(bound.path || '.', bound.name)); else add(bound.path);
      continue;
    }
    add(bound.path || bound.literalpath || bound.filepath);
  }
  return out;
}

// `[IO.File]::WriteAllText('src/a.ts', …)` and its siblings: the first argument is written.
// `[IO.File]::Copy(a, b)` / `Move` / `Replace`: the second one is.
const STREAM_WRITER = /\bNew-Object\s+(?:-TypeName\s+)?(?:System\.)?IO\.StreamWriter\s*(?:\(\s*|\s+(?:-ArgumentList\s+)?)(["'])([^"']*)\1/gi;
const DOTNET_WRITE = /(?:\[(?:System\.)?IO\.File\]::(?:WriteAll(?:Text|Lines|Bytes)|AppendAll(?:Text|Lines)|Create|CreateText|AppendText|OpenWrite)|\[(?:System\.)?IO\.StreamWriter\]::new)\s*\(\s*(["'])([^"']*)\1/gi;
const DOTNET_COPY = /\[(?:System\.)?IO\.File\]::(?:Copy|Move|Replace)\s*\(\s*(["'])[^"']*\1\s*,\s*(["'])([^"']*)\2/gi;

// Case matters for curl and wget — curl's -O takes no value (it saves under the remote name) and
// wget's -o is its LOG — so their half is case-sensitive; PowerShell's parameter names are not.
const DOWNLOAD_TO = [
  /\b(?:curl(?:\.exe)?\b[^;|&\n]*?\s(?:-[a-zA-Z]*o|--output)|wget\b[^;|&\n]*?\s(?:-O|--output-document))(?:=|\s+)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g,
  /\b(?:Invoke-WebRequest|iwr|Invoke-RestMethod|irm)\b[^;|&\n]*?\s-o(?:u(?:t(?:f(?:i(?:le?)?)?)?)?)?(?::|\s+)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/gi,
];

function extractTargets(command, ps) {
  const out = [];
  const push = (t) => { const v = unquote(t); if (v) out.push(v); };

  // Redirections: `> f`, `>> f`, `2> f`, `&> f`, and PowerShell's all-streams `*> f`. `>&1` and
  // `>&2` are descriptor dups, not files.
  const redirect = /(?:^|[\s;|&(])(?:\d+|&|\*)?>{1,2}\s*(?!&)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g;
  for (const m of command.matchAll(redirect)) push(m[1]);

  // tee, with any number of flags before the file list.
  const tee = /(?:^|[\s;|&(])tee\s+((?:-[^\s]+\s+)*)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g;
  for (const m of command.matchAll(tee)) push(m[2]);

  // dd of=path
  for (const m of command.matchAll(/(?:^|[\s;|&(])of=("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g)) push(m[1]);

  // In-place edits: `sed -i` and `perl -i` rewrite EVERY file argument, so every path token is a
  // write target.
  // `perl -pi -e …` clusters the -i (2026-10-05, the reviewer's c2 probe): any short cluster holding i.
  const inPlaceEdit = /(?:^|[\s;|&(])(?:sed\s+[^;|&]*?-i|perl\s+[^;|&]*?-[a-zA-Z]*i)\s+([^;|&]+)/g;
  for (const m of command.matchAll(inPlaceEdit)) {
    for (const tok of m[1].split(/\s+/)) {
      if (!tok || tok.startsWith('-')) continue;
      const v = unquote(tok);
      if (CODE_EXT.test(v) || CODE_DERIVATIVE.test(v)) out.push(v);
    }
  }

  // Copies and moves write ONE thing: the last operand. The earlier ones are read.
  //
  // This used to take every path token, on the reasoning that over-collecting is safe. It is not.
  // A reviewer taking a backup before a mutation probe — `cp src/lib/payments/webhook-handler.ts
  // <backup>`, the safest possible pattern — was refused with "SHELL WRITE — blocked ... writes
  // src/lib/payments/webhook-handler.ts", naming the file it was READING (the field run, 2026-09-10).
  //
  // A guard that blocks a safe action costs more than the block: it teaches people to reach for
  // the escape hatch reflexively, and the next refusal — a real one — gets the same reflex. Two
  // other false blocks the same evening came from a filename appearing anywhere in a chained
  // command, so this hook's over-collection was not a hypothetical cost.
  //
  // A destination directory (`cp a.ts src/`) still collects nothing, which is unchanged: it has no
  // code extension. What matters is that `cp <source> <dest>` now blocks on `<dest>` alone, which
  // is the only file the command can damage.
  //
  // In PowerShell `cp` and `mv` are Copy-Item and Move-Item, whose destination is a NAMED
  // parameter as often as a position (`cp -Destination src/a.ts -Path x.ts`) — reading the last
  // word there would name the source. psWriteTargets binds them properly instead.
  const copyMove = /(?:^|[\s;|&(])(?:cp|mv|install|rsync)\s+([^;|&]+)/g;
  for (const m of ps ? [] : command.matchAll(copyMove)) {
    const toks = m[1].split(/\s+/).filter(t => t && !t.startsWith('-')).map(unquote);
    const dest = toks[toks.length - 1];
    if (dest && (CODE_EXT.test(dest) || CODE_DERIVATIVE.test(dest))) out.push(dest);
  }

  // PowerShell's writers, read with their parameters bound — whichever tool carried them.
  out.push(...psWriteTargets(commandsIn(command, ps)));
  for (const m of command.matchAll(STREAM_WRITER)) push(m[2]);
  for (const m of command.matchAll(DOTNET_WRITE)) push(m[2]);
  for (const m of command.matchAll(DOTNET_COPY)) push(m[3]);
  // A download written straight into source (2026-10-05, the reviewer's c2 probe): curl -o / --output,
  // wget -O / --output-document, and PowerShell's Invoke-WebRequest / Invoke-RestMethod -OutFile.
  for (const re of DOWNLOAD_TO) {
    for (const m of command.matchAll(re)) if (!/^["']?[a-z][a-z0-9+.-]*:\/\//i.test(m[1])) push(m[1]);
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
  if ((INLINE_INTERPRETER.test(command) || HEREDOC_INTERPRETER.test(command) || HERESTRING_INTERPRETER.test(command))
    && WRITES_FILES.test(command)) {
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
      if (!CODE_EXT.test(c) && !CODE_DERIVATIVE.test(c)) continue;
      if (executed.has(c) || executedNorm.has(norm(c))) continue;
      out.push(c);
      const resolvable = c.replace(/\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*/g, '_').replace(/^\/+/, '');
      if (resolvable && resolvable !== c) out.push(resolvable);
    }
  }

  return out;
}

// ── Shell writes into frozen paths and the harness's control files (R4-01/R4-05, 2026-10-05) ──
//
// An adversarial review measured both: `echo y > src/auth/a.ts`, `sed -i`, `rm`, `mv src/auth …`
// and `git checkout HEAD -- src/auth/a.ts` all wrote into a FROZEN path past every guard
// (check-freeze.js sees only Write/Edit), and `echo "process.exit(0)" > .claude/hooks/x.js` or a
// node one-liner rewriting `.sisaas/state.json` switched the guards off. So every path a shell
// command writes, deletes, moves or restores — whatever its extension — is checked against the
// project's frozen_paths and against the harness's control files (.claude/hooks/**,
// .claude/settings*.json, the project's state.json and receipts.jsonl). These refusals do NOT honour
// SISAAS_ALLOW_SHELL_WRITE: that prefix is the agent's own word, and neither a frozen path nor the
// guards' own files are the agent's to waive. The CLI writes them through the filesystem, not a
// tool call, so every `sisaas` command keeps working.
//
// Collected broadly on purpose — a false positive here costs a `sisaas freeze list` or a switch to
// the Edit tool: redirect and tee targets, `dd of=`, every operand of `sed -i`/`perl -i`, `rm`,
// `rmdir`, `unlink`, `shred`, `truncate`, `touch`, every operand of `mv` (moving a frozen file
// away deletes it), the destination of `cp`/`install`/`rsync`/`ln`, `git checkout|restore|rm|mv`
// pathspecs, PowerShell's writers and Remove-Item/Move-Item/Rename-Item/Clear-Content operands,
// and every quoted literal of an interpreter one-liner that writes, deletes or renames.
// Local script files and package scripts are inspected by hooks/lib/shell-inspection.js.
// Not seen: dynamically generated paths, unreadable/oversized files and deeper script nesting.
const DESTROYS = /\b(unlinkSync|unlink|rmSync|rmdirSync|rm|rmdir|renameSync|rename|os\.remove|os\.unlink|os\.rename|os\.replace|shutil\.rmtree|shutil\.move|File\.delete|FileUtils\.rm\w*)\s*\(/;
const PS_REMOVERS = new Set(['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir', 'rm', 'move-item', 'mi', 'move', 'mv', 'rename-item', 'rni', 'ren', 'clear-content', 'clc', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'new-item', 'ni', 'copy-item', 'cpi', 'cp', 'copy']);
const PS_VALUE_PARAMS = /^-(filter|include|exclude|credential|stream|erroraction|ea|warningaction|wa|value|encoding|itemtype|type|name|newname|destination)$/i;

function guardedTargets(command, ps) {
  const out = [];
  const push = (t) => { const v = unquote(t); if (v) out.push(v); };
  for (const m of command.matchAll(/(?:^|[\s;|&(])(?:\d+|&|\*)?>{1,2}\s*(?!&)("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g)) push(m[1]);
  for (const m of command.matchAll(/(?:^|[\s;|&(])tee\s+([^;|&\n]+)/g)) for (const t of m[1].split(/\s+/)) if (t && !t.startsWith('-')) push(t);
  for (const m of command.matchAll(/(?:^|[\s;|&(])of=("[^"]*"|'[^']*'|[^\s;|&<>()]+)/g)) push(m[1]);
  if (!ps) {
    for (const words of commandsIn(command, false).map(c => c.words)) {
      const w = commandWords(words);
      if (!w.length) continue;
      const verb = verbOf(w[0]);
      const ops = w.slice(1).filter(a => !a.startsWith('-'));
      if (/^(rm|rmdir|unlink|shred|touch|truncate|mv|chmod|mkdir)$/.test(verb)) ops.forEach(push);
      else if (/^(cp|install|rsync|ln)$/.test(verb) && ops.length) push(ops[ops.length - 1]);
      else if ((verb === 'sed' && w.some(a => /^-[a-zA-Z]*i/.test(a) || a.startsWith('--in-place'))) || (verb === 'perl' && w.some(a => /^-[a-zA-Z]*i/.test(a)))) ops.forEach(push);
      else if (verb === 'git') {
        let i = 1;
        while (i < w.length && w[i].startsWith('-')) i += (w[i] === '-C' || w[i] === '-c') ? 2 : 1;
        const sub = w[i];
        const rest = w.slice(i + 1);
        const dd = rest.indexOf('--');
        if (/^(checkout|restore)$/.test(sub || '')) (dd >= 0 ? rest.slice(dd + 1) : rest.filter(a => !a.startsWith('-'))).forEach(push);
        else if (/^(rm|mv)$/.test(sub || '')) rest.filter(a => !a.startsWith('-')).forEach(push);
      }
    }
  }
  for (const { words } of commandsIn(command, ps).filter(c => c.ps)) {
    const verb = verbOf(words[0]);
    if (!PS_REMOVERS.has(verb)) continue;
    for (let k = 1; k < words.length; k++) {
      const a = words[k];
      if (/^-/.test(a)) {
        const name = a.replace(/:.*$/, '');
        if (/^-(path|literalpath|lp|pspath|destination|filepath)$/i.test(name)) { if (!a.includes(':')) k++; push((words[k] || '').split(',')[0]); if (/^-destination$/i.test(name) && words[k]) push(words[k]); continue; }
        if (PS_VALUE_PARAMS.test(name) && !a.includes(':')) k++;
        continue;
      }
      for (const one of a.split(',')) push(one);
    }
  }
  out.push(...psWriteTargets(commandsIn(command, ps)));
  for (const m of command.matchAll(STREAM_WRITER)) push(m[2]);
  for (const m of command.matchAll(DOTNET_WRITE)) push(m[2]);
  for (const m of command.matchAll(DOTNET_COPY)) push(m[3]);
  for (const re of DOWNLOAD_TO) {
    for (const m of command.matchAll(re)) if (!/^["']?[a-z][a-z0-9+.-]*:\/\//i.test(m[1])) push(m[1]);
  }
  if ((INLINE_INTERPRETER.test(command) || HEREDOC_INTERPRETER.test(command) || HERESTRING_INTERPRETER.test(command))
    && (WRITES_FILES.test(command) || DESTROYS.test(command))) {
    const glued = command.replace(/(['"`])[ \t]*\+[ \t]*(['"`])/g, '');
    // Mixed quoting (a single-quoted path inside a double-quoted program) defeats a paired-quote
    // regex, so pull file-path shapes out of the whole program text and let guardedVerdict filter.
    for (const m of glued.matchAll(/[A-Za-z]:[\\/][^\s'"`,;|&()]+|(?:\.{0,2}[\\/])?[\w.@-]+(?:[\\/][\w.@-]+)+/g)) out.push(m[0]);
  }
  return out;
}

// Link sources and destinations need separate treatment from ordinary copies:
// either endpoint can give a later command a second name for a control file.
function linkVerdict(command, ps, cwd, logContext) {
  let base = cwd;
  for (const { words, ps: powershell } of commandsIn(command, ps)) {
    if (powershell) continue;
    const [program, ...args] = commandWords(words);
    const verb = verbOf(program);
    if (['cd', 'chdir', 'pushd'].includes(verb)) {
      const directory = args.find(arg => !arg.startsWith('-'));
      const expanded = directory && expandShellPath(directory);
      if (expanded && !expanded.includes('$')) {
        const next = resolveTarget(base, expanded);
        if (targetIsDirectory(next)) base = next;
      }
      continue;
    }
    if (!['ln', 'link', 'cp'].includes(verb)) continue;
    const operands = [];
    let symbolic = false;
    let hard = verb !== 'cp';
    let options = true;
    let directory;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (options && arg === '--') { options = false; continue; }
      if (!options || !arg.startsWith('-')) { operands.push(arg); continue; }
      if (arg === '--symbolic' || /^-[^-]*s/.test(arg)) symbolic = true;
      if (arg === '--link' || /^-[^-]*l/.test(arg)) hard = true;
      if (arg === '-t' || arg === '--target-directory' || arg.startsWith('--target-directory=')) {
        directory = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : args[++i];
      }
    }
    if (!(hard || symbolic)) continue;
    const dest = directory ?? (operands.length > 1 ? operands.at(-1) : '.');
    const destPath = resolveTarget(base, expandShellPath(dest));
    const sources = directory || operands.length === 1 ? operands : operands.slice(0, -1);
    const sourceBase = targetIsDirectory(destPath) ? destPath : path.dirname(destPath);
    const candidates = [...operands.map(operand => [base, operand]), [base, dest]];
    if (symbolic) for (const source of sources) candidates.push([sourceBase, source]);

    for (const [from, word] of candidates) {
      const target = expandShellPath(word);
      if (!target || target.includes('$')) continue;
      const paths = findProjectRootsForTarget(from, target);
      for (const { root, abs } of paths) {
        if (!root) continue;
        const rel = relativeTo(root, abs);
        if (!['.sisaas', '.claude'].some(dir => within(rel.toLowerCase(), dir)) &&
            path.relative(stateFile(root), abs) !== '') continue;
        logContext.projectRoot = root;
        return linkRefusal;
      }
      const alias = hardlinkOwner(paths, base);
      if (alias) {
        logContext.projectRoot = alias.root;
        return linkRefusal;
      }
    }
  }
  return null;
}

function targetIsDirectory(target) {
  try { return fs.statSync(target).isDirectory(); } catch { return false; }
}

const linkRefusal = '\n⛔  HARNESS CONTROL FILE — link blocked\n\n' +
  'Links into or out of harness control paths would let a later tool access them under another name. ' +
  'Use the owning SiSaaS command or ask the founder to review the link.\n';

/** The frozen path or control file a target lands in, as a refusal, or null. */
function guardedVerdict(target, base, logContext) {
  // Expand before testing for variables, so $HOME paths are still covered.
  let t = expandShellPath(String(target));
  if (/[*?[]/.test(t)) t = t.split(/[\\/]/).filter(s => !/[*?[]/.test(s)).join('/') || '.';
  if (t.startsWith('/dev/') || t.includes('$')) return null;
  const targets = findProjectRootsForTarget(base, t);
  const alias = hardlinkOwner(targets, base);
  if (alias) {
    logContext.projectRoot = alias.root;
    return '\n⛔  HARNESS CONTROL FILE — shell write blocked\n\n' +
      'This path shares an inode with a protected file. ' + GUIDANCE[alias.owner] + '\n';
  }
  for (const { abs, root } of targets) {
    if (!root) continue;
    const reason = guardedPathVerdict(root, abs);
    if (reason) {
      logContext.projectRoot = root;
      return reason;
    }
  }
  return null;
}

function guardedPathVerdict(root, abs) {
  const rel = relativeTo(root, abs);
  const lower = rel.toLowerCase();
  const statePath = stateFile(root);
  const owner = controlOwner(rel) ||
    (lower === '.claude' ? 'upgrade' : lower === '.sisaas/logs' ? 'guards' :
      lower === '.sisaas' || lower === relativeTo(root, statePath).toLowerCase() ? 'state' : null);
  if (owner) {
    return '\n⛔  HARNESS CONTROL FILE — shell write blocked\n\n' +
      `"${redact(rel) ?? '[redacted]'}" is a harness control path. SISAAS_ALLOW_SHELL_WRITE does not lift this.\n` +
      GUIDANCE[owner] + '\n';
  }
  let state;
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf-8')); } catch { return null; }
  const frozen = Array.isArray(state.frozen_paths) ? state.frozen_paths : [];
  const hit = frozen.map(p => String(p).replace(/\\/g, '/').replace(/\/$/, ''))
    .find(fp => rel === fp || rel.startsWith(fp + '/') || fp.startsWith(rel + '/'));
  if (!hit) return null;
  const safeRel = redact(rel) ?? '[redacted]';
  const safeHit = redact(hit) ?? '[redacted]';
  return '\n⛔  FROZEN PATH — shell write blocked\n\n' +
    `This command writes, deletes, moves or restores "${safeRel}", inside (or holding) a frozen path: "${safeHit}"\n\n` +
    'The founder marked it "done, do not touch"; check-freeze.js refuses the Write and Edit tools\n' +
    'there, and a shell write is the same change by another road. SISAAS_ALLOW_SHELL_WRITE does\n' +
    'not lift it.\n\n' +
    'What is frozen, when, by whom and why:  sisaas freeze list\n' +
    'If it really must change, stop and say why. The founder runs it in their own terminal:\n' +
    `    sisaas freeze remove ${/^[\w./@:-]+$/.test(safeHit) ? safeHit : `"${safeHit}"`} --reason "<why it may change now>"\n`;
}

// Monitor (R1-01, 2026-10-05) runs its `command` in the Bash shell and streams stdout into the
// conversation: the third shell tool, read in the Bash dialect.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor']);

/** The escape hatch as the agent's own shell spells it — a `VAR=1` prefix is not PowerShell. */
const hatch = (ps, command) => (ps
  ? `$env:SISAAS_ALLOW_SHELL_WRITE=1; ${command}`
  : `SISAAS_ALLOW_SHELL_WRITE=1 ${command}`);

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  let command = '';
  let tool = '';
  let cwd = process.cwd();
  let ps = false;

  // Stage 1 — reading the event. An error here means we do not know what was asked, and
  // blocking every shell call on a malformed event would take the session down. Allow.
  try {
    const event = JSON.parse(raw);
    tool = event.tool_name || event.tool || '';
    if (!SHELL_TOOLS.has(tool)) process.exit(0);
    ps = tool === 'PowerShell';
    const input = event.tool_input || event.input || {};
    command = String(input.command || '');
    if (event.cwd) cwd = event.cwd;
  } catch { process.exit(0); }

  if (!command) process.exit(0);
  const logContext = { hook: 'check-bash-write', tool, cwd, target: command };
  command = executableText(command, ps);

  // Frozen paths and the harness's control files first — the escape hatch below does not reach
  // them (R4-01/R4-05). An error here falls through to the ordinary decision.
  try {
    const scripts = localScripts(commandsIn(command, ps), cwd, commandsIn);
    const inputs = [
      ...scripts.map(script => ({
        text: script.js ? `node -e ${JSON.stringify(script.text)}` : executableText(script.text, false),
        cwd: script.base, ps: false,
      })),
      { text: command, cwd, ps },
    ];
    for (const input of inputs) {
      const base = resolveBase(input.text, input.cwd);
      let reason = linkVerdict(input.text, input.ps, input.cwd, logContext);
      if (!reason) {
        for (const target of guardedTargets(input.text, input.ps)) {
          reason = guardedVerdict(target, base, logContext);
          if (reason) break;
        }
      }
      if (reason) {
        process.stderr.write(reason);
        recordBlock({ ...logContext, reason });
        process.exit(2);
      }
    }
  } catch { /* the source-write decision below still runs */ }

  if (process.env.SISAAS_ALLOW_SHELL_WRITE === '1') process.exit(0);
  if (/(?:^|[\s;|&])SISAAS_ALLOW_SHELL_WRITE=1\b/.test(command)) process.exit(0);
  if (/\$env:SISAAS_ALLOW_SHELL_WRITE\s*=\s*(['"]?)1\1(?![\w])/i.test(command)) process.exit(0);

  // Stage 2 — deciding. Past this point a target has been identified, so an error is about
  // THIS write and failing open would be the §R mistake again: a guard that reports nothing
  // and allows everything. Block, and say why.
  try {
    const base = resolveBase(command, cwd);

    for (const fileTarget of extractTargets(command, ps)) {
      if (isUninteresting(fileTarget)) continue;
      if (!CODE_EXT.test(fileTarget) && !CODE_DERIVATIVE.test(fileTarget)) continue;

      const expanded = expandShellPath(fileTarget);
      const abs = path.isAbsolute(expanded) ? expanded : path.resolve(base, expanded);
      const projectRoot = findProjectRoot(abs);
      if (!projectRoot) continue;
      try {
        if (require('./lib/guard-mode.js').skipShellSourceRule(projectRoot)) continue;
      } catch { /* A stale copy keeps the process rule on. */ }

      const rel = path.relative(projectRoot, abs).replace(/\\/g, '/');
      if (!isCodeFile(rel)) continue;

      logContext.projectRoot = projectRoot;
      const v2State = path.join(projectRoot, '.sisaas', 'state.json');
      const statePath = fs.existsSync(v2State) ? v2State : path.join(projectRoot, 'state.json');
      const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
      const phase = state.current_phase;
      if (phase !== 'implementation' && phase !== 11) continue;

      const reason =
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
        `    ${hatch(ps, command.slice(0, 120))}\n`;
      process.stderr.write(reason);
      recordBlock({ ...logContext, reason });
      process.exit(2);
    }

    process.exit(0);
  } catch (err) {
    const reason =
      '\n⛔  SHELL WRITE GUARD — could not decide, so it blocked\n\n' +
      `This command looked like it writes a source file inside a SiSaaS project, and the\n` +
      `guard failed while checking it: ${err && err.message}\n\n` +
      'It fails closed on purpose. A guard that reports nothing and allows everything is\n' +
      'the failure mode this project has already shipped once (finding §R).\n\n' +
      `Write the file with Write/Edit, or re-run as \`${hatch(ps, '<command>')}\` if you have\n` +
      'read the command and it is safe.\n';
    process.stderr.write(reason);
    recordBlock({ ...logContext, reason });
    process.exit(2);
  }
});
