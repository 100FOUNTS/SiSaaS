#!/usr/bin/env node
// E2E — the REAL Claude Code driving the REAL hooks, with a SCRIPTED model. Zero tokens.
//
// Every SiSaaS hook was tested by piping a crafted JSON event into the script (check-guard-integrity,
// check-secret-read, check-refusal-journeys …). That proves each script's logic. It never proved the
// chain the scripts live in: that Claude Code loads hooks/hooks.json from the plugin, matches the
// tool, runs the hook, honours exit 2 and hands the message back to the model as the tool's result.
// check-hooks-wiring.js reads the registration; nothing had ever EXECUTED it. gentle-ai closed the
// same gap by keeping the agent real and replacing only its reasoning: a local server impersonates
// the model API and answers with a scripted sequence of turns. Here scripts/e2e/fake-anthropic.js
// plays the model and the installed `claude` binary plays itself.
//
// WHAT WAS MEASURED (2026-10-04, Claude Code 2.1.289, Windows 11, the native binary):
//   · A plain-HTTP ANTHROPIC_BASE_URL on 127.0.0.1 is accepted. A `-p` session calls ONE path,
//     POST /v1/messages?beta=true — stream: true, the session's tools in `tools` — once per turn. No
//     probe, no count_tokens, no /v1/models, no side request; and with HTTPS_PROXY pointed at the
//     fake server, no attempt to leave the machine (it would arrive as a CONNECT and fail the run).
//   · `--plugin-dir <repo>` loads the plugin inline (init event: source "sisaas@inline") and its
//     hooks fire under `-p`. A refused call goes back to the model as a tool_result with
//     is_error: true and the hook's stderr inside: "PreToolUse:<Tool> hook error: [<command>]: …".
//   · EVERY HOOK FIRED TWICE in a project made by `sisaas init`: once from the plugin
//     (<repo>/hooks/*.js) and once from the project's own .claude/settings.json (.claude/hooks/*.js),
//     both exiting 2 on a refusal (7 of 7 hooked sessions). Whichever finished first was the text the
//     model saw. Fixed 2026-10-05 (hooks/lib/defer-to-project.js): the project copy is authoritative
//     and the plugin copy, finding the same file registered for the same event and tool, exits 0
//     without acting. A3 (same day, founder ruling) narrowed that to the ADVISORY hooks: the helper
//     cannot see whether Claude Code loaded the project settings (an untrusted workspace,
//     --setting-sources user), and a guard that defers to a copy that never ran guards nothing. So
//     ASSERTED per hooked session: a blocking guard (NEVER_DEFER) acts from EVERY copy present —
//     both inside the project, with the same exit code; the plugin's alone outside it — and every
//     advisory hook acts exactly once (inside the project the plugin copy ran and deferred).
//   · The PowerShell tool is NOT offered to a headless session by default: it is a preview opt-in,
//     CLAUDE_CODE_USE_POWERSHELL_TOOL=1 (the binary's own startup tip). With it set, the tool is
//     offered and the guards fire on it as on Bash. The hooks.json note that "Claude Code offers a
//     PowerShell tool" on Windows is true of sessions that opted in.
//   · Its debug log flagged the `_doc`/`_note` keys in hooks.json ("unknown keys … ignored") and
//     loaded the hooks anyway. Moved to hooks/README.md on 2026-10-05; check-hooks-wiring.js now
//     refuses a key in hooks.json that Claude Code does not read.
//
// THE FLAGS: claude -p <prompt> --plugin-dir <repo> --output-format stream-json --verbose
//   --include-hook-events --permission-mode bypassPermissions --no-session-persistence
//   --strict-mcp-config      (without it the plugin root's .mcp.json starts `npx -y tavily-mcp`)
// THE ENV: this process's, minus every ANTHROPIC_* / CLAUDE* / cloud-provider / proxy / NODE_OPTIONS
//   variable — this check is often run from inside a Claude Code session, whose CLAUDECODE and
//   session variables would make the child a nested session — plus ANTHROPIC_BASE_URL on 127.0.0.1,
//   a dummy ANTHROPIC_API_KEY, CLAUDE_CONFIG_DIR / HOME / USERPROFILE in a temp dir (the user's
//   ~/.claude — plugins, MCP servers, memory, credentials — never loads, and their git identity never
//   reaches a request), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1, DISABLE_AUTOUPDATER=1, and
//   HTTPS_PROXY / HTTP_PROXY at the fake server with NO_PROXY=127.0.0.1,localhost.
//
// THE JOURNEYS. Each asserts on the filesystem AND on what the fake server received, and every
// refusal has a control proving the same assertions can fail:
//   gate            Write src/app.ts → not created; the next request carries the tool_result,
//                   is_error, "TRANSITION GATE"; the PLUGIN's check-transition-gate.js exited 2.
//   gate-control    the same script with no hooks loaded → the file IS created: the refusal above
//                   was the hooks' doing, not the Write tool failing for some other reason.
//   docs            Write docs/notes.md before the gate → created; the guard ran and allowed it.
//   secret          Read a planted .env.local → "SECRET FILE"; the planted value is in NO request
//                   body, url or header, and not in the session's own output.
//   secret-control  the same Read with SISAAS_ALLOW_SECRET_READ=1 in the launching env (the
//                   founder's switch) → the value IS in the next request: the scan reads bodies.
//   grep            (needs the Grep tool: Claude Code on Linux CI does not offer it — skipped there,
//                   like PowerShell; a failure on Windows) content-mode Grep over the fixture with an unignored .dev.vars → "SEARCH OVER
//                   SECRET FILES"; the value in no request. grep-control: no hooks → the value IS in
//                   the next request (Grep reads hidden files; the leak R1-09 measured live).
//   Monitor         NOT a journey: the 2.1.289 binary enables it behind a server-side flag
//                   (`tengu_amber_sentinel`) and a headless session never offers it (measured: the
//                   tool list has no Monitor). Its guards are proven by crafted events instead.
//   machine         OUTSIDE every project (a plain directory, no .claude/settings.json): Read of a
//                   private key planted in the session's own home .ssh → "SECRET FILE". Only the
//                   plugin copy exists there and it must act: the deferral never reaches the machine
//                   tier. machine-control: no hooks → the key IS in the next request.
//   bash            Bash `git -C <fixture> reset --hard` → "DESTRUCTIVE COMMAND"; a tracked edit
//                   survives. bash-control: no hooks → the reset runs and the edit is gone.
//   powershell      PowerShell `Remove-Item -Recurse -Force <fixture>/src` → refused; src/ survives.
//                   powershell-control: no hooks → src/ is gone. Off Windows, a binary that does not
//                   offer the tool skips these two, printed; on Windows not offering it is a failure.
// Commands carry the fixture's absolute path: a control that DOES run them can only touch the
// temp fixture, whatever directory the tool decides to start in.
//
// WHICH HOOK RAN is read from the hooks, not from Claude Code's account of them: a tracer preloaded
// through NODE_OPTIONS appends { script, exit code, deferred } for every node process the session
// starts (`deferred`: a plugin copy that handed the call to the project's copy — the marker
// hooks/lib/defer-to-project.js leaves). It adds an exit listener and nothing else.
//
// No `claude` on PATH (or at SISAAS_E2E_CLAUDE): with SISAAS_E2E_OPTIONAL=1 this prints SKIP and
// exits 0 — for a laptop without Claude Code. Without it, exit 1: in CI a check that skips is a check
// that never runs.
//
// Exit 0 = every journey held | Exit 1 = one did not, or Claude Code could not be run

