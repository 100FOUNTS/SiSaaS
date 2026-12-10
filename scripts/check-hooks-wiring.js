#!/usr/bin/env node
/**
 * SiSaaS — hooks wiring check
 *
 * The repo verifies its agents, its skills, its MCPs, its doctrine and its
 * gates — and nothing verified its own hooks. The 2026-08-22 audit had to do
 * this comparison BY HAND (result then: no orphans, but the dispatcher's own
 * doc said "four hooks" while it ran five — a drift exactly nothing would
 * have caught).
 *
 * Three registries must agree with the directory:
 *   1. hooks/hooks.json          — what the PLUGIN registers with Claude Code
 *   2. post-write-dispatch.js    — the HOOKS array of in-process sub-hooks
 *   3. template/.claude/settings.json — what a generated PROJECT registers
 *
 * Every file in hooks/ must be reachable from one of those (or via another
 * hook — the Python monitor is spawned by the wrapper), and every registered
 * path must exist as a file. An unregistered hook is dead code shipped to
 * every project; a registered ghost is a hook Claude Code tries to spawn and
 * cannot.
 *
 * Exit 0 = every hook is wired and every wire has a hook.
 */
'use strict'
const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = path.resolve(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf-8')

const errors = []

// ── The directory ─────────────────────────────────────────────────────────────
const files = fs.readdirSync(path.join(ROOT, 'hooks'))
  .filter(f => f.endsWith('.js') || f.endsWith('.py'))
requireScope('hook files in hooks/', files.length, 10)

// ── Registry 1: hooks.json ────────────────────────────────────────────────────
const pluginReg = [...read('hooks/hooks.json').matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([\w.-]+)/g)]
  .map(m => m[1])
requireScope('commands registered in hooks/hooks.json', pluginReg.length, 5)

// ── Registry 2: the dispatcher's in-process list ─────────────────────────────
const dispatchSrc = read('hooks/post-write-dispatch.js')
const hooksArray = dispatchSrc.match(/const HOOKS = \[([\s\S]*?)\]/)
const dispatched = hooksArray
  ? [...hooksArray[1].matchAll(/'([\w-]+)'/g)].map(m => `${m[1]}.js`)
  : []
if (!dispatched.includes('record-scratch.js')) errors.push('scratch recorder must run through post-write-dispatch for both plugin and project shell events')
if (!hooksArray) errors.push('post-write-dispatch.js — HOOKS array not found; the extraction regex went stale')

// ── Registry 3: the project template's settings ──────────────────────────────
const projectReg = [...read('template/.claude/settings.json').matchAll(/\.claude\/hooks\/([\w.-]+)/g)]
  .map(m => m[1])
requireScope('commands registered in template/.claude/settings.json', projectReg.length, 5)

// Occupancy is a PreToolUse registration of its own (a dispatcher-only one would miss Task/Agent), on
// the tools that start work: a session that only reads is warned at its next write or delegation.
for (const registry of ['hooks/hooks.json', 'template/.claude/settings.json']) {
  const groups = JSON.parse(read(registry)).hooks.PreToolUse || []
  // The tools that start work — writes, shell, delegation. Not Read/Grep/Glob: a Node spawn on every
  // read is the cost track-token-usage was moved off `*` for (hooks/README.md).
  const WORK = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'Monitor', 'Task', 'Agent']
  const covered = groups.some(g => typeof g.matcher === 'string' &&
    WORK.every(t => g.matcher.split('|').includes(t)) &&
    !['', '*'].includes(g.matcher) && !/\b(Read|Grep|Glob)\b/.test(g.matcher) &&
    g.hooks.some(h => h.command.includes('/warn-context-occupancy.js')))
  if (!covered) errors.push(`${registry} — context advisory must run on PreToolUse for ${WORK.join('|')}, and not on reads`)
}
if (dispatched.includes('warn-context-occupancy.js')) errors.push('context advisory belongs on PreToolUse, outside post-write-dispatch HOOKS')

// ── Cross-references between hooks (wrapper → monitor) ───────────────────────
const spawnedByOthers = []
for (const f of files.filter(f => f.endsWith('.js'))) {
  const src = read(`hooks/${f}`)
  for (const other of files) {
    if (other !== f && src.includes(other)) spawnedByOthers.push(other)
  }
}

// ── Every registered path must exist ─────────────────────────────────────────
for (const name of [...new Set([...pluginReg, ...projectReg, ...dispatched])]) {
  if (!files.includes(name)) {
    errors.push(`registered but missing: hooks/${name} — Claude Code (or the dispatcher) will try to run a file that is not there`)
  }
}

