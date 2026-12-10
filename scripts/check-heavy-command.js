#!/usr/bin/env node
/**
 * Does the heavy-command governor actually govern?
 *
 * The rule "one test/build at a time per machine" existed as prose before 2026-08-27 and
 * the machine froze anyway. `hooks/check-heavy-command.js` is the mechanism that replaced
 * the prose; this script is the proof that the mechanism does what the comment says. It
 * runs the hook exactly as Claude Code runs it — JSON event on stdin, exit code out — from
 * a throwaway SiSaaS project, with the lock redirected to a temp file, and asserts:
 *
 *   1. a light command passes untouched (no lock file appears)
 *   2. a heavy command outside any SiSaaS project passes (scope guard)
 *   3. a heavy command inside a project passes and TAKES the lock
 *   4. a second heavy command while the lock is held is REFUSED (exit 2) once the wait
 *      runs out — with the holder named in the reason
 *   5. the PostToolUse release sub-hook frees the lock only for its own tool_use_id
 *   6. an expired lease is reaped and the newcomer proceeds
 *   7. the circuit breaker refuses a heavy command when the node-process limit is exceeded
 *   8. SISAAS_HEAVY_LOCK=0 turns the whole guard off
 *   9. the breaker counts WORKERS (test forks, builds, unknowns) and excludes the resident
 *      MCP / npx / statusline processes every open session keeps alive
 *
 * Exit 0 = the governor governs · Exit 1 = a case the freeze depends on does not hold
 */
'use strict'
const { execFileSync } = require('child_process')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, unlinkSync } = require('fs')
const { join, resolve } = require('path')
const os = require('os')

const HOOKS = resolve(__dirname, '..', 'hooks')
const GOV = join(HOOKS, 'check-heavy-command.js')
const REL = join(HOOKS, 'heavy-lock-release.js')