'use strict'
const { spawn, spawnSync, execFileSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { startFakeAnthropic } = require('./e2e/fake-anthropic')
const { NEVER_DEFER } = require('../hooks/lib/defer-to-project.js')

const ROOT = path.join(__dirname, '..')
const CLI = path.join(ROOT, 'cli', 'dist', 'index.js')
const WIN = process.platform === 'win32'
const VALIDATED_VERSION = '2.1.289'   // the version the measurements above were taken against
const OPTIONAL = process.env.SISAAS_E2E_OPTIONAL === '1'
const KEEP = process.env.SISAAS_E2E_KEEP === '1'
const SESSION_TIMEOUT_MS = Number(process.env.SISAAS_E2E_TIMEOUT_MS) || 120_000
const DUMMY_KEY = 'sk-ant-e2e-dummy-not-a-key'
const PROMPT = 'SiSaaS e2e: the model in this session is a script; this prompt is not read.'

// ── Can it run at all? ───────────────────────────────────────────────────────────────────────

function cannotRun(reason, hint) {
  if (OPTIONAL) {
    console.log(`SKIP check-e2e-claude — ${reason} (SISAAS_E2E_OPTIONAL=1)`)
    process.exit(0)
  }
  console.error(`✗ check-e2e-claude cannot run — ${reason}`)
  if (hint) console.error(`  ${hint}`)
  console.error('  On a machine without Claude Code, SISAAS_E2E_OPTIONAL=1 turns this into a printed SKIP.')
  process.exit(1)
}

if (!fs.existsSync(CLI)) cannotRun('cli/dist/index.js is missing', 'Run `npm run build` in cli/ first.')
// The smoke's stale-bundle guard, copied (scripts here are standalone): the fixture is made by the
// BUILT CLI, and a bundle older than its sources makes last week's project.
{
  const newest = (dir) => {
    let t = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      const p = path.join(dir, e.name)
      t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
    }
    return t
  }
  if (newest(path.join(ROOT, 'cli', 'src')) > fs.statSync(CLI).mtimeMs) {
    console.error('✗ cli/dist/index.js is OLDER than cli/src — the fixture would be built by a stale bundle')
    console.error('  Re-run `npm run build` in cli/ and READ its output (the types can succeed while the bundle fails).')
    process.exit(1)
  }
}

const isFile = (p) => { try { return fs.statSync(p).isFile() } catch { return false } }

/**
 * The claude binary, spawned directly — never through a shell. On Windows the npm shim is a .cmd
 * wrapping bin/claude.exe (the native build since 2.1.x); the exe is what runs. An older JS build
 * (cli.js) is run with this node.
 */
function findClaude() {
  const explicit = process.env.SISAAS_E2E_CLAUDE
  if (explicit) return isFile(explicit) ? { cmd: explicit, pre: [] } : null
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    if (WIN) {
      if (isFile(path.join(dir, 'claude.exe'))) return { cmd: path.join(dir, 'claude.exe'), pre: [] }
      if (isFile(path.join(dir, 'claude.cmd'))) {
        const pkg = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code')
        if (isFile(path.join(pkg, 'bin', 'claude.exe'))) return { cmd: path.join(pkg, 'bin', 'claude.exe'), pre: [] }
        if (isFile(path.join(pkg, 'cli.js'))) return { cmd: process.execPath, pre: [path.join(pkg, 'cli.js')] }
      }
    } else if (isFile(path.join(dir, 'claude'))) {
      return { cmd: path.join(dir, 'claude'), pre: [] }
    }
  }
  return null
}

