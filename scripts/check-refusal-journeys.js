#!/usr/bin/env node
// Refusal journeys — blocked → run the continuation the message names → resolved.
//
// gentle-ai v4.0.0's maintainer, on the defect behind the rule SiSaaS adopted from them: "There
// was a message telling you 'to get out of this, run this command'. There were tests. They
// verified the message was emitted, with its exact text. All green. Nobody had ever run the
// command the message named." The rule: A MESSAGE MAY NAME A COMMAND ONLY IF RUNNING THAT COMMAND
// RESOLVES THE BLOCK. `check-refusals.js` proves every refusal names something, and
// `check-named-commands.js` that what it names exists. Neither can prove it WORKS — a command can
// exist, parse, run, and leave the block exactly where it was. Only running it can. So each journey
// here drives the real hook (a stdin event, as Claude Code sends it) or the BUILT CLI in a temp
// fixture, and asserts three steps:
//
//   1. blocked   — the exit code refuses, and the message names its way out;
//   2. continue  — that way out, EXTRACTED FROM THE MESSAGE TEXT (never retyped here: a journey
//                  that runs its own idea of the command proves nothing about the message), with
//                  only its placeholders filled the way an operator would (`<id>` → the story);
//   3. resolved  — the original action, repeated exactly, now passes.
//
// Input-correction journeys are explicitly `by-design`: invalid input cannot become valid
// through a state change. They run the printed corrected invocation, verify its persisted
// result, and require the unchanged invalid invocation to remain refused. They do NOT claim
// that retrying unchanged invalid input passes.
//
// Each initial block is classified the way gentle-ai's bench does — in-band (the message names a
// runnable continuation and running it resolved the block), out-of-band (the way out is a human
// act no command performs; it was performed, and it resolved the block), dead-end (what the
// message named did not resolve it). A dead end fails this check; there is no composite score.
//
// Found by this file the day it was written (2026-10-04), each one red here before its fix:
//   · check-spec-freeze.js read `list.stories` only, while `sisaas story start` (and
//     check-leader-idle.js) read a bare-array feature_list.json too: with an array the hook
//     refused with SPEC FREEZE, named `sisaas story start <id>`, the command succeeded — and the
//     same write was refused again. A message naming a command that resolves nothing.
//   · `readState()` told a v2 project to `git checkout -- state.json`; the file is
//     `.sisaas/state.json` there, so the command it named failed with "pathspec did not match".
//
// Exit 0 = every journey reached `resolved` | Exit 1 = a journey did not (or a fixture threw)

'use strict'
const { spawnSync, execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { readReceipts } = require('../template/.sisaas/scripts/lib/receipts.cjs')
const { mentionsIn } = require('./lib/cli-surface')

const root = path.join(__dirname, '..')
const CLI = path.join(root, 'cli', 'dist', 'index.js')
const HOOKS = path.join(root, 'hooks')
const WIN = process.platform === 'win32'

if (!fs.existsSync(CLI)) {
  console.error('✗ cli/dist/index.js missing — run `npm run build` in cli/ first')
  process.exit(1)
}
// The smoke's stale-bundle guard, copied (scripts here are standalone): a bundle older than its
// sources passes every journey below while testing last week's code.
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
  if (newest(path.join(root, 'cli', 'src')) > fs.statSync(CLI).mtimeMs) {
    console.error('✗ cli/dist/index.js is OLDER than cli/src — the bundle does not contain your change')
    console.error('  Re-run `npm run build` in cli/ and READ its output (the types can succeed while the bundle fails).')
    process.exit(1)
  }
}

const PROJECT_CHECKS = require('./lib/project-checks').PROJECT_CHECKS

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-journeys-'))
const fakeHome = path.join(tmp, 'home')
fs.mkdirSync(fakeHome, { recursive: true })

// The environment every hook, CLI and git call runs under — the same isolation as
// check-review-assess.js: an empty HOME (no installed plugin to drift from, no machine
// credentials, no global git config), no system git config (autocrlf), no colour. And none of
// the escape hatches: a journey that passes because the developer's shell exported
// SISAAS_ALLOW_SHELL_WRITE=1 has run nothing.
const ENV = {
  ...process.env,
  HOME: fakeHome,
  USERPROFILE: fakeHome,
  XDG_CONFIG_HOME: path.join(fakeHome, '.config'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  FORCE_COLOR: '0',
  NO_COLOR: '1',
}
for (const k of ['SISAAS_ALLOW_SHELL_WRITE', 'SISAAS_ALLOW_SECRET_READ', 'SISAAS_HEAVY_LOCK']) delete ENV[k]

// ── Runners ──────────────────────────────────────────────────────────────────────────────────

function hook(name, event, cwd) {
  const r = spawnSync(process.execPath, [path.join(HOOKS, name)], {
    cwd, input: JSON.stringify(event), encoding: 'utf8', env: ENV, timeout: 60_000,
  })
  return { code: r.status === null ? 1 : r.status, out: (r.stdout || '') + (r.stderr || '') }
}

function cli(args, cwd) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: ENV, timeout: 120_000 })
  return { code: r.status === null ? 1 : r.status, stdout: r.stdout || '', out: (r.stdout || '') + (r.stderr || '') }
}

/** bash — Git Bash on Windows (found through git itself when not on PATH), /bin/bash elsewhere. */
const BASH = (() => {
  if (spawnSync('bash', ['-c', 'exit 0'], { env: ENV }).status === 0) return 'bash'
  if (WIN) {
    try {
      const exec = execFileSync('git', ['--exec-path'], { encoding: 'utf8', env: ENV }).trim()
      const candidate = path.resolve(exec, '..', '..', '..', 'bin', 'bash.exe')
      if (fs.existsSync(candidate)) return candidate
    } catch { /* below */ }
  }
  return null
})()

function bash(command, cwd) {
  if (!BASH) return { code: 127, out: 'no bash on this machine' }
  const r = spawnSync(BASH, ['-c', command], { cwd, encoding: 'utf8', env: ENV, timeout: 60_000 })
  return { code: r.status === null ? 1 : r.status, out: (r.stdout || '') + (r.stderr || '') }
}

const g = (dir, args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: ENV, stdio: ['ignore', 'pipe', 'pipe'] }).trim()

