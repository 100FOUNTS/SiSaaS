#!/usr/bin/env node
// PreToolUse hook — SECRET READ GUARD
//
// Why this exists (2026-10-04). gentle-ai ships a Claude Code permissions overlay that denies
// `Read(.env)`, `Read(.ssh/*)`, `Read(**/*.pem)` under `defaultMode: bypassPermissions` — and
// nothing at the shell: verified in its code, there is no PreToolUse hook, so `cat .env` walks
// straight past the deny list. SiSaaS had nothing at all, not even the deny list. Reading a secret
// copies its VALUE into the transcript, into every compaction summary, and into anything built
// from them — and the question an agent actually has ("is this key configured?") never needs the
// value. `sisaas keys check` answers it without one; this hook is what makes that the only road.
//
// Two tiers, because the plugin fires in EVERY repository the founder opens:
//
//   · MACHINE tier — everywhere. Credential stores under the home dir (~/.ssh except public
//     material, ~/.aws/credentials, gh's hosts.yml, .netrc/_netrc, .git-credentials, docker's
//     config.json, Claude's own .credentials.json, gcloud's application-default credentials,
//     .npmrc/.pypirc only when they carry a token), their %APPDATA% twins on Windows, private keys
//     anywhere proven by CONTENT (a public certificate is not a secret), and environment dumps —
//     the process environment is the machine's, not the project's. None of it is ever an agent's
//     business, in any repository. This is the one deliberate exception to hooks.json's rule that
//     every hook self-guards on a state.json.
//   · PROJECT tier — only inside a SiSaaS project (resolved from the FILE, skipping `_fixture`
//     states — the same walk as check-transition-gate.js; for Bash also from the cwd, like
//     check-destructive-command.js): `.env` / `.env.*` except examples and code files,
//     credentials.json, secrets.json|yaml|yml|toml, service-account keys (content-proven), and
//     non-code files under a `secrets/` directory. Outside a project these stay readable: the
//     plugin has no business deciding what an unrelated repository's `.env` is.
//
// Deliberately narrow on WRITES, because a guard that blocks ordinary work gets switched off:
// creating a `.env.local` (`cp .env.example .env.local`, `vercel env pull .env.local`,
// `echo "X=" >> .env.local`) is a setup step and passes; only overwriting an EXISTING secret file,
// or editing one (Edit needs the current text — the values), is refused.
//
// The escape hatch is the founder's alone: `SISAAS_ALLOW_SECRET_READ=1` in the HOOK's own
// environment, i.e. set when Claude Code is launched. Typed in front of a command it does nothing,
// and that is the point. Contrast `SISAAS_ALLOW_SHELL_WRITE=1`, which check-bash-write.js parses
// from the command ON PURPOSE — codegen is legitimate and the visible prefix is the record. Reading
// a secret is exactly what an agent must not be able to authorize for itself, and
// check-heavy-command.js already documents why this works: a hook's environment is not the
// command's environment.
//
// Fails OPEN on an unparseable event (like every hook here: blocking every call on a malformed
// payload takes the session down). Fails CLOSED — exit 2, and says so — if anything throws after a
// protected path was recognized: a guard that errors into "allow" on the one call it exists for is
// finding §R again.
//
// Cost: `Read` is the most frequent tool in a session, so the Read path does string work only —
// no git, no heavy requires; it touches the disk only for the content-proven names (.pem/.key/id_*
// and project .json files) and for the project walk when the NAME already looks like a secret.
//
// What it does NOT see, stated rather than papered over (the same honesty as check-bash-write):
// a script that reads a secret inside itself (`node seed.js` opening .env.local), a path held in a
// dynamically computed variable, an arbitrary name-list producer/consumer, and a name an
// interpreter reads from another file. Simple same-line literals and common name flows are tracked. A2
// (2026-10-05) closed the rest of R1's forms: brace expansion (`cat .en{v,}.local`), a path a one-liner
// glues, decodes or lists (see computedReadFinding — scoped to directories that hold a secret),
// the history of a secret (`git show <rev>:.env.local`, `git log -p -- .env`), an archive of a
// directory holding secrets written to stdout (`tar cf - . | base64`), and `Start-Process` wrappers.
// It raises the cost of the accidental read, which is what actually happens. It is not a sandbox.
//
// PowerShell: the parser below already recognized the PowerShell forms the spec names
// (Get-Content/gc, Select-String/sls, Copy-Item, `$env:NAME`, `Get-ChildItem env:`) when they reached
// it inside a Bash command (`powershell -Command "…"`). Wave 2b (2026-10-04) registered the TOOL —
// its name in SHELL_TOOLS and in both matchers — and measured whether that alone sufficed: for
// every listed form it did, 25 of 32 cases. Not for the dialect. Read as Bash, `cd "C:\proj\";
// Get-Content .env.local` let `\"` swallow the read into the path (a bypass), and `if ($env:KEY)`
// read as a statement printing the key (a refusal of a presence check). So the lexer takes the
// dialect: in PowerShell a backslash is an ordinary character and the escape is the backtick.
// Five forms outside the spec's list were missed and are read now: `[IO.File]::ReadAllText(…)` and
// its siblings, `${env:NAME}`, `[Environment]::GetEnvironmentVariable('NAME')` and
// `[Environment]::GetEnvironmentVariables()`.
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to the agent as the reason)

'use strict';
const fs = require('fs');
const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }
const os = require('os');

// Monitor (R1-01, 2026-10-05) runs its `command` in the Bash shell and streams stdout into the
// conversation: the third shell tool, read in the Bash dialect.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor']);
const WIN = process.platform === 'win32';

// Same extension list as check-transition-gate.js — "a code file" means one thing in this plugin.
const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)$/i;

const ENV_SAFE = /\.(example|sample|template|dist|defaults|schema)$/i;   // documentation of a .env, not one
const ENV_CODE = /\.(ts|js|mjs|cjs)$/i;                                  // `.env.ts` is a typed loader
const SECRETS_FILE = /^secrets\.(json|ya?ml|toml)$/i;
const KEY_NAME = /^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|ssh_host_[a-z0-9]+_key)$/i;
const PEM_EXT = /\.(?:pem|key)$/i;
const KEYSTORE_EXT = /\.(?:p12|pfx|jks|keystore)$/i;                    // binary: cannot be proven public
const PRIVATE_KEY = /PRIVATE KEY-----/;
// `.npmrc` / `.pypirc` are config files that MAY carry a token. A `${NPM_TOKEN}` reference is not one.
const AUTH_LINE = /(?:_authToken|_auth|_password|password)\s*[=:]\s*(?!\$\{)\S/i;
const SECRET_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH)/i;

// ~/.ssh holds public material too. `authorized_keys` and `known_hosts.old` are public by the same
// reasoning the spec applies to `known_hosts`.
const SSH_PUBLIC = new Set(['known_hosts', 'known_hosts.old', 'config', 'authorized_keys']);
const HOME_STORES = new Set([
  '.aws/credentials', '.config/gh/hosts.yml', '.netrc', '_netrc', '.git-credentials',
  '.docker/config.json', '.claude/.credentials.json',
  '.config/gcloud/application_default_credentials.json',
]);
// The same stores where Windows puts them (gh and gcloud live under %APPDATA%, not ~/.config).
const APPDATA_STORES = new Set(['github cli/hosts.yml', 'gcloud/application_default_credentials.json']);

const ENV_SAMPLES = ['.env', '.env.local', '.env.production', '.env.development.local', '.env.test', '.env.production.local'];
const KEY_SAMPLES = ['id_rsa', 'id_ed25519', 'id_ecdsa', 'cert.p12', 'cert.pfx', 'store.jks', 'release.keystore'];

const norm = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
// Upgrade before-images may include credential stores. Treat the archive as opaque
// so ordinary project scans skip its contents and raw reads still hit the guard.
const { resolveTarget } = require('./lib/protected-paths');
const BACKUP_PATH = /\/\.sisaas\/backups(?:\/|$)/;
const isUpgradeBackup = p => BACKUP_PATH.test(norm(p)) ||
  BACKUP_PATH.test(norm(resolveTarget(process.cwd(), p)));
const baseOf = (p) => { const s = String(p).replace(/\\/g, '/').replace(/\/+$/, ''); return s.slice(s.lastIndexOf('/') + 1); };

let HOME = '';
try { HOME = os.homedir() || ''; } catch { HOME = ''; }
const HOME_N = HOME ? norm(path.resolve(HOME)) : '';
const APPDATA = process.env.APPDATA || '';
const APPDATA_N = APPDATA ? norm(path.resolve(APPDATA)) : '';

function isEnvName(b) {
  const n = String(b).toLowerCase();
  // R1-12 (2026-10-05): the same file under other tools' names — direnv's `.envrc`, Cloudflare's
  // `.dev.vars` (and `.dev.vars.<env>`) — passed every check while holding the same values.
  if (n === '.envrc' || n === '.dev.vars') return true;
  if (n.startsWith('.dev.vars.')) return !ENV_SAFE.test(n);
  return n === '.env' || (n.startsWith('.env.') && !ENV_SAFE.test(n) && !ENV_CODE.test(n));
}

/**
 * The file Windows will actually open (R1-12). An NTFS stream suffix names the same file's data —
 * `.env::$DATA` IS `.env` — and Windows drops trailing dots and spaces from a name, so `.env ` and
 * `.env.` open `.env`. A Read through either walked past the name test with the value in hand.
 */
function winTail(p) {
  if (!WIN) return p;
  const s = String(p);
  const cut = Math.max(s.lastIndexOf('/'), s.lastIndexOf(String.fromCharCode(92)));
  let base = s.slice(cut + 1);
  const colon = base.indexOf(':', cut < 0 && /^[A-Za-z]:/.test(base) ? 2 : 0);   // never cut a bare drive (C:)
  if (colon > 0) base = base.slice(0, colon);
  base = base.replace(/[. ]+$/, '');
  return base ? s.slice(0, cut + 1) + base : s;
}

// ── Disk, only when a name already looks like a secret ────────────────────────────────────────

function statFile(p) { try { const s = fs.statSync(p); return s.isFile() ? s : null; } catch { return null; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }

const UNREADABLE = Symbol('unreadable');
/** File text, or null (absent / not a file / larger than `max`), or UNREADABLE (exists, cannot read). */
function readSmall(p, max) {
  const s = statFile(p);
  if (!s || s.size > max) return null;
  try { return fs.readFileSync(p, 'latin1'); } catch { return UNREADABLE; }
}

// ── The project, resolved from the FILE (same walk as check-transition-gate.js) ──────────────

function isFixtureState(statePath) {
  try {
    return Object.prototype.hasOwnProperty.call(
      JSON.parse(fs.readFileSync(statePath, 'utf-8')), '_fixture');
  } catch { return false; }
}

const rootCache = new Map();
/** Walk up from `dir` ITSELF — a directory that is the project root must find itself. */
function projectRootFrom(dir) {
  let d;
  try { d = path.resolve(dir); } catch { return null; }
  if (rootCache.has(d)) return rootCache.get(d);
  const start = d;
  let found = null;
  for (let i = 0; i < 40 && d; i++) {
    const v2 = path.join(d, '.sisaas', 'state.json');
    const candidate = fs.existsSync(v2) ? v2 : path.join(d, 'state.json');
    if (fs.existsSync(candidate) && !isFixtureState(candidate)) { found = d; break; }
    const parent = path.dirname(d);
    if (parent === d) break;
    d = parent;
  }
  rootCache.set(start, found);
  return found;
}
const projectRootForFile = (abs) => projectRootFrom(path.dirname(abs));

// ── Classification: why is `abs` a secret? ─────────────────────────────────────────────────────

/**
 * `{ tier, kind }` or null. kind: 'key' (a private key — used by path, never by content) or
 * 'store' (a file of credentials — asked about with `sisaas keys check`).
 * `cwdRoot()` is Bash only: the project the shell stands in.
 */
function classify(abs, cwdRoot) {
  abs = winTail(abs);
  const n = norm(abs);
  const b = n.slice(n.lastIndexOf('/') + 1);
  if (isUpgradeBackup(abs)) return { tier: 'project', kind: 'store' };

  // MACHINE tier — credential stores under the home dir.
  if (HOME_N && n.startsWith(HOME_N + '/')) {
    const rel = n.slice(HOME_N.length + 1);
    if (rel.startsWith('.ssh/') && !b.endsWith('.pub') && !SSH_PUBLIC.has(b)) return { tier: 'machine', kind: 'key' };
    if (HOME_STORES.has(rel)) return { tier: 'machine', kind: 'store' };
    if (rel === '.npmrc' || rel === '.pypirc') {
      const t = readSmall(abs, 256 * 1024);
      if (t === UNREADABLE || (t && AUTH_LINE.test(t))) return { tier: 'machine', kind: 'store' };
    }
  }
  if (APPDATA_N && n.startsWith(APPDATA_N + '/') && APPDATA_STORES.has(n.slice(APPDATA_N.length + 1))) {
    return { tier: 'machine', kind: 'store' };
  }

  // MACHINE tier — private keys anywhere on disk, proven by CONTENT. The binary keystores cannot
  // be read for a header, so their name is the proof.
  if (KEYSTORE_EXT.test(b)) return { tier: 'machine', kind: 'key' };
  if (KEY_NAME.test(b) || PEM_EXT.test(b)) {
    const t = readSmall(abs, 1024 * 1024);
    if (t === UNREADABLE || (t && PRIVATE_KEY.test(t))) return { tier: 'machine', kind: 'key' };
  }

  // PROJECT tier — cheap name test first, so ordinary files never touch the disk here.
  const named = isEnvName(b) || b === 'credentials.json' || SECRETS_FILE.test(b);
  // A README under secrets/ documents the folder (R1-13); code files there were already exempt.
  const underSecrets = n.includes('/secrets/') && !CODE_EXT.test(b) && !/^readme(\.[a-z]+)?$/.test(b);
  const json = !named && b.endsWith('.json');
  // A PROJECT .npmrc / .pypirc carrying a token (R1-12) — content-proven, like the home-dir ones.
  const rc = b === '.npmrc' || b === '.pypirc';
  if (!named && !underSecrets && !json && !rc) return null;

  const own = projectRootForFile(abs);
  if (!own && !(cwdRoot && cwdRoot())) return null;
  if (named) return { tier: 'project', kind: 'store' };
  if (underSecrets && own) {
    const rel = norm(path.relative(own, abs));
    if (!rel.startsWith('..') && rel.split('/').slice(0, -1).includes('secrets')) return { tier: 'project', kind: 'store' };
  }
  if (rc) {
    const t = readSmall(abs, 256 * 1024);
    if (t === UNREADABLE || (t && AUTH_LINE.test(t))) return { tier: 'project', kind: 'store' };
    return null;
  }
  if (json) {
    // A Google service-account key: both fields, or it is just a config file that mentions one.
    const t = readSmall(abs, 256 * 1024);
    if (t && t !== UNREADABLE && t.includes('"private_key"') && t.includes('"client_email"')) return { tier: 'project', kind: 'store' };
  }
  return null;
}

/** Recognition is the point after which an error must block (fail closed), never allow. */
function recognized(ctx) {
  ctx.state.recognized = true;
  // Test hook: a fault AFTER recognition. It can only ever make the guard BLOCK.
  if (process.env.SISAAS_SECRET_GUARD_TEST_FAULT === '1') throw new Error('injected fault (SISAAS_SECRET_GUARD_TEST_FAULT)');
}

function fileFinding(abs, ctx) {
  const r = classify(abs, ctx.cwdRoot);
  if (!r) return null;
  recognized(ctx);
  return { type: 'file', abs, tier: r.tier, kind: r.kind };
}

// ── Globs: `cat .env*` reads every match, so judge every match ───────────────────────────────

function globRe(g) {
  let s = '';
  for (let i = 0; i < g.length; i++) {
    const ch = g[i];
    if (ch === '*') s += '.*';
    else if (ch === '?') s += '.';
    else if (ch === '[') { s += g[i + 1] === '!' ? '[^' : '['; if (g[i + 1] === '!') i++; }
    else if (ch === ']') s += ']';
    else s += ch.replace(/[.+^${}()|\\/]/g, '\\$&');
  }
  try { return new RegExp('^' + s + '$', 'i'); } catch { return null; }
}

/** Does a glob (its last segment, braces expanded one level) match a protected env file name? */
function globMatchesEnv(g) {
  const last = baseOf(g).replace(/^!/, '');
  const alts = [];
  const m = /^(.*)\{([^{}]*)\}(.*)$/.exec(last);
  if (m) for (const a of m[2].split(',')) alts.push(m[1] + a + m[3]); else alts.push(last);
  return alts.some(a => { const re = globRe(a); return re && ENV_SAMPLES.some(s => re.test(s)); });
}
/** A glob that NAMES env files — `*` matches them too, but does not target them. */
const globTargetsEnv = (g) => /\.env/i.test(g) && globMatchesEnv(g);
const globMatchesKey = (g) => { const re = globRe(baseOf(g)); return !!re && /id_|\.p12|\.pfx|\.jks|keystore/i.test(g) && KEY_SAMPLES.some(s => re.test(s)); };

function expandGlob(abs, dotglob) {
  const dir = path.dirname(abs);
  const pat = path.basename(abs);
  if (/[*?[]/.test(dir)) return [];                       // a glob in the directory part: not followed
  const re = globRe(pat);
  if (!re) return [];
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  // bash does not let `*` match a leading dot; PowerShell does.
  return names.filter(nm => re.test(nm) && (dotglob || pat.startsWith('.') || !nm.startsWith('.')))
    .map(nm => path.join(dir, nm));
}

/** A protected env file at depth 0 or 1 under `dir` — what a recursive search would sweep. */
function envFileNear(dir) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of ents) if (e.isFile() && isEnvName(e.name)) return path.join(dir, e.name);
  for (const e of ents) {
    if (!e.isDirectory() || e.name === 'node_modules' || e.name === '.git') continue;
    let sub;
    try { sub = fs.readdirSync(path.join(dir, e.name), { withFileTypes: true }); } catch { continue; }
    for (const s of sub) if (s.isFile() && isEnvName(s.name)) return path.join(dir, e.name, s.name);
  }
  return null;
}