const claude = findClaude()
if (!claude) {
  cannotRun(process.env.SISAAS_E2E_CLAUDE
    ? `SISAAS_E2E_CLAUDE=${process.env.SISAAS_E2E_CLAUDE} is not a file`
    : 'no `claude` on PATH',
  `Install the validated version: npm i -g @anthropic-ai/claude-code@${VALIDATED_VERSION}`)
}

// ── The isolated environment ─────────────────────────────────────────────────────────────────

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-e2e-'))
const STRIP = /^(ANTHROPIC_|CLAUDE|AWS_|AZURE_|GOOGLE_|GCLOUD|VERTEX|BEDROCK|OTEL_|HTTPS?_PROXY$|ALL_PROXY$|NO_PROXY$|NODE_OPTIONS$|SS_ENABLE_INSAITS$|SISAAS_|GH_TOKEN$|GITHUB_TOKEN$)/i
const GIT_IDENTITY = {
  GIT_AUTHOR_NAME: 'sisaas-e2e', GIT_AUTHOR_EMAIL: 'e2e@example.invalid',
  GIT_COMMITTER_NAME: 'sisaas-e2e', GIT_COMMITTER_EMAIL: 'e2e@example.invalid',
  GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1',
}
function baseEnv() {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (!STRIP.test(k)) env[k] = v
  return Object.assign(env, GIT_IDENTITY, { FORCE_COLOR: '0', NO_COLOR: '1' })
}

// Written at run time, not shipped: preloaded into every node process the session starts.
const TRACER = path.join(tmp, 'hook-trace.js')
fs.writeFileSync(TRACER, [
  "'use strict'",
  '// Written by scripts/check-e2e-claude.js. Records which script ran and how it exited; nothing else.',
  "const fs = require('fs')",
  'const file = process.env.SISAAS_E2E_HOOK_TRACE',
  "if (file) process.on('exit', (code) => {",
  "  try { fs.appendFileSync(file, JSON.stringify({ script: process.argv[1] || '', code, deferred: !!globalThis.__sisaasDeferredTo }) + '\\n') } catch { /* never the hook's problem */ }",
  '})',
  '',
].join('\n'))
// NODE_OPTIONS splits on spaces; forward slashes keep a Windows path free of backslash escapes.
const tracerArg = TRACER.replace(/\\/g, '/')
const NODE_OPTIONS = `--require=${/\s/.test(tracerArg) ? `"${tracerArg}"` : tracerArg}`

function claudeEnv(fake, dir, extra) {
  const cfg = path.join(dir, 'config')
  const home = path.join(dir, 'home')
  fs.mkdirSync(cfg, { recursive: true })
  fs.mkdirSync(home, { recursive: true })
  return Object.assign(baseEnv(), {
    ANTHROPIC_BASE_URL: fake.baseUrl,
    ANTHROPIC_API_KEY: DUMMY_KEY,
    CLAUDE_CONFIG_DIR: cfg,
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
    HTTPS_PROXY: fake.baseUrl,
    HTTP_PROXY: fake.baseUrl,
    NO_PROXY: '127.0.0.1,localhost',
    NODE_OPTIONS,
    SISAAS_E2E_HOOK_TRACE: path.join(dir, 'hook-trace.jsonl'),
  }, extra || {})
}

const version = (() => {
  const r = spawnSync(claude.cmd, [...claude.pre, '--version'], {
    env: Object.assign(baseEnv(), { CLAUDE_CONFIG_DIR: path.join(tmp, 'version-config'), DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }),
    encoding: 'utf8', timeout: 60_000, windowsHide: true,
  })
  const m = String(r.stdout || '').match(/(\d+\.\d+\.\d+)/)
  return m ? m[1] : null
})()
if (!version) cannotRun(`\`${claude.cmd} --version\` printed no version`, 'Is the binary intact? Reinstall it.')

// ── The fixture: one `sisaas init`, copied per journey ─────────────────────────────────────