const tmp = mkdtempSync(join(os.tmpdir(), 'sisaas-heavy-'))
const proj = join(tmp, 'project')
const outside = join(tmp, 'elsewhere')
mkdirSync(join(proj, '.sisaas'), { recursive: true })
mkdirSync(outside, { recursive: true })
writeFileSync(join(proj, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation' }))
const LOCK = join(tmp, 'heavy.lock')
// Control process enumeration for breaker and background-lease cases on sandboxed machines
// where ps is forbidden. Keep the hook's conservative error handling under test too.
const processProbe = join(tmp, 'process-probe.cjs')
writeFileSync(processProbe, `
const cp = require('child_process')
const original = cp.execSync
const originalFile = cp.execFileSync
function listing() {
  if (process.env.SISAAS_TEST_PROCESS_LIST === 'unavailable') throw new Error('process listing denied')
  return process.env.SISAAS_TEST_PROCESS_LIST
}
cp.execSync = function(command, ...args) {
  if (command.startsWith('ps -eo args') || command.startsWith('powershell -NoProfile -Command "Get-CimInstance Win32_Process')) {
    return listing()
  }
  return original.call(this, command, ...args)
}
cp.execFileSync = function(command, args, ...options) {
  if (command === 'powershell' && args.some(arg => arg.includes('Get-CimInstance Win32_Process'))) return listing()
  return originalFile.call(this, command, args, ...options)
}
`)

const baseEnv = {
  ...process.env,
  SISAAS_HEAVY_LOCK_PATH: LOCK,
  SISAAS_HEAVY_WAIT_MS: '1',        // do not actually wait in a test
  SISAAS_HEAVY_MAX_NODE: '100000',  // breaker off unless a case turns it on
  SISAAS_HEAVY_MIN_FREE_MB: '0',
}
delete baseEnv.SISAAS_HEAVY_LOCK

function run(hook, event, cwd, env = {}) {
  try {
    const args = env.SISAAS_TEST_PROCESS_LIST === undefined ? [hook] : ['--require', processProbe, hook]
    execFileSync(process.execPath, args, {
      input: JSON.stringify(event), cwd, env: { ...baseEnv, ...env }, stdio: ['pipe', 'pipe', 'pipe'],
    })
    return { code: 0, err: '' }
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, err: String(e.stderr || '') }
  }
}
const bash = (command, extra = {}) => ({ tool_name: 'Bash', tool_input: { command, timeout: 1000 }, ...extra })

const failures = []
let n = 0
function expect(name, cond, why) {
  n++
  if (!cond) failures.push(`${name}\n      ${why}`)
}

try {
  // 1
  let r = run(GOV, bash('git status --short', { tool_use_id: 't1' }), proj)
  expect('light command passes', r.code === 0 && !existsSync(LOCK), `exit ${r.code}, lock exists=${existsSync(LOCK)}`)

  // 2
  r = run(GOV, bash('pnpm test', { tool_use_id: 't2' }), outside)
  expect('heavy command outside a project passes', r.code === 0 && !existsSync(LOCK), `exit ${r.code} — scope guard leaked into non-SiSaaS dirs`)

  // 3
  r = run(GOV, bash('pnpm test', { tool_use_id: 't3' }), proj)
  expect('heavy command in a project passes and takes the lock', r.code === 0 && existsSync(LOCK), `exit ${r.code}, lock exists=${existsSync(LOCK)}`)
  const held = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : {}
  expect('lock records the holder', held.tool_use_id === 't3' && /pnpm test/.test(held.command || ''), JSON.stringify(held))

  // 4
  r = run(GOV, bash('cd "' + proj + '" && pnpm exec vitest run', { tool_use_id: 't4' }), outside)
  expect('second heavy command is refused while the lock is held', r.code === 2, `exit ${r.code} — two test runs could stack`)
  expect('refusal names the holder', /pnpm test/.test(r.err) && /another one is still running/.test(r.err), r.err.slice(0, 200))
  expect('cd-into-project is in scope even from outside', r.code === 2, 'the shell stood outside the project and the guard did not follow the cd')

  // 5
  run(REL, bash('pnpm test', { tool_use_id: 'not-the-holder' }), proj)
  expect('release ignores a foreign tool_use_id', existsSync(LOCK), 'a stranger freed the lock')
  run(REL, bash('pnpm test', { tool_use_id: 't3' }), proj)
  expect('release frees the lock for its holder', !existsSync(LOCK), 'the holder could not release')

  // 6
  writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'dead', command: 'pnpm build', label: 'x', cwd: proj, acquired_at: 'x', expires_at: Date.now() - 1000 }))
  r = run(GOV, bash('pnpm build', { tool_use_id: 't6' }), proj)
  const now = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : {}
  expect('expired lease is reaped and the newcomer proceeds', r.code === 0 && now.tool_use_id === 't6', `exit ${r.code}, holder=${now.tool_use_id}`)
  run(REL, bash('pnpm build', { tool_use_id: 't6' }), proj)

  // 7
  r = run(GOV, bash('pnpm test', { tool_use_id: 't7' }), proj, { SISAAS_HEAVY_MAX_NODE: '0', SISAAS_TEST_PROCESS_LIST: 'node vitest run' })
  expect('circuit breaker refuses when node processes exceed the limit', r.code === 2 && /machine overloaded/.test(r.err) && !existsSync(LOCK), `exit ${r.code} lock=${existsSync(LOCK)}`)

  // 8
  r = run(GOV, bash('pnpm test', { tool_use_id: 't8' }), proj, { SISAAS_HEAVY_LOCK: '0', SISAAS_HEAVY_MAX_NODE: '0' })
  expect('SISAAS_HEAVY_LOCK=0 disables the guard', r.code === 0 && !existsSync(LOCK), `exit ${r.code}`)

  // 8b — a BACKGROUND lease whose owner pid is alive (the Claude Code session) but whose command
  // has finished must not make the next heavy command wait out ten minutes. the field run 2026-09-18: two
  // 240 s waits on an npm test that had ended in 20 — the hook that got every hook switched off.
  const bgLease = () => writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'bg', command: 'pnpm test', label: 'x', cwd: proj, pid: process.pid, background: true, acquired_at: 'x', expires_at: Date.now() + 600000 }))
  bgLease()
  r = run(GOV, bash('pnpm test', { tool_use_id: 't8b' }), proj, { SISAAS_TEST_PROCESS_LIST: '' })
  const after8b = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : {}
  expect('finished background lease is released when no heavy process is alive', r.code === 0 && after8b.tool_use_id === 't8b', `exit ${r.code}, holder=${after8b.tool_use_id}`)
  run(REL, bash('pnpm test', { tool_use_id: 't8b' }), proj)
  bgLease()
  r = run(GOV, bash('pnpm test', { tool_use_id: 't8c' }), proj, { SISAAS_TEST_PROCESS_LIST: 'node vitest run' })
  expect('background lease still holds while a heavy process is alive', r.code === 2, `exit ${r.code} — two heavy runs could stack`)
  r = run(GOV, bash('pnpm test', { tool_use_id: 't8error' }), proj, { SISAAS_TEST_PROCESS_LIST: 'unavailable' })
  expect('background lease still holds when process enumeration fails', r.code === 2 && JSON.parse(readFileSync(LOCK, 'utf8')).tool_use_id === 'bg', `exit ${r.code}`)
  try { unlinkSync(LOCK) } catch {}

  // 8d — A3 (2026-10-05): a guard never defers, so inside a project the plugin copy AND the
  // project copy of this hook both run for ONE call. The second must find its twin's lease and
  // pass — not wait on it and refuse the call its own twin let through.
  r = run(GOV, bash('pnpm test', { tool_use_id: 'tw1' }), proj)
  const twin = run(GOV, bash('pnpm test', { tool_use_id: 'tw1' }), proj)
  const twinHeld = JSON.parse(readFileSync(LOCK, 'utf8'))
  expect('the twin copy of the same call passes on its own lease (A3: guards run from both copies)',
    r.code === 0 && twin.code === 0 && twinHeld.tool_use_id === 'tw1', `first exit ${r.code}, twin exit ${twin.code}, holder=${twinHeld.tool_use_id}`)
  const stranger = run(GOV, bash('pnpm test', { tool_use_id: 'tw2' }), proj)
  expect('another call still waits on that lease', stranger.code === 2, `exit ${stranger.code} — two heavy runs could stack`)
  run(REL, bash('pnpm test', { tool_use_id: 'tw1' }), proj)

  // 8e — the wait is short and the refusal says who holds the lock. Before: a second heavy command
  // blocked the agent silently for 240 s and was refused with a message that did not say what it
  // waited for or what to do — users read it as a hung session.
  const noWait = { ...baseEnv }
  delete noWait.SISAAS_HEAVY_WAIT_MS
  const waitOut = execFileSync(process.execPath, [GOV, '--print-wait'], { input: '', env: noWait, encoding: 'utf8' }).trim()
  expect('default wait is 60 s (SISAAS_HEAVY_WAIT_MS still overrides)', waitOut === '60000', `printed "${waitOut}"`)
  const KEY = 'sk-ant-abcdefghijklmnopqrstuvwx'
  const heldFor90s = (extra) => writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'h1', command: `pnpm test --token ${KEY}`, label: 'package script', cwd: proj, pid: process.pid, acquired_at: new Date(Date.now() - 90000).toISOString(), expires_at: Date.now() + 600000, ...extra }))
  heldFor90s()
  r = run(GOV, bash('pnpm build', { tool_use_id: 'w1' }), proj)
  expect('refusal names the holder command, directory, pid and how long it has held the lock',
    r.code === 2 && /pnpm test --token/.test(r.err) && r.err.includes(proj) && r.err.includes(`pid ${process.pid}`) && /1 min 3\d s|1 min 4\d s|1 min 2\d s/.test(r.err), r.err.slice(0, 600))
  expect('refusal says what to do: retry, and that a dead pid releases the lock by itself',
    /run this same command again/i.test(r.err) && /not running/.test(r.err) && /released automatically/.test(r.err), r.err.slice(0, 900))
  expect('refusal redacts a credential in the holder command', !r.err.includes(KEY), 'the secret reached stderr')
  writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'old', command: 'pnpm test', label: 'x', cwd: proj, acquired_at: 'x', expires_at: Date.now() + 600000 }))
  r = run(GOV, bash('pnpm build', { tool_use_id: 'w2' }), proj)
  expect('a lock file from before pid/duration existed still reads (held for: unknown)', r.code === 2 && /pnpm test/.test(r.err) && /unknown/.test(r.err), r.err.slice(0, 400))
  writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'older', label: 'x', acquired_at: 'x', expires_at: Date.now() + 600000 }))
  r = run(GOV, bash('pnpm build', { tool_use_id: 'w3' }), proj)
  expect('a lock file without the holder command says "unknown command"', r.code === 2 && /unknown command/.test(r.err), r.err.slice(0, 400))
  try { unlinkSync(LOCK) } catch {}
  run(GOV, bash(`pnpm test --token ${KEY}`, { tool_use_id: 'w4' }), proj)
  const written = existsSync(LOCK) ? readFileSync(LOCK, 'utf8') : ''
  expect('the lock file never stores a credential from the command line', written !== '' && !written.includes(KEY) && JSON.parse(written).cwd.endsWith('/project'), written.slice(0, 300))
  try { unlinkSync(LOCK) } catch {}

  // 9 — the breaker counts workers, not sessions (2026-08-29: three open Claude Code
  // sessions = 70+ resident MCP/npx/statusline node processes with 5 GB free, and PIPE-01
  // was refused before its first test). These are real command lines from that machine.
  const ambient = [
    '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\npm\\bin\\npx-cli.js -y @playwright/mcp',
    '"C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\@modelcontextprotocol\\server-github\\dist\\index.js"',
    '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\x\\AppData\\Roaming\\npm/node_modules/npm/bin/npx-cli.js -y ccstatusline@latest',
    'C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\tavily-mcp\\build\\index.js',
    '/usr/bin/node /home/x/.npm/_npx/abc/node_modules/.bin/mcp-server-semgrep',
  ]
  const workers = [
    '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\x\\Desktop\\proj\\node_modules\\vitest\\dist\\workers\\forks.js',
    '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\x\\Desktop\\proj\\node_modules\\next\\dist\\bin\\next build',
    '?',   // the OS hid the command line — unknown counts as a worker, never waved through
  ]
  const split = JSON.parse(execFileSync(process.execPath, [GOV, '--classify'], {
    input: [...ambient, ...workers].join('\n') + '\n', env: baseEnv, encoding: 'utf8',
  }))
  expect('breaker excludes ambient MCP/npx/statusline processes', split.ambient === ambient.length, JSON.stringify(split))
  expect('breaker counts test/build workers and unknown processes', split.workers === workers.length && split.total === ambient.length + workers.length, JSON.stringify(split))

  // ── Full-suite budget, per session (2026-09-11) ──────────────────────────────────────
  //
  // The concurrency half of this governor answers "can the machine bear this right now".
  // The budget answers a different question — "has this session already paid for this
  // gate" — and it exists because the agent briefs were told to run the full suite once,
  // at the end, and THE INSTRUCTION DID NOT HOLD: the next reviewer with the new brief
  // installed ran the whole suite and the build anyway. Five stories closed at ~450k
  // tokens each, a large part of it one agent re-running 330 files.
  //
  // The four cases below are the four ways this could be wrong, and each one is a way the
  // governor would either stop governing or start hurting.
  const LEDGER = join(tmp, 'suite.json')
  const budget = (command, sid) =>
    run(GOV, bash(command, { session_id: sid }), proj, { SISAAS_SUITE_LEDGER_PATH: LEDGER, SISAAS_HEAVY_LOCK: '0' })

  expect('full suite: first run allowed', budget('npm test', 'sA').code === 0, 'the first run is the point of having a suite')
  expect('full suite: second run allowed', budget('npm test', 'sA').code === 0,
    'budget is 2, not 1 — a RED suite is a legitimate reason to fix and re-run, and punishing the honest second run teaches agents to stop running gates at all')
  const third = budget('npm test', 'sA')
  expect('full suite: third run refused, and says what to run instead',
    third.code === 2 && /npx vitest run/.test(third.err) && /budget is 2/.test(third.err),
    `exit ${third.code} — a refusal that does not name the cheaper command is a refusal that gets worked around`)

  expect('build has its OWN budget, not the suite\'s',
    budget('npm run build', 'sA').code === 0,
    'suite, suite-after-a-real-fix, then the build that closes the story is a LEGITIMATE sequence — sharing one budget refuses a gate the story actually needs')

  expect('another session starts fresh', budget('npm test', 'sB').code === 0,
    'an implementer and its reviewer are different sessions; making them compete would make the second one pay for the first one\'s work')

  // A3 (2026-10-05): the plugin copy and the project copy both run for ONE call. The call is spent
  // once — billed twice, an agent's second honest run would be refused as its third.
  {
    const once = (id) => run(GOV, bash('npm test', { session_id: 'sTwin', tool_use_id: id }), proj,
      { SISAAS_SUITE_LEDGER_PATH: LEDGER, SISAAS_HEAVY_LOCK: '0' })
    const a = once('c1'); const aTwin = once('c1')
    const b = once('c2')
    const c = once('c3')
    expect('full suite: the twin copy of one call does not spend a second run',
      a.code === 0 && aTwin.code === 0 && b.code === 0 && c.code === 2 && /run #3/.test(c.err),
      `exits ${a.code}/${aTwin.code}/${b.code}/${c.code} — ${c.err.split('\n').find(l => /run #/.test(l)) || ''}`)
  }

  // Two defects reported the day this shipped, by the agents they happened to. Both are about
  // WHO pays and WHEN, which is the only thing a budget has to get right.
  {
    // 1. A REFUSED run spends nothing — it never ran. The first version incremented before
    //    deciding, so two blocked calls walked the counter from #3 to #4 and the agent was told a
    //    bigger number each time it tried. A counter that moves on refusal also means a single
    //    over-budget agent can inflate the number the NEXT legitimate caller sees.
    const before = budget('npm test', 'sC')       // 1
    const second = budget('npm test', 'sC')       // 2
    const blocked1 = budget('npm test', 'sC')     // 3 — refused
    const blocked2 = budget('npm test', 'sC')     // still 3, must not say 4
    expect('a refused run does not spend the budget',
      before.code === 0 && second.code === 0 && blocked1.code === 2 && blocked2.code === 2 &&
      /run #3/.test(blocked1.err) && /run #3/.test(blocked2.err),
      `#1 ${before.code} · #2 ${second.code} · #3 ${blocked1.code} · #4 ${blocked2.code}\n      ` +
      `第二 refusal said: ${(blocked2.err.match(/run #\d+/) || ['(none)'])[0]} — it must still say #3`)

    // 2. A SUBAGENT is not its parent session. Keyed on session_id alone, every agent of one
    //    Claude Code session shares ONE allowance — and on the field run a story arrived to find its budget
    //    already spent by a DIFFERENT story on the same tree. A governor that bills the wrong
    //    agent teaches agents that gates are a lottery, which is worse than no governor.
    const asAgent = (command, sid, agent) =>
      run(GOV, { ...bash(command), session_id: sid, agent_id: agent }, proj,
        { SISAAS_SUITE_LEDGER_PATH: LEDGER, SISAAS_HEAVY_LOCK: '0' })
    asAgent('npm test', 'shared', 'agent-one')
    asAgent('npm test', 'shared', 'agent-one')
    const oneBlocked = asAgent('npm test', 'shared', 'agent-one')
    const twoFresh = asAgent('npm test', 'shared', 'agent-two')
    expect('a second agent in the SAME session has its own budget',
      oneBlocked.code === 2 && twoFresh.code === 0,
      `agent-one third run: ${oneBlocked.code} (want 2) · agent-two first run: ${twoFresh.code} (want 0)\n      ` +
      'If agent-two is refused, the key collapsed back to the session and one story is paying for another\'s runs.')

    // 3. THE ESCAPE HATCH HAS TO BE REACHABLE FROM WHERE THE AGENT STANDS. The refusal told agents
    //    to "set SISAAS_SUITE_BUDGET=0 for that one command" — but the hook reads its own
    //    process.env BEFORE the command text is parsed, so an inline prefix never arrived. The
    //    instruction was impossible to follow, and the agent that tried it reported so rather than
    //    concluding it had misread. An instruction that cannot be obeyed is worse than none.
    const over = budget('SISAAS_SUITE_BUDGET=0 npm test', 'sC')
    expect('the documented override works from the COMMAND TEXT, where an agent can actually type it',
      over.code === 0,
      `exit ${over.code} — the refusal message names this exact command; if it does not work, the\n      ` +
      'message is telling agents to do something impossible, which is how a governor loses the\n      ' +
      'benefit of the doubt it needs to keep working.')

    // And the override must be deliberate, not ambient: a bare mention inside an argument is not
    // a prefix and must not lift the budget.
    const notOverride = budget('npm test -- --reporter=SISAAS_SUITE_BUDGET=0', 'sD')
    budget('npm test', 'sD'); budget('npm test', 'sD')
    const stillBlocked = budget('npm test', 'sD')
    expect('a bare mention in an argument does not lift the budget',
      notOverride.code === 0 && stillBlocked.code === 2,
      'the override is an assignment prefix, not any occurrence of the name — otherwise a guard is\n      ' +
      'disabled by accident and nobody can tell from the transcript that it was')

    // The block message must name WHOSE counter it is. The report that found the keying defect
    // said "I have made exactly one run and it says #5" — that question is only answerable if the
    // key is printed at the moment of refusal.
    // ── A search rooted at `/` is refused outright, not queued (2026-09-11) ─────────────
    //
    // THREE agents ran one the same day, abandoned it after finding the answer another way,
    // and left it walking the disk: 2h52m, 58m and 58m — all three still going hours after
    // their stories had CLOSED, all three killed by hand only because the founder saw them in
    // the task list and asked what they were. The concurrency governor cannot help, and
    // putting this in HEAVY_PATTERNS would be WORSE: the machine-wide lock would then be held
    // for an hour by a command that is not even using the CPU.
    const rooted = (command) =>
      run(GOV, bash(command), proj, { SISAAS_HEAVY_LOCK: '0', SISAAS_SUITE_LEDGER_PATH: LEDGER })

    for (const cmd of [
      'find / -maxdepth 6 -iname "trace.js"',
      'which sisaas 2>&1; find / -maxdepth 6 -iname "trace.js" | grep -i sisaas',
      'rg -n pattern /',
      'grep -rn foo /',
    ]) {
      const r = rooted(cmd)
      expect(`rooted search refused: ${cmd.slice(0, 40)}`,
        r.code === 2 && /rg -n/.test(r.err),
        `exit ${r.code} — and a refusal that does not name the SCOPED command to run instead is a\n      ` +
        'refusal that gets worked around. All three real cases were hunting a file that\n      ' +
        '`readlink -f "$(which sisaas)"` resolves in one command.')
    }

    // A depth limit must NOT exempt it — one of the three real cases carried `-maxdepth 6`
    // and still ran 58 minutes, because the breadth at depth 6 from `/` is the whole machine.
    expect('a depth limit does not exempt a rooted search',
      rooted('find / -maxdepth 2 -name x').code === 2,
      'the cost of a rooted search is breadth, not depth')

    // And the scoped forms — the ones agents SHOULD be running — must stay free.
    for (const cmd of [
      'find . -name "*.test.ts"',
      'find src/ -name x.ts',
      'rg -n pattern src/ scripts/',
      'find /c/Users/<you>/Desktop/Example Project -name x',
    ]) {
      expect(`scoped search passes: ${cmd.slice(0, 40)}`, rooted(cmd).code === 0,
        'if an ordinary project search is refused, agents stop searching — which costs more than\n      ' +
        'the hour this rule saves')
    }

    // ── INF-32: a guard that cannot tell MENTION from USE teaches agents not to mention ───
    //
    // 2026-09-15, and the third recorded time: a `git commit` whose MESSAGE explained why rooted
    // searches are refused was itself refused, because the pattern matched the prohibited form
    // quoted inside the heredoc body. Twice before to the implementer of INF-15. The refusal is
    // cheap to work around — reword the message — and that IS the damage: the next report omits
    // the sentence that explained the rule, and the reader after that has no idea why.
    //
    // The pairs below are the whole point. Each mention that must pass sits beside the use of the
    // same text that must still be refused, so a fix that simply stopped looking would fail here.
    const heredoc = (body, opener = "git commit -q -F - <<'EOF'") => `${opener}\n${body}\nEOF`

    for (const [label, cmd] of [
      ['a commit message that QUOTES a rooted search',
        heredoc('Tres agentes dejaron un find / caminando el disco el mismo dia — ahora se rechaza')],
      // Every case here quotes a ROOTED SEARCH specifically, and that is not an accident. The
      // `rooted()` helper runs with SISAAS_HEAVY_LOCK=0, which is the only way to test this block
      // without taking the machine-wide lock — and it also switches off everything downstream,
      // so a commit message quoting `npm test` could not be refused in this harness whatever the
      // code did. An assertion the fix and its absence both satisfy measures nothing, so those
      // are not written here. The `executablePart` seam is shared by both paths.
      ['a commit message on a later line of the body',
        heredoc('Contexto\n\nel arreglo: find / se rechaza en vez de encolarse')],
      ['-m carrying the same prose',
        'git commit -m "el hook rechaza find / y explica por que"'],
      ['--message= carrying the same prose',
        'git commit --message="ahora find / se rechaza, no se encola"'],
    ]) {
      const r = rooted(cmd)
      expect(`INF-32 — mention passes: ${label}`, r.code === 0,
        `exit ${r.code} — the shell hands a heredoc body to stdin and a -m value to git; neither is\n      ` +
        'a command it will run. Refusing them teaches agents to stop naming the thing in their\n      ' +
        'reports, which costs the next reader the only sentence that explained the rule.')
    }

    // ── The four bypasses the FIRST version of this fix opened, found by review ───────────
    //
    // Measured 2026-09-15 against `7993f21~1`: the hook BEFORE the mention/use fix refused all
    // four of these, and the fix let them through while it was closing the other defect. That is
    // the shape worth keeping the cases for — a guard that narrows its own scope trades one hole
    // for another unless it proves what it stopped looking at cannot run.
    //
    // All four are one family: COMMAND SUBSTITUTION inside a region treated as data. Verified
    // against the real shell, not reasoned about:
    //   bash -c 'git() { echo "got: $*"; }; git commit -m "$(echo X)"'   →  got: commit -m X
    //   an UNQUOTED heredoc delimiter expands `$(…)` in the body; `<<'EOF'` does not
    //   eval "$(cat <<EOF … EOF)" runs the body
    for (const [label, cmd] of [
      ['-m carrying a command substitution', 'git commit -m "$(find / -name x)"'],
      ['--message= carrying a command substitution', 'git commit --message="$(find / -name x)"'],
      ['an UNQUOTED heredoc delimiter — the shell expands the body',
        'git commit -q -F - <<EOF\nnote $(find / -name x)\nEOF'],
      ['a heredoc consumed by eval',
        'eval "$(cat <<\'EOF\'\nfind / -name x\nEOF\n)"'],
    ]) {
      const r = rooted(cmd)
      expect(`INF-32 — substitution in a "data" region is still a USE: ${label}`, r.code === 2,
        `exit ${r.code} — the shell runs \`$(…)\` before the receiving command sees anything, so a\n      ` +
        'dropped region carrying one carried a live command. Dropping a region is only safe when\n      ' +
        'the delimiter is quoted, nothing on the opener line runs it, and it holds no substitution.')
    }

    for (const [label, cmd] of [
      ['the same text actually RUN, not quoted', 'find / -maxdepth 6 -iname "trace.js"'],
      ['a heredoc fed to a SHELL is a program, not data',
        heredoc('find / -name "*.js"', "bash <<'EOF'")],
      ['a heredoc fed to NODE is a program too',
        heredoc('require("child_process").execSync("find / -name x")', "node <<'EOF'")],
      ['a real command on the same line as a heredoc opener',
        `find / -name x; ${heredoc('harmless prose')}`],
    ]) {
      const r = rooted(cmd)
      expect(`INF-32 — use is still refused: ${label}`, r.code === 2,
        `exit ${r.code} — stripping data must never strip something the shell executes. A heredoc\n      ` +
        'piped into an interpreter IS the program; the body has to stay in scope.')
    }

    expect('the refusal names the key it counted against',
      /counted against:/.test(oneBlocked.err),
      'without it, an agent reporting a wrong count cannot say which counter was wrong, and the\n      ' +
      'next investigation starts from zero')
  }

  for (const scoped of ['npx vitest run src/lib/foo.test.ts', "npx vitest run -t 'STORY-R1'", 'npm test -- src/lib/foo.test.ts']) {
    const r = budget(scoped, 'sA')
    expect(`scoped run is never budgeted: ${scoped.slice(0, 34)}`, r.code === 0,
      'the escape from this budget must be the thing we wanted agents doing anyway — a narrowed run, whose number is attributable to the story that ran it')
  }

  // MENTION is not USE, in this budget too. Measured 2026-09-15, before the runner had to be the
  // PROGRAM a segment runs: a grep whose PATTERN is `npm test`, an echo appending it to a log, and
  // `grep vitest run out.log` each counted as a full suite run and spent the budget. That is
  // INF-32's defect in the other ledger, and the cost is not the refusal — an agent whose budget is
  // spent by a READ stops saving suite output to a file so it can read it back, which is the exact
  // practice this harness recommends. Both directions are asserted: the three reads below must be
  // free, and the two real runs after them must still be counted, or "free" would be free for
  // everything.
  // One session id EACH. Sharing one was this fixture's own first defect: with a budget of two, the
  // first two readings passed under the mutant simply because the ledger had room, so two of the
  // three rows were green for the wrong reason and only the third measured anything. A row that
  // passes because a counter has not filled yet is not asserting that nothing was counted.
  for (const [reading, session] of [
    ['grep -n "npm test" out.txt', 'sR1'],
    ['echo "npm test" >> notes.txt', 'sR2'],
    ['grep vitest run out.log', 'sR3'],
  ]) {
    const r = budget(reading, session)
    expect(`reading leaves the ledger untouched: ${reading.slice(0, 26)}`,
      budget('npm test', session).code === 0 && budget('npm test', session).code === 0,
      'two real runs must still fit afterwards — if the read had been counted, the second would be refused')
    expect(`reading is not running: ${reading.slice(0, 32)}`, r.code === 0,
      `exit ${r.code} — the command never invokes a runner; counting it charges a READ against a ceiling\n      ` +
      'that exists to stop CONCURRENT WORK, and teaches the agent to stop saving output it can read back')
  }
  expect('and the budget still counts a real run after those reads',
    budget('npm test', 'sR').code === 0 && budget('npm test', 'sR').code === 0 && budget('npm test', 'sR').code === 2,
    'if the reads had been counted this third run would already be over budget; if nothing is counted\n      ' +
    'at all the whole governor is off, and "reading is free" would be passing for the wrong reason')

  expect('no session id: never guess, never block',
    budget('npm test', '').code === 0 && budget('npm test', '').code === 0 && budget('npm test', '').code === 0,
    'a hook that cannot tell whose run this is must not invent an owner — it would refuse a legitimate first run under a client that sends no id')

  // ── The PowerShell tool (2026-10-04) ───────────────────────────────────────────────────
  //
  // On Windows Claude Code offers `PowerShell` beside `Bash`, with the same `command`, `timeout`
  // and `run_in_background` fields — and this governor returned on `tool !== 'Bash'` under a
  // matcher that named Bash alone. Measured before the fix: `npm test` through that tool, beside a
  // lock another run held, exited 0. Two suites on one machine is the freeze this file exists to
  // prevent, one tool over. The release sub-hook ignored PowerShell too, so a governor that had
  // learned the tool alone would have held the lock for the whole lease after every PowerShell run.
  {
    const ps = (command, extra = {}) => ({ tool_name: 'PowerShell', tool_input: { command, timeout: 1000 }, ...extra })
    try { unlinkSync(LOCK) } catch {}
    let p = run(GOV, ps('Get-ChildItem src', { tool_use_id: 'p1' }), proj)
    expect('PowerShell: a light command passes untouched', p.code === 0 && !existsSync(LOCK), `exit ${p.code}, lock=${existsSync(LOCK)}`)
    p = run(GOV, ps('npm test', { tool_use_id: 'p2' }), proj)
    const psHeld = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : {}
    expect('PowerShell: a heavy command takes the lock', p.code === 0 && psHeld.tool_use_id === 'p2', `exit ${p.code}, holder=${psHeld.tool_use_id}`)
    p = run(GOV, bash('pnpm test', { tool_use_id: 'b3' }), proj)
    expect('a Bash heavy run is refused while a PowerShell one holds the lock', p.code === 2, `exit ${p.code} — the lock is one per MACHINE, whichever tool took it`)
    p = run(GOV, ps('npx vitest run', { tool_use_id: 'p3' }), proj)
    expect('PowerShell: a second heavy command is refused while the lock is held',
      p.code === 2 && /another one is still running/.test(p.err), `exit ${p.code} — two test runs could stack`)
    p = run(GOV, ps(`Set-Location -Path "${proj}"; npm run build`, { tool_use_id: 'p4' }), outside)
    expect('PowerShell: Set-Location into the project is in scope from outside', p.code === 2,
      `exit ${p.code} — Set-Location is PowerShell's cd, and the governor followed only cd`)
    run(REL, ps('npm test', { tool_use_id: 'not-the-holder' }), proj)
    expect('release ignores a foreign PowerShell tool_use_id', existsSync(LOCK), 'a stranger freed the lock')
    run(REL, ps('npm test', { tool_use_id: 'p2' }), proj)
    expect('release frees the lock for its PowerShell holder', !existsSync(LOCK),
      'every PowerShell heavy run would hold the machine-wide lock for its full lease')

    // The rooted search, in PowerShell's words. `find /` has no PowerShell meaning (`find` is
    // FIND.EXE, a text filter); `Get-ChildItem C:\ -Recurse -Filter x` is the same hour-long walk.
    const rootedPs = (command, tool = ps) =>
      run(GOV, tool(command), proj, { SISAAS_HEAVY_LOCK: '0', SISAAS_SUITE_LEDGER_PATH: LEDGER })
    for (const cmd of [
      'Get-ChildItem -Path C:\\ -Recurse -Filter trace.js -ErrorAction SilentlyContinue',
      'gci / -r -fi trace.js',
      'Get-ChildItem C:/ -Recurse -Depth 6 -Filter "*.js"',
      'ls \\ -Recurse',
      'dir C:\\ -rec | Select-String sisaas',
    ]) {
      const q = rootedPs(cmd)
      expect(`PowerShell: rooted listing refused: ${cmd.slice(0, 44)}`,
        q.code === 2 && /Get-ChildItem src -Recurse/.test(q.err),
        `exit ${q.code} — and the refusal must name the scoped PowerShell form, or it gets worked around`)
    }
    for (const cmd of ['Get-ChildItem src -Recurse -Filter x.ts', 'Get-ChildItem -Recurse -Filter x.ts', 'Get-ChildItem C:\\', 'gci C:\\Users\\x\\Desktop\\proj -r']) {
      expect(`PowerShell: scoped listing passes: ${cmd.slice(0, 40)}`, rootedPs(cmd).code === 0,
        'an ordinary project search must stay free in either shell')
    }
    expect('Bash: `ls -r /` is a REVERSED listing of /, not a recursive one', rootedPs('ls -r /', bash).code === 0,
      'in PowerShell ls is Get-ChildItem and -r is -Recurse; in Bash it is GNU ls and -r reverses — the dialect decides')

    // The budget's escape hatch in PowerShell's own form. `SISAAS_SUITE_BUDGET=0 npm test` is not
    // PowerShell — it reads as a command named `SISAAS_SUITE_BUDGET=0` — so a refusal that prints it
    // to a PowerShell agent prints an instruction that cannot be obeyed (see the Bash case above).
    const psBudget = (command, sid) =>
      run(GOV, ps(command, { session_id: sid }), proj, { SISAAS_SUITE_LEDGER_PATH: LEDGER, SISAAS_HEAVY_LOCK: '0' })
    psBudget('npm test', 'sPS'); psBudget('npm test', 'sPS')
    const psThird = psBudget('npm test', 'sPS')
    expect('PowerShell: the third full run is refused and names the $env: override',
      psThird.code === 2 && psThird.err.includes('$env:SISAAS_SUITE_BUDGET=0; npm test'),
      `exit ${psThird.code} — ${(psThird.err.match(/SISAAS_SUITE_BUDGET[^\n]*/) || ['(no override named)'])[0]}`)
    expect('PowerShell: the $env: override typed in the command works',
      psBudget('$env:SISAAS_SUITE_BUDGET=0; npm test', 'sPS').code === 0,
      'the form the refusal names has to be the form that works')
    expect('PowerShell: the override MENTIONED inside an argument lifts nothing',
      psBudget("npm test -- --reporter='$env:SISAAS_SUITE_BUDGET=0'", 'sPS').code === 2,
      'the same rule as the Bash prefix: a statement, not any occurrence of the name')

    // INF-32 in PowerShell: a here-string is PowerShell's heredoc. `git commit -m @'…'@` is how a
    // PowerShell agent writes a multi-line message, and the governor must read it as data — the
    // same rule as a quoted heredoc — while a here-string that something RUNS stays in scope.
    for (const [label, cmd] of [
      ['a here-string commit message QUOTING a rooted listing', "git commit -q -m @'\nTres agentes dejaron un Get-ChildItem C:\\ -Recurse caminando\n'@"],
      ['a here-string piped into git commit -F -', "@'\nel arreglo: find / se rechaza\n'@ | git commit -q -F -"],
    ]) {
      expect(`PowerShell INF-32 — mention passes: ${label}`, rootedPs(cmd).code === 0,
        'a commit message explaining the rule is not the rule being broken')
    }
    for (const [label, cmd] of [
      ['an expandable here-string whose $( ) runs the listing', 'git commit -q -m @"\nnota $(Get-ChildItem C:\\ -Recurse -Filter x)\n"@'],
      ['a here-string handed to Invoke-Expression', "Invoke-Expression @'\nGet-ChildItem C:\\ -Recurse -Filter x\n'@"],
      ['a here-string piped into iex', "@'\nGet-ChildItem C:\\ -Recurse\n'@ | iex"],
    ]) {
      expect(`PowerShell INF-32 — use is still refused: ${label}`, rootedPs(cmd).code === 2,
        'a here-string that something executes is a program, not data')
    }
    // A here-string is PowerShell syntax and nothing else. In Bash a line that merely ENDS in `@"`
    // (an address in an echo) opens nothing — reading it as an opener would drop every line after
    // it from the scan, and a rooted search on the next line would walk out unrefused.
    expect('Bash: a line ending in @" does not hide the next line from the scan',
      rootedPs('echo "mail the founder at juan@"\nfind / -name trace.js', bash).code === 2,
      'only PowerShell has here-strings; in Bash the second line is a command like any other')
    // Monitor (R1-01, 2026-10-05): the third shell. Its command is long-lived by design — it streams
    // until it exits or `timeout_ms` (up to 30 min) — and its tool call RETURNS as soon as it starts,
    // so a heavy run through it is a background run: it must take the lock with a background lease
    // sized to timeout_ms, and the release sub-hook must NOT free it when the call returns.
    try { unlinkSync(LOCK) } catch {}
    const mon = (command, extra = {}) => ({ tool_name: 'Monitor', tool_input: { command, description: 'x', timeout_ms: 900000 }, ...extra })
    p = run(GOV, mon('npm test 2>&1 | grep --line-buffered -E "FAIL|passed"', { tool_use_id: 'm1' }), proj)
    const mHeld = existsSync(LOCK) ? JSON.parse(readFileSync(LOCK, 'utf8')) : {}
    expect('Monitor: a heavy command takes a BACKGROUND lease sized to timeout_ms',
      p.code === 0 && mHeld.tool_use_id === 'm1' && mHeld.background === true && mHeld.expires_at >= Date.now() + 850000,
      `exit ${p.code}, lock ${JSON.stringify(mHeld).slice(0, 160)}`)
    run(REL, mon('npm test', { tool_use_id: 'm1' }), proj)
    expect('release leaves a Monitor lease alone — the call returned, the command did not', existsSync(LOCK),
      'freeing it would let a second suite start beside the one still streaming')
    p = run(GOV, bash('pnpm test', { tool_use_id: 'b-after-m' }), proj, { SISAAS_HEAVY_ALIVE_PATTERN: '.' })
    expect('a Bash heavy run is refused while a Monitor suite runs', p.code === 2, `exit ${p.code}`)
    try { unlinkSync(LOCK) } catch {}
    expect('Monitor: a rooted search is refused', rootedPs('find / -name trace.js', mon).code === 2,
      'Monitor is Bash-dialect: the same refusal')

    writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'holder', command: 'pnpm build', label: 'x', cwd: proj, pid: process.pid, acquired_at: 'x', expires_at: Date.now() + 600000 }))
    p = run(GOV, ps("git commit -q -m @'\nvitest: the config now pins pool=forks\n'@", { tool_use_id: 'pm' }), proj)
    expect('PowerShell: a commit message naming vitest does not queue behind the heavy lock', p.code === 0,
      `exit ${p.code} — the Bash -m "…" form has been data since INF-32; the here-string must be too`)
    try { unlinkSync(LOCK) } catch {}
  }

  // A2 (2026-10-05): a package manager's own options BEFORE the script name. `pnpm -C apps/web build`
  // and `npm --prefix apps/web test` are how a monorepo runs one package — and the pattern wanted the
  // script right after the manager, so both ran beside a held lock. Each must take the lock (and so
  // be refused while another holds it); an option that runs nothing heavy stays light.
  {
    try { unlinkSync(LOCK) } catch {}
    const holder = () => writeFileSync(LOCK, JSON.stringify({ tool_use_id: 'holder', command: 'pnpm build', label: 'x', cwd: proj, pid: process.pid, acquired_at: 'x', expires_at: Date.now() + 600000 }))
    for (const cmd of ['pnpm -C apps/web build', 'npm --prefix apps/web test', 'pnpm --filter web test', 'yarn --cwd apps/web build',
      'npm --silent run test', 'pnpm -r --parallel build', 'pnpm --dir=apps/web install', 'npm -w apps/web run build']) {
      holder()
      const q = run(GOV, bash(cmd, { tool_use_id: 'opt' }), proj, { SISAAS_HEAVY_ALIVE_PATTERN: '.' })
      expect(`A2: options before the script are still heavy: ${cmd}`, q.code === 2, `exit ${q.code} — it ran beside a held lock`)
      const s = run(GOV, { tool_name: 'PowerShell', tool_input: { command: cmd, timeout: 1000 }, tool_use_id: 'opt-ps' }, proj, { SISAAS_HEAVY_ALIVE_PATTERN: '.' })
      expect(`A2: options before the script are still heavy (PowerShell): ${cmd}`, s.code === 2, `exit ${s.code}`)
    }
    for (const cmd of ['pnpm -C apps/web why react', 'npm --prefix apps/web ls', 'pnpm --filter web outdated']) {
      holder()
      const q = run(GOV, bash(cmd, { tool_use_id: 'opt-light' }), proj, { SISAAS_HEAVY_ALIVE_PATTERN: '.' })
      expect(`A2: options before a light subcommand stay light: ${cmd}`, q.code === 0, `exit ${q.code}`)
    }
    try { unlinkSync(LOCK) } catch {}
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — heavy-command governor check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')
if (failures.length) {
  console.log('❌ THE GOVERNOR DOES NOT GOVERN')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ One heavy command at a time, per machine; overload refused; stale leases reaped.')
console.log('')
