#!/usr/bin/env node
// PreToolUse hook — Destructive Command Guard
//
// Blocks Bash commands matching known-destructive patterns (rm -rf, DROP TABLE,
// git push --force, git reset --hard, etc.) so an agent can never run them
// autonomously. This is a DETERMINISTIC gate — agent instructions cannot
// override it. The human must run the command themselves in their own terminal
// if it is actually needed.
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to user as reason)
//
// PowerShell (2026-10-04). On Windows Claude Code offers a `PowerShell` tool beside `Bash`, with
// the same `command` field — and this hook opened with `if (tool !== 'Bash') exit 0`, under a
// matcher that named Bash alone. Measured before the fix: `Remove-Item -Recurse -Force src` and
// `git reset --hard` through that tool both exited 0, on the machine where every SiSaaS run
// happens. So the tool is matched, and the PowerShell spellings are read: Remove-Item and its
// aliases with -Recurse and -Force in any order and any abbreviation, cmd's `rd /s /q`,
// `[IO.Directory]::Delete(path, $true)`, Clear-Content on a source file, Format-Volume — and the
// git patterns accept `git.exe`, a quoted full path to it, and `git -C <dir>` before the
// subcommand, which Bash agents type too.
//
// `git worktree remove` through a link (same date) is a rule of its own, below the patterns: it
// has to look at the disk, because the command is harmless and the worktree is not.

// Local files/package scripts are inspected statically by hooks/lib/shell-inspection.js
// for thaw commands. Dynamic generation and deeper nesting remain outside this guard.
'use strict';
const { executableText, argumentList, localScripts, shellWords } = require('./lib/shell-inspection');

// `git`, `git.exe`, a quoted full path to either, and the global options that may stand between
// it and the subcommand. `git -C <dir> reset --hard` is `cd <dir> && git reset --hard` spelled
// differently, and both shells' agents use it; `& "C:\…\git.exe" reset --hard` is how PowerShell
// scripts call git. The old `\bgit\s+reset` saw neither.
const GIT = String.raw`\bgit(?:\.exe)?["']?(?:\s+(?:-C\s+(?:"[^"]*"|'[^']*'|\S+)|-c\s+\S+|--(?:git-dir|work-tree|namespace|exec-path|config-env)(?:=\S+|\s+\S+)|--no-pager|--paginate|-[pP]|--bare|--no-replace-objects|--literal-pathspecs|--no-optional-locks))*\s+`;
const git = (rest) => new RegExp(GIT + rest, 'i');

const DESTRUCTIVE_PATTERNS = [
  { re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)\b/i, label: 'rm -rf (recursive force delete)' },
  { re: /\bdrop\s+table\b/i, label: 'DROP TABLE' },
  { re: /\bdrop\s+database\b/i, label: 'DROP DATABASE' },
  { re: /\btruncate\s+table\b/i, label: 'TRUNCATE TABLE' },
  { re: git(String.raw`push\b[^\n]*(--force|-f\b)`), label: 'git push --force' },
  { re: git(String.raw`reset\s+--hard\b`), label: 'git reset --hard' },
  // R4-14 (2026-10-05): the other working-tree resets. `--merge` and `--keep` overwrite files the
  // reset touches; read-tree -u --reset and checkout-index -f rewrite the tree from the index.
  { re: git(String.raw`reset\s+(?:\S+\s+)*--(?:merge|keep)\b`), label: 'git reset --merge/--keep (overwrites working files)' },
  { re: git(String.raw`read-tree\b[^\n;|&]*(?:-u\b[^\n;|&]*--reset|--reset\b[^\n;|&]*-u\b)`), label: 'git read-tree -u --reset (rewrites the working tree)' },
  { re: git(String.raw`checkout-index\b[^\n;|&]*(?:\s-[a-z]*f|--force)`), label: 'git checkout-index -f (overwrites working files)' },
  { re: git(String.raw`checkout\b[^\n;|&]*--pathspec-from-file`), label: 'git checkout --pathspec-from-file (overwrites every listed path)' },
  { re: git(String.raw`clean\s+-[a-z]*f`), label: 'git clean -f' },
  { re: git(String.raw`branch\s+-D\b`), label: 'git branch -D (force delete branch)' },
  // `git stash` swept ~85 uncommitted files in this project once, and the run has banned it in
  // prose ever since — in the run plan, in the doctrine, and in every implementer brief. On
  // 2026-08-29 an agent used it anyway, to stash two files and verify a red test. Nothing was
  // lost and the verification was honest, but the prohibition had never been a mechanism: it
  // lived only in prompts, and a prompt is a request. Read-only forms stay allowed — `list`,
  // `show` and a bare `-h`/`--help` inspect nothing and destroy nothing.
  { re: git(String.raw`stash\b(?!\s+(list|show|-h\b|--help))`), label: 'git stash (moves uncommitted work out of the tree)' },
  // PowerShell / .NET spellings with no flag to weigh: the verb alone is the act.
  { re: /\b(?:Format-Volume|Clear-Disk)\b/i, label: 'Format-Volume / Clear-Disk (erases a whole volume)' },
  { re: /\[(?:System\.)?IO\.Directory\]::Delete\s*\([^)]*,\s*\$true\s*\)/i, label: '[IO.Directory]::Delete(path, $true) (recursive delete)' },
];