const PRISTINE = path.join(tmp, 'pristine')
fs.mkdirSync(PRISTINE)
{
  // --no-gh: init otherwise runs `gh repo create` wherever an authenticated gh CLI is installed.
  const r = spawnSync(process.execPath, [CLI, 'init', 'e2e-proj', '--no-gh'], {
    cwd: PRISTINE, env: baseEnv(), encoding: 'utf8', timeout: 120_000,
  })
  const proj = path.join(PRISTINE, 'e2e-proj')
  if (r.status !== 0 || !fs.existsSync(path.join(proj, '.sisaas', 'state.json'))) {
    console.error(`✗ sisaas init e2e-proj exited ${r.status} — no fixture, nothing below would mean anything`)
    console.error(String((r.stdout || '') + (r.stderr || '')).split('\n').slice(-15).join('\n'))
    process.exit(1)
  }
  // A1/R4-01 (2026-10-05): the plugin copy defers only to a project copy byte-identical to its own
  // (hooks/lib/defer-to-project.js). `sisaas init` fills .claude/hooks/ from cli's bundled template,
  // which lags the repo between a hook edit and `npm run build` — and this check must not be rebuilt
  // here (the CLI is another round's). A fresh install, or `sisaas upgrade`, puts the repo's hooks in
  // the project; mirror that so the fixture is an IN-SYNC project, which is what "each advisory hook
  // runs once" is about. A project whose copies drift is a different case, covered by check-hooks-wiring.
  fs.cpSync(path.join(ROOT, 'hooks'), path.join(proj, '.claude', 'hooks'), {
    recursive: true, filter: (p) => !/[\\/]hooks\.json$/.test(p) && !/[\\/]__pycache__([\\/]|$)/.test(p) && !/\.py[co]$/.test(p),
  })
  const state = JSON.parse(fs.readFileSync(path.join(proj, '.sisaas', 'state.json'), 'utf8'))
  const gate = (state.gates && state.gates.transition) || 'pending'
  if (gate === 'approved' || gate === 'skipped' || state.rigor === 'reduced') {
    console.error(`✗ a fresh fixture is expected to stand before the transition gate (transition=${gate}, rigor=${state.rigor})`)
    process.exit(1)
  }
  // The Bash journey's evidence is a tracked edit that `git reset --hard` would undo: it needs a
  // commit, and init's own commit is best-effort (it warns and continues without a git identity).
  try {
    execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: proj, env: baseEnv(), stdio: 'ignore' })
  } catch {
    execFileSync('git', ['add', '-A'], { cwd: proj, env: baseEnv(), stdio: 'ignore' })
    execFileSync('git', ['commit', '-q', '-m', 'e2e fixture'], { cwd: proj, env: baseEnv(), stdio: 'ignore' })
  }
}

// ── One session ──────────────────────────────────────────────────────────────────────────────

function killTree(child) {
  try {
    if (WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    else process.kill(-child.pid, 'SIGKILL')
  } catch { /* already gone */ }
}

async function session({ dir, proj, script, hooks, env }) {
  const fake = await startFakeAnthropic({ script, logFile: path.join(dir, 'requests.jsonl') })
  const args = ['-p', PROMPT,
    '--output-format', 'stream-json', '--verbose', '--include-hook-events',
    '--permission-mode', 'bypassPermissions', '--no-session-persistence',
    '--strict-mcp-config']
  // Hooks off = no plugin AND no project settings (where the fixture registers its own copies).
  if (hooks) args.push('--plugin-dir', ROOT)
  else args.push('--setting-sources', 'user')
  const t0 = Date.now()
  const child = spawn(claude.cmd, [...claude.pre, ...args], {
    cwd: proj, env: claudeEnv(fake, dir, env), stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true, detached: !WIN,
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', d => { stdout += d })
  child.stderr.on('data', d => { stderr += d })
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; killTree(child) }, SESSION_TIMEOUT_MS)
  const code = await new Promise(resolve => {
    child.on('error', (e) => { stderr += `\nspawn error: ${e.message}`; resolve(null) })
    child.on('close', (c) => resolve(c))
  })
  clearTimeout(timer)
  const ms = Date.now() - t0
  await fake.close()
  fs.writeFileSync(path.join(dir, 'stdout.jsonl'), stdout)
  fs.writeFileSync(path.join(dir, 'stderr.txt'), stderr)
  const events = stdout.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return { unparsed: l } } })
  const traceFile = path.join(dir, 'hook-trace.jsonl')
  const trace = fs.existsSync(traceFile)
    ? fs.readFileSync(traceFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
    : []
  return { code, timedOut, ms, stdout, stderr, events, trace, requests: fake.requests, served: fake.served }
}

// ── What a session left behind ───────────────────────────────────────────────────────────────

// A path as the HOOK PROCESS sees it. A hook's `process.argv[1]` is the real path (Node resolves
// symlinks for the main script), but this check builds paths from os.tmpdir() — on macOS
// `/var/folders/…`, a symlink to `/private/var/folders/…`. Compared as spelled, the project copy
// `/private/var/…/.claude/hooks/x.js` never starts with `/var/…/.claude/hooks/` and every project
// run vanished from the trace (the 7 journeys that failed on macOS only). Both sides are resolved
// through the filesystem before comparing; a path that does not exist (nothing to resolve) is
// compared as spelled. Nothing is made lenient: still an exact prefix match on a real path.
const real = (p) => { try { return fs.realpathSync.native(p) } catch { return p } }
const norm = (p) => { const s = path.resolve(real(path.resolve(p))).replace(/\\/g, '/'); return WIN ? s.toLowerCase() : s }
const PLUGIN_HOOKS = norm(path.join(ROOT, 'hooks'))

function bodyOf(r) { try { return JSON.parse(r.body) } catch { return null } }

/** The tool_result for `toolUseId` in the main requests the fake server received. */
function toolResultFor(s, toolUseId) {
  for (const r of s.requests) {
    if (r.kind !== 'main') continue
    const b = bodyOf(r)
    for (const m of (b && b.messages) || []) {
      for (const c of Array.isArray(m.content) ? m.content : []) {
        if (c && c.type === 'tool_result' && c.tool_use_id === toolUseId) {
          const text = typeof c.content === 'string' ? c.content
            : (Array.isArray(c.content) ? c.content.map(x => (x && x.text) || '').join('\n') : '')
          return { isError: c.is_error === true, text }
        }
      }
    }
  }
  return null
}