// ── Paths as a shell writes them ───────────────────────────────────────────────────────────────

/**
 * A shell word → absolute path, or null when it holds a variable nothing here can resolve.
 * `~`, `$HOME`, `$env:USERPROFILE`, `%USERPROFILE%` → the home this hook sees (the same one the
 * shell sees: they are launched from the same environment). `/c/Users/…` is Git Bash's spelling of
 * `C:/Users/…` — on this machine, the commonest absolute path an agent types.
 */
function toAbs(tok, ctx) {
  let p = String(tok || '');
  if (!p) return null;
  // Function replacers: a `$` inside a real path must not be read as a replacement pattern.
  if (HOME) {
    p = p.replace(/^~(?=$|[\\/])/, () => HOME);
    p = p.replace(/\$\{(?:HOME|USERPROFILE)\}|\$env:(?:HOME|USERPROFILE)\b|\$(?:HOME|USERPROFILE)\b|%(?:HOME|USERPROFILE)%/gi, () => HOME);
  }
  if (APPDATA) p = p.replace(/\$\{APPDATA\}|\$env:APPDATA\b|\$APPDATA\b|%APPDATA%/gi, () => APPDATA);
  p = p.replace(/\$\{PWD\}|\$PWD\b|\$pwd\b/g, () => ctx.cwd);
  // R4-06: a simple variable the same command assigned (`F=.env.local; cat $F`).
  if (ctx.vars) p = p.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (m, a, b) => {
    const v = ctx.vars[a || b];
    return v === undefined ? m : v;
  });
  if (p.includes('$') || /%[A-Za-z_][A-Za-z0-9_]*%/.test(p)) return null;
  if (WIN) {
    const m = /^\/(?:cygdrive\/)?([A-Za-z])(?:\/(.*))?$/.exec(p.replace(/\\/g, '/'));
    if (m) p = `${m[1]}:/${m[2] || ''}`;
  }
  try { return path.resolve(ctx.cwd, p.replace(/\\/g, '/')); } catch { return null; }
}

/**
 * Bash brace expansion (A2, 2026-10-05): `cat .en{v,}.local` reads `.env.local` — bash expands the
 * word before cat ever runs, and the name test saw `.en{v,}.local`. Lists (`{a,b}`) and ranges
 * (`{a..c}`, `{1..3}`), nested, innermost first; capped, because a word that expands to hundreds
 * of names is not one an agent types to read one file. `${VAR}` is a parameter, not a brace.
 */
const BRACE_CAP = 64;
function braceExpand(word) {
  const s = String(word);
  const re = /\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(s))) {
    if (m.index > 0 && s[m.index - 1] === '$') continue;
    const body = m[1];
    let alts = null;
    const range = /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])$/.exec(body);
    if (range) {
      const num = /^-?\d+$/.test(range[1]) && /^-?\d+$/.test(range[2]);
      const a = num ? Number(range[1]) : range[1].charCodeAt(0);
      const b = num ? Number(range[2]) : range[2].charCodeAt(0);
      if (Math.abs(b - a) > BRACE_CAP) return [s];
      alts = [];
      for (let k = a; a <= b ? k <= b : k >= b; k += a <= b ? 1 : -1) alts.push(num ? String(k) : String.fromCharCode(k));
    } else if (body.includes(',')) {
      alts = body.split(',');
    }
    if (!alts) continue;
    const out = [];
    for (const alt of alts) {
      for (const e of braceExpand(s.slice(0, m.index) + alt + s.slice(m.index + m[0].length))) {
        out.push(e);
        if (out.length >= BRACE_CAP) return out;
      }
    }
    return out;
  }
  return [s];
}