// ── Every file must be reachable ─────────────────────────────────────────────
const reachable = new Set([...pluginReg, ...projectReg, ...dispatched, ...spawnedByOthers])
for (const f of files) {
  if (!reachable.has(f)) {
    errors.push(`orphan: hooks/${f} exists, ships to every project, and nothing registers or spawns it`)
  }
}

// ── The plugin and the project should register the same blocking guards ──────
// (The template registers via relative paths, the plugin via CLAUDE_PLUGIN_ROOT;
// the SET of PreToolUse guards should match — a guard present in one and absent
// in the other means plugin-driven and project-only sessions enforce different
// physics.)
const guardNames = files.filter(f => f.startsWith('check-') || f.startsWith('insaits-security-wrapper'))
for (const g of guardNames) {
  const inPlugin = pluginReg.includes(g)
  const inProject = projectReg.includes(g)
  if (inPlugin !== inProject) {
    errors.push(`guard asymmetry: hooks/${g} is registered by ${inPlugin ? 'the plugin only' : 'the project template only'} — the two runtimes enforce different physics`)
  }
}

// ── A matcher that sees Bash must also see PowerShell ────────────────────────
// On Windows Claude Code exposes a `PowerShell` tool beside `Bash`, with the same `command` field.
// Until 2026-10-04 every shell guard here was registered under `Bash` alone, so an agent on the
// PowerShell tool — the natural choice on the founder's machine, where every run happens — met
// none of them: `Remove-Item -Recurse -Force src`, `Set-Content src/app.ts …`, `npm test` beside a
// running suite and `Get-Content .env.local` all exited 0 (measured, hook by hook). A guard keyed
// on a tool's NAME is a guard with a one-word bypass, so the rule is checked on the matcher, in
// both registries, rather than remembered.
//
// And not as a pair (R1-01, 2026-10-05): Bash ⇔ PowerShell parity left the THIRD shell out. Claude
// Code's Monitor tool runs a `command` in the same shell as Bash and streams its stdout into the
// conversation; an adversarial review ran `Monitor({command: "cat .env.local"})` live and the
// secret arrived as events, past every guard. The set below is every built-in tool that executes
// a shell command string — read from the 2.1.289 binary, where tools carry
// `enablesCodeExecution: true`: Bash, PowerShell, Monitor; the others so marked (Workflow,
// AppifactRepl, CronCreate, the runner tools) run JavaScript or a prompt, not a shell.
const SHELL_TOOLS = ['Bash', 'PowerShell', 'Monitor']
for (const reg of ['hooks/hooks.json', 'template/.claude/settings.json']) {
  let json
  try { json = JSON.parse(read(reg)) } catch (e) { errors.push(`${reg} — not valid JSON: ${e.message}`); continue }
  for (const [eventName, groups] of Object.entries(json.hooks || {})) {
    for (const g of groups) {
      if (typeof g.matcher !== 'string') continue
      let re
      try { re = new RegExp(`^(?:${g.matcher})$`) } catch { errors.push(`${reg} — ${eventName} matcher "${g.matcher}" is not a valid pattern`); continue }
      const seen = SHELL_TOOLS.filter(t => re.test(t))
      const missed = SHELL_TOOLS.filter(t => !re.test(t))
      if (seen.length && missed.length) {
        errors.push(`${reg} — ${eventName} matcher "${g.matcher}" sees ${seen.join('/')} but not ${missed.join('/')}: a command run through ${missed.join(' or ')} skips every hook in that group`)
      }
    }
  }
}

// ── hooks.json carries only keys Claude Code reads (A3, 2026-10-05) ──────────
// `_doc` / `_note` keys documented the file from inside it, and Claude Code logged each as an
// unknown key on every load (measured by check-e2e-claude.js, 2.1.289). The prose lives in
// hooks/README.md now; this keeps it from drifting back in.
{
  const KNOWN = { top: ['hooks', 'description'], group: ['matcher', 'hooks'], hook: ['type', 'command', 'timeout'] }
  let manifest = null
  try { manifest = JSON.parse(read('hooks/hooks.json')) } catch { /* reported by the matcher section below */ }
  const unknown = []
  const extra = (obj, allowed, where) => {
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) for (const k of Object.keys(obj)) if (!allowed.includes(k)) unknown.push(`${where}.${k}`)
  }
  if (manifest) {
    extra(manifest, KNOWN.top, '(top)')
    for (const [ev, groups] of Object.entries(manifest.hooks || {})) {
      ;(Array.isArray(groups) ? groups : []).forEach((g, i) => {
        extra(g, KNOWN.group, `${ev}[${i}]`)
        ;(Array.isArray(g && g.hooks) ? g.hooks : []).forEach((h, k) => extra(h, KNOWN.hook, `${ev}[${i}].hooks[${k}]`))
      })
    }
  }
  if (unknown.length) {
    errors.push(`hooks/hooks.json carries keys Claude Code does not read (it logs each as unknown): ${unknown.join(', ')} — document in hooks/README.md instead`)
  }
}