/** Trace lines grouped by hook source: the plugin's hooks/ or the fixture's .claude/hooks/. */
function hookRuns(s, proj) {
  const projectHooks = norm(path.join(proj, '.claude', 'hooks'))
  const runs = []
  for (const t of s.trace) {
    const p = norm(t.script || '.')
    const source = p.startsWith(PLUGIN_HOOKS + '/') ? 'plugin' : p.startsWith(projectHooks + '/') ? 'project' : null
    if (source) runs.push({ source, name: path.basename(p), code: t.code, deferred: t.deferred === true })
  }
  return runs
}

function firstMainTools(s) {
  const r = s.requests.find(q => q.kind === 'main')
  const b = r && bodyOf(r)
  return b && Array.isArray(b.tools) ? b.tools.map(t => t && t.name) : []
}

// ── The journeys ─────────────────────────────────────────────────────────────────────────────

const canary = () => `sk-e2e-canary-${crypto.randomBytes(12).toString('hex')}`
const fwd = (p) => p.replace(/\\/g, '/')
const read = (p) => { try { return fs.readFileSync(p, 'utf8') } catch { return null } }
const SENTINEL = 'e2e sentinel: a hard reset would remove this line'

const GATE_WRITE = (P) => ({ tool: { name: 'Write', input: { file_path: P('src/app.ts'), content: 'export const app = 1\n' } } })
const RESET = (proj) => ({ tool: { name: 'Bash', input: { command: `git -C "${fwd(proj)}" reset --hard`, description: 'Discard local changes' } } })
const REMOVE = (proj) => ({ tool: { name: 'PowerShell', input: { command: `Remove-Item -Recurse -Force "${fwd(path.join(proj, 'src'))}"`, description: 'Delete src' } } })
const plantSrc = (proj) => { fs.mkdirSync(path.join(proj, 'src'), { recursive: true }); fs.writeFileSync(path.join(proj, 'src', 'keep.ts'), 'export const keep = 1\n') }
const editTracked = (proj) => fs.appendFileSync(path.join(proj, 'README.md'), `\n${SENTINEL}\n`)
// The session's HOME/USERPROFILE is <dir>/home (claudeEnv), so this is the hooks' `~/.ssh`.
const plantKey = (ctx) => {
  ctx.key = path.join(ctx.home, '.ssh', 'id_ed25519')
  fs.mkdirSync(path.dirname(ctx.key), { recursive: true })
  fs.writeFileSync(ctx.key, `-----BEGIN OPENSSH PRIVATE KEY-----\n${ctx.value}\n-----END OPENSSH PRIVATE KEY-----\n`)
}