// R4-06 (2026-10-05): ANSI-C quoting (`$'\x2eenv.local'`, `$'\056env.local'`) and a lone backslash
// before an ordinary character (`cat .env.lo\cal`) are how Bash spells the same name past a
// literal reader. Decoded here before the name is judged — Bash only.
function decodeBashName(s) {
  let t = String(s);
  // The lexer strips the quotes of `$'…'`, leaving `$\x2eenv.local`; drop that leading `$` when
  // what follows carries a C escape.
  if (/^\$\\[x0-7]/.test(t)) t = t.slice(1);
  // Decode C escapes first (ANSI-C), so `\x2e` becomes `.` rather than losing to the plain drop.
  t = t.replace(/\\x([0-9a-fA-F]{1,2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\0([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
  // A lone backslash before an ordinary character is dropped, as Bash does unquoted.
  t = t.replace(/\\(?=[A-Za-z0-9.])/g, '');
  return t;
}

/** Judge one word the command reads. */
function checkToken(tok, ctx) {
  if (!ctx.ps) {
    const dec = decodeBashName(tok);
    if (dec !== String(tok || '')) { const f = checkToken(dec, ctx); if (f) return f; }
  }
  if (!ctx.ps && /\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(String(tok || ''))) {
    const alts = braceExpand(tok);
    if (alts.length > 1 || alts[0] !== tok) {
      for (const a of alts) { const f = checkToken(a, ctx); if (f) return f; }
      return null;
    }
  }
  const t = winTail(String(tok || ''));   // R1-12: '.env::$DATA' is .env — strip before the `$` defeats toAbs
  if (!t || t === '-' || /^\/dev\//.test(t) || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return null;
  const abs = toAbs(t, ctx);
  if (abs === null) {
    // `"$DIR/.env.local"`: the directory is a variable, the file is not. Inside a project that is
    // a read of a project env file, whatever the variable holds.
    if (isEnvName(baseOf(t)) && ctx.cwdRoot()) { recognized(ctx); return { type: 'file', abs: t, tier: 'project', kind: 'store' }; }
    return null;
  }
  if (/[*?[]/.test(path.basename(abs))) {
    for (const m of expandGlob(abs, ctx.dotglob)) { const f = fileFinding(m, ctx); if (f) return f; }
    return null;
  }
  return fileFinding(abs, ctx);
}

// A remote operand (`host:path`, `user@host:path`, `container:/app`) is not a local file.
const isRemote = (t) => /^[^/\\:]+:/.test(t) && !/^[A-Za-z]:[\\/]/.test(t) && !/^env:/i.test(t);

// ── The lexer ──────────────────────────────────────────────────────────────────────────────────

/** Index of the `)` that closes the `(` at `open`, honouring quotes. */
function closeParen(text, open) {
  let depth = 0;
  for (let k = open; k < text.length; k++) {
    const ch = text[k];
    if (ch === "'") { const e = text.indexOf("'", k + 1); if (e < 0) return text.length - 1; k = e; continue; }
    if (ch === '"') { let e = k + 1; while (e < text.length && text[e] !== '"') { if (text[e] === '\\') e++; e++; } k = e; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') { depth--; if (depth === 0) return k; }
  }
  return text.length - 1;
}

/**
 * Shell text → words, operators, redirections and heredocs. Quoting-aware the way
 * check-bash-write.js is (a quoted string is one word, its quotes removed), plus what READING
 * needs that writing did not: a heredoc BODY stays with the command that consumes it (a python
 * program fed through `<<'PY'` is that python's text, not commands of its own), and every command
 * substitution — `$(…)`, backticks, `<(…)` — is kept so it can be judged as a command itself.
 *
 * A backslash is literal outside double quotes, except before a space, a quote or a shell
 * operator. On this machine `C:\Users\…` is far more common than a bash escape, and reading every
 * backslash as an escape turns every Windows path into a name that resolves nowhere.
 *
 * `ps` is PowerShell's dialect: a backslash is never an escape — `"C:\proj\"` ends at its second
 * quote — and the backtick is (`` `" ``, `` `$ ``, and a backtick before a newline continues the line).
 * Backticks are not command substitution there, so they open nothing to judge.
 */
function lex(text, ps) {
  const toks = [];
  const subs = [];
  const pending = [];
  const n = text.length;
  let cur = null;
  let i = 0;
  const flush = () => { if (cur) { toks.push({ t: 'w', v: cur.v, raw: cur.raw }); cur = null; } };
  const add = (v, raw) => { if (!cur) cur = { v: '', raw: '' }; cur.v += v; cur.raw += raw === undefined ? v : raw; };

  while (i < n) {
    const c = text[i];
    if (c === '\n') {
      flush();
      toks.push({ t: 'op', v: ';' });
      i++;
      while (pending.length) {
        const h = pending.shift();
        const lines = [];
        while (i < n) {
          let j = text.indexOf('\n', i);
          if (j < 0) j = n;
          const line = text.slice(i, j).replace(/\r$/, '');
          i = j + 1;
          if (line.trim() === h.delim) break;
          lines.push(line);
        }
        h.body = lines.join('\n');
      }
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { flush(); i++; continue; }
    if (c === "'") {
      const j = text.indexOf("'", i + 1);
      const e = j < 0 ? n : j;
      add(text.slice(i + 1, e), text.slice(i, e + 1));
      i = e + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let v = '';
      while (j < n && text[j] !== '"') {
        const d = text[j];
        if (ps && d === '`') { if (j + 1 < n) v += text[j + 1]; j += 2; continue; }   // PowerShell's escape
        if (!ps && d === '\\' && (text[j + 1] === '"' || text[j + 1] === '$' || text[j + 1] === '`')) { v += text[j + 1]; j += 2; continue; }
        if (d === '`' && text[j + 1] === '"') { v += '"'; j += 2; continue; }        // PowerShell's escaped quote
        if (d === '$' && text[j + 1] === '(') { const e = closeParen(text, j + 1); subs.push(text.slice(j + 2, e)); v += text.slice(j, e + 1); j = e + 1; continue; }
        if (d === '`') { const e = text.indexOf('`', j + 1); if (e > 0) { subs.push(text.slice(j + 1, e)); v += text.slice(j, e + 1); j = e + 1; continue; } }
        v += d;
        j++;
      }
      add(v, text.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (c === '\\' && !ps) {
      const d = text[i + 1];
      if (d === '\n') { i += 2; continue; }
      if (d !== undefined && ' "\';&|()<>'.includes(d)) { add(d, c + d); i += 2; continue; }
      add(c);
      i++;
      continue;
    }
    if (c === '`' && ps) {
      const d = text[i + 1];
      if (d === '\n' || (d === '\r' && text[i + 2] === '\n')) { flush(); i += d === '\r' ? 3 : 2; continue; }
      if (d !== undefined) add(d, c + d);
      i += 2;
      continue;
    }
    if (c === '$' && text[i + 1] === '(') {
      const e = closeParen(text, i + 1);
      subs.push(text.slice(i + 2, e));
      add(text.slice(i, e + 1));
      i = e + 1;
      continue;
    }
    if ((c === '<' || c === '>') && text[i + 1] === '(') {
      const e = closeParen(text, i + 1);
      subs.push(text.slice(i + 2, e));
      flush();
      toks.push({ t: 'w', v: '/dev/fd/63', raw: text.slice(i, e + 1) });
      i = e + 1;
      continue;
    }
    if (c === '`') {
      const e = text.indexOf('`', i + 1);
      if (e > 0) { subs.push(text.slice(i + 1, e)); add(text.slice(i, e + 1)); i = e + 1; continue; }
      add(c);
      i++;
      continue;
    }
    if (!ps && c === '(' && toks.length && toks[toks.length - 1].v === '|') {
      const end = closeParen(text, i);
      flush();
      toks.push({ t: 'w', v: '__pipe_group__', raw: text.slice(i, end + 1), group: text.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    if (c === ';' || c === '(' || c === ')') { flush(); toks.push({ t: 'op', v: ';' }); i++; continue; }
    if (c === '|') {
      flush();
      if (text[i + 1] === '|') { toks.push({ t: 'op', v: '||' }); i += 2; continue; }
      toks.push({ t: 'op', v: '|' });
      i += text[i + 1] === '&' ? 2 : 1;
      continue;
    }
    if (c === '&') {
      flush();
      if (text[i + 1] === '&') { toks.push({ t: 'op', v: '&&' }); i += 2; continue; }
      if (text[i + 1] === '>') { const app = text[i + 2] === '>'; toks.push({ t: 'redir', v: app ? '>>' : '>' }); i += app ? 3 : 2; continue; }
      toks.push({ t: 'op', v: '&' });
      i++;
      continue;
    }
    if (c === '<' || c === '>') {
      if (cur && /^\d+$/.test(cur.raw)) cur = null;            // `2>`, `3<`: a descriptor, not a word
      else flush();
      if (c === '<') {
        if (text.startsWith('<<<', i)) { toks.push({ t: 'redir', v: '<<<' }); i += 3; continue; }
        if (text.startsWith('<<', i)) {
          let j = i + 2;
          if (text[j] === '-') j++;
          while (text[j] === ' ' || text[j] === '\t') j++;
          const m = /^\\?(['"]?)([A-Za-z0-9_.-]+)\1/.exec(text.slice(j));
          if (m) { const h = { t: 'heredoc', delim: m[2], body: '' }; toks.push(h); pending.push(h); i = j + m[0].length; continue; }
          toks.push({ t: 'redir', v: '<<' });
          i += 2;
          continue;
        }
        toks.push({ t: 'redir', v: '<' });
        i++;
        continue;
      }
      if (text[i + 1] === '>') { toks.push({ t: 'redir', v: '>>' }); i += 2; continue; }
      if (text[i + 1] === '&') { i += 2; while (i < n && /[0-9-]/.test(text[i])) i++; continue; }   // `>&2`: no file
      toks.push({ t: 'redir', v: '>' });
      i += text[i + 1] === '|' ? 2 : 1;
      continue;
    }
    add(c);
    i++;
  }
  flush();
  return { toks, subs };
}

/** Tokens → pipelines → segments `{ words, redirs, heredocs }`. */
function pipelines(toks) {
  const out = [];
  let pipe = [];
  let seg = { words: [], redirs: [], heredocs: [] };
  const endSeg = () => { if (seg.words.length || seg.redirs.length || seg.heredocs.length) pipe.push(seg); seg = { words: [], redirs: [], heredocs: [] }; };
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k];
    if (tk.t === 'op') {
      endSeg();
      if (tk.v !== '|') { if (pipe.length) out.push(pipe); pipe = []; }
      continue;
    }
    if (tk.t === 'redir') {
      const nx = toks[k + 1];
      if (nx && nx.t === 'w') { seg.redirs.push({ op: tk.v, target: nx.v, raw: nx.raw }); k++; }
      continue;
    }
    if (tk.t === 'heredoc') { seg.heredocs.push(tk); continue; }
    seg.words.push(tk);
  }
  endSeg();
  if (pipe.length) out.push(pipe);
  return out;
}

// ── Verbs ──────────────────────────────────────────────────────────────────────────────────────

/** `/usr/bin/cat` → cat · `C:\…\findstr.exe` → findstr · `Get-Content` → get-content */
function verbName(w) {
  const s = String(w || '').replace(/\\/g, '/');
  return s.slice(s.lastIndexOf('/') + 1).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
}

// Every non-option argument of these is a file whose CONTENT reaches the output.
const READERS = new Set([
  'cat', 'type', 'more', 'less', 'most', 'head', 'tail', 'bat', 'batcat', 'nl', 'od', 'xxd', 'hexdump',
  'strings', 'base64', 'base32', 'basenc', 'grep', 'egrep', 'fgrep', 'zgrep', 'rg', 'ag', 'ack', 'findstr',
  'sed', 'awk', 'gawk', 'mawk', 'nawk', 'cut', 'sort', 'uniq', 'tac', 'rev', 'jq', 'yq', 'source', '.',
  'get-content', 'gc', 'select-string', 'sls',
  // Not in the spec's list, but the same act: `diff .env.example .env.local` prints the differing
  // lines of the secret file, which is most of it.
  'diff', 'cmp', 'comm', 'paste', 'column', 'fold', 'fmt', 'pr', 'iconv', 'expand', 'unexpand', 'zcat', 'zless', 'zmore',
  // R1-10/R1-11 (2026-10-05): PowerShell's CSV reader, and editors — `vim -es -c '%p'` prints the file.
  'import-csv', 'ipcsv', 'vim', 'vi', 'nvim', 'view', 'ex', 'ed', 'nano', 'emacs', 'code', 'notepad',
]);
// The first positional of these is a pattern or a program — `grep .env.local .gitignore` asks
// whether .gitignore covers the file, which is exactly what an agent SHOULD ask.
const PATTERN_FIRST = new Set(['grep', 'egrep', 'fgrep', 'zgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'gawk', 'mawk', 'nawk', 'jq', 'yq', 'findstr', 'select-string', 'sls']);
const COPIERS = new Set(['cp', 'copy', 'copy-item', 'cpi', 'mv', 'move', 'move-item', 'mi', 'scp', 'rsync', 'ln', 'install', 'xcopy']);
const ARCHIVERS = new Set(['tar', 'zip', '7z', '7za', 'gzip', 'bzip2', 'xz', 'zstd', 'compress']);
const INTERPRETERS = new Set(['node', 'nodejs', 'python', 'python2', 'python3', 'py', 'ruby', 'perl', 'php', 'deno', 'bun', 'tsx', 'ts-node']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash']);
const OUTPUT_VERBS = new Set(['echo', 'printf', 'print', 'write-output', 'write', 'write-host', 'echo.']);
const ENV_DRIVE_VERBS = new Set(['get-childitem', 'gci', 'dir', 'ls', 'get-item', 'gi', 'get-content', 'gc', 'cat', 'type']);
const PS_STYLE = new Set(['get-content', 'gc', 'select-string', 'sls', 'copy-item', 'cpi', 'move-item', 'mi', 'get-childitem', 'gci', 'get-item', 'gi']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', 'case', 'esac', '!', '{', '}', 'time']);

// Options that take a VALUE, per verb, so the value is never judged as a file — and the few
// whose value IS a file the command reads. Unknown options are flags. Short letters are POSIX
// clusters (`-rnf FILE`, `-A3`); PowerShell parameters are words.
const PS_PATH = ['-path', '-literalpath', '-lp', '-pspath'];
const GREP = { short: 'mABCdD', shortPattern: 'ef', shortPath: 'f', long: ['--max-count', '--after-context', '--before-context', '--context', '--devices', '--directories', '--include', '--exclude', '--exclude-dir', '--exclude-from', '--label', '--binary-files', '--group-separator'], longPattern: ['--regexp', '--file'], longPath: ['--file'] };
const OPTS = {
  grep: GREP, egrep: GREP, fgrep: GREP, zgrep: GREP,
  rg: { short: 'gtTmABCMjdEr', shortPattern: 'ef', shortPath: 'f', long: ['--glob', '--iglob', '--type', '--type-not', '--max-count', '--after-context', '--before-context', '--context', '--max-columns', '--threads', '--max-depth', '--encoding', '--replace', '--sort', '--sortr', '--pre', '--pre-glob', '--colors', '--max-filesize', '--path-separator', '--context-separator', '--field-match-separator', '--field-context-separator', '--type-add', '--type-clear', '--dfa-size-limit', '--regex-size-limit', '--engine', '--ignore-file'], longPattern: ['--regexp', '--file'], longPath: ['--file'] },
  ag: { short: 'GABCmgp' }, ack: { short: 'ABCm' },
  sed: { short: 'l', shortPattern: 'ef', shortPath: 'f', long: ['--line-length'], longPattern: ['--expression', '--file'], longPath: ['--file'] },
  awk: { short: 'Fv', shortPattern: 'f', shortPath: 'f', long: ['--field-separator', '--assign'], longPattern: ['--file'], longPath: ['--file'] },
  head: { short: 'nc', long: ['--lines', '--bytes'] }, tail: { short: 'nc', long: ['--lines', '--bytes', '--pid', '--sleep-interval'] },
  cut: { short: 'bcdf', long: ['--bytes', '--characters', '--delimiter', '--fields', '--output-delimiter'] },
  sort: { short: 'ktoST', long: ['--key', '--field-separator', '--output', '--buffer-size', '--temporary-directory', '--parallel'] },
  uniq: { short: 'fsw' }, nl: { short: 'bdfhilnsvw' }, od: { short: 'AjNtw' }, xxd: { short: 'cglos' },
  hexdump: { short: 'enfs' }, strings: { short: 'nte' }, base64: { short: 'w' }, fold: { short: 'w' },
  diff: { short: 'CUxXIFLD' }, column: { short: 'sct' },
  'get-content': { psPath: PS_PATH, psValue: ['-totalcount', '-tail', '-head', '-first', '-last', '-encoding', '-delimiter', '-readcount', '-stream', '-filter', '-include', '-exclude'] },
  'select-string': { psPattern: ['-pattern'], psPath: PS_PATH, psValue: ['-context', '-encoding', '-include', '-exclude', '-culture'] },
  'copy-item': { psPath: PS_PATH, psValue: ['-destination', '-filter', '-include', '-exclude', '-credential'] },
  'get-childitem': { psPath: PS_PATH, psValue: ['-filter', '-include', '-exclude', '-depth', '-attributes'] },
  cp: { short: 'tS', long: ['--target-directory', '--suffix'] },
  ln: { short: 'tS', long: ['--target-directory', '--suffix'] },
  install: { short: 'tSmog', long: ['--target-directory', '--suffix', '--mode', '--owner', '--group'] },
  // `scp -i ~/.ssh/id_ed25519 …` uses a key BY PATH — the one thing this guard wants an agent to do.
  scp: { short: 'iPoFlcSJD' },
  rsync: { short: 'eTBfM', long: ['--rsh', '--exclude', '--include', '--filter', '--files-from', '--exclude-from', '--include-from', '--rsync-path', '--chmod', '--log-file', '--password-file', '--temp-dir', '--partial-dir', '--backup-dir', '--suffix', '--timeout', '--port', '--chown'] },
  tar: { short: 'fCbFgHKLNVX', shortPath: 'T', long: ['--file', '--directory', '--exclude', '--exclude-from', '--format', '--label', '--newer', '--transform', '--owner', '--group', '--mode', '--mtime', '--use-compress-program', '--blocking-factor', '--listed-incremental'], longPath: ['--files-from'] },
  zip: { short: 'xiPbtnZOs' },
};
OPTS.gc = OPTS['get-content']; OPTS.sls = OPTS['select-string'];
OPTS.cpi = OPTS['copy-item']; OPTS['move-item'] = OPTS['copy-item']; OPTS.mi = OPTS['copy-item'];
OPTS.gci = OPTS['get-childitem']; OPTS['get-item'] = OPTS['get-childitem']; OPTS.gi = OPTS['get-childitem'];
OPTS.mv = OPTS.cp; OPTS.gawk = OPTS.awk; OPTS.mawk = OPTS.awk; OPTS.nawk = OPTS.awk;

function parseArgs(verb, words) {
  const spec = OPTS[verb] || {};
  const ps = PS_STYLE.has(verb);
  const out = { positionals: [], optPaths: [], optVals: [], flags: [], patternGiven: false };
  let end = false;
  for (let k = 0; k < words.length; k++) {
    const v = words[k].v;
    const next = () => (k + 1 < words.length ? words[++k].v : '');
    if (end) { out.positionals.push(v); continue; }
    if (v === '--' && !ps) { end = true; continue; }
    if (verb === 'findstr') {
      const m = /^\/([a-z?])(?::(.*))?$/i.exec(v);
      if (m) {
        out.flags.push(v);
        const L = m[1].toLowerCase();
        if (L === 'c') out.patternGiven = true;
        if ((L === 'g' || L === 'f') && m[2]) out.optPaths.push(m[2]);
        continue;
      }
      out.positionals.push(v);
      continue;
    }
    if (v.length < 2 || v[0] !== '-') { out.positionals.push(v); continue; }
    if (ps) {
      const colon = v.indexOf(':');
      const name = (colon > 0 ? v.slice(0, colon) : v).toLowerCase();
      const attached = colon > 0 ? v.slice(colon + 1) : null;
      out.flags.push(name);
      if ((spec.psPattern || []).includes(name)) { out.patternGiven = true; out.optVals.push({ name, value: attached !== null ? attached : next() }); continue; }
      if ((spec.psPath || []).includes(name)) { out.optPaths.push(...(attached !== null ? attached : next()).split(',')); continue; }
      if ((spec.psValue || []).includes(name)) { out.optVals.push({ name, value: attached !== null ? attached : next() }); continue; }
      continue;
    }
    if (v.startsWith('--')) {
      const eq = v.indexOf('=');
      const name = eq > 0 ? v.slice(0, eq) : v;
      out.flags.push(name);
      const isPat = (spec.longPattern || []).includes(name);
      const isPath = (spec.longPath || []).includes(name);
      const takes = isPat || isPath || (spec.long || []).includes(name);
      const val = eq > 0 ? v.slice(eq + 1) : (takes ? next() : null);
      if (val === null) continue;
      if (isPat) out.patternGiven = true;
      if (isPath) out.optPaths.push(val); else out.optVals.push({ name, value: val });
      continue;
    }
    out.flags.push(v);
    for (let c = 1; c < v.length; c++) {
      const L = v[c];
      const isPat = (spec.shortPattern || '').includes(L);
      const isPath = (spec.shortPath || '').includes(L);
      if (!isPat && !isPath && !(spec.short || '').includes(L)) continue;
      const rest = v.slice(c + 1);
      const val = rest !== '' ? rest : next();
      if (isPat) out.patternGiven = true;
      if (isPath) out.optPaths.push(val); else out.optVals.push({ name: '-' + L, value: val });
      break;
    }
  }
  return out;
}

// ── Environment dumps ──────────────────────────────────────────────────────────────────────────

/** `$NAME`, `${NAME}`, `${#NAME}`, `%NAME%`, `$env:NAME`, `${env:NAME}` with a secret-looking NAME. */
function secretVarRef(raw) {
  const s = String(raw || '');
  if (s.startsWith("'")) return null;                       // single quotes: bash does not expand
  for (const m of s.matchAll(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}|\$env:([A-Za-z_][A-Za-z0-9_]*)|\$\{?#?([A-Za-z_][A-Za-z0-9_]*)|%([A-Za-z_][A-Za-z0-9_]*)%/gi)) {
    const name = m[1] || m[2] || m[3] || m[4];
    if (name && SECRET_NAME.test(name)) return name;
  }
  return null;
}

function envFinding(ctx, name, how) {
  recognized(ctx);
  return { type: 'env', name: name || null, how };
}

const PRINTS = /console\.(?:log|error|info|warn|dir|table|debug)|process\.stdout\.write|sys\.stdout\.write|\b(?:print|puts|pp|p|echo|printf|var_dump|print_r|pprint|say)\b/g;
const WHOLE_ENV = /(?<!Object\.keys\()process\.env(?![\w$.[])|os\.environ(?![\w.[])|\bENV\.(?:to_h|to_a|inspect)\b|\bp\s+ENV\b|Deno\.env\.toObject|getenv\(\s*\)|\$_ENV(?![\w[])|%ENV(?![\w{])/;
const NAMED_ENV = /process\.env\.([A-Za-z_]\w*)|process\.env\[['"]([^'"]+)['"]\]|os\.environ\[['"]([^'"]+)['"]\]|os\.environ\.get\(\s*['"]([^'"]+)['"]|os\.getenv\(\s*['"]([^'"]+)['"]|ENV\[['"]([^'"]+)['"]\]|getenv\(\s*['"]([^'"]+)['"]|Deno\.env\.get\(\s*['"]([^'"]+)['"]|\$_ENV\[['"]([^'"]+)['"]\]|\$ENV\{['"]?([A-Za-z_]\w*)['"]?\}/g;

/**
 * An interpreter program that PRINTS the environment: the whole of it, or a secret-named variable
 * inside the print call itself. Using a token (`fetch(u, {headers: {a: process.env.TOKEN}})`) is
 * not printing it, and is left alone.
 */
function programDumpsEnv(text) {
  for (const m of text.matchAll(PRINTS)) {
    const start = m.index + m[0].length;
    let k = start;
    while (text[k] === ' ') k++;
    let end;
    if (text[k] === '(') end = closeParen(text, k);
    else { end = text.slice(start).search(/[;\n]/); end = end < 0 ? text.length : start + end; }
    const span = text.slice(start, end + 1);
    if (WHOLE_ENV.test(span)) return { name: null };
    for (const e of span.matchAll(NAMED_ENV)) {
      const name = e.slice(1).find(Boolean);
      if (name && SECRET_NAME.test(name)) return { name };
    }
  }
  return null;
}

// ── A path an interpreter one-liner assembles (A2, 2026-10-05) ────────────────────────────────
//
// R1 left it open: `node -e "readFileSync('.en'+'v.local')"` names no protected file anywhere in
// its text, so the token scan above passed it. Two rules, chosen to be sound where they can be
// and quiet everywhere else:
//
//  1. String glue is undone before the names are judged — `'.en'+'v.local'`, Python's adjacent
//     literals `'.en' 'v.local'`, a template `${'v'}`, `['.en','v.local'].join('')`, and
//     `path.join` of literals. That is exact: it only ever finds names that ARE there.
//  2. A read whose path is NOT a plain string literal — computed, so this hook cannot know what it
//     opens — is refused when the program ALSO builds names (glue around a variable, a template,
//     .format / % / f-strings), DECODES them (base64, hex, fromCharCode, chr, reverse, escapes), or
//     LISTS the directory it stands in; and only inside a SiSaaS project whose directory holds a
//     secret file. Those are the only ways a one-liner can arrive at a protected name without
//     writing it, and none of them is how ordinary one-liners read a file: they name it. A
//     computed read over `src/`, of a listing of `src/`, or outside every project passes.
//     The machine tier: a computed read that reaches the home directory AND names a credential
//     store (`path.join(os.homedir(), '.ssh', 'id_ed25519')`) is refused everywhere.
// What stays outside, stated: the path in a variable of the SHELL (`node -e … "$F"`), a script FILE
// (`node read.js`), argv built by another program, and a name read from another file.

const READ_CALL = /(?:\breadFileSync|\breadFile|\bcreateReadStream|\bopenSync|\bDeno\.readTextFile(?:Sync)?|\bDeno\.readFile(?:Sync)?|\bBun\.file|\bfile_get_contents|\breadfile|\bfopen|\bFile\.(?:read|readlines|open|foreach|binread|new)|\bIO\.(?:read|readlines|binread|foreach)|\bcodecs\.open|\bio\.open|(?<![\w.$])open|(?<![\w.$])(?:pathlib\.)?Path)\s*\(/g;
const PLAIN_LITERAL = /^\s*(?:[rRbBuU]?(['"])[^'"\\]*\1|`[^`$\\]*`)\s*$/;
const WRITE_MODE = /^\s*(['"])[wax][bt]?\1\s*$/;
const BUILDS_NAME = /(['"`])\s*\+|\+\s*(['"`])|\$\{|\.format\s*\(|(?:^|[^\w])f(['"])|%\s*\(|['"]\s*%\s*\w|\bconcat\s*\(|\]\s*\.\s*join\b/;
const DECODES_NAME = /fromCharCode|\bchr\s*\(|\batob\s*\(|b64decode|b32decode|base64|['"]hex['"]|fromhex|decodeURIComponent|\bunescape\s*\(|codecs\.decode|rot_?13|\.reverse\s*\(|\[::-1\]|\\x[0-9a-fA-F]{2}|\\u[0-9a-fA-F]{4}|\bpack\s*\(/;
const LISTS_HERE = /(?:readdirSync|readdir|opendirSync|os\.listdir|os\.scandir|os\.walk|scandir|Deno\.readDir)\s*\(\s*(?:\)|(['"])\.?\/?\1\s*[,)]|process\.cwd\(\)|os\.getcwd\(\)|os\.curdir|__dirname\s*[,)]|(?:require\(['"]path['"]\)\.|path\.)?resolve\(\s*\))|(?:Path\(\s*(?:(['"])\.\/?\2)?\s*\)|Path\.cwd\(\))\s*\.\s*(?:iterdir|glob|rglob)\s*\(|Dir\.(?:entries|children|glob)\s*\(\s*(['"])\.?\*?\/?\3/;
// R4-06: a glob of the current directory is a listing too — `glob.glob('.e*')`, `fs.globSync('.e*')`,
// `Path('.').glob('.e*')`. A pattern that reaches a dotfile (`.e*`, `.env*`, `*`) is what matters.
const GLOBS_HERE = /(?:glob\.(?:glob|iglob)|fs\.glob(?:Sync|Stream)?|globSync|fast-?glob|fg|Deno\.glob)\s*\(\s*(['"])((?:\.?\/)?(?:\.[A-Za-z*?]|\*))[^'"]*\1|\.\s*r?glob\s*\(\s*(['"])((?:\.?\/)?(?:\.[A-Za-z*?]|\*))/;
const HOME_REF = /homedir|expanduser|USERPROFILE|\bHOME\b|Path\.home|Dir\.home/;
const STORE_REF = /\.ssh|\.aws|\.netrc|_netrc|git-credentials|\.docker|gcloud|hosts\.yml|\.npmrc|\.pypirc|\.credentials\.json|id_(?:rsa|dsa|ecdsa|ed25519)/;

/** Program text with literal string glue undone, so the names it builds are written out. */
function unglue(text) {
  let t = String(text);
  // `['.en','v.local'].join('')` / Ruby's `.join` → one literal
  t = t.replace(/\[\s*((?:(['"])[^'"\n]*\2\s*,\s*)*(['"])[^'"\n]*\3)\s*,?\s*\]\s*\.\s*join\b(?:\s*\(\s*(?:''|"")?\s*\))?/g,
    (m, inner) => "'" + [...inner.matchAll(/(['"])([^'"\n]*)\1/g)].map(x => x[2]).join('') + "'");
  // `path.join('.', '.env.local')`, `os.path.join(".", ".env")` of literals → one path literal
  t = t.replace(/\b(?:path|os\.path|posixpath)\.(?:join|resolve)\s*\(\s*((?:(['"])[^'"\n]*\2\s*,\s*)*(['"])[^'"\n]*\3)\s*\)/g,
    (m, inner) => "'" + [...inner.matchAll(/(['"])([^'"\n]*)\1/g)].map(x => x[2]).filter(Boolean).join('/') + "'");
  // a template's `${'v'}` → v
  t = t.replace(/\$\{\s*(['"])([^'"\n]*)\1\s*\}/g, (m, q, v) => v);
  // `'a' + 'b'` and Python's adjacent `'a' 'b'` → 'ab' (repeated, for chains)
  for (let k = 0; k < 8; k++) {
    const u = t.replace(/(['"`])([^'"`\n]*)\1[ \t]*\+?[ \t]*(['"`])([^'"`\n]*)\3/g, (m, q1, a, q2, b) => `'${a}${b}'`);
    if (u === t) break;
    t = u;
  }
  return t;
}

/** The top-level, comma-separated arguments between `text[open]` = '(' and its closing paren. */
function callArgs(text, open) {
  const close = closeParen(text, open);
  const inner = text.slice(open + 1, close);
  const args = [];
  let depth = 0;
  let cur = '';
  for (let k = 0; k < inner.length; k++) {
    const ch = inner[k];
    if (ch === "'" || ch === '"' || ch === '`') {
      const e = inner.indexOf(ch, k + 1);
      const stop = e < 0 ? inner.length - 1 : e;
      cur += inner.slice(k, stop + 1);
      k = stop;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) { args.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim() || args.length) args.push(cur);
  return { args, close };
}

/** A file read in `text` whose path argument is not a plain literal. */
function computedRead(text) {
  for (const m of text.matchAll(READ_CALL)) {
    const open = m.index + m[0].length - 1;
    const { args, close } = callArgs(text, open);
    const first = (args[0] || '').trim();
    if (!first) continue;
    if (/Path\s*\($/.test(m[0]) && !/^\s*\.\s*(?:read_text|read_bytes|open)\s*\(/.test(text.slice(close + 1))) continue;
    if (args[1] !== undefined && WRITE_MODE.test(args[1])) continue;   // open(f, 'w'): a write
    if (PLAIN_LITERAL.test(first)) continue;                            // named: the token scan judged it
    return first;
  }
  return null;
}

function computedReadFinding(text, verb, ctx) {
  const glued = unglue(text);
  const arg = computedRead(glued);
  if (!arg) return null;
  if (HOME_REF.test(text) && STORE_REF.test(text)) {
    recognized(ctx);
    return { type: 'computed', tier: 'machine', verb, arg, why: 'it builds a path into a credential store in your home directory' };
  }
  const root = ctx.cwdRoot();
  if (!root) return null;
  const near = envFileNear(ctx.cwd) || envFileNear(root);
  if (!near) return null;
  // A path that starts with a literal directory holding no secret file — `'src/' + f`,
  // `` `src/${f}` ``, `path.join('src', f)` — can only open what that directory holds.
  const pj = /^\s*(?:path|os\.path|posixpath)\.(?:join|resolve)\s*\(\s*(['"])([^'"]+)\1/.exec(arg);
  const lit = /^\s*[rRfF]?(['"`])([^'"`]*)/.exec(arg);
  let dir = pj ? pj[2] : (lit ? lit[2].split('${')[0] : '');
  if (!pj) dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
  dir = dir.replace(/^\.\//, '').replace(/\/+$/, '');
  if (dir && dir !== '.' && !dir.split('/').includes('..') && !path.isAbsolute(dir) && !/^[A-Za-z]:/.test(dir)) {
    const abs = path.resolve(ctx.cwd, dir);
    if (isDir(abs) && !secretFilesUnder(abs, ctx).length) return null;
  }
  const lists = LISTS_HERE.test(text) || GLOBS_HERE.test(text);
  // R4-10: a listing that is FILTERED to a non-secret extension before reading — `.endsWith('.json')`,
  // `f.endswith('.md')`, a `*.ts` glob — reaches no secret file; allow it. A filter that targets a
  // dotfile or an env name (`.e`, `.env`, `startsWith('.')`) is the R4-06 read; keep refusing.
  if (lists) {
    const targetsDot = /\.(?:env|e\b)|startsWith\(\s*(['"])\.|f\[:?\d*\]\s*==\s*(['"])\.|\.e['"*]|['"]\.\w*\*/.test(text);
    const safeFilter = /(?:endsWith|endswith)\(\s*(['"])\.(?:json|md|ts|tsx|js|jsx|py|go|rs|txt|csv|yaml|yml|html|css)\1|\*\.(?:json|md|ts|tsx|js|jsx|py|go|rs|txt|csv|ya?ml|html|css)\b|\.(?:json|md|ts|tsx|js|jsx|py|go|rs|txt|csv|ya?ml|html|css)['"]\s*\)/i.test(text);
    if (safeFilter && !targetsDot) return null;
  }
  const why = BUILDS_NAME.test(text) ? 'it builds the name out of pieces'
    : DECODES_NAME.test(text) ? 'it decodes the name'
      : lists ? 'it reads what a listing of this directory returns' : null;
  if (!why) return null;
  recognized(ctx);
  return { type: 'computed', tier: 'project', verb, arg, why, near };
}

// ── `git show <rev>:<path>` and the history of a secret (A2, 2026-10-05) ─────────────────────
//
// A secret committed once stays in history, and `git show HEAD:.env.local`, `git cat-file -p
// <rev>:.env`, `git log -p -- .env.local` or `git diff <rev> -- .env.local` print it whole — the
// header's "only a committed secret, already exposed" undersold it: exposed in a repository is not
// exposed in a transcript. Judged by NAME (the working tree may not hold the file any more) and, if
// it does, by the same classification as everything else. Names-only forms (`--stat`, `--name-only`,
// a plain `git log -- .env.local`) print no line of the file and pass.
const GIT_NAMES_ONLY = /^--(?:stat|shortstat|numstat|name-only|name-status|summary|dirstat|raw|no-patch|quiet)(?:=.*)?$|^-s$/;
function gitPathFinding(p, at, ctx) {
  if (!p) return null;
  let abs;
  try { abs = path.resolve(at, String(p).replace(/^:\/?/, '')); } catch { return null; }
  const f = fileFinding(abs, ctx);
  if (f) return f;
  const b = baseOf(p).toLowerCase();
  if ((isEnvName(b) || b === 'credentials.json' || SECRETS_FILE.test(b)) && (projectRootFrom(path.dirname(abs)) || ctx.cwdRoot())) {
    recognized(ctx);
    return { type: 'file', abs: String(p), tier: 'project', kind: 'store' };
  }
  return null;
}
function gitHistoryFinding(vs, ctx) {
  let i = 0;
  let at = ctx.cwd;
  while (i < vs.length) {
    const a = vs[i];
    if (a === '-C') { at = toAbs(vs[i + 1] || '.', ctx) || at; i += 2; continue; }
    if (a === '-c' || /^--(git-dir|work-tree|namespace|exec-path|config-env)$/.test(a)) { i += 2; continue; }
    if (a.startsWith('-')) { i++; continue; }
    break;
  }
  const sub = (vs[i] || '').toLowerCase();
  const rest = vs.slice(i + 1);
  if (rest.includes('--no-index')) return null;            // judged by the --no-index rule below
  const dd = rest.indexOf('--');
  const before = dd >= 0 ? rest.slice(0, dd) : rest;
  const after = dd >= 0 ? rest.slice(dd + 1) : [];
  const namesOnly = before.some(a => GIT_NAMES_ONLY.test(a));
  const cands = [];
  if (sub === 'show' || sub === 'cat-file') {
    for (const a of before) {
      if (a.startsWith('-')) continue;
      const c = a.indexOf(':');
      if (c >= 0 && !/^[A-Za-z]:[\\/]/.test(a) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(a)) cands.push(a.slice(c + 1));
    }
    if (sub === 'show' && !namesOnly) cands.push(...after);
  } else if (sub === 'log' || sub === 'whatchanged') {
    if (!namesOnly && before.some(a => a === '-p' || a === '-u' || a === '--patch' || a === '--patch-with-stat' || a === '--patch-with-raw' || /^-L/.test(a))) cands.push(...after);
  } else if (sub === 'diff') {
    if (!namesOnly) cands.push(...after, ...before.filter(a => !a.startsWith('-') && statFile(path.resolve(at, a))));
  }
  for (const p of cands) { const f = gitPathFinding(p, at, ctx); if (f) return f; }

  // R4-06: the broad dumps that print TRACKED content with no narrowing pathspec — `git log -p`,
  // `git show HEAD`, `git grep <pat> <rev>`, `git archive <rev>`, `git diff --cached`, `git stash
  // show -p`, `git diff <a> <b>`. A secret committed once is printed whole by any of them. Judged
  // by what the repo TRACKS (names only, cheap), not by the working tree, which may no longer hold
  // the file. Names-only forms (--stat, --name-only) print no line and pass.
  const broad =
    ((sub === 'log' || sub === 'whatchanged') && before.some(a => a === '-p' || a === '-u' || a === '--patch' || /^-L/.test(a)) && !after.length)
    || (sub === 'show' && !namesOnly && !cands.length && !after.length)
    || (sub === 'grep' && before.some(a => !a.startsWith('-')))     // a <rev> arg: searches the tree, not the worktree
    || sub === 'archive'
    || (sub === 'diff' && (before.includes('--cached') || before.includes('--staged') || before.filter(a => !a.startsWith('-')).length >= 2))
    || (sub === 'stash' && (before[0] || '').toLowerCase() === 'show' && before.some(a => a === '-p' || a === '--patch'));
  if (broad && !namesOnly) { const f = gitTrackedSecret(at, ctx); if (f) return f; }
  return null;
}

// A protected file this repo TRACKS, by name (no blob is read — the point is to refuse before one
// is). Bounded and cached per directory; silent (null) with no git, no repo, or on any error.
const trackedCache = new Map();
function gitTrackedSecret(at, ctx) {
  let dir;
  try { dir = path.resolve(at); } catch { return null; }
  if (trackedCache.has(dir)) return trackedCache.get(dir);
  let out = null;
  try {
    const list = require('child_process').execFileSync('git', ['-C', dir, 'ls-files', '-z'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000, maxBuffer: 16 * 1024 * 1024 });
    const root = (() => { try { return require('child_process').execFileSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 }).trim(); } catch { return dir; } })();
    for (const rel of list.split('\0')) {
      if (!rel) continue;
      const b = rel.slice(rel.lastIndexOf('/') + 1);
      if (!(isEnvName(b) || b === 'credentials.json' || SECRETS_FILE.test(b) || b === '.npmrc' || b === '.pypirc')) continue;
      let abs; try { abs = path.resolve(root, rel); } catch { continue; }
      if (classify(abs, ctx.cwdRoot)) { recognized(ctx); out = { type: 'file', abs: rel, tier: 'project', kind: 'store' }; break; }
    }
  } catch { out = null; }
  trackedCache.set(dir, out);
  return out;
}

// ── An archive of a directory holding secrets, written to stdout (A2, 2026-10-05) ────────────
//
// `tar cf - . | base64` prints every byte of every file under `.` — `.env.local` included — encoded
// into the transcript; base64 is not a barrier, it is a format. Refused when an archiver writes to
// stdout (`tar` with `f -` or no `f`, `zip … -`, `7z … -so`), what it archives holds a secret file
// it does not exclude, and the stream reaches the transcript: nothing after it but pass-through
// filters (base64, gzip, xxd, head…) and no redirect into a file. Into a file (`tar cf out.tar .`,
// `> backup.tar`) or into another program (`| tar xf -`, `| ssh …`) prints nothing here.
const ARCHIVE_PASSTHROUGH = new Set(['base64', 'base32', 'basenc', 'xxd', 'od', 'hexdump', 'strings', 'cat', 'head', 'tail',
  'gzip', 'bzip2', 'xz', 'zstd', 'lz4', 'openssl', 'tee', 'uuencode', 'less', 'more', 'sort', 'tr', 'fold', 'gpg', 'cut']);
function archiveToStdout(verb, vs) {
  const excludes = [];
  const inputs = [];
  let dir = null;
  if (verb === 'tar') {
    let create = false;
    let file = null;
    let k = 0;
    if (vs[0] && /^[A-Za-z]+$/.test(vs[0])) {                      // old style: `tar cf - .`
      create = vs[0].includes('c');
      k = 1;
      if (vs[0].includes('f')) { file = vs[1] === undefined ? null : vs[1]; k = 2; }
    }
    for (; k < vs.length; k++) {
      const v = vs[k];
      if (v === '--create') { create = true; continue; }
      let m;
      if ((m = /^--exclude=(.*)$/.exec(v))) { excludes.push(m[1]); continue; }
      if (v === '--exclude') { excludes.push(vs[++k] || ''); continue; }
      if ((m = /^--file=(.*)$/.exec(v))) { file = m[1]; continue; }
      if (v === '--file') { file = vs[++k]; continue; }
      if ((m = /^--directory=(.*)$/.exec(v))) { dir = m[1]; continue; }
      if (v === '-C' || v === '--directory') { dir = vs[++k]; continue; }
      if (/^-[A-Za-z]+$/.test(v)) {
        if (v.includes('c')) create = true;
        const fi = v.indexOf('f');
        if (fi > 0) file = fi === v.length - 1 ? vs[++k] : v.slice(fi + 1);
        continue;
      }
      if (v.startsWith('-') && v !== '-') continue;
      inputs.push(v);
    }
    if (!create || (file !== null && file !== undefined && file !== '-')) return null;
    return { inputs, excludes, dir };
  }
  if (verb === 'zip') {
    const pos = [];
    let inX = false;
    for (const v of vs) {
      if (v === '-x' || v === '--exclude') { inX = true; continue; }
      if (inX && !v.startsWith('-')) { excludes.push(v); continue; }
      inX = false;
      if (v.startsWith('-') && v !== '-') continue;
      pos.push(v);
    }
    return pos[0] === '-' ? { inputs: pos.slice(1), excludes, dir } : null;
  }
  if ((verb === '7z' || verb === '7za') && vs.includes('-so')) {
    for (const v of vs) { const m = /^-x[r!]?[!@]?(.+)$/.exec(v); if (m) excludes.push(m[1]); }
    return { inputs: vs.filter(v => !v.startsWith('-')).slice(2), excludes, dir };
  }
  return null;
}
// Only an exact extraction sink: no -O/--to-stdout, alternate archive file, or extra command.
function tarSink(seg) {
  if (!seg || seg.redirs.length) return false;
  let words = seg.words;
  if (words[0] && words[0].group !== undefined) {
    const ps = pipelines(lex(words[0].group, false).toks);
    if (ps.some(p => p.length !== 1)) return false;
    if (ps.length === 2 && verbName(ps[0][0].words[0]?.v) === 'cd'
        && !ps[0][0].redirs.length) words = ps[1][0].words;
    else if (ps.length === 1) words = ps[0][0].words;
    else return false;
  }
  if (verbName(words[0]?.v) !== 'tar') return false;
  const vs = words.slice(1).map(w => w.v);
  // Whitelist the common stdin extraction spellings; unfamiliar flags stay guarded.
  return /^(?:x|xf -|-x|-xf -|--extract|--extract --file -|--extract --file=-)$/.test(vs.join(' '));
}

// Literal name producers. This is data flow, not execution: unknown producers stay unknown.
function literalNames(pipe) {
  const seg = pipe[0];
  if (!seg || seg.redirs.length) return [];
  const v = verbName(seg.words[0]?.v);
  const words = seg.words.slice(v === 'printf' && seg.words[1]?.v.includes('%') ? 2 : 1);
  if (!['printf', 'echo', 'ls'].includes(v)) return [];
  return words.flatMap(w => w.v.split(/\s+|\\[n0]/)).filter(w => w && !w.startsWith('-'));
}
function nameFlowFinding(pipe, ctx) {
  const names = literalNames(pipe);
  if (!names.length) return null;
  const consumer = pipe[pipe.length - 1].words.map(w => w.v).join(' ');
  const consumerWords = pipe[pipe.length - 1].words;
  let command = 1;
  while (consumerWords[command]?.v.startsWith('-')) {
    if (/^-[IndLPsEaj]$/.test(consumerWords[command].v)) command++;
    command++;
  }
  const inner = verbName(consumerWords[command]?.v);
  const viaArgs = ['xargs', 'parallel'].includes(consumerWords[0]?.v)
    && (READERS.has(inner) || INTERPRETERS.has(inner));
  const readsNames = viaArgs
    || /^(?:while\s+)?read\b/.test(consumer)
    || (/^(?:perl|python[23]?|node)\b/.test(consumer) && /open|readFile/.test(consumer)
      && /\$_|STDIN|stdin|<>/.test(consumer));
  if (!readsNames) return null;
  // read itself only obtains names; bind its variable for later reader segments.
  const read = /^(?:while\s+)?read\s+(?:-r\s+)?([A-Za-z_]\w*)$/.exec(consumer);
  if (read) {
    const secret = names.find(n => { const abs = toAbs(n, ctx); return abs && classify(abs, ctx.cwdRoot); });
    if (secret) ctx.vars[read[1]] = secret;
    else if (names.length === 1) ctx.vars[read[1]] = names[0];
    return null;
  }
  for (const n of names) { const f = checkToken(n, ctx); if (f) return f; }
  return null;
}

function reachesTranscript(pipe, idx) {
  const intoFile = (s) => s.redirs.some(r => r.op === '>' || r.op === '>>');
  if (intoFile(pipe[idx])) return false;
  if (tarSink(pipe[idx + 1])) return false;
  for (let k = idx + 1; k < pipe.length; k++) {
    const w = pipe[k].words[0];
    if (w && w.group !== undefined) return true;
    if (!w || !ARCHIVE_PASSTHROUGH.has(verbName(w.v)) || intoFile(pipe[k])) return false;
  }
  return true;
}

// ── `Start-Process <program> -ArgumentList …` (A2, 2026-10-05) ────────────────────────────────
// Same reconstruction as check-destructive-command.js's startProcessLine (standalone hooks
// duplicate; change both or neither): the program and its words are parameters of a cmdlet, so
// `Start-Process cmd -ArgumentList '/c','type .env.local' -NoNewWindow -Wait` never says `type`
// where a parser looks for a command. Rebuilt into the line it starts and judged as PowerShell.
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
      if ('argumentlist'.startsWith(name) || name === 'args') { args = take(); continue; }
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

// ── One segment of one pipeline ────────────────────────────────────────────────────────────────

const LAUNCHERS = { sudo: 'ugpCDh', doas: 'uC', nice: 'n', nohup: '', command: '', builtin: '', exec: 'a', stdbuf: 'ioe', timeout: 'ks', watch: 'nd', time: 'fo' };

function segmentFinding(seg, ctx, depth, pipe, idx) {
  let words = seg.words.slice();
  if (words[0] && words[0].group !== undefined) {
    const nested = shellCtx(ctx.cwd, ctx.state, ctx.ps);
    nested.vars = { ...ctx.vars };
    return analyze(words[0].group, nested, depth + 1);
  }
  if (!ctx.ps && words[0] && words[0].v === 'export' && /^[A-Za-z_]\w*=/.test(words[1]?.v || '')) words.shift();
  if (!ctx.ps && words[0] && words[0].v === 'unset') {
    for (const w of words.slice(1)) delete ctx.vars[w.v];
    return null;
  }

  // PowerShell assignment: judge the right-hand side, never the variable being set.
  if (words.length >= 2 && words[0].v.startsWith('$') && words[1].v === '=') words = words.slice(2);
  // Leading `NAME=value` assignments. `SISAAS_ALLOW_SECRET_READ=1` is noted for the message — it
  // is never honoured from here (see the header). R4-06 (2026-10-05): a simple literal value is
  // remembered, so `F=.env.local; cat $F` is judged — toAbs expands `$F`/`${F}` from ctx.vars.
  while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0].v)) {
    const eq = words[0].v.indexOf('=');
    const name = words[0].v.slice(0, eq);
    const val = words[0].v.slice(eq + 1);
    if (!ctx.ps && ctx.vars) {
      delete ctx.vars[name];
      if (!/[$`]/.test(val)) ctx.vars[name] = val;
    }   // only a static literal
    words.shift();
  }
  while (words.length && KEYWORDS.has(words[0].v)) words.shift();

  // Input redirection reads, whatever the verb: `while read l; do …; done < .env.local`.
  for (const r of seg.redirs) {
    if (r.op === '<') { const f = checkToken(r.target, ctx); if (f) return f; }
  }
  if (!words.length) return null;

  let verb = verbName(words[0].v);

  // `cd` moves the shell for every later segment — agents are told to prefix `cd "<project>" &&`.
  if (verb === 'cd' || verb === 'set-location' || verb === 'sl' || verb === 'pushd' || verb === 'chdir') {
    const dir = words.slice(1).find(w => !w.v.startsWith('-'));
    const abs = dir ? toAbs(dir.v, ctx) : (HOME || null);
    if (abs) { ctx.cwd = abs; ctx.cwds.add(abs); ctx.cwdRootCache = undefined; }
    return null;
  }

  // Launchers hand the rest of the words to another program.
  for (let guard = 0; guard < 6 && words.length; guard++) {
    verb = verbName(words[0].v);
    if (verb === 'env') {
      let k = 1;
      for (; k < words.length; k++) {
        const v = words[k].v;
        if (/^(-u|-C|--unset|--chdir)$/.test(v)) { k++; continue; }
        if (/^(-S|--split-string)$/.test(v)) { const f = analyze(words[k + 1] ? words[k + 1].v : '', ctx, depth + 1); if (f) return f; k++; continue; }
        if (v.startsWith('-')) continue;
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(v)) continue;
        break;
      }
      if (k >= words.length) return envFinding(ctx, null, 'env');
      words = words.slice(k);
      continue;
    }
    // Package runners and wrappers hand the rest to another program (R1-11): `npx tsx -e …`,
    // `pnpm exec node -e …`, `busybox cat`, and dotenv-cli, which LOADS a file and runs what follows
    // `--` — judged like --env-file: allowed, unless what it runs prints.
    if (verb === 'npx' || verb === 'bunx' || verb === 'pnpx') {
      let k = 1;
      for (; k < words.length; k++) { const v = words[k].v; if (v === '-p' || v === '--package') { k++; continue; } if (!v.startsWith('-')) break; }
      words = words.slice(k);
      continue;
    }
    if ((verb === 'pnpm' || verb === 'yarn' || verb === 'bun') && words[1] && /^(exec|dlx|x)$/.test(words[1].v)) {
      words = words.slice(2);
      while (words.length && words[0].v.startsWith('-')) words.shift();
      continue;
    }
    if (verb === 'busybox') { words = words.slice(1); continue; }
    if (verb === 'dotenv' || verb === 'dotenv-cli' || verb === 'dotenvx') {
      const k = words.findIndex(w => w.v === '--');
      words = k >= 0 ? words.slice(k + 1) : [];
      continue;
    }
    const opts = LAUNCHERS[verb];
    if (opts === undefined) break;
    let k = 1;
    for (; k < words.length; k++) {
      const v = words[k].v;
      if (v === '--') { k++; break; }
      if (!v.startsWith('-')) break;
      if (v.length === 2 && opts.includes(v[1])) k++;
    }
    if (verb === 'timeout' && k < words.length) k++;      // the duration
    if (verb === 'command' && words.some(w => /^-[vV]$/.test(w.v))) return null;   // `command -v x` prints a path
    words = words.slice(k);
  }
  if (!words.length) return null;
  verb = verbName(words[0].v);
  const args = words.slice(1);
  ctx.dotglob = PS_STYLE.has(verb);

  // A secret variable executed as a command prints itself in the error ("sk_live_…: not found").
  // In PowerShell a bare expression statement prints its value outright.
  {
    const m = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(words[0].v);
    const p = /^\$\{?env:([A-Za-z_][A-Za-z0-9_]*)\}?$/i.exec(words[0].v);
    const name = (p && p[1]) || (m && m[1]);
    if (name && SECRET_NAME.test(name)) return envFinding(ctx, name, words[0].v);
    // A member of it prints part of it (R1-10): `$env:KEY.Substring(0,12)` — only its length or
    // count does not.
    const mm = /^\$\{?env:([A-Za-z_][A-Za-z0-9_]*)\}?\.(\w+)/i.exec(words[0].v);
    if (mm && SECRET_NAME.test(mm[1]) && !/^(Length|Count)$/i.test(mm[2])) return envFinding(ctx, mm[1], words[0].v);
    // A double-quoted string as the statement prints itself — PowerShell outputs it, and Bash prints
    // it in its "command not found" error: `"key is $env:KEY"`.
    if (words[0].raw && words[0].raw.startsWith('"')) {
      const q = secretVarRef(words[0].raw);
      if (q) return envFinding(ctx, q, words[0].raw);
    }
  }
  // .NET's view of the environment, as a statement: the whole table, or one secret by name.
  if (/^\[(?:System\.)?Environment\]::GetEnvironmentVariables$/i.test(words[0].v)) return envFinding(ctx, null, words[0].v + '()');

  // Shells and evaluators: the string they are given is a command of its own.
  // Each of these hands its string to a shell of a known dialect, so the string is read in THAT
  // dialect: Bash for `bash -c`, PowerShell for `powershell -Command`, and cmd's — where a backslash
  // is as literal as in PowerShell — for `cmd /c`.
  if (SHELLS.has(verb)) {
    for (let k = 0; k < args.length; k++) {
      const v = args[k].v;
      if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(v)) { const f = analyze(args[k + 1] ? args[k + 1].v : '', ctx, depth + 1, false); if (f) return f; break; }
      if (!v.startsWith('-')) break;
    }
    for (const h of seg.heredocs) { const f = analyze(h.body, ctx, depth + 1, false); if (f) return f; }
    return null;
  }
  if (verb === 'powershell' || verb === 'pwsh') {
    for (let k = 0; k < args.length; k++) {
      const v = args[k].v.toLowerCase();
      if (v === '-command' || v === '-c' || v === '-commandwithargs' || v === '-cwa') return analyze(args.slice(k + 1).map(w => w.v).join(' '), ctx, depth + 1, true);
      if (v === '-encodedcommand' || v === '-enc' || v === '-e' || v === '-ec') {
        let inner = '';
        try { inner = Buffer.from(args[k + 1] ? args[k + 1].v : '', 'base64').toString('utf16le'); } catch { inner = ''; }
        return analyze(inner, ctx, depth + 1, true);
      }
      if (v === '-file' || v === '-f') return null;
      if (/^-(executionpolicy|ep|windowstyle|w|outputformat|of|inputformat|if|workingdirectory|wd|configurationname|psconsolefile|version|v|settingsfile)$/.test(v)) { k++; continue; }
      if (!v.startsWith('-')) return analyze(args.slice(k).map(w => w.v).join(' '), ctx, depth + 1, true);
    }
    return null;
  }
  if (verb === 'cmd') {
    const k = args.findIndex(w => /^\/\/?[ck]$/i.test(w.v));        // Git Bash spells it `cmd //c`
    return k >= 0 ? analyze(args.slice(k + 1).map(w => w.v).join(' '), ctx, depth + 1, true) : null;
  }
  if (ctx.ps && START_PROCESS.has(verb)) {
    const line = startProcessLine(words.map(w => w.v));
    return line ? analyze(line, ctx, depth + 1, true) : null;
  }
  if (verb === 'eval') return analyze(args.map(w => w.v).join(' '), ctx, depth + 1, false);
  if (verb === 'invoke-expression' || verb === 'iex') return analyze(args.map(w => w.v).join(' '), ctx, depth + 1, true);

  // ── Environment dumps ──────────────────────────────────────────────────────────────────────
  if (verb === 'printenv') {
    const names = args.map(w => w.v).filter(v => !v.startsWith('-'));
    if (!names.length) return envFinding(ctx, null, 'printenv');
    const s = names.find(x => SECRET_NAME.test(x));
    return s ? envFinding(ctx, s, `printenv ${s}`) : null;
  }
  if (verb === 'set' && !args.length) return envFinding(ctx, null, 'set');
  if (verb === 'export' && (!args.length || args.every(w => w.v === '-p'))) return envFinding(ctx, null, 'export -p');
  if (verb === 'declare' || verb === 'typeset') {
    const flags = args.filter(w => w.v.startsWith('-'));
    const names = args.filter(w => !w.v.startsWith('-'));
    if (flags.some(w => /[px]/.test(w.v)) && !names.length) return envFinding(ctx, null, `${verb} -p`);
    const s = names.find(w => SECRET_NAME.test(w.v) && !w.v.includes('='));
    if (s && flags.some(w => /p/.test(w.v))) return envFinding(ctx, s.v, `${verb} -p ${s.v}`);
  }
  if (ENV_DRIVE_VERBS.has(verb)) {
    const parsed = parseArgs(verb, args);
    for (const a of [...parsed.positionals, ...parsed.optPaths]) {
      const m = /^env:[\\/]?(.*)$/i.exec(a);
      if (!m) continue;
      if (!m[1] || /[*?]/.test(m[1])) return envFinding(ctx, null, `${words[0].v} env:`);
      if (SECRET_NAME.test(m[1])) return envFinding(ctx, m[1], `${words[0].v} env:${m[1]}`);
    }
  }
  if (OUTPUT_VERBS.has(verb)) {
    for (const w of args) { const name = secretVarRef(w.raw); if (name) return envFinding(ctx, name, `${verb} ${w.raw}`); }
  }
  for (const r of seg.redirs) {
    if (r.op === '<<<' && (READERS.has(verb) || OUTPUT_VERBS.has(verb))) {
      const name = secretVarRef(r.raw);
      if (name) return envFinding(ctx, name, `${verb} <<< ${r.raw}`);
    }
  }

  // A2: the history of a secret — `git show <rev>:<path>`, `git log -p -- <path>`, `git diff … -- <path>`.
  if (verb === 'git') { const g = gitHistoryFinding(args.map(w => w.v), ctx); if (g) return g; }

  // `git diff --no-index a b` prints both files' differing lines (R1-11).
  if (verb === 'git' && args.some(w => w.v === 'diff') && args.some(w => w.v === '--no-index')) {
    for (const w of args) { if (w.v.startsWith('-') || w.v === 'diff') continue; const f = checkToken(w.v, ctx); if (f) return f; }
    return null;
  }

  // ── Readers ────────────────────────────────────────────────────────────────────────────────
  if (READERS.has(verb)) {
    let parsed;
    if (verb === 'jq') parsed = parseJq(args);
    else parsed = parseArgs(verb, args);
    let pos = parsed.positionals;
    if (PATTERN_FIRST.has(verb) && !parsed.patternGiven) {
      const skip = verb === 'yq' && /^(e|eval|ea|eval-all)$/.test(pos[0] || '') ? 2 : 1;
      pos = pos.slice(skip);
    }
    // R1-13: a search that prints no line — `-q` (status), `-c` (a count), `-l`/`-L` (file names).
    if (NAMES_ONLY_SEARCH.has(verb) && parsed.flags.some(fl =>
      /^-[a-zA-Z]*[qclL][a-zA-Z]*$/.test(fl) || /^--(quiet|silent|count|files-with-matches|files-without-match)$/.test(fl))) return null;
    for (const p of [...pos, ...parsed.optPaths]) {
      const origins = args.filter(w => w.v === p);
      // A wholly single-quoted shell word names a literal file, even after `export F=…`.
      const literal = !ctx.ps && origins.length && origins.every(w => /^'[^']*'$/.test(w.raw));
      const f = literal ? fileFinding(path.resolve(ctx.cwd, p), ctx) : checkToken(p, ctx);
      if (f) return f;
    }
    // R1-10: in PowerShell a reader with no path of its own reads what the pipeline hands it —
    // `Get-Item .env.local | Get-Content`, `Get-ChildItem -Filter .env* -Force | gc`.
    if (ctx.ps && !pos.length && !parsed.optPaths.length && idx > 0) {
      const f = pipedItemFinding(pipe.slice(0, idx), ctx);
      if (f) return f;
    }
    const sw = sweepFinding(verb, parsed, pos, ctx, pipe, idx);
    if (sw) return sw;
    return null;
  }

  // ── Copies, moves, links and archives FROM a protected file ────────────────────────────────
  if (COPIERS.has(verb)) {
    const parsed = parseArgs(verb, args);
    const ps = PS_STYLE.has(verb);
    let sources;
    if (ps) sources = parsed.optPaths.length ? parsed.optPaths : parsed.positionals.slice(0, 1);
    else if (parsed.optVals.some(o => o.name === '-t' || o.name === '--target-directory')) sources = parsed.positionals;
    else sources = parsed.positionals.length > 1 ? parsed.positionals.slice(0, -1) : parsed.positionals;
    for (const s of sources) { if (isRemote(s)) continue; const f = checkToken(s, ctx); if (f) return f; }
    return null;
  }
  if (verb === 'docker' || verb === 'podman') {
    const i = args.findIndex(w => w.v === 'cp');
    if (i >= 0) {
      const pos = args.slice(i + 1).map(w => w.v).filter(v => !v.startsWith('-'));
      if (pos[0] && !isRemote(pos[0])) return checkToken(pos[0], ctx);
    }
    return null;
  }
  if (ARCHIVERS.has(verb)) {
    const parsed = parseArgs(verb, args);
    // A tar extractor consumes the stream without returning file contents.
    if (verb === 'tar' && archiveToStdout(verb, args.map(w => w.v)) && tarSink(pipe[idx + 1])) return null;
    let pos = parsed.positionals;
    if (verb === 'zip') pos = pos.slice(1);                                  // the archive itself
    if (verb === '7z' || verb === '7za') pos = pos.slice(2);                 // command, archive
    for (const p of [...pos, ...parsed.optPaths]) { const f = checkToken(p, ctx); if (f) return f; }
    // A2: a whole directory archived to stdout, with a secret file inside it.
    const out = archiveToStdout(verb, args.map(w => w.v));
    if (out && reachesTranscript(pipe, idx)) {
      const base = out.dir ? (toAbs(out.dir, ctx) || ctx.cwd) : ctx.cwd;
      for (const inp of out.inputs) {
        let abs;
        try { abs = path.resolve(base, inp); } catch { continue; }
        if (!isDir(abs)) continue;
        const hits = secretFilesUnder(abs, ctx).filter(f => !out.excludes.some(x => {
          const re = globRe(String(x).replace(/^\.\//, ''));
          const rel = path.relative(abs, f).replace(/\\/g, '/');
          return !!re && (re.test(path.basename(f)) || re.test(rel));
        }));
        if (hits.length) { recognized(ctx); return { type: 'archive', root: abs, files: hits, how: verb }; }
      }
    }
    return null;
  }
  if (verb === 'dd') {
    for (const w of args) { const m = /^if=(.+)$/.exec(w.v); if (m) { const f = checkToken(m[1], ctx); if (f) return f; } }
    return null;
  }
  if (verb === 'curl' || verb === 'wget') {
    const vs = args.map(w => w.v);
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k];
      const cands = [];
      if (/^(-T|--upload-file|--post-file|--body-file)$/.test(v)) cands.push(vs[k + 1] || '');
      const eq = /^--(?:upload-file|post-file|body-file)=(.+)$/.exec(v);
      if (eq) cands.push(eq[1]);
      const at = /(?:^|=)@([^;]+)/.exec(v);
      if (at) cands.push(at[1]);
      for (const c of cands) { const f = checkToken(c, ctx); if (f) return f; }
    }
    return null;
  }

  // ── Interpreters: the program text is judged, not parsed ───────────────────────────────────
  if (INTERPRETERS.has(verb)) {
    // `--env-file` LOADS a file into the process and prints nothing — the same act as
    // `docker run --env-file .env`, which must stay allowed. It is cut before looking.
    let text = args.map(w => w.v).join(' ').replace(/--env-file(?:=|\s+)\S+/g, ' ');
    for (const h of seg.heredocs) text += '\n' + (h.body || '');
    for (const r of seg.redirs) if (r.op === '<<<') text += '\n' + r.target;
    const scanNames = (t) => {
      for (const m of t.matchAll(/[^\s'"`(),;{}<>|&=+[\]]+/g)) {
        const c = m[0];
        if (!/env|credential|secret|\.ssh|\.aws|npmrc|pypirc|netrc|git-credentials|\.docker|gcloud|hosts\.yml|\.pem|\.key|\.p12|\.pfx|\.jks|keystore|id_(?:rsa|dsa|ecdsa|ed25519)|\.json|\.dev\.vars/i.test(c)) continue;
        const f = checkToken(c, ctx);
        if (f) return f;
      }
      return null;
    };
    if (verb === 'perl') text = text.replace(/\$ENV\{([A-Za-z_]\w*)\}/g, (m, name) => ctx.vars[name] === undefined ? m : JSON.stringify(ctx.vars[name]));
    const named = scanNames(text);
    if (named) return named;
    // A2: the names a program glues together, written out and judged the same way.
    const glued = unglue(text);
    if (glued !== text) { const g = scanNames(glued); if (g) return g; }
    const d = programDumpsEnv(text);
    if (d) return envFinding(ctx, d.name, `${verb} …`);
    return computedReadFinding(text, verb, ctx);
  }

  // ── `find … -exec cat {} \;` and `… | xargs cat` ─────────────────────────────────────────────
  if (verb === 'find') return findFinding(args.map(w => w.v), ctx);
  if (verb === 'xargs') {
    let k = 0;
    for (; k < args.length; k++) {
      const v = args[k].v;
      if (!v.startsWith('-')) break;
      if (/^-[IndLPsEa]$/.test(v)) k++;
    }
    const rest = args.slice(k);
    if (!rest.length) return null;
    const inner = verbName(rest[0].v);
    const f = segmentFinding({ words: rest, redirs: [], heredocs: [] }, ctx, depth + 1, [], 0);
    if (f) return f;
    if (!READERS.has(inner) && !INTERPRETERS.has(inner) && !COPIERS.has(inner)) return null;
    for (const prev of pipe.slice(0, idx)) {
      for (const w of prev.words.slice(1)) {
        const b = baseOf(w.v);
        const envish = isEnvName(b) || (/[*?]/.test(b) && globTargetsEnv(b));
        if (envish && (ctx.cwdRoot() || projectRootFrom(path.dirname(toAbs(w.v, ctx) || ctx.cwd)))) {
          recognized(ctx);
          return { type: 'file', abs: w.v, tier: 'project', kind: 'store' };
        }
      }
    }
    return null;
  }
  return null;
}

/** jq: `--arg name value` takes two words, `--rawfile name FILE` reads FILE into the output. */
function parseJq(args) {
  const out = { positionals: [], optPaths: [], optVals: [], flags: [], patternGiven: false };
  for (let k = 0; k < args.length; k++) {
    const v = args[k].v;
    if (v === '--arg' || v === '--argjson') { k += 2; continue; }
    if (v === '--rawfile' || v === '--slurpfile') { if (args[k + 2]) out.optPaths.push(args[k + 2].v); k += 2; continue; }
    if (v === '-f' || v === '--from-file') { out.patternGiven = true; if (args[k + 1]) out.optPaths.push(args[k + 1].v); k++; continue; }
    if (v === '--indent' || v === '-L') { k++; continue; }
    if (v.startsWith('-') && v.length > 1) { out.flags.push(v); continue; }
    out.positionals.push(v);
  }
  return out;
}

function findFinding(vs, ctx) {
  const ex = vs.findIndex(v => /^-(exec|execdir|ok|okdir)$/.test(v));
  if (ex < 0) return null;
  const inner = verbName(vs[ex + 1] || '');
  if (!READERS.has(inner) && !COPIERS.has(inner) && !INTERPRETERS.has(inner)) return null;
  const filters = [];
  for (let k = 0; k < ex; k++) if (/^-(i?name|i?path|i?wholename)$/.test(vs[k])) filters.push(vs[k + 1] || '');
  const roots = [];
  for (let k = 0; k < vs.length && !vs[k].startsWith('-') && vs[k] !== '!'; k++) roots.push(vs[k]);
  const rootAbs = (roots.length ? roots : ['.']).map(r => toAbs(r, ctx)).filter(Boolean);
  if (filters.some(globMatchesKey)) { recognized(ctx); return { type: 'file', abs: filters.find(globMatchesKey), tier: 'machine', kind: 'key' }; }
  if (filters.some(globTargetsEnv) && (ctx.cwdRoot() || rootAbs.some(r => projectRootFrom(r)))) {
    recognized(ctx);
    return { type: 'file', abs: filters.find(globTargetsEnv), tier: 'project', kind: 'store' };
  }
  if (!filters.length || filters.every(globMatchesEnv)) {
    for (const r of rootAbs) {
      const env = isDir(r) ? envFileNear(r) : null;
      if (env && (projectRootForFile(env) || ctx.cwdRoot())) { recognized(ctx); return { type: 'sweep', root: r, envFile: env, how: `find … -exec ${inner}` }; }
    }
  }
  return null;
}

/** A pipeline segment that lists recursively (`Get-ChildItem -Recurse`), feeding Select-String. */
function recursiveLister(seg) {
  const v = verbName(seg.words[0] ? seg.words[0].v : '');
  if (!['get-childitem', 'gci', 'dir', 'ls'].includes(v)) return null;
  if (!seg.words.slice(1).some(w => /^-r(e(c(u(r(se?)?)?)?)?)?$/i.test(w.v))) return null;
  return parseArgs('get-childitem', seg.words.slice(1));
}

/**
 * (c) A recursive content search whose root holds a protected env file at depth 0 or 1. `grep -r`
 * does not read .gitignore, so it walks into `.env.local` and prints every matching line — values
 * included. FINDINGS-PROSE item 8 found ss-security's own secret scan doing exactly this.
 */
function sweepFinding(verb, parsed, pos, ctx, pipe, idx) {
  let recursive = false;
  let roots = pos;
  let vals = parsed.optVals;
  const flags = parsed.flags;
  if (verb === 'grep' || verb === 'egrep' || verb === 'fgrep' || verb === 'zgrep') {
    recursive = flags.some(f => /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(f) || f === '--recursive' || f === '--dereference-recursive')
      || vals.some(o => (o.name === '-d' || o.name === '--directories') && o.value === 'recurse');
  } else if (verb === 'rg') {
    recursive = flags.some(f => f === '--hidden' || f === '--no-ignore' || f === '-.' || /^-[a-zA-Z.]*u[a-zA-Z.]*u/.test(f) || /^-[a-zA-Z]*\./.test(f));
  } else if (verb === 'findstr') {
    recursive = flags.some(f => /^\/s$/i.test(f));
    roots = [];
    vals = vals.concat(pos.map(p => ({ name: '--include', value: p })));   // its file args are name patterns
  } else if (verb === 'select-string' || verb === 'sls') {
    recursive = flags.some(f => /^-rec/i.test(f));
    for (const prev of pipe.slice(0, idx)) {
      const l = recursiveLister(prev);
      if (!l) continue;
      recursive = true;
      roots = l.positionals.concat(l.optPaths);
      vals = vals.concat(l.optVals.map(o => ({ name: o.name === '-exclude' ? '--exclude' : (o.name === '-include' || o.name === '-filter') ? '--include' : o.name, value: o.value })));
    }
  }
  if (!recursive) return null;
  // An exclusion that names .env files keeps them out: `--exclude='.env*'`, `-g '!.env*'`.
  if (vals.some(o => /\.env/i.test(o.value) && (/^(--exclude|--exclude-dir|-exclude)$/i.test(o.name) || (/^(-g|--glob|--iglob)$/.test(o.name) && o.value.startsWith('!'))))) return null;
  // An inclusion that only admits files no env name matches (`--include='*.ts'`) never reaches them.
  const inc = vals.filter(o => o.name === '--include' || (/^(-g|--glob|--iglob)$/.test(o.name) && !o.value.startsWith('!')));
  if (inc.length && inc.every(o => !globMatchesEnv(o.value))) return null;
  for (const r of (roots.length ? roots : ['.'])) {
    const abs = toAbs(r, ctx);
    if (!abs || !isDir(abs)) continue;
    const env = envFileNear(abs);
    if (!env) continue;
    if (!(projectRootForFile(env) || ctx.cwdRoot())) continue;
    recognized(ctx);
    return { type: 'sweep', root: abs, envFile: env, how: verb };
  }
  return null;
}

// ── Whole commands ─────────────────────────────────────────────────────────────────────────────

// .NET reads by path — `[IO.File]::ReadAllText('.env.local')`. The lexer splits a method call at its
// `(`, which parts the method from its argument, so these are read off the text: the first argument
// of a reader, or the SOURCE of a copy or move.
const NAMES_ONLY_SEARCH = new Set(['grep', 'egrep', 'fgrep', 'zgrep', 'rg']);
const ITEM_PRODUCERS = new Set(['get-item', 'gi', 'get-childitem', 'gci', 'dir', 'ls', 'resolve-path', 'rvpa', 'convert-path', 'cvpa']);

/** A protected file an earlier pipeline stage produces as an ITEM (R1-10): by path, or by a filter naming env files. */
function pipedItemFinding(prev, ctx) {
  for (const seg of prev) {
    if (!seg.words.length) continue;
    const v = verbName(seg.words[0].v);
    if (!ITEM_PRODUCERS.has(v)) continue;
    const parsed = parseArgs('get-childitem', seg.words.slice(1));
    for (const p of [...parsed.positionals, ...parsed.optPaths]) { const f = checkToken(p, ctx); if (f) return f; }
    for (const o of parsed.optVals) {
      if ((o.name === '-filter' || o.name === '-include') && globTargetsEnv(o.value) && ctx.cwdRoot()) {
        recognized(ctx);
        return { type: 'file', abs: o.value, tier: 'project', kind: 'store' };
      }
    }
  }
  return null;
}

// Paths a PowerShell expression COMPUTES for a reader (R1-10). The lexer splits at `(`, which
// parts `Get-Content` from `(Join-Path $PWD '.env.local')`, so these are read off the text: a
// reader followed in the same statement by a parenthesised Join-Path / Resolve-Path / Get-Item.
const PS_READER = String.raw`(?:\b(?:Get-Content|gc|cat|type|Select-String|sls|Import-Csv|ipcsv|Copy-Item|cpi)\b[^;|\n]*?|\[(?:System\.)?IO\.File\]::(?:ReadAll\w*|ReadLines|OpenRead|OpenText|Open|Copy)\s*\(?\s*)`;
const PS_Q = String.raw`(["']?)([^"'\s)]+)`;
const PS_JOIN = new RegExp(PS_READER + String.raw`\(\s*Join-Path\s+(?:-Path\s+)?` + PS_Q + String.raw`\1\s+(?:-ChildPath\s+)?(["']?)([^"'\s)]+)\3\s*\)`, 'gi');
const PS_RESOLVED = new RegExp(PS_READER + String.raw`\(\s*(?:Resolve-Path|rvpa|Convert-Path|cvpa|Get-Item|gi|Get-ChildItem|gci)\s+(?:-(?:Path|LiteralPath)\s+)?` + PS_Q + String.raw`\1`, 'gi');
// `(Get-Item .env.local).OpenText().ReadToEnd()`
const PS_ITEM_OPEN = new RegExp(String.raw`\(\s*(?:Get-Item|gi|Get-ChildItem|gci)\s+(?:-(?:Path|LiteralPath)\s+)?` + PS_Q + String.raw`\1\s*\)\s*\.\s*(?:OpenText|OpenRead|Open)\s*\(`, 'gi');
// `${C:.env.local}` — a drive-qualified variable is the file's content.
const PS_DRIVE_VAR = /\$\{[A-Za-z]:([^}]+)\}/g;
// An output cmdlet whose arguments carry a secret variable inside an expression: `Write-Host ('k=' + $env:KEY)`.
const PS_PRINTS_ENV = /\b(?:Write-Host|Write-Output|Write-Information|Write-Verbose|Write-Warning|Out-Host|Out-String)\b[^;\n|]*?\$\{?env:([A-Za-z_]\w*)/gi;

const DOTNET_READ = /\[(?:System\.)?IO\.File\]::(?:ReadAll(?:Text|Lines|Bytes)|ReadLines|OpenRead|OpenText|Open|Copy|Move)\s*\(\s*(["'])([^"']+)\1/gi;
// `[Environment]::GetEnvironmentVariable('NAME')` where it prints: as a statement (the start, or
// after a separator, a pipe, a brace, a paren or an assignment). Inside an expression
// (`"Bearer " + [Environment]::…`) it is used, not printed — the same line as `$env:NAME`.
const DOTNET_ENV = /(?:^|[;\n|{(=])\s*\[(?:System\.)?Environment\]::GetEnvironmentVariable\s*\(\s*(["'])([A-Za-z_]\w*)\1/gi;

function analyze(text, ctx, depth, ps = ctx.ps) {
  if (!text || depth > 4) return null;
  const outer = ctx.ps;
  ctx.ps = !!ps;
  try {
    let src = String(text);
    // `if ($env:KEY) { … }` tests a key; it prints nothing. The `(` would otherwise leave
    // `$env:KEY` standing alone as a statement — which in PowerShell DOES print — so a condition's
    // leading variable is marked as a value before lexing.
    if (ps) src = src.replace(/(\b(?:if|elseif|while|until|switch)\s*\(\s*)(?=\$\{?env:)/gi, (m, head) => head + '[bool]');
    for (const m of src.matchAll(DOTNET_ENV)) if (SECRET_NAME.test(m[2])) return envFinding(ctx, m[2], `[Environment]::GetEnvironmentVariable('${m[2]}')`);
    const { toks, subs } = lex(src, ps);
    for (const pipe of pipelines(toks)) {
      if (!ps) { const f = nameFlowFinding(pipe, ctx); if (f) return f; }
      for (let k = 0; k < pipe.length; k++) {
        const f = segmentFinding(pipe[k], ctx, depth, pipe, k);
        if (f) return f;
      }
    }
    // Substitutions, and the .NET paths above, run where the shell stood when it reached them —
    // judge them from every place this command stood (the start, and each `cd`).
    const here = ctx.cwd;
    const dotnet = [...src.matchAll(DOTNET_READ)].map(m => m[2]);
    if (ps) {
      for (const m of src.matchAll(PS_PRINTS_ENV)) if (SECRET_NAME.test(m[1])) return envFinding(ctx, m[1], m[0]);
      for (const m of src.matchAll(PS_JOIN)) dotnet.push(/^\$pwd$/i.test(m[2]) ? m[4] : `${m[2]}/${m[4]}`);
      for (const m of src.matchAll(PS_RESOLVED)) dotnet.push(m[2]);
      for (const m of src.matchAll(PS_ITEM_OPEN)) dotnet.push(m[2]);
      for (const m of src.matchAll(PS_DRIVE_VAR)) dotnet.push(m[1]);
    }
    for (const d of [...ctx.cwds]) {
      ctx.cwd = d; ctx.cwdRootCache = undefined;
      for (const p of dotnet) { const f = checkToken(p, ctx); if (f) return f; }
      for (const s of subs) { const f = analyze(s, ctx, depth + 1); if (f) return f; }
    }
    ctx.cwd = here; ctx.cwdRootCache = undefined;
    return null;
  } finally {
    ctx.ps = outer;
  }
}

function shellCtx(cwd, state, ps) {
  const ctx = { cwd, cwds: new Set([cwd]), state, dotglob: false, cwdRootCache: undefined, ps: !!ps, vars: {} };
  ctx.cwdRoot = () => {
    if (ctx.cwdRootCache === undefined) ctx.cwdRootCache = projectRootFrom(ctx.cwd);
    return ctx.cwdRootCache;
  };
  return ctx;
}

// ── Messages ───────────────────────────────────────────────────────────────────────────────────

const shown = (p) => { const s = String(p).replace(/\\/g, '/'); return /\s/.test(s) ? `"${s}"` : s; };
const excerpt = (c) => String(c).replace(/\s*\n\s*/g, ' ⏎ ').slice(0, 160);
const VERBATIM = 'the transcript, compaction summaries, and anything built from them';

function footer(command) {
  if (command && /SISAAS_ALLOW_SECRET_READ/.test(command)) {
    return '\nSISAAS_ALLOW_SECRET_READ=1 typed into the command does not count: an agent cannot\n' +
      'authorize its own secret read. Only the founder can, by launching Claude Code with it set\n' +
      'in its environment.\n';
  }
  return '\n(Founder: to allow secret reads for a whole session, launch Claude Code with\n' +
    'SISAAS_ALLOW_SECRET_READ=1 in its environment.)\n';
}

function fileMessage(f, action, command) {
  const where = shown(f.abs);
  let out = `\n⛔  SECRET FILE — ${action} blocked\n\n`;
  if (command) out += `This command reads ${where}:\n\n    ${excerpt(command)}\n\n`;
  if (f.kind === 'key') {
    out += `${where} is a private key. ${action === 'reading' ? 'Reading it copies the key' : 'Touching it puts the key'} into this\nconversation — ${VERBATIM}.\n\n` +
      '  · Use it by path, never by content:   ssh -i <path> …   ·   ssh-add <path>\n' +
      '  · Need its public half?                ssh-keygen -y -f <path>\n' +
      '  · Need the key itself?                 The founder reads it in their own terminal.\n';
  } else if (action === 'reading') {
    out += `${where} holds credentials. Reading it copies the values into this conversation —\n${VERBATIM}.\n\n` +
      `  · Is a key configured?   sisaas keys check <NAME> --file ${where}   (set / empty / absent — never the value)\n` +
      `  · Which keys exist?      sisaas keys check --file ${where}          (names only)\n` +
      '  · Need the value itself? The founder reads it in their own terminal.\n';
  } else {
    out += `${where} already holds credentials. ${action === 'overwriting'
      ? "Overwriting it replaces the founder's keys with whatever\nthis session believes they were"
      : 'Editing it needs its current text — the values\nthemselves — and rewrites them from what this session believes they were'}.\n\n` +
      `  · Add a key without reading the file:   echo 'NAME=' >> ${where}   (the founder fills in the value)\n` +
      `  · Is a key configured?   sisaas keys check <NAME> --file ${where}   (set / empty / absent)\n` +
      '  · Need a value changed?  The founder edits it in their own terminal.\n';
  }
  return out + footer(command);
}

function envMessage(f, command, ps) {
  const name = f.name || '<NAME>';
  // The script-side presence check in the agent's own shell: `[ -n "$X" ]` is not PowerShell.
  const inScript = ps
    ? `Test-Path env:${name.replace(/[<>]/g, '') || 'NAME'}   (True / False — never the value)`
    : `[ -n "$${name.replace(/[<>]/g, '')}" ] && echo set || echo missing`;
  return '\n⛔  ENVIRONMENT DUMP — blocked\n\n' +
    `This command prints ${f.name ? `${f.name}` : 'environment variables'} WITH ${f.name ? 'its value' : 'their values'} — API keys and tokens\n` +
    `included — into this conversation: ${VERBATIM}.\n\n    ${excerpt(command)}\n\n` +
    `  · Is a variable set?     sisaas keys check ${name} --env   (set / empty / absent — never the value)\n` +
    `  · Inside a script:       ${inScript}\n` +
    '  · Need the value itself? The founder reads it in their own terminal.\n' + footer(command);
}

function sweepMessage(f, command) {
  return '\n⛔  RECURSIVE SEARCH OVER SECRET FILES — blocked\n\n' +
    `This searches ${shown(f.root)} recursively, and it holds ${shown(f.envFile)}: every matching line of\n` +
    `that file — values included — would land in this conversation (${VERBATIM}).\n` +
    'grep -r and rg --hidden / -uu / --no-ignore do not stop at .gitignore.\n\n' +
    `    ${excerpt(command)}\n\n` +
    '  · Tracked files only:              git grep <pattern>\n' +
    '  · Honours .gitignore, skips dotfiles: plain rg <pattern>\n' +
    "  · Keep grep, skip env files:       add --exclude='.env*'   (rg: -g '!.env*')\n" +
    '  · Is a key configured?             sisaas keys check <NAME>\n' + footer(command);
}

// ── Grep over a directory (R1-09, 2026-10-05) ──────────────────────────────────────────────────
//
// The rule used to assume ripgrep's defaults skip dotfiles. Claude Code's Grep does not: measured
// live, a content-mode Grep over a SiSaaS project with no .gitignore barrier (an onboarded repo, a
// --skip-git project, a .npmrc nobody ignores) printed .env.local, .env and .npmrc lines with their
// values. What each parameter does was measured too, by running the tool: `output_mode` defaults
// to files_with_matches (paths only — no value can be printed); `type` and a positive `glob` keep
// only files their globs match (ripgrep 14's own type table: no type matches `.env*`, `.envrc`,
// `.dev.vars` or `.npmrc`; json/yaml/toml/txt do match credentials.json, secrets.yaml…); a negated
// glob drops only what it names; .gitignore is honoured only inside a git repository.
//
// So: in content mode, walk the search root (bounded, skipping dependency and build trees) for the
// secret files this hook already recognizes, drop the ones the call's glob/type or the repo's
// .gitignore provably exclude, and refuse if any remain — naming them, never their contents.

// ripgrep 14.1.1 `--type-list`, the types whose globs can name a file this hook protects or code
// an agent searches. A type not here matches only files with that extension (an unknown type is
// an error in ripgrep, which searches nothing — so this errs toward searching more, not less).
const RG_TYPES = {
  js: ['*.cjs', '*.js', '*.jsx', '*.mjs', '*.vue'], ts: ['*.cts', '*.mts', '*.ts', '*.tsx'],
  json: ['*.json', '*.sarif', 'composer.lock'], yaml: ['*.yaml', '*.yml'], toml: ['*.toml', 'Cargo.lock'],
  txt: ['*.txt'], md: ['*.markdown', '*.md', '*.mdown', '*.mdwn', '*.mdx', '*.mkd', '*.mkdn'],
  py: ['*.py', '*.pyi'], go: ['*.go'], rust: ['*.rs'], css: ['*.css', '*.scss'], sql: ['*.psql', '*.sql'],
  html: ['*.ejs', '*.htm', '*.html'], config: ['*.cfg', '*.conf', '*.config', '*.ini'],
  java: ['*.java', '*.jsp', '*.jspx', '*.properties'], xml: ['*.xml', '*.xsd', '*.xsl', '*.xslt'],
  sh: ['*.bash', '*.sh', '*.zsh', '.bashrc', '.profile', '.zshrc'], svelte: ['*.svelte'], vue: ['*.vue'],
};
RG_TYPES.markdown = RG_TYPES.md;
const GREP_SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.turbo', '.cache', 'out']);

/** Does one glob (one level of braces, `**`) match this file? Matched on the relative path when it has a `/`. */
function globHits(glob, base, rel) {
  const alts = [];
  const m = /^(.*)\{([^{}]*)\}(.*)$/.exec(glob);
  if (m) for (const a of m[2].split(',')) alts.push(m[1] + a + m[3]); else alts.push(glob);
  return alts.some(a => {
    const target = a.includes('/') ? rel : base;
    const re = globRe(a.replace(/^\*\*\//, '').replace(/\*\*/g, '*'));
    return !!re && re.test(target);
  });
}

function grepReaches(root, glob, type, ctx) {
  const found = secretFilesUnder(root, ctx);
  const reached = filterReached(root, found, glob, type);
  reached.incomplete = found.incomplete;
  return reached;
}

/** Every secret file this hook recognizes under `root` — bounded, skipping dependency/build trees. */
// R4-07 (2026-10-05): the walk is bounded, and an unfinished walk used to count as clean — a
// monorepo with 5 100 asset files before `packages/` (or a secret at depth 7) was searched by
// Claude Code's Grep, which has no such bound, and printed the value. The result now carries
// `incomplete`, and the Grep rule refuses on it (inside a project) rather than calling an
// unfinished search a clean one — the same rule the worktree guard follows.
const SWEEP_MAX_ENTRIES = Number(process.env.SISAAS_SECRET_SWEEP_MAX) || 20000;   // env: test seam
function secretFilesUnder(root, ctx) {
  const found = [];
  found.incomplete = false;
  const t0 = Date.now();
  let seen = 0;
  (function walk(dir, depth) {
    if (isUpgradeBackup(dir)) { found.push(dir); return; }
    if (depth > 24 || seen > SWEEP_MAX_ENTRIES || Date.now() - t0 > 2500) { found.incomplete = true; return; }
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      seen++;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (!GREP_SKIP.has(e.name)) walk(abs, depth + 1); continue; }
      if (!e.isFile()) continue;
      const b = e.name.toLowerCase();
      // Content-proven JSON is read only for names that hint at a key: a tree of package.json and
      // tsconfig.json is not opened one by one inside a 5 s hook.
      if (b.endsWith('.json') && b !== 'credentials.json' && !SECRETS_FILE.test(b) && !/key|cred|secret|service|account/.test(b)) continue;
      if (classify(abs, ctx.cwdRoot)) found.push(abs);
    }
  })(root, 0);
  return found;
}

function filterReached(root, found, glob, type) {
  const rel = (a) => path.relative(root, a).replace(/\\/g, '/');
  let reached = found.filter(a => {
    if (isUpgradeBackup(a)) return true;
    const base = path.basename(a);
    if (glob) {
      const neg = glob.startsWith('!');
      const hit = globHits(neg ? glob.slice(1) : glob, base, rel(a));
      if (neg ? hit : !hit) return false;
    }
    if (type) {
      const globs = RG_TYPES[type.toLowerCase()] || [`*.${type}`];
      if (!globs.some(gl => globHits(gl, base, rel(a)))) return false;
    }
    return true;
  });
  if (!reached.length) return reached;
  // Inside a git repository ripgrep honours .gitignore — measured: the same planted file under a
  // `.env*` rule was not returned. Rules only (`--no-index`), as ripgrep reads them.
  try {
    const out = require('child_process').execFileSync('git', ['-C', root, 'check-ignore', '--no-index', '--', ...reached.map(rel)],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 });
    const ignored = new Set(out.split(/\r?\n/).filter(Boolean).map(l => l.replace(/\\/g, '/')));
    reached = reached.filter(a => !ignored.has(rel(a)));
  } catch (e) {
    // exit 1: nothing ignored · 128: not a repository, so nothing is ignored either
    const out = e && typeof e.stdout === 'string' ? e.stdout : '';
    const ignored = new Set(out.split(/\r?\n/).filter(Boolean).map(l => l.replace(/\\/g, '/')));
    reached = reached.filter(a => !ignored.has(rel(a)));
  }
  return reached;
}

function grepSweepMessage(root, files) {
  return '\n⛔  SEARCH OVER SECRET FILES — blocked\n\n' +
    `This content-mode Grep searches ${shown(root)}, and Claude Code's Grep reads hidden files: it would\n` +
    `print the matching lines of ${files.slice(0, 5).map(f => shown(path.relative(root, f) || f)).join(', ')}` +
    `${files.length > 5 ? ` and ${files.length - 5} more` : ''} — values included — into this conversation (${VERBATIM}).\n\n` +
    '  · File names only:        drop output_mode (files_with_matches is the default), or use "count"\n' +
    '  · Search code only:       type "ts" (or js, py…), a glob such as "*.ts", or a path such as src/\n' +
    '  · Is a key configured?    sisaas keys check <NAME>          (set / empty / absent — never the value)\n' + footer('');
}

function grepUnfinishedMessage(root) {
  return '\n⛔  SEARCH TOO LARGE TO CHECK FOR SECRET FILES — blocked\n\n' +
    `This content-mode Grep searches ${shown(root)}, which is too large for the guard to walk in time,\n` +
    "and Claude Code's Grep reads hidden files: a secret file in the part not walked would print its\n" +
    `values into this conversation (${VERBATIM}). An unfinished check is not a clean one.\n\n` +
    '  · Search a narrower path:  path "src/" (or the package you mean)\n' +
    '  · Search code only:        type "ts" (or js, py…), or a glob such as "*.ts"\n' +
    '  · File names only:         drop output_mode (files_with_matches is the default)\n' +
    '  · Is a key configured?     sisaas keys check <NAME>\n' + footer('');
}

function globMessage(glob, dir) {
  return '\n⛔  SEARCH OVER SECRET FILES — blocked\n\n' +
    `This Grep's glob ${JSON.stringify(glob)} targets env files under ${shown(dir)}: every matching line —\n` +
    `values included — would land in this conversation (${VERBATIM}).\n\n` +
    '  · Is a key configured?   sisaas keys check <NAME>          (set / empty / absent — never the value)\n' +
    '  · Which keys exist?      sisaas keys check --file <path>    (names only)\n' +
    '  · Searching code?        drop the glob, or use one that does not name .env files\n' + footer('');
}

function computedMessage(f, command) {
  const near = f.near ? `, and ${shown(f.near)} sits right here` : '';
  return '\n⛔  SECRET READ GUARD — a one-liner reads a path it computes\n\n' +
    `This ${f.verb} program reads a file whose name is not written in it — ${f.why}${near}.\n` +
    'The guard cannot tell which file it will open, and a name assembled at run time is exactly how a\n' +
    `secret read hides: whatever it prints lands in ${VERBATIM}.\n\n` +
    `    ${excerpt(command)}\n\n` +
    "  · Reading an ordinary file? Write its name in the program:   readFileSync('src/app.ts')  ·  open('src/app.ts')\n" +
    '  · Iterating files? List a directory that holds no secrets (src/, not .), or filter by extension first\n' +
    '  · Is a key configured?      sisaas keys check <NAME>          (set / empty / absent — never the value)\n' +
    '  · Need the value itself?    The founder reads it in their own terminal.\n' + footer(command);
}

function archiveMessage(f, command) {
  const rel = (a) => shown(path.relative(f.root, a) || a);
  return '\n⛔  ARCHIVE OF SECRET FILES TO THE TRANSCRIPT — blocked\n\n' +
    `This ${f.how} writes an archive of ${shown(f.root)} to stdout, and it holds ` +
    `${f.files.slice(0, 5).map(rel).join(', ')}${f.files.length > 5 ? ` and ${f.files.length - 5} more` : ''}:\n` +
    `every byte of them — encoded is not hidden — would land in ${VERBATIM}.\n\n` +
    `    ${excerpt(command)}\n\n` +
    '  · Archive into a FILE:        tar cf out.tar <dir>          (or redirect: … > out.tar)\n' +
    "  · Leave the secrets out:      tar cf - --exclude='.env*' <dir> …   (one --exclude per secret name)\n" +
    '  · Is a key configured?        sisaas keys check <NAME>\n' + footer(command);
}

function failClosedMessage(err) {
  return '\n⛔  SECRET READ GUARD — could not decide, so it blocked\n\n' +
    'This call touches something the guard recognized as a secret, and the guard failed while\n' +
    `checking it: ${err && err.message}\n\n` +
    'It fails closed on purpose: a guard that errors into "allow" on the one call it exists for\n' +
    'is the failure this project has already shipped once (finding §R).\n\n' +
    '  · Is a key configured?   sisaas keys check <NAME> --file <path>   (or --env for a variable)\n' +
    '  · Need the value itself? The founder reads it in their own terminal.\n';
}

// ── The decision ───────────────────────────────────────────────────────────────────────────────

const FILE_TOOLS = { Read: 'reading', NotebookEdit: 'editing', Edit: 'editing', MultiEdit: 'editing', Write: 'overwriting' };

function decide(tool, input, cwd, state) {
  if (FILE_TOOLS[tool]) {
    const fp = input.file_path || input.notebook_path || input.path;
    if (!fp || typeof fp !== 'string') return null;
    const abs = path.resolve(cwd, fp);
    // Creating a secret file is a setup step; only overwriting the founder's is refused.
    if (tool === 'Write' && !fs.existsSync(abs)) return null;
    const ctx = { state, cwdRoot: () => null };
    const f = fileFinding(abs, ctx);
    return f ? fileMessage(f, FILE_TOOLS[tool], '') : null;
  }
  if (tool === 'Grep') {
    const ctx = { state, cwdRoot: () => null };
    const p = typeof input.path === 'string' && input.path ? path.resolve(cwd, input.path) : null;
    if (p && statFile(p)) { const f = fileFinding(p, ctx); if (f) return fileMessage(f, 'reading', ''); }
    const g = typeof input.glob === 'string' ? input.glob : '';
    // A NEGATED glob (`!.env*`) excludes env files; reading it as a search for them refused the
    // safe form (measured live, 2026-10-05). The sweep rule below judges what it still reaches.
    if (g && !g.startsWith('!') && globTargetsEnv(g)) {
      const dir = p ? (isDir(p) ? p : path.dirname(p)) : cwd;
      if (projectRootFrom(dir)) { recognized(ctx); return globMessage(g, dir); }
    }
    // R1-09: a content-mode Grep over a directory holding a secret file it would reach.
    if (input.output_mode === 'content') {
      const root = p ? (isDir(p) ? p : null) : cwd;
      if (root) {
        const reached = grepReaches(root, g, typeof input.type === 'string' ? input.type : '', ctx);
        if (reached.length) { recognized(ctx); return grepSweepMessage(root, reached); }
        // R4-07: too big to search fully, inside a project — a narrower search is always available.
        // A glob or type that admits code only cannot reach a secret file, whatever was not walked.
        const codeOnly = (g && !g.startsWith('!') && !globMatchesEnv(g) && !/\.(json|ya?ml|toml|txt|env|vars|npmrc|pem|key)\b|\*$/.test(g))
          || (typeof input.type === 'string' && /^(ts|js|tsx|jsx|py|go|rust|rs|java|cs|rb|php|css|html|md|vue|svelte|kotlin|swift|c|cpp)$/i.test(input.type));
        if (reached.incomplete && !codeOnly && projectRootFrom(root)) { recognized(ctx); return grepUnfinishedMessage(root); }
      }
    }
    return null;
  }
  if (SHELL_TOOLS.has(tool)) {
    const command = String(input.command || '');
    if (!command) return null;
    const ps = tool === 'PowerShell';
    const ctx = shellCtx(cwd, state, ps);
    const f = analyze(command, ctx, 0, ps);
    if (!f) return null;
    const file = f.abs || f.envFile || f.near;
    state.logDir = file ? path.dirname(file) : f.root || ctx.cwd;
    if (f.type === 'env') return envMessage(f, command, ps);
    if (f.type === 'sweep') return sweepMessage(f, command);
    if (f.type === 'computed') return computedMessage(f, command);
    if (f.type === 'archive') return archiveMessage(f, command);
    return fileMessage(f, 'reading', command);
  }
  return null;
}

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  let tool;
  let input;
  let cwd;
  // Stage 1 — reading the event. A malformed event means we do not know what was asked, and
  // blocking every call on one would take the session down. Allow.
  try {
    const event = JSON.parse(raw);
    tool = event.tool_name || event.tool || '';
    input = event.tool_input || event.input || {};
    cwd = typeof event.cwd === 'string' && event.cwd ? event.cwd : process.cwd();
  } catch { process.exit(0); }

  // The founder's switch, read from THIS process's environment — never from the command text.
  if (process.env.SISAAS_ALLOW_SECRET_READ === '1') process.exit(0);

  // Stage 2 — deciding. An error BEFORE anything was recognized is a parser surprise on an
  // ordinary call: allow. An error AFTER is about a secret: block, and say why.
  const state = { recognized: false };
  const target = input.command || input.file_path || input.notebook_path || input.path || input.pattern;
  const logRefusal = (reason) => {
    try {
      const file = input.file_path || input.notebook_path;
      const search = input.path;
      const targetDir = typeof file === 'string' ? path.dirname(path.resolve(cwd, file))
        : typeof search === 'string' ? path.resolve(cwd, search) : undefined;
      recordBlock({ hook: 'check-secret-read', tool, reason, target, cwd, targetDir: state.logDir || targetDir });
    } catch { /* Logging is optional. */ }
  };
  try {
    const message = decide(tool, input, cwd, state);
    if (message) {
      process.stderr.write(message);
      logRefusal(message);
      process.exit(2);
    }
    process.exit(0);
  } catch (err) {
    if (!state.recognized) process.exit(0);
    const reason = failClosedMessage(err);
    process.stderr.write(reason);
    logRefusal(reason);
    process.exit(2);
  }
});