// ── What the shell RUNS, with the parts that are data removed (R1-15, 2026-10-05) ─────────────
//
// `git commit -F - <<'EOF' … Remove-Item -Recurse -Force src was the old way … EOF` was refused as
// destructive: the word rule read a commit message line as a command.
// Adapted from check-heavy-command.js's `executablePart` (INF-32); Bash heredocs now
// use hooks/lib/shell-inspection.js so the two shell guards agree. A heredoc / here-string body or a `-m` value is data
// unless the shell expands it or something runs it; everything else is kept as written.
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
    // Bash heredocs are handled by executableText in hooks/lib/shell-inspection.js.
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

// ── Words, per simple command — both dialects ─────────────────────────────────────────────────
//
// The patterns above read the raw text, which is how they see `rm -rf` inside `bash -c '…'` or an
// ssh argument. The rules below must know which flags belong to WHICH command — `-Recurse` and
// `-Force` on the same Remove-Item, not one on a Get-ChildItem and the other three statements
// later — so they read words. Quoting follows the dialect, and the difference is not cosmetic: in
// PowerShell a backslash is an ordinary character, so `"C:\tmp\"` ends at its second quote, and
// the escape is the backtick; reading it as Bash would swallow the `-Recurse -Force` after it into
// the path. Outside quotes the Bash side keeps a backslash literal unless it escapes a space, a
// quote or an operator — the same compromise check-secret-read.js makes, for the same reason: on
// this machine `C:\Users\…` is far more common than a bash escape. `cmd /c`, `powershell -Command`
// and `bash -c` hand a string to another shell; it is split again in that shell's dialect.

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const LAUNCHERS = new Set(['sudo', 'doas', 'xargs', 'exec', 'nohup', 'time', 'command', 'builtin', 'env', 'nice', 'timeout', 'stdbuf']);

/** `/usr/bin/rm` → rm · `C:\…\git.exe` → git · `Microsoft.PowerShell.Management\Remove-Item` → remove-item */
function verbOf(word) {
  const s = String(word || '').replace(/\\/g, '/');
  return s.slice(s.lastIndexOf('/') + 1).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
}

function commandsIn(text, ps, depth = 0) {
  if (!text || depth > 3) return [];
  const out = shellWords(text, ps);

  // Nested shells: their string argument is a command line of its own.
  for (const w of out.slice()) {
    const verb = verbOf(w[0]);
    let inner = null;
    let innerPs = ps;
    if (verb === 'cmd') {
      const k = w.findIndex(x => /^\/\/?[ck]$/i.test(x));      // Git Bash needs `cmd //c`
      if (k >= 0) { inner = w.slice(k + 1).join(' '); innerPs = true; }
    } else if (verb === 'powershell' || verb === 'pwsh') {
      innerPs = true;
      for (let k = 1; k < w.length; k++) {
        const v = w[k].toLowerCase();
        if (v === '-command' || v === '-c') { inner = w.slice(k + 1).join(' '); break; }
        if (v === '-encodedcommand' || v === '-enc' || v === '-e' || v === '-ec') {
          try { inner = Buffer.from(w[k + 1] || '', 'base64').toString('utf16le'); } catch { inner = null; }
          break;
        }
        if (v === '-file' || v === '-f') break;
        if (/^-(executionpolicy|ep|windowstyle|w|outputformat|of|inputformat|if|workingdirectory|wd|configurationname|psconsolefile|version|v|settingsfile)$/.test(v)) { k++; continue; }
        if (!v.startsWith('-')) { inner = w.slice(k).join(' '); break; }
      }
    } else if (SHELLS.has(verb)) {
      const k = w.findIndex((x, idx) => idx > 0 && /^-[a-z]*c[a-z]*$/i.test(x));
      if (k >= 0) { inner = w[k + 1] || ''; innerPs = false; }
    } else if (ps && START_PROCESS.has(verb)) {
      inner = startProcessLine(w);
      innerPs = true;
    }
    if (inner) out.push(...commandsIn(inner, innerPs, depth + 1));
  }
  return out;
}

// ── `Start-Process <program> -ArgumentList …` (A2, 2026-10-05) ────────────────────────────────
//
// R1 left it open: `Start-Process git -ArgumentList 'reset','--hard' -Wait` runs `git reset --hard`
// and the text never says so — the program and its words are parameters of a cmdlet. Rebuilt here
// into the command line it starts, which is then read like any other (patterns and words alike),
// so `Start-Process powershell -ArgumentList '-Command','Remove-Item …'` unwraps twice.
// PowerShell only: `start` in cmd is a different program, and Bash has no such cmdlet.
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
    if (p && !/^-\d/.test(w[k])) {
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
  // `'reset','--hard'` arrives as one word `reset,--hard` once its quotes are read; a single
  // string `"reset --hard"` arrives with its space. Either way, the words the program receives.
  const words = String(args || '').split(',').map(s => s.trim()).filter(Boolean);
  return [file, ...words].join(' ');
}