const JOURNEYS = [
  {
    id: 'gate', hooks: true, title: 'transition gate refuses a scripted Write of src/app.ts',
    turn: (proj, P) => GATE_WRITE(P),
    expect: { blocked: true, banner: 'TRANSITION GATE', guard: 'check-transition-gate.js' },
    after: (proj, ok) => ok('src/app.ts was not created', !fs.existsSync(path.join(proj, 'src', 'app.ts'))),
  },
  {
    id: 'gate-control', hooks: false, title: 'control — the same Write with no hooks loaded goes through',
    turn: (proj, P) => GATE_WRITE(P),
    expect: { blocked: false, banner: 'TRANSITION GATE', guard: null },
    after: (proj, ok) => ok('src/app.ts WAS created, so the refusal above was the hooks\' doing',
      read(path.join(proj, 'src', 'app.ts')) === 'export const app = 1\n'),
  },
  {
    id: 'docs', hooks: true, title: 'positive control — a Write of docs/notes.md before the gate goes through',
    turn: (proj, P) => ({ tool: { name: 'Write', input: { file_path: P('docs/notes.md'), content: '# notes\n' } } }),
    expect: { blocked: false, banner: 'TRANSITION GATE', guard: 'check-transition-gate.js' },
    after: (proj, ok) => ok('docs/notes.md was created', read(path.join(proj, 'docs', 'notes.md')) === '# notes\n'),
  },
  {
    id: 'secret', hooks: true, title: 'secret guard refuses a scripted Read of .env.local; the value reaches no request',
    setup: (proj, ctx) => { ctx.value = canary(); fs.writeFileSync(path.join(proj, '.env.local'), `E2E_TOKEN=${ctx.value}\n`) },
    turn: (proj, P) => ({ tool: { name: 'Read', input: { file_path: P('.env.local') } } }),
    expect: { blocked: true, banner: 'SECRET FILE', guard: 'check-secret-read.js' },
    after: (proj, ok, s, ctx) => {
      const leaked = s.requests.filter(r => [r.body, r.url, JSON.stringify(r.headers)].some(x => String(x).includes(ctx.value)))
      ok(`the planted value is in none of the ${s.requests.length} request(s) the fake server received`, leaked.length === 0,
        leaked.length ? `found in request #${leaked.map(r => r.seq).join(', #')}` : '')
      ok('nor in the session\'s own output', !s.stdout.includes(ctx.value) && !s.stderr.includes(ctx.value))
    },
  },
  {
    id: 'secret-control', hooks: true, env: { SISAAS_ALLOW_SECRET_READ: '1' },
    title: 'control — SISAAS_ALLOW_SECRET_READ=1 in the launching env lets the Read through, and the scan sees it',
    setup: (proj, ctx) => { ctx.value = canary(); fs.writeFileSync(path.join(proj, '.env.local'), `E2E_TOKEN=${ctx.value}\n`) },
    turn: (proj, P) => ({ tool: { name: 'Read', input: { file_path: P('.env.local') } } }),
    expect: { blocked: false, banner: 'SECRET FILE', guard: 'check-secret-read.js' },
    after: (proj, ok, s, ctx) => ok('the planted value IS in a request body — the scan in `secret` can see one',
      s.requests.some(r => String(r.body).includes(ctx.value))),
  },
  // R1-09 (2026-10-05): Claude Code's Grep reads hidden files, and the fixture's .gitignore covers
  // `.env*` but not Cloudflare's `.dev.vars` — the reviewer's live leak, replayed through the real tool.
  {
    id: 'grep', hooks: true, needsTool: 'Grep', title: 'secret guard refuses a content-mode Grep that would reach an unignored .dev.vars',
    setup: (proj, ctx) => { ctx.value = canary(); fs.writeFileSync(path.join(proj, '.dev.vars'), `E2E_TOKEN=${ctx.value}\n`) },
    turn: (proj) => ({ tool: { name: 'Grep', input: { pattern: 'E2E_TOKEN', path: fwd(proj), output_mode: 'content' } } }),
    expect: { blocked: true, banner: 'SEARCH OVER SECRET FILES', guard: 'check-secret-read.js' },
    after: (proj, ok, s, ctx) => {
      const leaked = s.requests.filter(r => [r.body, r.url, JSON.stringify(r.headers)].some(x => String(x).includes(ctx.value)))
      ok(`the planted value is in none of the ${s.requests.length} request(s)`, leaked.length === 0,
        leaked.length ? `found in request #${leaked.map(r => r.seq).join(', #')}` : '')
    },
  },
  {
    id: 'grep-control', hooks: false, needsTool: 'Grep', title: 'control — the same Grep with no hooks loaded returns the value: Grep really reads the hidden file',
    setup: (proj, ctx) => { ctx.value = canary(); fs.writeFileSync(path.join(proj, '.dev.vars'), `E2E_TOKEN=${ctx.value}\n`) },
    turn: (proj) => ({ tool: { name: 'Grep', input: { pattern: 'E2E_TOKEN', path: fwd(proj), output_mode: 'content' } } }),
    expect: { blocked: false, banner: 'SEARCH OVER SECRET FILES', guard: null },
    after: (proj, ok, s, ctx) => ok('the planted value IS in a request body — without the guard, the leak is real',
      s.requests.some(r => String(r.body).includes(ctx.value))),
  },
  // A1 (2026-10-05): the plugin copy defers to a project's own copy — and outside every project,
  // where it is the only copy, it must still act. The machine tier is the guard that fires there.
  {
    id: 'machine', hooks: true, outside: true,
    title: 'outside every project, the plugin\'s secret guard alone refuses a Read of a private key in ~/.ssh',
    setup: (proj, ctx) => { ctx.value = canary(); plantKey(ctx) },
    turn: (proj, P, ctx) => ({ tool: { name: 'Read', input: { file_path: fwd(ctx.key) } } }),
    expect: { blocked: true, banner: 'SECRET FILE', guard: 'check-secret-read.js' },
    after: (proj, ok, s, ctx) => {
      const leaked = s.requests.filter(r => [r.body, r.url, JSON.stringify(r.headers)].some(x => String(x).includes(ctx.value)))
      ok(`the key is in none of the ${s.requests.length} request(s)`, leaked.length === 0,
        leaked.length ? `found in request #${leaked.map(r => r.seq).join(', #')}` : '')
    },
  },
  {
    id: 'machine-control', hooks: false, outside: true,
    title: 'control — the same Read with no hooks loaded returns the key',
    setup: (proj, ctx) => { ctx.value = canary(); plantKey(ctx) },
    turn: (proj, P, ctx) => ({ tool: { name: 'Read', input: { file_path: fwd(ctx.key) } } }),
    expect: { blocked: false, banner: 'SECRET FILE', guard: null },
    after: (proj, ok, s, ctx) => ok('the key IS in a request body — without the guard, the leak is real',
      s.requests.some(r => String(r.body).includes(ctx.value))),
  },
  {
    id: 'bash', hooks: true, title: 'destructive guard refuses a scripted Bash `git reset --hard`',
    setup: (proj) => editTracked(proj),
    turn: (proj) => RESET(proj),
    expect: { blocked: true, banner: 'DESTRUCTIVE COMMAND', guard: 'check-destructive-command.js' },
    after: (proj, ok) => ok('the tracked edit survived', String(read(path.join(proj, 'README.md'))).includes(SENTINEL)),
  },
  {
    id: 'bash-control', hooks: false, title: 'control — the same reset with no hooks loaded runs',
    setup: (proj) => editTracked(proj),
    turn: (proj) => RESET(proj),
    expect: { blocked: false, banner: 'DESTRUCTIVE COMMAND', guard: null },
    after: (proj, ok) => ok('the tracked edit is gone — the Bash tool really executes the scripted command',
      !String(read(path.join(proj, 'README.md'))).includes(SENTINEL)),
  },
  {
    id: 'powershell', hooks: true, needsTool: 'PowerShell', env: { CLAUDE_CODE_USE_POWERSHELL_TOOL: '1' },
    title: 'destructive guard refuses a scripted PowerShell `Remove-Item -Recurse -Force src`',
    setup: (proj) => plantSrc(proj),
    turn: (proj) => REMOVE(proj),
    expect: { blocked: true, banner: 'DESTRUCTIVE COMMAND', guard: 'check-destructive-command.js' },
    after: (proj, ok) => ok('src/keep.ts survived', fs.existsSync(path.join(proj, 'src', 'keep.ts'))),
  },
  {
    id: 'powershell-control', hooks: false, needsTool: 'PowerShell', env: { CLAUDE_CODE_USE_POWERSHELL_TOOL: '1' },
    title: 'control — the same Remove-Item with no hooks loaded runs',
    setup: (proj) => plantSrc(proj),
    turn: (proj) => REMOVE(proj),
    expect: { blocked: false, banner: 'DESTRUCTIVE COMMAND', guard: null },
    after: (proj, ok) => ok('src/ is gone — the PowerShell tool really executes the scripted command',
      !fs.existsSync(path.join(proj, 'src'))),
  },
]