function write(dir, rel, content) {
  const full = path.join(dir, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

function repo(name, state) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(dir, { recursive: true })
  g(dir, ['init', '-q', '-b', 'main'])
  g(dir, ['config', 'user.name', 'journey-fixture'])
  g(dir, ['config', 'user.email', 'fixture@example.com'])
  g(dir, ['config', 'commit.gpgsign', 'false'])
  if (state) write(dir, '.sisaas/state.json', JSON.stringify(state, null, 2) + '\n')
  return dir
}

function commit(dir, msg) {
  g(dir, ['add', '-A'])
  g(dir, ['commit', '-q', '-m', msg])
  return g(dir, ['rev-parse', 'HEAD'])
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

/**
 * The first `sisaas …` command in `text` whose words start with `prefix`, as argv for the CLI,
 * with its placeholders filled by `fill` — the operator's part, and nothing else.
 */
function namedSisaas(text, prefix, fill = {}) {
  for (const m of mentionsIn(text)) {
    const words = m.tokens.map(t => (t.quoted ? t.w.slice(1, -1) : t.w))
    if (prefix.every((p, i) => words[i] === p)) {
      return words.map(w => {
        let v = w
        for (const [k, val] of Object.entries(fill)) v = v.split(k).join(val)
        return v
      })
    }
  }
  return null
}

// ── The record ───────────────────────────────────────────────────────────────────────────────

const journeys = []   // { name, cls, ok, steps: [{ step, ok, detail }] }

function journey(name, fn) {
  const j = { name, cls: null, steps: [] }
  const step = (label, ok, detail) => { j.steps.push({ label, ok: !!ok, detail }); return !!ok }
  try { fn(step, (cls) => { j.cls = cls }) } catch (e) {
    j.steps.push({ label: 'the fixture threw — the rest of this journey was not checked', ok: false,
      detail: e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n      ') : String(e) })
  }
  j.ok = j.steps.length > 0 && j.steps.every(s => s.ok)
  // A journey that named its way out and did not get through it is a dead end, whatever the
  // message promised. One that failed before naming anything never reached the question.
  if (!j.ok) j.cls = j.cls ? 'dead-end' : 'not reached'
  journeys.push(j)
}

const excerpt = (out, n = 12) => out.split('\n').filter(l => l.trim() && !/[█╗╔╚╝]/.test(l)).slice(0, n).join('\n      ')

/** A project in the implementation phase, the shape every write guard arms on — with its src/. */
function project(name, extra = {}) {
  const dir = repo(name, { project: name, current_phase: 'implementation', ...extra })
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  return dir
}

try {
  for (const shape of ['array', 'stories', 'features']) {
    journey(`story outcome: diagnosed partial/blocked (${shape})`, (step, classify) => {
      const P = project(`outcome-${shape}`)
      const file = path.join(P, 'specs/feature_list.json')
      const stories = [{ id: 'FIX-1', status: 'in_progress' }, { id: 'OLD-1', status: 'blocked', blocked_note: 'legacy' }]
      write(P, 'specs/feature_list.json', JSON.stringify(shape === 'array' ? stories : { [shape]: stories, keep: true }))
      const before = fs.readFileSync(file, 'utf8')
      const args = ['story', 'outcome', 'FIX-1', 'partial']
      const blocked = cli(args, P)
      step('missing diagnosis refuses without writing', blocked.code === 1 && fs.readFileSync(file, 'utf8') === before, blocked.out)
      const named = namedSisaas(blocked.out, ['story', 'outcome'], { '<cause>': 'wrong_test', '<evidence>': 'assertion contradicts approved spec' })
      if (!step('names exact corrected invocation', named, blocked.out)) return
      classify('by-design')
      const corrected = cli(named, P)
      step('printed retry succeeds', corrected.code === 0, corrected.out)
      const read = () => { const r = readJson(file); return (Array.isArray(r) ? r : r[shape])[0] }
      step('diagnosis persists', read().status === 'partial' && read().outcome_cause === 'wrong_test' && read().outcome_evidence === 'assertion contradicts approved spec', JSON.stringify(read()))
      const status = cli(['status', '--json'], P)
      step('status exposes cause and legacy states load', status.code === 0 && status.out.includes('wrong_test') && status.out.includes('assertion contradicts approved spec'), status.out)
      step('human status exposes cause', cli(['status'], P).out.includes('wrong_test'), 'cause absent')
      step('unchanged invalid input remains refused', cli(args, P).code === 1, 'accepted missing cause')
      for (const outcome of ['partial', 'blocked']) {
        for (const extra of [[], ['--cause', 'other', '--evidence', 'test'], ['--cause', 'environment', '--evidence', '   '], ['--cause', 'environment', '--evidence', 'two\nlines']]) {
          const snapshot = fs.readFileSync(file, 'utf8')
          step(`${outcome} rejects invalid diagnosis ${JSON.stringify(extra)}`, cli(['story', 'outcome', 'FIX-1', outcome, ...extra], P).code === 1 && fs.readFileSync(file, 'utf8') === snapshot, 'invalid diagnosis accepted or wrote state')
        }
      }
      for (const cause of ['wrong_test', 'wrong_hypothesis', 'missing_context', 'environment', 'real_blocker']) {
        step(`blocked accepts ${cause}`, cli(['story', 'outcome', 'FIX-1', 'blocked', '--cause', cause, '--evidence', 'observed failure'], P).code === 0 && read().outcome_cause === cause && read().blocked_note === 'observed failure', JSON.stringify(read()))
      }
      step('story list keeps diagnosed blocked stories in its blocked section', /Blocked[^]*FIX-1/.test(cli(['story', 'list'], P).out), cli(['story', 'list'], P).out)
    })
  }
  // ═══ 1. check-bash-write — the shell-write hatch, in both shells ════════════════════════
  journey('check-bash-write (Bash): echo x > src/a.ts', (step, classify) => {
    const P = project('bash-write')
    const ev = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: P })
    const blocked = hook('check-bash-write.js', ev('echo x > src/a.ts'), P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const line = blocked.out.split('\n').map(l => l.trim()).find(l => l.startsWith('SISAAS_ALLOW_SHELL_WRITE=1 '))
    if (!step('the message names the `SISAAS_ALLOW_SHELL_WRITE=1 <cmd>` form', line, excerpt(blocked.out, 30))) return
    classify('in-band')
    const again = hook('check-bash-write.js', ev(line), P)
    step(`continue — the hook admits exactly "${line}"`, again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
    const ran = bash(line, P)
    step('resolved — the named command, run in bash, writes src/a.ts', ran.code === 0 && fs.existsSync(path.join(P, 'src', 'a.ts')), `exit ${ran.code} ${ran.out}`)
  })

  journey('check-bash-write (PowerShell): Set-Content src/b.ts', (step, classify) => {
    const P = project('bash-write-ps')
    const ev = (command) => ({ tool_name: 'PowerShell', tool_input: { command }, cwd: P })
    const blocked = hook('check-bash-write.js', ev("Set-Content src/b.ts 'x'"), P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    // PowerShell's own form: a `VAR=1` prefix is not PowerShell syntax.
    const line = blocked.out.split('\n').map(l => l.trim()).find(l => l.startsWith('$env:SISAAS_ALLOW_SHELL_WRITE=1;'))
    if (!step('the message names the PowerShell form `$env:SISAAS_ALLOW_SHELL_WRITE=1; <cmd>`', line, excerpt(blocked.out, 30))) return
    classify('in-band')
    const again = hook('check-bash-write.js', ev(line), P)
    step(`resolved — the hook admits exactly "${line}"`, again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
  })

  // ═══ 2. check-secret-read — `cat .env.local` → `sisaas keys check <NAME>` ════════════════
  journey('check-secret-read: cat .env.local', (step, classify) => {
    const P = project('secret-read')
    // A credential SHAPE assembled at runtime, so this file never carries one literally.
    const planted = ['sk', 'test', 'J0urn3yPl4nt3dV4lu3Xq9'].join('_')
    write(P, '.env.local', `STRIPE_SECRET_KEY=${planted}\n`)
    const blocked = hook('check-secret-read.js', { tool_name: 'Bash', tool_input: { command: 'cat .env.local' }, cwd: P }, P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const argv = namedSisaas(blocked.out, ['keys', 'check'], { '<NAME>': 'STRIPE_SECRET_KEY' })
    if (!step('the message names `sisaas keys check <NAME>`', argv && argv.includes('STRIPE_SECRET_KEY'), excerpt(blocked.out, 30))) return
    classify('in-band')
    const r = cli(argv, P)
    step(`resolved — \`sisaas ${argv.join(' ')}\` exits 0 and prints "set"`, r.code === 0 && /\bset\b/.test(r.out), `exit ${r.code}\n      ${excerpt(r.out)}`)
    step('…and the planted value is nowhere in its output', !r.out.includes(planted) && !r.out.includes(planted.slice(-12)), 'the value leaked')
  })

  // ═══ 3. check-spec-freeze — a spec_ready story's file → `sisaas story start <id>` ═══════════
  //
  // Two stories, because that is the case the message is for: one in progress (with its own
  // contract), the other specced and never started — the leader's commonest error. Run with both
  // feature_list.json shapes `story start` accepts; the bare array is the one that was a dead end.
  const startable = (name, shape) => {
    const P = project(name)
    const stories = [
      { id: 'JRN-00', title: 'Running', status: 'in_progress', rigor_tier: 3, depends_on: [] },
      { id: 'JRN-01', title: 'Cart rounding', status: 'spec_ready', rigor_tier: 3, depends_on: [] },
    ]
    write(P, 'specs/feature_list.json', JSON.stringify(shape === 'array' ? stories : { project: name, stories }, null, 2) + '\n')
    write(P, 'specs/JRN-00/design.md', '## Files to CREATE\n\n- `src/other.ts`\n')
    write(P, 'specs/JRN-00/tasks.md', '- [ ] T1. Other\n')
    write(P, 'specs/JRN-01/design.md', '## Files to CREATE\n\n- `src/rounding.ts`\n')
    write(P, 'specs/JRN-01/tasks.md', '- [ ] T1. Write the failing rounding test\n')
    // `story start` refuses unless the project's CI names every declared project gate and each is
    // on disk — derived from the declaration, as check-review-assess.js does.
    const steps = PROJECT_CHECKS.map(c => {
      const base = c.script.split('/').pop()
      write(P, `.sisaas/scripts/${base}`, '// fixture stub\n')
      return `      - name: ${base}\n        run: node .sisaas/scripts/${base}\n`
    }).join('')
    write(P, '.github/workflows/sisaas-gates.yml', 'name: gates\non: [push]\njobs:\n  gates:\n    runs-on: ubuntu-latest\n    steps:\n' + steps)
    commit(P, 'a project with one story running and one specced')
    return P
  }
  for (const shape of ['object', 'array']) {
    journey(`check-spec-freeze: write to a spec_ready story's file (feature_list.json as ${shape === 'array' ? 'a bare array' : '{ stories }'})`, (step, classify) => {
      const P = startable(`spec-freeze-${shape}`, shape)
      const target = path.join(P, 'src', 'rounding.ts')
      const ev = { tool_name: 'Write', tool_input: { file_path: target, content: 'export const r = 1\n' }, cwd: P }
      const blocked = hook('check-spec-freeze.js', ev, P)
      if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
      const argv = namedSisaas(blocked.out, ['story', 'start'], { '<id>': 'JRN-01' })
      if (!step('the message names `sisaas story start JRN-01`', argv && argv[2] === 'JRN-01', excerpt(blocked.out, 30))) return
      classify('in-band')
      const started = cli(argv, P)
      if (!step(`continue — \`sisaas ${argv.join(' ')}\` exits 0`, started.code === 0, `exit ${started.code}\n      ${excerpt(started.out)}`)) return
      const again = hook('check-spec-freeze.js', ev, P)
      step('resolved — the same write is admitted', again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
    })
  }

  // ═══ 4. sisaas review record — the second findings round → ask add + escalated ═══════════
  journey('review record: a second findings round on an open slice', (step, classify) => {
    const B = repo('review-budget', { project: 'review-budget' })
    const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n') + '\n'
    write(B, 'src/cart.ts', lines(12, i => `export const line${i} = ${i}`))
    const b0 = commit(B, 'B0: base')
    write(B, 'src/cart.ts', lines(12, i => `export const line${i} = ${i}`) + lines(10, i => `export const added${i} = ${i * 3}`))
    const b1 = commit(B, 'B1: ten added lines')
    const ledger = path.join(tmp, 'journey-ledger.json')
    fs.writeFileSync(ledger, JSON.stringify({
      contract: 'sisaas.review-ledger/v1', candidate: { base: b0, head: b1 }, reviewer: 'ss-reviewer',
      findings: [{ id: 'F1', severity: 'major', path: 'src/cart.ts', line: 14, end_line: 15, cause: 'introduced', claim: 'rounding is off', evidence: 'line 14' }],
    }, null, 2))
    const opened = cli(['review', 'record', '--outcome', 'findings', '--findings-file', ledger, '--base', b0], B)
    if (!step('setup — the first findings round opens a slice (exit 0)', opened.code === 0, `exit ${opened.code}\n      ${excerpt(opened.out)}`)) return
    // The correction is made (2 lines, within the 5-line budget) and the re-check finds something
    // ELSE. Re-recording the SAME ledger before any fix is idempotent (R2-03), so the second round
    // that is genuinely spent is this one.
    write(B, 'src/cart.ts', lines(12, i => `export const line${i} = ${i}`) +
      lines(10, i => `export const added${i} = ${i === 2 ? 7 : i * 3}`))
    const b2 = commit(B, 'B2: the correction')
    const second = path.join(tmp, 'journey-ledger-2.json')
    fs.writeFileSync(second, JSON.stringify({
      contract: 'sisaas.review-ledger/v1', candidate: { base: b0, head: b2 }, reviewer: 'ss-reviewer',
      findings: [{ id: 'F2', severity: 'major', path: 'src/cart.ts', line: 16, end_line: 16, cause: 'introduced', claim: 'still off', evidence: 'line 16' }],
    }, null, 2))
    const blocked = cli(['review', 'record', '--outcome', 'findings', '--findings-file', second], B)
    if (!step('blocked — the second round is refused (exit 1)', blocked.code === 1, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const fill = { '<slug>': 'jrn-f1', 'ask:<id> ask:<id>': 'ask:jrn-f1', '"…"': 'Ship the rounding change before the fix lands?', '…': 'Ship the rounding change before the fix lands?' }
    const ask = namedSisaas(blocked.out, ['ask', 'add'], fill)
    const close = namedSisaas(blocked.out, ['review', 'record', '--outcome', 'escalated'], fill)
    if (!step('the message names `sisaas ask add …` and `--outcome escalated --note …`', ask && close, excerpt(blocked.out, 30))) return
    classify('in-band')
    const a = cli(ask, B)
    if (!step(`continue — \`sisaas ${ask.join(' ')}\` exits 0`, a.code === 0, `exit ${a.code}\n      ${excerpt(a.out)}`)) return
    const c = cli(close, B)
    step(`continue — \`sisaas ${close.join(' ')}\` exits 0`, c.code === 0, `exit ${c.code}\n      ${excerpt(c.out)}`)
    const st = readJson(path.join(B, '.sisaas', 'state.json'))
    step('resolved — the slice is closed (review_open null, boundary at the correction, outcome escalated)',
      st.review_open === null && st.review_boundary === b2 && (st.review_log || []).slice(-1)[0].outcome === 'escalated',
      `review_open=${JSON.stringify(st.review_open)} boundary=${st.review_boundary}`)
  })

  // ═══ 4b. review record — a refusal on the FIRST slice must name a command that runs there ════
  //
  // R2-02 (2026-10-05): the "no blocking finding" refusal named `--outcome approved --findings-file
  // <ledger>` with no --base/--head. On a first slice — no boundary, no transition_sha, working on
  // main — that command refused "No base": a message naming a command that resolves nothing.
  journey('review record: no blocking finding on a first slice → the approved record it names', (step, classify) => {
    const G = repo('review-first-slice', { project: 'review-first-slice', build_shape: 'build-first' })
    write(G, 'src/a.ts', 'export const a = 1\n')
    const g0 = commit(G, 'G0: base')
    // Line 1 untouched: a "pre-existing" finding on it must survive R1-06's check (not an added line).
    write(G, 'src/a.ts', 'export const a = 1\nexport const b = 3\n')
    const g1 = commit(G, 'G1: code')
    const ledger = path.join(tmp, 'journey-ledger-first.json')
    fs.writeFileSync(ledger, JSON.stringify({
      contract: 'sisaas.review-ledger/v1', candidate: { base: g0, head: g1 }, reviewer: 'ss-reviewer',
      findings: [{ id: 'P1', severity: 'major', path: 'src/a.ts', line: 1, end_line: 1, cause: 'pre-existing', claim: 'old', evidence: 'git blame' }],
    }, null, 2))
    const blocked = cli(['review', 'record', '--outcome', 'findings', '--findings-file', ledger, '--base', g0, '--head', g1], G)
    if (!step('blocked — nothing candidate-caused to correct (exit 1)', blocked.code === 1, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const argv = namedSisaas(blocked.out, ['review', 'record', '--outcome', 'approved'])
    if (!step('the message names `sisaas review record --outcome approved …`', argv, excerpt(blocked.out, 30))) return
    classify('in-band')
    const r = cli(argv, G)
    if (!step(`continue — \`sisaas ${argv.join(' ')}\` exits 0`, r.code === 0, `exit ${r.code}\n      ${excerpt(r.out)}`)) return
    const st = readJson(path.join(G, '.sisaas', 'state.json'))
    step('resolved — approved g0..g1, boundary at g1', st.review_boundary === g1 && (st.review_log || []).slice(-1)[0].outcome === 'approved',
      `boundary=${st.review_boundary}`)
  })

  // ═══ 5. receipt seal --status failed, twice → sisaas ask add ═════════════════════════════
  //
  // Not a refusal by exit code — the second failed seal exits 0 — but an audible stop: the
  // correction budget is spent, and the message says where the story goes instead.
  journey('receipt seal --status failed, twice', (step, classify) => {
    const P = startable('receipt-budget', 'object')
    const started = cli(['story', 'start', 'JRN-01'], P)
    if (!step('setup — JRN-01 started', started.code === 0, `exit ${started.code}\n      ${excerpt(started.out)}`)) return
    const seal = (why) => cli(['receipt', 'seal', '--story', 'JRN-01', '--status', 'failed', '--reason', why], P)
    seal('reviewer: rounding is off by one cent')
    const second = seal('reviewer: still off by one cent')
    if (!step('stopped — the second failure says the correction budget is exhausted', /correction budget exhausted/.test(second.out), `exit ${second.code}\n      ${excerpt(second.out)}`)) return
    const ask = namedSisaas(second.out, ['ask', 'add'], { '<slug>': 'jrn-01-fail', '"…"': 'Ship JRN-01 with the cent off, or hold it?', '…': 'Ship JRN-01 with the cent off, or hold it?' })
    if (!step('the message names `sisaas ask add …`', ask, excerpt(second.out, 30))) return
    classify('in-band')
    const a = cli(ask, P)
    step(`continue — \`sisaas ${ask.join(' ')}\` exits 0`, a.code === 0, `exit ${a.code}\n      ${excerpt(a.out)}`)
    const listed = cli(['ask', 'list', '--json'], P)
    let qs = []
    try { qs = JSON.parse(listed.stdout) } catch { /* below */ }
    step('resolved — the founder question is registered and open', qs.some(q => q.id === 'jrn-01-fail' && q.status === 'open'), excerpt(listed.out))
  })

  // ═══ 5b. receipt seal for a story id that does not exist (R4-12) ════════════════════════
  //
  // The approved refusal printed an example with fabricated claims ("14 tests pass"), and following
  // it sealed an APPROVED receipt for a story nobody had specced. An unknown id is refused first,
  // and the way out is the list of the ids that do exist.
  journey('receipt seal: an approved seal for a story id that does not exist', (step, classify) => {
    const P = startable('receipt-ghost', 'object')
    const r = cli(['receipt', 'seal', '--story', 'JRN-99', '--status', 'approved'], P)
    if (!step('stopped — the unknown story id is refused', r.code !== 0 && /JRN-99/.test(r.out) && /no story|unknown story|does not exist/i.test(r.out), `exit ${r.code}\n      ${excerpt(r.out, 20)}`)) return
    const list = namedSisaas(r.out, ['story', 'list'])
    if (!step('the message names `sisaas story list`', list, excerpt(r.out, 20))) return
    classify('in-band')
    const l = cli(list, P)
    step('continue — `sisaas story list` exits 0 and shows the ids that exist', l.code === 0 && /JRN-01/.test(l.out), `exit ${l.code}\n      ${excerpt(l.out)}`)
    const receipts = readReceipts(P, readJson(path.join(P, '.sisaas', 'state.json')).receipts)
    step('resolved — no receipt was written for JRN-99', !receipts.some(x => x.story === 'JRN-99'), JSON.stringify(receipts))
  })

  // ═══ 5c. ask add — harness work filed without --cost keeps the owner it was given (R4-11) ══
  journey('ask add: harness work without --cost, with --owner', (step, classify) => {
    const P = project('ask-owner')
    const q = 'Re-run the pricing survey with a larger sample'
    const r = cli(['ask', 'add', '--id', 'mkt-sample', '--question', q, '--phase', 'intake', '--closable-by', 'harness', '--owner', 'market'], P)
    if (!step('stopped — --cost is required for harness work', r.code !== 0 && /--cost is required/.test(r.out), `exit ${r.code}\n      ${excerpt(r.out, 20)}`)) return
    const again = namedSisaas(r.out, ['ask', 'add'], { '<what closing it takes>': 'one desk pass, about an hour' })
    if (!step('the message names the full `sisaas ask add …` it refused, with --owner and the question', again && again.includes('--owner') && again.includes('market') && again.includes(q), excerpt(r.out, 20))) return
    classify('in-band')
    const a = cli(again, P)
    step('continue — the named `sisaas ask add` exits 0', a.code === 0, `exit ${a.code}\n      ${excerpt(a.out)}`)
    const listed = cli(['ask', 'list', '--json'], P)
    let qs = []
    try { qs = JSON.parse(listed.stdout) } catch { /* below */ }
    const rec = qs.find(x => x.id === 'mkt-sample')
    step('resolved — recorded with the owner the refused call named (market), not the asking phase', rec && rec.owner === 'market' && rec.question === q, JSON.stringify(rec || listed.out))
  })

  // Input corrections run exactly the printed replacement, then repeat that corrected
  // operation. By-design dead end for unchanged input: only the operator can supply
  // the missing/valid value. The invalid invocation must still refuse (negative control).
  for (const [name, patch, expected, fill] of [
    ['classification', ['--closable-by', 'unknown'], /--closable-by must be/, {}],
    ['owner', ['--closable-by', 'harness', '--owner', 'unknown', '--cost', 'one hour'], /Unknown owner phase/, { '<phase>': 'market' }],
    ['asking-phase', ['--phase', 'unknown'], /Unknown phase/, { '<phase>': 'intake' }],
    ['blocked-phase', ['--blocks', 'unknown'], /Unknown phase/, { '<phase>': 'market' }],
  ]) {
    journey(`ask add: invalid ${name} → printed correction`, (step, classify) => {
      const P = project(`ask-invalid-${name}`)
      const original = ['ask', 'add', '--id', 'budget', '--question', 'What is the budget?', '--phase', 'intake', '--closable-by', 'founder', ...patch]
      const blocked = cli(original, P)
      if (!step('blocked — invalid value', blocked.code === 1 && expected.test(blocked.out), excerpt(blocked.out))) return
      const argv = namedSisaas(blocked.out, ['ask', 'add'], fill)
      if (!step('message names the corrected invocation', argv, excerpt(blocked.out))) return
      classify('by-design')
      const continued = cli(argv, P)
      if (!step('continue — extracted correction passes', continued.code === 0, excerpt(continued.out))) return
      step('resolved — corrected operation is repeatable', cli(argv, P).code === 0, 'corrected input refused')
      const qs = JSON.parse(cli(['ask', 'list', '--json'], P).stdout)
      step('question preserved and recorded exactly once', qs.length === 1 && qs[0].id === 'budget' && qs[0].question === 'What is the budget?', JSON.stringify(qs))
      const rec = qs[0] || {}
      step('corrected fields and supplied metadata persist', rec.asked_by === 'intake' && rec.closable_by === (name === 'owner' ? 'harness' : 'founder') && (name !== 'owner' || (rec.owner === 'market' && rec.cost === 'one hour')) && (name !== 'blocked-phase' || rec.blocks === 'market'), JSON.stringify(rec))
      step('control — unchanged invalid input still refuses', cli(original, P).code === 1, 'invalid input admitted')
    })
  }

  journey('story start: missing tier → tier → identical start passes', (step, classify) => {
    const P = startable('story-tier', 'object')
    const file = path.join(P, 'specs/feature_list.json')
    const list = readJson(file)
    delete list.stories[1].rigor_tier
    fs.writeFileSync(file, JSON.stringify(list))
    const original = ['story', 'start', 'JRN-01']
    const blocked = cli(original, P)
    if (!step('blocked — no rigor tier', blocked.code === 1 && /no rigor tier/.test(blocked.out), excerpt(blocked.out, 30))) return
    const argv = namedSisaas(blocked.out, ['story', 'tier'], { '...': 'One file, no persistent state' })
    if (!step('message names the tier command', argv, excerpt(blocked.out, 30))) return
    classify('in-band')
    const continued = cli(argv, P)
    if (!step('continue — extracted tier command passes', continued.code === 0, excerpt(continued.out))) return
    const again = cli(original, P)
    step('resolved — identical story start passes', again.code === 0, excerpt(again.out, 30))
    step('story really is in progress', readJson(file).stories[1].status === 'in_progress', fs.readFileSync(file, 'utf8'))
  })

  for (const status of ['failed', 'inconclusive']) {
    journey(`receipt seal: ${status} without reason → printed correction`, (step, classify) => {
      const P = startable(`receipt-reason-${status}`, 'object')
      const original = ['receipt', 'seal', '--story', 'JRN-01', '--status', status]
      const blocked = cli(original, P)
      if (!step('blocked — reason required', blocked.code === 1 && /--reason is required/.test(blocked.out), excerpt(blocked.out))) return
      const argv = namedSisaas(blocked.out, ['receipt', 'seal'], { '<what the review found>': 'Review could not establish correct rounding' })
      if (!step('message names the corrected seal', argv, excerpt(blocked.out))) return
      classify('by-design')
      const continued = cli(argv, P)
      if (!step('continue — extracted seal passes', continued.code === 0, excerpt(continued.out))) return
      const receipts = readReceipts(P)
      step('resolved — reviewed outcome and reason stored', receipts.some(r => r.story === 'JRN-01' && r.status === status && r.reason === 'Review could not establish correct rounding'), JSON.stringify(receipts))
      step('control — original missing reason still refuses', cli(original, P).code === 1, 'reason guard weakened')
    })
  }

  // A missing receipt must name a complete seal, not merely the command group/verb.
  journey('receipt verify: missing approval → seal → the same verify passes', (step, classify) => {
    const P = startable('receipt-missing', 'object')
    const base = g(P, ['rev-parse', 'HEAD'])
    write(P, 'src/rounding.ts', 'export const r = 1\n')
    commit(P, 'implement rounding')
    const original = ['receipt', 'verify', '--story', 'JRN-01']
    const blocked = cli(original, P)
    if (!step('blocked — no approved receipt', blocked.code === 1 && /No approved receipt/.test(blocked.out), excerpt(blocked.out))) return
    const argv = namedSisaas(blocked.out, ['receipt', 'seal'], {
      '<base>': base, '<claim>': 'rounding exports one', '<command>': 'cat src/rounding.ts',
      '<result>': bash('cat src/rounding.ts', P).out.trim(), '<remaining work or nothing>': 'nothing',
      '<second claim>': 'declared file exists', '<second command>': 'git ls-files src/rounding.ts',
      '<second result>': g(P, ['ls-files', 'src/rounding.ts']),
    })
    if (!step('the message names the seal', argv, excerpt(blocked.out))) return
    classify('in-band')
    const sealed = cli(argv, P)
    if (!step('continue — the extracted seal succeeds', sealed.code === 0, excerpt(sealed.out, 25))) return
    const again = cli(original, P)
    step('resolved — the identical verification passes', again.code === 0 && /verified/.test(again.out), excerpt(again.out))
  })

  for (const who of ['harness', 'founder']) {
    journey(`gate approve: ${who} question → named ask command → identical approval passes`, (step, classify) => {
      const P = repo(`gate-ask-${who}`, {
        project: 'gate-ask', current_phase: 'testing',
        gates: { refinement: 'approved', transition: 'pending' }, backlog_state: 'reconciled',
      })
      write(P, '.sisaas/CHECKPOINTS.md', '# Checkpoints\n\n## Transition Gate — the crossing into build\n\n- [x] Refinement signed and the backlog reconciled\n')
      if (who === 'harness') write(P, '.sisaas/CHECKPOINTS.md', '# Checkpoints\n\n## refinement — Refinement\n\n- [x] Work evaluated\n')
      commit(P, 'at the crossing')
      const added = cli(['ask', 'add', '--id', 'budget', '--question', 'What is the budget?', '--phase', 'intake', '--closable-by', who, ...(who === 'harness' ? ['--owner', 'refinement', '--cost', 'one hour'] : [])], P)
      if (!step('setup — question recorded', added.code === 0, excerpt(added.out))) return
      const original = ['gate', 'approve', '--phase', 'transition']
      // transition blocks founder questions; harness work is owned by a phase, so use
      // refinement's floor, which checks every outstanding harness item before signing.
      if (who === 'harness') original[3] = 'refinement'
      const blocked = cli(original, P)
      if (!step('blocked — unanswered question or unfinished work', blocked.code === 1 && /still open|no position/i.test(blocked.out), excerpt(blocked.out, 30))) return
      const argv = namedSisaas(blocked.out, ['ask', who === 'harness' ? 'close' : 'answer'], {
        '<id>': 'budget', '<what was done, what came back>': 'Survey completed; budget is ten', '...': 'Ten',
      })
      if (!step('message names the ask continuation', argv, excerpt(blocked.out, 30))) return
      classify('in-band')
      const continued = cli(argv, P)
      if (!step('continue — extracted ask command succeeds', continued.code === 0, excerpt(continued.out))) return
      const again = cli(original, P)
      step('resolved — identical gate approval passes', again.code === 0, excerpt(again.out, 30))
    })
  }

  // ═══ 6. check-transition-gate — a code write before the gate → gate approve ═════════════
  journey('check-transition-gate: a code write before the crossing', (step, classify) => {
    const P = repo('transition', {
      project: 'transition', current_phase: 'testing',
      gates: { refinement: 'approved', transition: 'pending' }, backlog_state: 'reconciled',
    })
    // Prerequisites satisfied the way a real crossing has them: refinement signed, the backlog
    // reconciled, and the Transition Gate section of the checklist evaluated.
    write(P, '.sisaas/CHECKPOINTS.md', '# Checkpoints\n\n## Transition Gate — the crossing into build\n\n- [x] Refinement signed and the backlog reconciled\n')
    commit(P, 'at the crossing')
    const ev = { tool_name: 'Write', tool_input: { file_path: path.join(P, 'src', 'app', 'page.tsx'), content: 'export default 1\n' }, cwd: P }
    const blocked = hook('check-transition-gate.js', ev, P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    // Whatever approval the message names is what runs — exactly as printed.
    const argv = namedSisaas(blocked.out, ['gate', 'approve', '--phase', 'transition'])
    if (!step('the message names `sisaas gate approve --phase transition`', argv, excerpt(blocked.out, 30))) return
    classify('in-band')
    // Run as a human would: no --by-agent. The floor refuses an agent here by design.
    const signed = cli(argv, P)
    if (!step(`continue — \`sisaas ${argv.join(' ')}\` (as a human) exits 0`, signed.code === 0, `exit ${signed.code}\n      ${excerpt(signed.out)}`)) return
    const again = hook('check-transition-gate.js', ev, P)
    step('resolved — the same write is admitted', again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
  })

  // ═══ 7. check-freeze — a frozen path → the founder's `sisaas freeze remove <path>` ═════════
  //
  // Until B1 (2026-10-05) this was the one out-of-band journey: the message said "the founder must
  // remove the path from state.json.frozen_paths", and this journey performed it by editing the
  // JSON — the founder's way out was a hand edit of the project's most expensive record. Now it is
  // a command, run here exactly as printed, as the founder runs it in their own terminal. The
  // agent's half — the same command through Bash/PowerShell/Monitor is refused — is journey 7b.
  journey('check-freeze: a write under a frozen path', (step, classify) => {
    const P = project('freeze', { frozen_paths: ['src/core'] })
    const ev = { tool_name: 'Edit', tool_input: { file_path: path.join(P, 'src', 'core', 'engine.ts'), old_string: 'a', new_string: 'b' }, cwd: P }
    const blocked = hook('check-freeze.js', ev, P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const argv = namedSisaas(blocked.out, ['freeze', 'remove'], { '<path>': 'src/core' })
    const human = /in their own terminal/.test(blocked.out)
    if (!step('the message names `sisaas freeze remove <path>`, for the founder in their own terminal', argv && human, excerpt(blocked.out, 30))) return
    const listed = namedSisaas(blocked.out, ['freeze', 'list'])
    if (!step('…and `sisaas freeze list`, which shows what is frozen and why', listed, excerpt(blocked.out, 30))) return
    classify('in-band')
    const l = cli(listed, P)
    if (!step('`sisaas freeze list` (as printed) exits 0 and names src/core', l.code === 0 && l.out.includes('src/core'), `exit ${l.code}\n      ${excerpt(l.out)}`)) return
    const thawed = cli(argv, P)
    if (!step(`continue — \`sisaas ${argv.join(' ')}\` (the founder, in a terminal) exits 0`, thawed.code === 0, `exit ${thawed.code}\n      ${excerpt(thawed.out)}`)) return
    const again = hook('check-freeze.js', ev, P)
    step('resolved — the same edit is admitted', again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
  })

  // ═══ 7b. the agent's half: `sisaas freeze remove` through a shell tool is refused ══════════
  journey('check-destructive-command: an agent running `sisaas freeze remove`', (step, classify) => {
    const P = project('freeze-agent', { frozen_paths: ['src/core'] })
    const ev = { tool_name: 'Bash', tool_input: { command: 'npx sisaas freeze remove src/core' }, cwd: P }
    const blocked = hook('check-destructive-command.js', ev, P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const argv = namedSisaas(blocked.out, ['freeze', 'remove'], { '<path>': 'src/core' })
    if (!step('the message names the founder running `sisaas freeze remove <path>` in their own terminal',
      argv && /founder runs it in their own terminal/.test(blocked.out), excerpt(blocked.out, 30))) return
    // The way out is the founder's, and it is a command: performed here as the founder performs it.
    classify('in-band')
    const thawed = cli(argv, P)
    if (!step(`continue — \`sisaas ${argv.join(' ')}\` (the founder) exits 0`, thawed.code === 0, `exit ${thawed.code}\n      ${excerpt(thawed.out)}`)) return
    const write = hook('check-freeze.js', { tool_name: 'Write', tool_input: { file_path: path.join(P, 'src', 'core', 'x.ts'), content: 'x' }, cwd: P }, P)
    step('resolved — the path is no longer frozen: a write under it is admitted', write.code === 0, `exit ${write.code}\n      ${excerpt(write.out)}`)
  })

  // ═══ 8. check-destructive-command — git worktree remove through a junction ═══════════════
  //
  // Measured on git 2.45.1.windows.1: a plain `git worktree remove` followed a node_modules
  // junction and deleted what it pointed at. The guard names `rm <link>` then the rerun; this does
  // exactly that, then runs the REAL removal and checks the target survived.
  const linkDir = (target, link) => {
    if (WIN) execFileSync('cmd', ['/c', 'mklink', '/J', path.win32.normalize(link), path.win32.normalize(target)], { stdio: 'ignore', env: ENV })
    else fs.symlinkSync(target, link, 'dir')
  }
  const worktreeFixture = (name) => {
    const P = project(name)
    write(P, 'README.md', '# worktree fixture\n')
    commit(P, 'base')
    write(P, 'node_modules/pkg/index.js', 'module.exports = 1\n')   // untracked: the main checkout's own
    const wt = path.join(tmp, `${name}-wt`)
    g(P, ['worktree', 'add', '-q', wt, 'HEAD'])
    linkDir(path.join(P, 'node_modules'), path.join(wt, 'node_modules'))
    return { P, wt }
  }
  journey('check-destructive-command (Bash): git worktree remove with a junction inside', (step, classify) => {
    const { P, wt } = worktreeFixture('worktree')
    const command = `git worktree remove ${wt.split(path.sep).join('/')}`
    const ev = { tool_name: 'Bash', tool_input: { command }, cwd: P }
    const blocked = hook('check-destructive-command.js', ev, P)
    if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    // Whatever the "Git Bash:" line names, run as written — not this file's idea of the command.
    const rm = ((/Git Bash:\s+(.+?)\s{2,}\(/.exec(blocked.out)) || [])[1]
    const then = ((/then:\s+(git worktree remove \S+)/.exec(blocked.out)) || [])[1]
    if (!step('the message names a Git Bash command for the link and then the rerun', rm && then, excerpt(blocked.out, 30))) return
    classify('in-band')
    const removed = bash(rm, P)
    if (!step(`continue — \`${rm}\` in bash exits 0`, removed.code === 0, `exit ${removed.code} ${removed.out}`)) return
    const again = hook('check-destructive-command.js', ev, P)
    if (!step('the same command is admitted', again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)) return
    const real = bash(then, P)
    step(`resolved — \`${then}\` runs for real and exits 0`, real.code === 0 && !fs.existsSync(wt), `exit ${real.code} ${real.out}`)
    step("…and the junction's target files still exist", fs.existsSync(path.join(P, 'node_modules', 'pkg', 'index.js')), 'node_modules/pkg/index.js is gone')
  })
  if (WIN) {
    journey('check-destructive-command (PowerShell): git worktree remove with a junction inside', (step, classify) => {
      const { P, wt } = worktreeFixture('worktree-ps')
      const ev = { tool_name: 'PowerShell', tool_input: { command: `git worktree remove "${wt}"` }, cwd: P }
      const blocked = hook('check-destructive-command.js', ev, P)
      if (!step('blocked — exit 2', blocked.code === 2, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
      // Whatever the "PowerShell:" line names, run as written in Windows PowerShell — the tool the
      // line is for.
      const named = ((/PowerShell:\s+(.+?)\s{2,}\(/.exec(blocked.out)) || [])[1]
      if (!step('the message names a PowerShell command for the link', named, excerpt(blocked.out, 30))) return
      classify('in-band')
      const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', named], { cwd: P, encoding: 'utf8', env: ENV })
      if (!step(`continue — \`${named}\` in PowerShell exits 0`, r.status === 0, `exit ${r.status} ${r.stderr}`)) return
      const again = hook('check-destructive-command.js', ev, P)
      step('resolved — the same command is admitted', again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
      step("…and the junction's target files still exist", fs.existsSync(path.join(P, 'node_modules', 'pkg', 'index.js')), 'node_modules/pkg/index.js is gone')
      g(P, ['worktree', 'remove', wt])
    })
  }

  // ═══ 9. readState — an unparseable state.json → the git command it names ═════════════════
  journey('readState: an unparseable .sisaas/state.json (layout v2)', (step, classify) => {
    const P = project('corrupt-state')
    commit(P, 'a valid state')
    fs.writeFileSync(path.join(P, '.sisaas', 'state.json'), '{ "project": "corrupt-state", ')   // truncated
    const blocked = cli(['status'], P)
    if (!step('blocked — `sisaas status` exits 1', blocked.code === 1, `exit ${blocked.code}\n      ${excerpt(blocked.out)}`)) return
    const named = (/`(git checkout -- [^`]+)`/.exec(blocked.out) || [])[1]
    if (!step('the message names a `git checkout -- <path>`', named, excerpt(blocked.out, 30))) return
    classify('in-band')
    const r = bash(named, P)
    if (!step(`continue — \`${named}\` exits 0`, r.code === 0, `exit ${r.code} ${r.out}`)) return
    const again = cli(['status'], P)
    step('resolved — `sisaas status` exits 0', again.code === 0, `exit ${again.code}\n      ${excerpt(again.out)}`)
  })
} finally {
  // Worktrees first: a registered worktree whose directory vanished is harmless, but a junction
  // inside one must never be followed by the cleanup below.
  for (const e of fs.readdirSync(tmp)) {
    const p = path.join(tmp, e, 'node_modules')
    try { if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p) } catch { /* not a link */ }
  }
  fs.rmSync(tmp, { recursive: true, force: true })
}

// ── Report ───────────────────────────────────────────────────────────────────────────────────

console.log('SiSaaS — refusal journeys (blocked → the named continuation → resolved)')
console.log('─'.repeat(72))
for (const j of journeys) {
  console.log(`  ${j.ok ? '✓' : '✗'} [${j.cls}] ${j.name}`)
  for (const s of j.steps) {
    if (j.ok) continue
    console.log(`      ${s.ok ? '·' : '✗'} ${s.label}${s.ok ? '' : `\n      ${s.detail || ''}`}`)
  }
}
const n = (c) => journeys.filter(j => j.cls === c).length
console.log(`\n  initial blocks: ${n('in-band')} in-band · ${n('out-of-band')} out-of-band · ${n('by-design')} by-design input correction · ${n('dead-end')} unexpected dead-end` +
  (n('not reached') ? ` · ${n('not reached')} not reached` : '') +
  (BASH ? '' : '  (no bash: the shell continuations could not run)'))
const failed = journeys.filter(j => !j.ok)
if (failed.length) {
  console.error(`\n✗ ${failed.length} of ${journeys.length} journey(s) did not reach "resolved".`)
  console.error('  A refusal that names a way out which does not clear it is worse than one that names nothing:')
  console.error('  the reader runs it, sees it work, and is still blocked. Fix the message or the mechanism.')
  process.exit(1)
}
console.log(`\n✓ ${journeys.length} journeys: every named continuation, run as written, reached its declared outcome.`)