// ── Discarding uncommitted work through git (A2, 2026-10-05) ──────────────────────────────────
//
// `git checkout -- .`, `git checkout .` and `git restore .` overwrite every modified file in the
// tree from the index; `git restore --source <rev> <path>` overwrites even one file from an old
// revision; `git checkout -f <branch>` and `git switch --discard-changes` throw away local changes
// on the way to another branch. None of it is recoverable — uncommitted work was never stored —
// and R1 found every form exiting 0. One file's own edit (`git checkout -- src/app.ts`, `git restore
// src/app.ts`) stays allowed: narrow, and the commonest way an agent undoes its own last write;
// unstaging (`git restore --staged .`) touches no working file.
function widePathspec(spec, base) {
  const s = String(spec);
  // `.`, the repository top (`:/`) and magic pathspecs (`:(top)…`, `:(glob)…`) name whole trees.
  if (['.', './', '.\\', '*', ':/', ':'].includes(s) || /^:\(/.test(s)) return true;
  if (/[*?[]/.test(s)) return true;
  try { return fs.statSync(path.resolve(base, s)).isDirectory(); } catch { return false; }
}
// The way out for an agent undoing its own edit — the narrow form is allowed, so name it.
const ONE_FILE_WAY = [
  'Undoing your OWN edit? Restore the files you changed, one by one (allowed):',
  '  git restore <file>      (or: git checkout -- <file>)',
  'Keeping the work instead? Commit it first: git add <files> && git commit -m "<message>"',
].join('\n');
function gitDiscard(cmds, cwd) {
  let base = cwd;
  for (const words of cmds) {
    const w = programWords(words);
    if (!w.length) continue;
    const verb = verbOf(w[0]);
    if (CD_VERBS.has(verb)) {
      const dir = w.slice(1).find(x => !x.startsWith('-'));
      if (dir) { try { base = path.resolve(base, dir); } catch { /* keep */ } }
      continue;
    }
    if (verb !== 'git') continue;
    let at = base;
    let i = 1;
    while (i < w.length) {
      const a = w[i];
      if (a === '-C') { try { at = path.resolve(at, w[i + 1] || '.'); } catch { /* keep */ } i += 2; continue; }
      if (a === '-c' || /^--(git-dir|work-tree|namespace|exec-path|config-env)$/.test(a)) { i += 2; continue; }
      if (a.startsWith('-')) { i++; continue; }
      break;
    }
    const sub = (w[i] || '').toLowerCase();
    const rest = w.slice(i + 1);
    const dd = rest.indexOf('--');
    const before = dd >= 0 ? rest.slice(0, dd) : rest;
    const after = dd >= 0 ? rest.slice(dd + 1) : [];
    if (sub === 'checkout') {
      if (before.some(a => a === '-f' || a === '--force')) return { label: 'git checkout -f (discards local changes on the way to another branch)' };
      const valued = /^(-b|-B|--orphan|--conflict|--pathspec-from-file)$/;
      const pos = [];
      for (let k = 0; k < before.length; k++) {
        if (valued.test(before[k])) { k++; continue; }
        if (!before[k].startsWith('-')) pos.push(before[k]);
      }
      // With `--`, everything after it is a pathspec; without, a positional that is a wide pathspec
      // (`.`, a glob, an existing directory) is one — git reads `git checkout .` exactly so.
      const specs = dd >= 0 ? after : pos;
      if (specs.some(sp => widePathspec(sp, at))) return { label: 'git checkout <wide pathspec> (overwrites every uncommitted change under it)', way: ONE_FILE_WAY };
      continue;
    }
    if (sub === 'restore') {
      let source = false;
      let staged = false;
      let worktree = false;
      const specs = [];
      for (let k = 0; k < before.length; k++) {
        const a = before[k];
        if (a === '-s' || a === '--source') { source = true; k++; continue; }
        if (/^--source=/.test(a) || /^-s\S/.test(a)) { source = true; continue; }
        if (a === '-S' || a === '--staged') { staged = true; continue; }
        if (a === '-W' || a === '--worktree') { worktree = true; continue; }
        if (/^-[A-Za-z]{2,}$/.test(a)) { if (a.includes('S')) staged = true; if (a.includes('W')) worktree = true; continue; }
        if (!a.startsWith('-')) specs.push(a);
      }
      specs.push(...after);
      const touchesWorktree = worktree || !staged;
      if (!touchesWorktree) continue;
      if (source) return { label: 'git restore --source <rev> (overwrites working files from another revision)' };
      if (specs.some(sp => widePathspec(sp, at))) return { label: 'git restore <wide pathspec> (overwrites every uncommitted change under it)', way: ONE_FILE_WAY };
      continue;
    }
    if (sub === 'switch') {
      if (before.some(a => a === '--discard-changes' || a === '-f' || a === '--force')) return { label: 'git switch --discard-changes (throws local changes away)' };
    }
  }
  return null;
}

/** The program a command runs, past `VAR=1`, `sudo`, `xargs -0` and friends. */
function programWords(words) {
  let w = words.slice();
  for (let guard = 0; guard < 6 && w.length; guard++) {
    while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w.shift();
    if (!w.length || !LAUNCHERS.has(verbOf(w[0]))) break;
    w.shift();
    while (w.length && (w[0].startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) w.shift();
  }
  return w;
}

// Same extension list as check-bash-write.js — "a source file" means one thing in this plugin.
const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)$/i;
const REMOVE_VERBS = new Set(['remove-item', 'ri', 'rm', 'del', 'erase', 'rd', 'rmdir']);
const CMD_DELETERS = new Set(['rd', 'rmdir', 'del', 'erase']);

/**
 * Recursive AND forced, in any dialect — the same pair `rm -rf` needs. A POSIX cluster (`-rf`,
 * `-r -f`), GNU long options and their prefixes (`--recursive --force`), PowerShell parameters
 * in any order and any unambiguous abbreviation (`-r`, `-rec`, `-fo`, `-Force:$true`; `-Force:$false`
 * is not force), and cmd's `/s` with `/q` (or del's `/f`). One without the other stays allowed:
 * `Remove-Item -Recurse build` is `rm -r build`, which this guard has never refused.
 */
function deleteFlags(verb, args) {
  let recursive = false;
  let force = false;
  for (const a of args) {
    if (CMD_DELETERS.has(verb) && /^\/s$/i.test(a)) { recursive = true; continue; }
    if (CMD_DELETERS.has(verb) && /^\/q$/i.test(a)) { force = true; continue; }
    if ((verb === 'del' || verb === 'erase') && /^\/f$/i.test(a)) { force = true; continue; }
    if (/^-[fiIrRdv]+$/.test(a)) {                                   // rm's own short flags
      if (/[rR]/.test(a)) recursive = true;
      if (a.includes('f')) force = true;
      continue;
    }
    const long = /^--([a-z-]+)$/i.exec(a);
    if (long) {
      const name = long[1].toLowerCase();
      if ('recursive'.startsWith(name)) recursive = true;
      if ('force'.startsWith(name)) force = true;
      continue;
    }
    const p = /^-([a-z]+)(?::(.*))?$/i.exec(a);
    if (!p) continue;
    if (p[2] !== undefined && /^\$?(false|0)$/i.test(p[2].trim())) continue;
    const name = p[1].toLowerCase();
    if ('recurse'.startsWith(name)) recursive = true;
    if (name.length >= 2 && 'force'.startsWith(name)) force = true;   // `-f` alone is ambiguous with -Filter
  }
  return { recursive, force };
}
const recursiveForced = (verb, args) => { const d = deleteFlags(verb, args); return d.recursive && d.force; };

// ── A recursive delete of a project SOURCE directory (R1-14, 2026-10-05) ─────────────────────
//
// `Remove-Item src -Recurse` deletes the whole tree non-interactively: PowerShell's -Force only adds
// hidden and read-only items, so "recursive without force" is not the safe half of `rm -rf` there —
// measured by an adversarial review (Test-Path afterwards: False). `rm -r src` was never safe either.
// So recursion alone is refused when the target holds source code; build output, caches and scratch
// stay free, because a guard that refuses `rm -r dist` is a guard that gets switched off.
const GENERATED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache',
  'coverage', '.vercel', '.output', 'target', 'tmp', 'temp', '.tmp', 'storybook-static', '.parcel-cache', '__pycache__']);