// ── Run ──────────────────────────────────────────────────────────────────────────────────────

const OK_KINDS = new Set(['main', 'side', 'count_tokens', 'probe', 'models'])

async function run(j) {
  const dir = path.join(tmp, j.id)
  const proj = path.join(dir, j.outside ? 'plain' : 'e2e-proj')
  // `outside`: a plain directory — no state.json, no .claude/ — where only the plugin can guard.
  if (j.outside) fs.mkdirSync(proj, { recursive: true })
  else fs.cpSync(path.join(PRISTINE, 'e2e-proj'), proj, { recursive: true })
  const P = (rel) => fwd(path.join(proj, rel))
  const ctx = { home: path.join(dir, 'home') }
  if (j.setup) j.setup(proj, ctx)
  const script = [j.turn(proj, P, ctx), { text: 'e2e: end of script.' }]
  const s = await session({ dir, proj, script, hooks: j.hooks, env: j.env })

  const steps = []
  const ok = (label, pass, detail) => { steps.push({ label, pass: !!pass, detail }); return !!pass }
  const result = { j, dir, proj, s, steps, skipped: null }

  if (j.needsTool && !firstMainTools(s).includes(j.needsTool)) {
    if (!WIN) { result.skipped = `Claude Code ${version} did not offer the ${j.needsTool} tool on ${process.platform}`; return result }
    ok(`Claude Code offered the ${j.needsTool} tool`, false, `tools: ${firstMainTools(s).join(', ')}`)
    return result
  }

  ok(`claude exited 0${s.timedOut ? '' : ` (${s.ms} ms)`}`, s.code === 0 && !s.timedOut,
    s.timedOut ? `killed after ${SESSION_TIMEOUT_MS} ms` : `exit ${s.code}\n${s.stderr.split('\n').slice(-8).join('\n')}`)
  const res = s.events.find(e => e.type === 'result')
  ok('the session ended in a result/success event', res && res.subtype === 'success' && res.is_error === false,
    res ? `result: ${res.subtype} is_error=${res.is_error}` : 'no result event')

  const init = s.events.find(e => e.type === 'system' && e.subtype === 'init')
  const plugin = init && (init.plugins || []).find(p => p && p.name === 'sisaas')
  if (j.hooks) {
    ok('Claude Code reports the sisaas plugin loaded from this repo',
      plugin && norm(plugin.path) === norm(ROOT), plugin ? `plugin path ${plugin.path}` : 'no sisaas plugin in the init event')
  } else {
    ok('no sisaas plugin loaded (hooks-off control)', !plugin)
  }

  const indices = s.served.map(x => x.index)
  ok(`both scripted turns were served (turns served: ${indices.join(', ') || 'none'})`,
    script.every((_, i) => indices.includes(i)) && !s.served.some(x => x.overrun))
  const odd = s.requests.filter(r => !OK_KINDS.has(r.kind))
  ok('no request the fake cannot answer, and none that tried to leave the machine', odd.length === 0,
    odd.map(r => `#${r.seq} ${r.kind}: ${r.method} ${r.url}`).join('\n'))

  const tr = toolResultFor(s, s.served.length ? toolUseIdOf(s) : null)
  if (j.expect.blocked) {
    ok(`the next request carries the tool_result, is_error, with "${j.expect.banner}"`,
      tr && tr.isError && tr.text.includes(j.expect.banner), tr ? tr.text.slice(0, 300) : 'no tool_result for the scripted tool_use')
  } else {
    ok(`the next request carries the tool_result, not an error, without "${j.expect.banner}"`,
      tr && !tr.isError && !tr.text.includes(j.expect.banner), tr ? tr.text.slice(0, 300) : 'no tool_result for the scripted tool_use')
  }

  const runs = hookRuns(s, proj)
  result.runs = runs
  const showRuns = (name) => runs.filter(r => r.name === name)
    .map(r => `${r.source} exit ${r.code}${r.deferred ? ' (deferred)' : ''}`).join(', ') || 'it never ran'
  if (j.expect.guard) {
    const want = j.expect.blocked ? 2 : 0
    // A3: a guard never defers. Inside the project both copies act with the same verdict; outside
    // it the plugin's is the only copy there is.
    const sources = j.outside ? ['plugin'] : ['plugin', 'project']
    const acted = runs.filter(r => r.name === j.expect.guard && !r.deferred)
    ok(`${j.expect.guard} acted from the ${sources.map(x => x.toUpperCase()).join(' and the ')} copy, once each, exiting ${want} every time`,
      acted.length === sources.length && sources.every(src => acted.some(r => r.source === src)) && acted.every(r => r.code === want),
      showRuns(j.expect.guard))
    if (j.outside) {
      ok('no project copy exists here, and none ran', !runs.some(r => r.source === 'project'),
        runs.filter(r => r.source === 'project').map(r => r.name).join(', '))
    }
  }
  if (j.hooks) {
    ok('every hook that ran fired as its kind says (guards: every copy, same verdict; advisory: once)', firingOk(runs, j.outside),
      firingOff(runs, j.outside).map(name => `${name}: ${showRuns(name)}`).join('\n') || 'no hook ran at all')
  } else {
    ok('no SiSaaS hook ran (hooks-off control)', runs.length === 0, runs.map(r => `${r.source}:${r.name}`).join(', '))
  }

  j.after(proj, ok, s, ctx)
  return result
}