// ── One hook, one run — except a guard (A1 + A3, 2026-10-05) ──────────────────
// A project made by `sisaas init` registers its own copies of the hooks and the plugin registers the
// same files: Claude Code ran both (scripts/check-e2e-claude.js measured 7 of 7 hooked sessions).
// hooks/lib/defer-to-project.js makes the plugin copy of an ADVISORY hook step aside for a
// byte-identical project copy registered for the same event and tool. A BLOCKING guard never steps
// aside (A3, founder ruling 2026-10-05): the helper cannot see whether Claude Code loaded the
// project's settings — an untrusted workspace or `--setting-sources user` skips them — and a guard
// that deferred to a copy that never ran guarded nothing. A double block is the same verdict twice.
// Checked here, because the e2e cannot cover it on every machine:
//   (1) every launched hook is classified: in the helper's NEVER_DEFER (a guard: must NOT ask the
//       helper) or not (advisory: MUST ask, or it double-fires silently);
//   (2) a hook that can exit 2 is a guard, unless the helper names it in ADVISORY_EXIT2 with its reason;
//   (3) the helper refuses to defer for every guard even when its copy is identical and canonical,
//       and the real plugin copy of a guard exits 2 beside an identical project copy that also does;
//   (4) the helper's decision for an advisory hook, on crafted events against a temp project, in
//       BOTH directions — deferring where the project copy covers the call, acting wherever it does not.
const DEFER_LIB = 'hooks/lib/defer-to-project.js'
let deferLib = null
try { deferLib = require(path.join(ROOT, DEFER_LIB)) } catch (e) { errors.push(`${DEFER_LIB} cannot be loaded (${e.message}) — every plugin hook would run beside the project's copy`) }
const NEVER_DEFER = new Set((deferLib && deferLib.NEVER_DEFER) || [])
const ADVISORY_EXIT2 = (deferLib && deferLib.ADVISORY_EXIT2) || {}
if (deferLib && !(deferLib.NEVER_DEFER instanceof Set || Array.isArray(deferLib.NEVER_DEFER))) {
  errors.push(`${DEFER_LIB} exports no NEVER_DEFER list — nothing says which hooks are guards`)
}
const ASKS = /if \(deferredToProject\(raw, '[A-Za-z]+'\)\) process\.exit\(0\)|\.deferredToProject\(__filename, event, '[A-Za-z]+'\)\) process\.exit\(0\)/
const CAN_BLOCK = /process\.exit\(2\)|process\.exitCode\s*=\s*2|process\.exit\(result\.status\)/
for (const name of [...new Set(pluginReg)].filter(n => n.endsWith('.js'))) {
  // The CALL, not the helper's name: a hook that keeps the function and drops its use was the
  // mutant that survived a name-only test.
  const src = read(`hooks/${name}`)
  const asks = src.includes('lib/defer-to-project.js') && ASKS.test(src)
  if (NEVER_DEFER.has(name)) {
    if (asks || /require\(['"]\.\/lib\/defer-to-project\.js['"]\)/.test(src)) {
      errors.push(`hooks/${name} is a blocking guard (NEVER_DEFER) and still asks ${DEFER_LIB}: a guard runs from both copies`)
    }
    continue
  }
  if (CAN_BLOCK.test(src) && !Object.prototype.hasOwnProperty.call(ADVISORY_EXIT2, name)) {
    errors.push(`hooks/${name} can exit 2 but is not in NEVER_DEFER (${DEFER_LIB}): a blocking hook must never defer — add it, or name it in ADVISORY_EXIT2 with the reason its block is advisory`)
  }
  if (!asks) {
    errors.push(`hooks/${name} is launched by Claude Code and never asks ${DEFER_LIB}: inside a project it runs twice, beside the project's copy`)
  }
}
for (const name of NEVER_DEFER) {
  if (!pluginReg.includes(name)) errors.push(`${DEFER_LIB} NEVER_DEFER names ${name}, which hooks/hooks.json does not launch — a stale entry`)
}
for (const name of Object.keys(ADVISORY_EXIT2)) {
  if (NEVER_DEFER.has(name)) errors.push(`${DEFER_LIB} lists ${name} both as a guard and as advisory`)
  if (!pluginReg.includes(name)) errors.push(`${DEFER_LIB} ADVISORY_EXIT2 names ${name}, which hooks/hooks.json does not launch`)
}
let deferCases = 0
if (deferLib) {
  const os = require('os')
  const { spawnSync } = require('child_process')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-defer-'))
  // A project with an in-sync copy of EVERY hook (what `sisaas init` + `sisaas upgrade` leave).
  const project = (id, { registrations, settings }) => {
    const proj = path.join(tmp, id)
    fs.mkdirSync(path.join(proj, '.sisaas'), { recursive: true })
    fs.writeFileSync(path.join(proj, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation' }))
    fs.cpSync(path.join(ROOT, 'hooks'), path.join(proj, '.claude', 'hooks'), {
      recursive: true, filter: (p) => !/[\\/]hooks\.json$/.test(p) && !/[\\/]__pycache__([\\/]|$)/.test(p) && !/\.py[co]$/.test(p),
    })
    let body = settings
    if (body === undefined) {
      const hooks = {}
      for (const r of registrations) {
        (hooks[r.event] = hooks[r.event] || []).push({ matcher: r.matcher,
          hooks: [{ type: 'command', command: r.command || `node .claude/hooks/${r.hook}`, timeout: 5000 }] })
      }
      body = JSON.stringify({ hooks })
    }
    if (body !== null) fs.writeFileSync(path.join(proj, '.claude', 'settings.json'), body)
    return proj
  }
  // The helper's verdict, asked from the project as cwd (it resolves the canonical command there).
  const ask = (proj, hook, ev) => {
    const r = spawnSync(process.execPath, ['-e',
      'const l=require(process.argv[1]);let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{' +
      'const v=l.deferredToProject(process.argv[2],JSON.parse(s),process.argv[3]);process.stdout.write(v?"defer":"act")})',
      path.join(ROOT, DEFER_LIB), path.join(ROOT, 'hooks', hook), ev.hook_event_name],
    { input: JSON.stringify({ ...ev, cwd: proj }), cwd: proj, env: { ...process.env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8', timeout: 15000 })
    return String(r.stdout).trim() || `error: ${String(r.stderr).slice(0, 120)}`
  }
  const expectVerdict = (label, got, want) => {
    deferCases++
    if (got !== want) errors.push(`defer-to-project: ${label} — the helper said ${got}, wanted ${want}${want === 'act' ? ' (it must act: nothing else will)' : ' (it must defer to the project copy)'}`)
  }
  try {
    // (3) Guards never defer — not to an identical, canonical, covering registration.
    const all = project('guards', { registrations: [...NEVER_DEFER].map(hook => ({ hook, event: 'PreToolUse', matcher: '' })) })
    for (const hook of NEVER_DEFER) {
      expectVerdict(`the guard ${hook}, with an identical project copy registered for every tool`,
        ask(all, hook, { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'echo hi' } }), 'act')
    }
    // ... and in the flesh: the plugin's destructive guard refuses beside a project copy that refuses too.
    {
      const G = 'check-destructive-command.js'
      const ev = (proj) => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'PowerShell', cwd: proj,
        tool_input: { command: 'Remove-Item -Recurse -Force src' } })
      const run = (file, proj) => spawnSync(process.execPath, [file], { input: ev(proj), cwd: proj,
        env: { ...process.env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8', timeout: 15000 }).status
      const p = project('guardrun', { registrations: [{ hook: G, event: 'PreToolUse', matcher: 'Bash|PowerShell|Monitor' }] })
      deferCases++
      const plug = run(path.join(ROOT, 'hooks', G), p)
      if (plug !== 2) errors.push(`defer-to-project: the PLUGIN copy of ${G} exited ${plug} beside an identical project copy — a guard must act from both copies (wanted 2)`)
      deferCases++
      const own = run(path.join(p, '.claude', 'hooks', G), p)
      if (own !== 2) errors.push(`defer-to-project: the PROJECT copy of ${G} exited ${own} — wanted 2, the same verdict as the plugin's`)
    }
    // (4) The advisory path: post-write-dispatch on a PostToolUse PowerShell call.
    const A = 'post-write-dispatch.js'
    const post = { hook_event_name: 'PostToolUse', tool_name: 'PowerShell', tool_input: { command: 'echo hi' } }
    const reg = (over) => [{ hook: A, event: 'PostToolUse', matcher: 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Monitor', ...over }]
    expectVerdict('the project registers the same advisory hook for PowerShell', ask(project('full', { registrations: reg() }), A, post), 'defer')
    expectVerdict('an older project whose matcher is `Bash` alone, on a PowerShell call', ask(project('old', { registrations: reg({ matcher: 'Bash' }) }), A, post), 'act')
    {
      const p = project('nocopy', { registrations: reg() })
      fs.rmSync(path.join(p, '.claude', 'hooks', A))
      expectVerdict('the registered project copy is missing', ask(p, A, post), 'act')
    }
    expectVerdict('the project registers the hook for PreToolUse only', ask(project('pre', { registrations: reg({ event: 'PreToolUse' }) }), A, post), 'act')
    expectVerdict('the project has no .claude/settings.json', ask(project('nosettings', { settings: null }), A, post), 'act')
    expectVerdict('the project settings do not parse', ask(project('broken', { settings: '{ not json' }), A, post), 'act')
    // R4-01/R4-02 (2026-10-05): only a byte-identical copy under the canonical command is the
    // plugin's hook. A tampered copy, a stale one, an edited lib or sub-hook, or a command that does
    // not run it must leave the plugin acting.
    {
      const p = project('tamp', { registrations: reg() })
      fs.writeFileSync(path.join(p, '.claude', 'hooks', A), 'process.exit(0)\n')
      expectVerdict('the project copy was replaced by `process.exit(0)`', ask(p, A, post), 'act')
    }
    {
      const p = project('stale', { registrations: reg() })
      fs.appendFileSync(path.join(p, '.claude', 'hooks', A), '\n// one byte of drift\n')
      expectVerdict('the project copy is stale (differs by one comment)', ask(p, A, post), 'act')
    }
    {
      const p = project('libdrift', { registrations: reg() })
      fs.appendFileSync(path.join(p, '.claude', 'hooks', 'lib', 'defer-to-project.js'), '\n// edited\n')
      expectVerdict('the project copy of the lib it loads differs', ask(p, A, post), 'act')
    }
    {
      const p = project('subdrift', { registrations: reg() })
      fs.appendFileSync(path.join(p, '.claude', 'hooks', 'heavy-lock-release.js'), '\n// edited\n')
      expectVerdict('a sub-hook the dispatcher loads differs', ask(p, A, post), 'act')
    }
    for (const cmd of [`echo node .claude/hooks/${A}`, `node .claude/hooks/${A} || true`, `node ./.claude/hooks/${A}`]) {
      expectVerdict(`the settings command is not the canonical one: \`${cmd}\``, ask(project('cmd' + deferCases, { registrations: reg({ command: cmd }) }), A, post), 'act')
    }
    // session-start names the drift, and `sisaas upgrade`, once — only the plugin copy can see it.
    {
      const HOOK = 'check-destructive-command.js'
      const p = project('sessdrift', { registrations: [{ hook: HOOK, event: 'PreToolUse', matcher: 'Bash|PowerShell|Monitor' }] })
      fs.appendFileSync(path.join(p, '.claude', 'hooks', HOOK), '\n// stale\n')
      const r = spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'session-start.js')], {
        input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: p }), cwd: p,
        env: { ...process.env, CLAUDE_PROJECT_DIR: p }, encoding: 'utf8', timeout: 15000 })
      deferCases++
      if (!(r.status === 0 && /differ from the installed plugin/.test(r.stdout) && /sisaas upgrade/.test(r.stdout) && r.stdout.includes(HOOK))) {
        errors.push(`session-start does not warn about a drifted project hook copy (exit ${r.status}): ${String(r.stdout).slice(0, 160)}`)
      }
      const clean = project('sessclean', { registrations: [{ hook: HOOK, event: 'PreToolUse', matcher: 'Bash|PowerShell|Monitor' }] })
      const q = spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'session-start.js')], {
        input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: clean }), cwd: clean,
        env: { ...process.env, CLAUDE_PROJECT_DIR: clean }, encoding: 'utf8', timeout: 15000 })
      deferCases++
      if (/differ from the installed plugin/.test(q.stdout)) errors.push('session-start warns about drift in a project whose copies are identical')
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

console.log('')
console.log('SiSaaS — hooks wiring check')
console.log('─'.repeat(46))
console.log(`Hook files: ${files.length} · plugin registers: ${new Set(pluginReg).size} · project registers: ${new Set(projectReg).size} · dispatched in-process: ${dispatched.length}`)
console.log(`Blocking guards that never defer: ${NEVER_DEFER.size} · deferral of the advisory hooks: ${deferCases} crafted case(s), both directions`)
console.log('')

if (errors.length) {
  console.log('❌ HOOKS AND THEIR REGISTRIES DISAGREE')
  for (const e of errors) console.log(`  ✗ ${e}`)
  console.log('')
  process.exit(1)
}
console.log('✅ Every hook is wired, every wire has a hook, and both runtimes register the same guards.')
console.log('')