const DELETE_VALUE_PARAMS = /^-(filter|include|exclude|credential|stream|erroraction|ea|warningaction|wa)$/i;

/** Does this existing directory hold source code (a code file within 4 levels, outside generated dirs)? */
function holdsSource(dir) {
  let st;
  try { st = fs.statSync(dir); } catch { return false; }
  if (!st.isDirectory()) return CODE_EXT.test(dir);
  if (GENERATED_DIRS.has(path.basename(dir).toLowerCase())) return false;
  let seen = 0;
  const walk = (d, depth) => {
    if (depth > 4 || seen > 3000) return false;
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return false; }
    for (const e of ents) {
      seen++;
      if (e.isFile() && CODE_EXT.test(e.name)) return true;
      if (e.isDirectory() && e.name !== '.git' && !GENERATED_DIRS.has(e.name.toLowerCase()) && walk(path.join(d, e.name), depth + 1)) return true;
    }
    return false;
  };
  return walk(dir, 0);
}

/** The directories a delete names (its positional operands; a glob stands for the directory it sits in). */
function deleteTargets(args, base) {
  const out = [];
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (DELETE_VALUE_PARAMS.test(a.replace(/:.*$/, ''))) { if (!a.includes(':')) k++; continue; }
    if (a.startsWith('-') || /^\/[a-z]$/i.test(a)) continue;
    for (const one of a.split(',').filter(Boolean)) {
      const lit = one.split(/[\\/]/).filter(seg => !/[*?[]/.test(seg)).join('/') || '.';
      try { out.push(path.resolve(base, /[*?[]/.test(one) ? lit : one)); } catch { /* unresolvable */ }
    }
  }
  return out;
}

/** A destructive command found by words, or null. */
// `gci -r src | Remove-Item -Force`: the LISTING is the recursion, the delete takes every item it hands
// over. One shape, read off the text because the splitter does not keep pipelines together.
const LISTING_INTO_DELETE = /\b(Get-ChildItem|gci|dir|ls)\b([^|;\n]*)\|\s*(?:Remove-Item|ri|rm|del|erase|rd|rmdir)\b([^|;\n]*)/gi;
const RECURSE_PARAM = /(?:^|\s)-r(?:e(?:c(?:u(?:r(?:se?)?)?)?)?)?(?::\$?true)?(?=\s|$)/i;

function wordMatch(cmds, cwd, scan, ps) {
  let base = cwd;
  for (const m of scan.matchAll(LISTING_INTO_DELETE)) {
    const lister = m[1].toLowerCase();
    if (!ps && (lister === 'ls' || lister === 'dir')) continue;      // GNU ls -r is REVERSE, not recursion
    if (!RECURSE_PARAM.test(m[2])) continue;
    const del = deleteFlags('remove-item', m[3].trim().split(/\s+/).filter(Boolean));
    if (del.force) return { label: `${m[1]} -Recurse | Remove-Item -Force (recursive force delete)` };
    const roots = deleteTargets(m[2].trim().split(/\s+/).filter(x => x && !RECURSE_PARAM.test(' ' + x)), base);
    if ((roots.length ? roots : [base]).some(holdsSource)) return { label: 'recursive delete of a project source directory (through a listing)' };
  }
  for (const words of cmds) {
    const w = programWords(words);
    if (!w.length) continue;
    const verb = verbOf(w[0]);
    const args = w.slice(1);
    if (CD_VERBS.has(verb)) {
      const dir = args.find(x => !x.startsWith('-'));
      if (dir) { try { base = path.resolve(base, dir); } catch { /* keep */ } }
      continue;
    }
    if (REMOVE_VERBS.has(verb)) {
      const d = deleteFlags(verb, args);
      if (d.recursive && d.force) {
        const cmdStyle = CMD_DELETERS.has(verb) && args.some(a => /^\/s$/i.test(a));
        return { label: cmdStyle ? `${verb} /s /q (recursive quiet delete)` : `${w[0]} recursive + force (recursive force delete)` };
      }
      if (d.recursive && deleteTargets(args, base).some(holdsSource)) {
        return { label: `${w[0]} recursive delete of a project source directory` };
      }
    }
    if ((verb === 'clear-content' || verb === 'clc')
      && args.some(a => !a.startsWith('-') && a.split(',').some(x => CODE_EXT.test(x.trim())))) {
      return { label: 'Clear-Content on a source file (empties it)' };
    }
  }
  return null;
}

// Scope guard — this hook ships inside the SiSaaS plugin, which means it would
// otherwise fire in every project the user opens. Only act on a SiSaaS project.
// Removing this guard silently changes behaviour in unrelated repos.
const fs = require('fs');
const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

// A state.json carrying `_fixture` is a test asset (scripts/fixtures/), not a
// project — it must never arm this guard.
function isProjectStateAt(dir) {
  // v2 layout keeps state under .sisaas/; v1 at the root. Either arms the guard.
  const v2 = path.join(dir, '.sisaas', 'state.json');
  const p = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
  if (!fs.existsSync(p)) return false;
  try {
    return !Object.prototype.hasOwnProperty.call(
      JSON.parse(fs.readFileSync(p, 'utf-8')), '_fixture');
  } catch { return true; /* unparseable — treat as a project and stay armed */ }
}

// Walk up from a directory looking for a (non-fixture) project state.json.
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

// The command's own path tokens, resolved against cwd. This is the same fix
// the three Write/Edit guards received in 27c92ba, adapted to a Bash guard
// where there is no single file to resolve from: `cd .. && rm -rf proj/src`
// used to pass because the SHELL was outside the project, while the command's
// target was inside it. A guard about a command must look at what the command
// names, not at where the shell stands.
function commandTouchesProject(command) {
  const tokens = command.split(/\s+/)
    .map(t => t.replace(/^['"]|['"]$/g, ''))
    .filter(t => t && !t.startsWith('-') && /[\\/]/.test(t) && !/^https?:/.test(t));
  for (const t of tokens.slice(0, 20)) {
    try {
      const resolved = path.resolve(process.cwd(), t);
      // Resolve from the token's directory whether or not the target exists —
      // `rm -rf` on an existing dir and on a glob both leave a usable parent.
      const dir = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()
        ? resolved : path.dirname(resolved);
      const root = insideProject(dir);
      if (root) return root;
    } catch { /* unreadable token — ignore */ }
  }
  return false;
}

// ── `git worktree remove` through a link ──────────────────────────────────────────────────────
//
// Data loss, measured. On git 2.45.1.windows.1 a plain, NON-forced `git worktree remove <dir>`
// followed a `node_modules` directory JUNCTION inside the worktree and deleted the files it
// pointed at — the main checkout's node_modules — and exited 0. The wave-1 prose agent measured
// it twice in a scratchpad; it was measured once more on 2026-10-04 before this rule was written
// (`pkg/` and `top.txt` gone, the directory left empty). The agent prose tells reviewers and
// implementers to delete the link first, and a rule in prose does not stop an agent.
//
// What is refused is precise: a link at depth <= 2 under the worktree whose target lies OUTSIDE
// it. A link that points inside — pnpm's `node_modules/<pkg>` → `node_modules/.pnpm/…` — only
// reaches files the removal deletes anyway, and refusing it would refuse every pnpm worktree.
// Node reports a junction as a symbolic link (`lstat().isSymbolicLink()`, verified on this machine
// before relying on it), so one test covers both. The ways out were measured too: Git Bash `rm
// <link>` and `cmd /c rmdir <link>` remove the junction and leave its target whole; Git Bash
// `rmdir` refuses ("Not a directory"); Windows PowerShell's `Remove-Item <link>` stops to ask.

const CD_VERBS = new Set(['cd', 'chdir', 'set-location', 'sl', 'pushd', 'push-location']);
const WIN = process.platform === 'win32';
const normCase = (p) => (WIN ? p.toLowerCase() : p);

function within(child, parent) {
  const c = normCase(path.resolve(child));
  const p = normCase(path.resolve(parent));
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

/** Every `git … worktree remove … <dir>`, with `<dir>` resolved as git will resolve it. */
function worktreeRemovals(cmds, cwd) {
  const found = [];
  let base = cwd;
  for (const words of cmds) {
    const w = programWords(words);
    if (!w.length) continue;
    const verb = verbOf(w[0]);
    if (CD_VERBS.has(verb)) {
      const dir = w.slice(1).find(x => !x.startsWith('-'));
      if (dir) { try { base = path.resolve(base, dir); } catch { /* unresolvable — keep base */ } }
      continue;
    }
    if (verb !== 'git') continue;
    let at = base;
    let i = 1;
    while (i < w.length) {
      const a = w[i];
      if (a === '-C') { try { at = path.resolve(at, w[i + 1] || '.'); } catch { /* keep */ } i += 2; continue; }
      if (a === '-c' || /^--(git-dir|work-tree|namespace|exec-path|config-env)$/.test(a)) { i += 2; continue; }
      if (a.startsWith('-')) { i++; continue; }
      break;
    }
    if ((w[i] || '').toLowerCase() !== 'worktree' || (w[i + 1] || '').toLowerCase() !== 'remove') continue;
    const dirArg = w.slice(i + 2).find(x => !x.startsWith('-'));
    if (!dirArg) continue;
    try { found.push({ arg: dirArg, dir: path.resolve(at, dirArg) }); } catch { /* unresolvable */ }
  }
  return found;
}

/**
 * Links anywhere under `dir` whose target lies outside it: what the removal would follow.
 *
 * R1-02 (2026-10-05): this walked two levels and git does not stop at two — a monorepo worktree's
 * `apps/web/node_modules` junction (depth 3) was allowed, and `git worktree remove --force` emptied
 * the main checkout's node_modules. Now the whole tree, never descending INTO a link (that is the
 * thing being looked for), skipping `.git`. Inside a real `node_modules` only its children and
 * scoped grandchildren are looked at — that is where `npm link` and a pnpm global store put their
 * links — because a full npm tree is tens of thousands of directories and this runs in a 5 s hook.
 * Bounded: past MAX_DIRS directories or MAX_MS the walk stops and reports itself `incomplete`, and
 * the caller refuses rather than calling an unfinished search a clean one.
 */
const MAX_DIRS = Number(process.env.SISAAS_WORKTREE_SCAN_MAX_DIRS) || 20000;   // env: test seam
const MAX_MS = 2500;
function linksLeaving(dir) {
  let root;
  try { root = fs.realpathSync(dir); } catch { return { links: [], incomplete: false }; }
  const links = [];
  const t0 = Date.now();
  let dirs = 0;
  let incomplete = false;
  const stack = [{ d: root, nm: 0 }];       // nm: levels below a real node_modules (0 = not inside one)
  while (stack.length && links.length < 20) {
    if (++dirs > MAX_DIRS || Date.now() - t0 > MAX_MS) { incomplete = true; break; }
    const { d, nm } = stack.pop();
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) {
        let target;
        try { target = fs.realpathSync(p); } catch { continue; }   // dangling: nothing to follow
        if (!within(target, root)) links.push({ link: p, target });
        continue;
      }
      if (!e.isDirectory() || e.name === '.git') continue;
      if (nm === 0) stack.push({ d: p, nm: e.name === 'node_modules' ? 1 : 0 });
      else if (nm === 1 && e.name.startsWith('@')) stack.push({ d: p, nm: 2 });   // @scope/<pkg>
    }
  }
  return { links, incomplete };
}

function worktreeMessage(command, removal, links) {
  const fwd = (p) => p.replace(/\\/g, '/');
  let out = '\n⛔  GIT WORKTREE REMOVE THROUGH A LINK — blocked\n\n' +
    `  ${command.trim().slice(0, 200)}\n\n` +
    `${fwd(removal.dir)} holds ${links.length === 1 ? 'a link' : 'links'} to a directory OUTSIDE the worktree` +
    `${removal.incomplete ? ' — or may: it is too large to search fully' : ''}:\n\n` +
    links.map(l => `  ${fwd(l.link)}  →  ${fwd(l.target)}\n`).join('') +
    '\nMeasured on this machine (git 2.45.1.windows.1, 2026-10-04): a plain `git worktree remove` —\n' +
    'not even --force — follows a directory junction inside the worktree and deletes the files it\n' +
    "points at. The main checkout's node_modules was emptied that way, and git exited 0.\n\n" +
    'Remove each link first — that deletes the link, never what it points at — then rerun:\n\n';
  if (removal.incomplete) {
    // The walk is bounded (R1-02): an unfinished search is not a clean one, and it says so.
    out += `  (The search stopped at its bound — ${links.length ? 'these are the links found so far' : 'none found so far'}.\n` +
      `   List every one:  find "${fwd(removal.dir)}" -type l    (Git Bash)\n` +
      `              or:  Get-ChildItem "${removal.dir}" -Recurse -Force -Attributes ReparsePoint    (PowerShell)\n` +
      '   — and if the tree is simply too big to search, the founder removes it in their own terminal.)\n\n';
  }
  for (const l of links) {
    out += `  Git Bash:    rm "${fwd(l.link)}"     (no -r; Git Bash rmdir refuses a junction)\n`;
    if (WIN) out += `  PowerShell:  cmd /c rmdir "${l.link}"     (no /s; Remove-Item stops to ask)\n`;
  }
  return out + `  then:        git worktree remove ${removal.arg}\n`;
}

// ── `sisaas freeze remove` is the founder's (B1, 2026-10-05) ──────────────────────────────────
//
// frozen_paths is the founder saying "done, do not touch", and check-freeze.js refuses every
// agent write under one. Until `sisaas freeze` existed the only way to thaw a path was a hand edit
// of state.json — which made the refusal's way out a JSON edit, and the one journey with no
// command. Now there is a command, and a command an agent can run is a command an agent can run
// to get past the refusal it just met. So the THAW is refused here, through every shell tool and
// every spelling that reaches the CLI (`sisaas`, `sisaas.cmd`, `npx sisaas`, `node …/index.js`,
// nested in `bash -c`/`powershell -Command`/Start-Process — commandsIn unwraps those). `add` and
// `list` stay free: an agent freezing more is the safe direction. No project arming: thawing is
// never an agent's act, inside a project or out of one.
const CLI_WORD = /^(sisaas|sisaas\.js|index\.js)$/;
function freezeRemoval(cmds) {
  for (const w of cmds) {
    for (let i = 0; i < w.length; i++) {
      if (!CLI_WORD.test(verbOf(w[i]))) continue;
      let j = i + 1;
      if (w[j] === '--') j++;
      if (w[j] === 'freeze' && w[j + 1] === 'remove') {
        const rest = w.slice(j + 2);
        if (rest.some(a => a === '--help' || a === '-h')) return null;   // help prints usage, thaws nothing
        return rest.filter(a => !a.startsWith('-'));
      }
    }
  }
  return null;
}
const shellQuote = (p) => (/^[\w./@:-]+$/.test(p) ? p : `"${p.replace(/"/g, '\\"')}"`);

// R4-05 (2026-10-05): the thaw through a wrapper — `echo 'sisaas freeze remove x' | sh`, python
// subprocess, node execSync, `s=sisaas; $s freeze remove`, a backslash inside a word (`fr\eeze`),
// PowerShell `iex ('sisaas freeze ' + 'remove x')`. The text is normalized (quotes, string glue
// and Bash backslashes removed) and refused when it says `freeze remove` AND something in it
// executes text — a pipe into a shell, an exec/eval primitive, a variable used as a command — or
// the normalized words parse as the CLI call. A search for the phrase (`rg "freeze remove" docs/`)
// executes nothing and passes.
// THE HONEST LIMIT: the CLI cannot tell who runs it. Local script files and package scripts
// are inspected one level by hooks/lib/shell-inspection.js. Makefile targets, dynamic generation,
// deeper nesting and files beyond its read bounds are not seen. This raises the cost of an
// agent thawing a path; it does not make it impossible. The founder's record — `sisaas freeze
// list` shows when and with what reason a path was thawed — is what makes a thaw visible.
const EXECUTES_TEXT = /\|\s*(?:sh|bash|zsh|dash|ksh|iex|invoke-expression|pwsh|powershell|cmd|xargs)\b|\b(?:iex|invoke-expression|eval|exec|execSync|execFileSync|spawnSync|spawn|subprocess|os\.system|system|popen|child_process|Start-Process|saps|Invoke-Command|icm)\b|\$\{?[A-Za-z_]\w*\}?\s+freeze\b|&\s*\$/i;
function wrappedThaw(scan, ps) {
  // `sisaas fr\eeze remove`: Bash drops a backslash before a letter, so the words are the CLI call.
  const unescaped = ps ? String(scan) : String(scan).replace(/\\(?=[A-Za-z])/g, '');
  if (unescaped !== scan && freezeRemoval(commandsIn(unescaped, ps))) return true;
  const t = unescaped.replace(/(['"])\s*\+\s*(['"])/g, '').replace(/(['"])\s*,\s*(['"])/g, ' ').replace(/['"`]/g, ' ');
  return /\bfreeze\s+(?:-\S+\s+)*remove\b/i.test(t) && EXECUTES_TEXT.test(t);
}

// Monitor (R1-01, 2026-10-05) runs its `command` in the Bash shell and streams stdout into the
// conversation: the third shell tool, read in the Bash dialect.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor']);

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const event = JSON.parse(raw);
    const tool  = event.tool_name || event.tool || '';
    const input = event.tool_input || event.input || {};
    const command = input.command || '';

    if (!SHELL_TOOLS.has(tool)) process.exit(0);
    if (!command) process.exit(0);

    // A line continuation joins one command across lines — Bash's `\` and PowerShell's backtick,
    // each in its own shell only. Without this, `git reset \` + newline + `--hard` reads as two
    // harmless lines; and joining on a PowerShell `\` would glue `cd C:\proj\` to the delete on
    // the next line, hiding it inside the cd.
    const ps = tool === 'PowerShell';
    const scan = executablePart(executableText(String(command), ps).replace(ps ? /`\r?\n/g : /\\\r?\n/g, ' '), ps);
    const cmds = commandsIn(scan, ps);
    const cwd = typeof event.cwd === 'string' && event.cwd ? event.cwd : process.cwd();

    const scripts = localScripts(cmds, cwd, commandsIn);
    const scriptThaw = scripts.some(script => {
      const text = executableText(script.text, false);
      return freezeRemoval(commandsIn(text, false)) || wrappedThaw(text, false);
    });
    const thaw = freezeRemoval(cmds) || (wrappedThaw(scan, ps) || scriptThaw ? [] : null);
    if (thaw) {
      const paths = thaw.length ? thaw.map(shellQuote).join(' ') : '<path>';
      const reason =
        '\n⛔  FREEZE REMOVE — the founder\'s command, not an agent\'s\n\n' +
        `  ${command}\n\n` +
        'A frozen path is the founder saying "done, do not touch"; thawing it is the\n' +
        'founder\'s decision, and an agent running the thaw would be the frozen-path guard\n' +
        'switching itself off. Agents may freeze more (sisaas freeze add) and look\n' +
        '(sisaas freeze list) — never thaw.\n\n' +
        'If the path really must change, stop and say why. The founder runs it in their own terminal:\n' +
        `    sisaas freeze remove ${paths} --reason "<why it may change now>"\n`;
      process.stderr.write(reason);
      recordBlock({ hook: 'check-destructive-command', tool, reason, target: command, cwd });
      process.exit(2);
    }

    if (/\bworktree\b/i.test(scan)) {
      for (const removal of worktreeRemovals(cmds, cwd)) {
        const { links, incomplete } = linksLeaving(removal.dir);
        if (!links.length && !incomplete) continue;
        let projectRoot = (isProjectStateAt(cwd) && cwd) || (isProjectStateAt(process.cwd()) && process.cwd())
          || commandTouchesProject(command) || insideProject(removal.dir);
        if (!projectRoot) {
          for (const link of links) {
            projectRoot = insideProject(path.dirname(link.target));
            if (projectRoot) break;
          }
        }
        if (!projectRoot) continue;
        const reason = worktreeMessage(command, { ...removal, incomplete }, links);
        process.stderr.write(reason);
        recordBlock({ hook: 'check-destructive-command', tool, reason, target: command, cwd, projectRoot });
        process.exit(2);
      }
    }

    // Start-Process (A2): the command line it starts, so the text patterns read `git reset --hard`
    // where the event only says `Start-Process git -ArgumentList 'reset','--hard'`. Its words are
    // already in `cmds` (commandsIn unwraps it, at any nesting depth).
    const started = [];
    for (const w of cmds) {
      const v = verbOf(programWords(w)[0] || '');
      if (START_PROCESS.has(v)) { const line = startProcessLine(programWords(w)); if (line) started.push(line); }
    }
    const scanAll = started.length ? scan + '\n' + started.join('\n') : scan;
    const match = DESTRUCTIVE_PATTERNS.find(p => p.re.test(scanAll)) || wordMatch(cmds, cwd, scan, ps) || gitDiscard(cmds, cwd);
    if (!match) process.exit(0);

    // Armed if the shell stands in a project OR the command names paths that
    // resolve into one. The path check runs only after a destructive pattern
    // matched, so the common case pays nothing.
    const projectRoot = isProjectStateAt(process.cwd()) ? process.cwd() : commandTouchesProject(command);
    if (!projectRoot) {
      process.exit(0); // No SiSaaS project involved — not this guard's business
    }

    const reason =
      '\n⛔  DESTRUCTIVE COMMAND — blocked\n\n' +
      `This command matches a destructive pattern: ${match.label}\n\n` +
      `  ${command}\n\n` +
      'Agents cannot run destructive commands autonomously — this is a\n' +
      'deterministic guard that agent instructions cannot override.\n\n' +
      'If this command is actually needed, the founder must run it manually\n' +
      'in their own terminal after reviewing exactly what it does.\n' +
      (match.way ? `\n${match.way}\n` : '');
    process.stderr.write(reason);
    recordBlock({ hook: 'check-destructive-command', tool, reason, target: command, cwd, projectRoot });
    process.exit(2);

  } catch {
    process.exit(0); // Parse error — don't block, fail open
  }
});