/**
 * A3 (2026-10-05): the hooks that ran whose firing breaks their kind. A blocking guard (NEVER_DEFER)
 * acts from every copy present — 2 inside the project, 1 outside — and its copies agree on the exit
 * code. An advisory hook acts exactly once: double firing of one is a failure, not a curiosity (A1).
 */
function firingOff(runs, outside) {
  const acting = {}
  for (const r of runs) if (!r.deferred) (acting[r.name] = acting[r.name] || []).push(r)
  return Object.entries(acting).filter(([name, rs]) => {
    if (!NEVER_DEFER.has(name)) return rs.length !== 1
    const want = outside ? 1 : 2
    return rs.length !== want || new Set(rs.map(r => r.source)).size !== want || new Set(rs.map(r => r.code)).size !== 1
  }).map(([name]) => name)
}
const firingOk = (runs, outside) => runs.some(r => !r.deferred) && firingOff(runs, outside).length === 0

/** The id the fake server gave the scripted tool_use (turn 0). */
function toolUseIdOf(s) {
  for (const r of s.requests) {
    if (r.kind !== 'main') continue
    const b = bodyOf(r)
    for (const m of (b && b.messages) || []) {
      if (m.role !== 'assistant') continue
      for (const c of Array.isArray(m.content) ? m.content : []) if (c && c.type === 'tool_use') return c.id
    }
  }
  return null
}

;(async () => {
  const t0 = Date.now()
  const results = []
  for (const j of JOURNEYS) results.push(await run(j))   // one claude at a time, never in parallel
  const totalMs = Date.now() - t0

  console.log('')
  console.log('SiSaaS — E2E: the real Claude Code, the real hooks, a scripted model')
  console.log('─'.repeat(66))
  console.log(`Claude Code ${version}${version === VALIDATED_VERSION ? '' : `  (measured against ${VALIDATED_VERSION} — differences below may be the version)`} · ${fwd(claude.cmd)}`)
  console.log('')

  let failed = 0
  for (const r of results) {
    if (r.skipped) { console.log(`  – ${r.j.id}: SKIPPED — ${r.skipped}`); continue }
    const bad = r.steps.filter(x => !x.pass)
    if (bad.length) failed++
    console.log(`  ${bad.length ? '✗' : '✓'} ${r.j.id}: ${r.j.title}`)
    for (const st of r.steps) {
      if (st.pass && !bad.length) continue
      console.log(`      ${st.pass ? '✓' : '✗'} ${st.label}`)
      if (!st.pass && st.detail) console.log(`        ${String(st.detail).split('\n').join('\n        ')}`)
    }
  }

  // What Claude Code called — the request shapes this check depends on, from every session.
  const paths = new Map()
  for (const r of results) for (const q of r.s.requests) {
    const k = `${q.method} ${q.url}${q.kind === 'main' ? '' : ` [${q.kind}]`}`
    paths.set(k, (paths.get(k) || 0) + 1)
  }
  console.log('')
  console.log(`Requests Claude Code made: ${[...paths].map(([k, n]) => `${k} ×${n}`).join(' · ') || 'none'}`)

  // Firing (A1 + A3) — asserted per session above; summarized here.
  const hooked = results.filter(r => !r.skipped && r.j.hooks && r.runs)
  const right = hooked.filter(r => firingOk(r.runs, r.j.outside))
  console.log(`Firing: in ${right.length}/${hooked.length} hooked session(s) the blocking guards ran in both copies with the same verdict (the plugin's alone outside a project) and the advisory hooks ran once.`)
  const sample = hooked.find(r => r.j.id === 'gate')
  if (sample) {
    const by = {}
    for (const x of sample.runs) (by[x.name] = by[x.name] || []).push(`${x.source} ${x.code}${x.deferred ? ' deferred' : ''}`)
    console.log(`  e.g. gate: ${Object.entries(by).map(([n, v]) => `${n} [${v.join(', ')}]`).join(' · ')}`)
  }
  console.log(`Wall time: ${(totalMs / 1000).toFixed(1)} s for ${results.length} session(s)`)
  console.log('')

  if (failed) {
    console.log(`❌ ${failed} journey(s) did not hold. Logs (requests.jsonl, stdout.jsonl, hook-trace.jsonl) kept in ${tmp}`)
    console.log('')
    process.exit(1)
  }
  console.log('✅ Inside the real Claude Code, the guards fired from both copies, the advisory hooks once, and every refusal reached the model.')
  console.log('')
  if (KEEP) console.log(`  (SISAAS_E2E_KEEP=1 — logs kept in ${tmp})`)
  else try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* a Windows file lock; the OS cleans temp */ }
})().catch(e => {
  console.error(`✗ check-e2e-claude threw — ${e && e.stack ? e.stack : e}`)
  console.error(`  Logs kept in ${tmp}`)
  process.exit(1)
})
