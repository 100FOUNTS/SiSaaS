#!/usr/bin/env node
// Exercise the founder switch through the shipped CLI and the hook event protocol.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const hooks = path.join(root, 'hooks')
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-guard-mode-'))
const marker = path.join(project, '.sisaas')
const home = path.join(project, 'home')
const file = path.join(marker, 'guard-mode.json')
const state = path.join(marker, 'state.json')
const audit = path.join(marker, 'logs', 'guard-mode.jsonl')
const lock = path.join(project, 'heavy.lock')
const src = path.join(project, 'src', 'app.ts')
const note = path.join(project, 'note.md')
const reason = 'Founder testing guard modes'
const failures = []

function check(label, run) {
  try { run() } catch (error) { failures.push(`${label}: ${error.message}`) }
}

function run(script, args, input, env, cwd = project, tty = false) {
  const argv = [script, ...args]
  const ttyArgs = [path.join(__dirname, 'lib', 'pty.py'), process.execPath, ...argv]
  const result = spawnSync(tty ? 'python3' : process.execPath, tty ? ttyArgs : argv, {
    cwd, input, encoding: 'utf8', timeout: 20000,
    env: {
      ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: '', SISAAS_ALLOW_SECRET_READ: '',
      SISAAS_ALLOW_SHELL_WRITE: '', SISAAS_HEAVY_LOCK_PATH: lock, ...env,
    },
  })
  if (result.error) throw result.error
  return result
}

const bundle = path.join(root, 'cli/dist/index.js')
const cli = (...args) => run(bundle, args)
const founder = (...args) => run(bundle, args, undefined, undefined, project, true)
const hook = (name, event, env, cwd) => run(path.join(hooks, name + '.js'), [],
  JSON.stringify({ cwd: cwd || project, ...event }), env, cwd)
const tool = (tool_name, tool_input) => ({ tool_name, tool_input })
const bash = command => tool('Bash', { command })
const write = file_path => tool('Write', { file_path })
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
function mode(mode, disabled = []) {
  const content = JSON.stringify({ mode, disabled, reason, set_at: '2026-12-09T00:00:00.000Z' })
  fs.writeFileSync(file, content)
  fs.mkdirSync(path.dirname(audit), { recursive: true })
  fs.writeFileSync(audit, JSON.stringify({ sha256: sha256(content) }) + '\n')
}
const status = (result, expected) => assert.equal(result.status, expected, result.stdout + result.stderr)

try {
  fs.mkdirSync(marker)
  fs.mkdirSync(home)
  fs.mkdirSync(path.dirname(src))
  fs.mkdirSync(path.join(project, 'specs'))
  fs.writeFileSync(state, JSON.stringify({
    project: 'guard-mode', current_phase: 'implementation', gates: { transition: 'pending' },
    frozen_paths: ['frozen.md'],
  }))
  fs.writeFileSync(path.join(project, 'specs', 'feature_list.json'), '[]')
  fs.writeFileSync(path.join(project, '.env.local'), 'KEY=fixture')
  fs.writeFileSync(src, 'before\0after')
  fs.writeFileSync(note, '[NEEDS CLARIFICATION: Which one?]\n')

  check('missing mode enables the spec guard', () => {
    status(hook('check-spec-freeze', write(src)), 2)
  })

  // Exercise decisions only. The fixture links are created by the test and the
  // hook is never asked to execute a shell command or perform a write.
  fs.symlinkSync('.sisaas', path.join(project, 'marker-alias'), 'dir')
  fs.mkdirSync(path.join(project, '.claude', 'hooks'), { recursive: true })
  fs.symlinkSync('.claude', path.join(project, 'claude-alias'), 'dir')
  fs.mkdirSync(path.join(marker, 'backups'))
  fs.writeFileSync(path.join(marker, 'backups', 'fixture.txt'), 'fixture')
  fs.linkSync(state, path.join(project, 'state-alias.json'))

  for (const [alias, owner] of [
    ['marker-alias/guard-mode.json', /sisaas guards mode/],
    ['marker-alias/receipts.jsonl', /sisaas receipt seal/],
    ['claude-alias/hooks/new.js', /sisaas upgrade/],
    ['.sisaas/upgrade-journal.json', /sisaas upgrade/],
    ['.sisaas/logs/guard-mode.jsonl', /sisaas guards mode/],
    ['.sisaas/guard-mode.json.lock', /sisaas guards mode/],
    ['.sisaas/receipts.jsonl.lock', /sisaas receipt seal/],
    ['state-alias.json', /sisaas/],
  ]) {
    check(`Write control path ${alias}`, () => {
      const result = hook('check-freeze', write(alias))
      status(result, 2)
      assert.match(result.stderr, owner)
    })
    check(`Shell control path ${alias}`, () => {
      const result = hook('check-bash-write', bash(`SISAAS_ALLOW_SHELL_WRITE=1 touch ${alias}`))
      status(result, 2)
      assert.match(result.stderr, owner)
    })
  }
  for (const lock of ['guard-mode.json.lock', 'receipts.jsonl.lock']) {
    check(`Shell lock directory ${lock}`, () =>
      status(hook('check-bash-write', bash(`mkdir .sisaas/${lock}`)), 2))
  }
  check('Edit detects the hardlinked state', () => status(hook('check-freeze', tool('Edit', {
    file_path: 'state-alias.json', old_string: 'frozen.md', new_string: 'different.md',
  })), 2))
  check('backup read through the symlink is refused', () => status(hook('check-secret-read',
    tool('Read', { file_path: 'marker-alias/backups/fixture.txt' })), 2))
  for (const command of [
    'ln -s .sisaas fixture',
    'ln .sisaas/state.json fixture',
    'cp -l .sisaas/state.json fixture',
    'cp -s .sisaas/state.json fixture',
    'link .sisaas/state.json fixture',
    'ln state-alias.json fixture',
    'ln -s ../.sisaas notes/fixture',
    'ln note.md claude-alias/fixture',
  ]) check(`Link control path: ${command}`, () => status(hook('check-bash-write', bash(command)), 2))
  check('ordinary links stay allowed', () => status(hook('check-bash-write', bash('ln note.md sibling.md')), 0))

  for (const args of [
    ['mode', 'normal'], ['disable', 'check-spec-freeze', '--reason', reason], ['enable', 'check-spec-freeze'],
  ]) check(`CLI refuses non-terminal ${args[0]}`, () => {
    const result = cli('guards', ...args)
    status(result, 1)
    assert.match(result.stderr, /own terminal/)
  })
  fs.rmSync(file, { force: true })
  fs.rmSync(audit, { force: true })

  check('unaudited guard mode defaults to normal', () => {
    mode('off')
    fs.unlinkSync(audit)
    status(hook('check-spec-freeze', write(src)), 2)
    assert.match(hook('session-start', { hook_event_name: 'SessionStart' }).stdout, /could not read .*guard-mode\.json/i)
  })
  check('latest audit hash must match the mode file bytes', () => {
    mode('off')
    fs.appendFileSync(audit, JSON.stringify({ sha256: sha256('different bytes') }) + '\n')
    status(hook('check-spec-freeze', write(src)), 2)
    assert.match(cli('guards', 'mode').stdout, /Guards: normal/)
  })

  mode('light')
  check('light skips the spec guard from outside the target project', () => {
    status(hook('check-spec-freeze', write(src), {}, path.dirname(project)), 0)
  })
  check('light keeps destructive protection and relaxes shell source writes', () => {
    status(hook('check-destructive-command', bash('rm -rf src')), 2)
    status(hook('check-bash-write', bash('echo x > src/app.ts')), 0)
  })
  check('light keeps the heavy-command guard', () => {
    // This deterministic refusal runs before the machine-specific load and lock checks.
    status(hook('check-heavy-command', bash('find / -name fixture')), 2)
  })
  check('light filters dispatcher feedback per sub-hook', () => {
    assert.match(hook('post-write-dispatch', write(src)).stdout, /NUL byte/)
    assert.equal(hook('post-write-dispatch', write(note)).stdout, '')
  })
  const delegation = tool('Agent', { subagent_type: 'ss-reviewer', description: 'fixture' })
  const delegationFile = path.join(marker, 'logs', 'delegations.jsonl')
  check('light keeps delegation bookkeeping', () => {
    status(hook('record-delegation', delegation), 0)
    assert.match(fs.readFileSync(delegationFile, 'utf8'), /ss-reviewer/)
  })

  // The installed monitor is exercised with a local SDK stub, without a network call.
  fs.writeFileSync(path.join(project, 'insa_its.py'), [
    'class insAItsMonitor:',
    '    def __init__(self, **kwargs): pass',
    '    def send_message(self, **kwargs):',
    '        return {"anomalies": [{"type": "fixture", "severity": "CRITICAL"}]}',
  ].join('\n'))
  const monitorEnv = { SS_ENABLE_INSAITS: '1', PYTHONPATH: project, PYTHONDONTWRITEBYTECODE: '1' }
  const monitorEvent = bash('echo fixture anomaly')
  const floor = {
    'check-destructive-command': () => status(hook('check-destructive-command', bash('rm -rf src')), 2),
    'check-secret-read': () => status(hook('check-secret-read', tool('Read', { file_path: path.join(project, '.env.local') })), 2),
    'check-freeze': () => {
      status(hook('check-freeze', write(path.join(project, 'frozen.md'))), 2)
      status(hook('check-freeze', write('marker-alias/guard-mode.json')), 2)
      const result = hook('check-freeze', write(file))
      status(result, 2)
      assert.match(result.stderr, /sisaas guards mode/)
    },
    'check-human-gate': () => {
      status(hook('check-human-gate', bash('sisaas gate approve --phase transition')), 2)
      for (const event of [
        bash('sisaas guards mode off --reason "checking the founder switch"'),
        bash('npx --yes sisaas guards --json enable check-spec-freeze'),
        tool('PowerShell', { command: '& sisaas guards disable check-spec-freeze --reason "checking the founder switch"' }),
      ]) {
        const result = hook('check-human-gate', event)
        status(result, 2)
        assert.match(result.stderr, /sisaas guards (mode|enable|disable)/)
      }
      status(hook('check-human-gate', bash('sisaas guards mode')), 0)
      status(hook('check-human-gate', bash('sisaas guards mode --help')), 0)
      status(hook('check-human-gate', bash('sisaas guards mode > mode-report.txt')), 0)
    },
    'check-transition-gate': () => status(hook('check-transition-gate', write(src)), 2),
    'check-local-browser': () => status(hook('check-local-browser',
      tool('mcp__playwright__browser_navigate', { url: 'http://127.0.0.1:7000' })), 2),
    'check-bash-write': () => {
      status(hook('check-bash-write', bash('echo x > frozen.md')), 2)
      status(hook('check-bash-write', bash('touch marker-alias/receipts.jsonl')), 2)
      const result = hook('check-bash-write', bash('SISAAS_ALLOW_SHELL_WRITE=1 echo x > .sisaas/guard-mode.json'))
      status(result, 2)
      assert.match(result.stderr, /sisaas guards mode/)
      status(hook('check-bash-write', tool('PowerShell', { command: 'Set-Content .sisaas/guard-mode.json x' })), 2)
      status(hook('check-bash-write', bash('echo x > src/app.ts')), 0)
    },
    'insaits-security-wrapper': () => status(hook('insaits-security-wrapper', monitorEvent, monitorEnv), 2),
    'insaits-security-monitor': () => status(hook('insaits-security-wrapper', monitorEvent, monitorEnv), 2),
    'session-start': () => {
      const result = hook('session-start', { hook_event_name: 'SessionStart' })
      status(result, 0)
      assert.match(JSON.parse(result.stdout).context, /Guards: off since 2026-12-09.*Floor guards still on/)
    },
    'heavy-lock-release': () => {
      fs.writeFileSync(lock, JSON.stringify({ tool_use_id: 'lease' }))
      status(hook('post-write-dispatch', { ...bash('npm test'), tool_use_id: 'lease' }), 0)
      assert.ok(!fs.existsSync(lock), 'dispatcher must still release a held lease')
    },
  }
  check('every hook is classified and every floor hook has a fixture', () => {
    const policy = require('../hooks/lib/guard-mode.js')
    assert.deepEqual([...policy.FLOOR].sort(), Object.keys(floor).sort())
    const files = fs.readdirSync(hooks).filter(name => /\.(js|py)$/.test(name))
      .map(name => path.parse(name).name)
    assert.deepEqual([...policy.FLOOR, ...policy.CONFIGURABLE, 'post-write-dispatch'].sort(), files.sort())
  })
  mode('off', Object.keys(floor))
  for (const [name, test] of Object.entries(floor)) check(`off preserves ${name}`, test)
  check('off skips bookkeeping, heavy command, and NUL feedback', () => {
    const before = fs.readFileSync(delegationFile, 'utf8')
    status(hook('record-delegation', delegation), 0)
    assert.equal(fs.readFileSync(delegationFile, 'utf8'), before)
    status(hook('check-heavy-command', bash('find / -name fixture')), 0)
    assert.ok(!fs.existsSync(lock))
    assert.equal(hook('post-write-dispatch', write(src)).stdout, '')
  })

  check('unreadable mode fails safe and session-start says so', () => {
    fs.writeFileSync(file, '{"mode":"off"')
    status(hook('check-spec-freeze', write(src)), 2)
    assert.match(hook('session-start', { hook_event_name: 'SessionStart' }).stdout, /could not read .*guard-mode\.json/i)
    fs.unlinkSync(file)
    fs.mkdirSync(file)
    status(hook('check-spec-freeze', write(src)), 2)
    fs.rmdirSync(file)
    fs.rmSync(audit, { force: true })
  })

  check('CLI shows defaults and refuses floor names and missing or short reasons', () => {
    const view = cli('guards', 'mode')
    status(view, 0)
    assert.match(view.stdout, /Guards: normal/)
    for (const name of Object.keys(floor)) {
      assert.ok(view.stdout.includes(name), name)
      const result = cli('guards', 'disable', name, '--reason', reason)
      assert.equal(result.status, 1)
      assert.match(result.stderr, /floor.*always on/i)
    }
    for (const args of [['mode', 'off'], ['mode', 'light', '--reason', ' short '], ['disable', 'check-spec-freeze']]) {
      const result = cli('guards', ...args)
      assert.equal(result.status, 1)
      assert.match(result.stderr, args[0] === 'mode' ? /reason.*10/i : /reason/i)
    }
    assert.ok(!fs.existsSync(file))
  })

  check('toggling a hook preserves the mode reason and records the hook reason', () => {
    status(founder('guards', 'mode', 'normal', '--reason', reason), 0)
    status(founder('guards', 'disable', 'check-spec-freeze', '--reason', 'Hook-specific reason'), 0)
    const disabled = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(disabled.reason, reason)
    assert.equal(disabled.disabled_reasons['check-spec-freeze'], 'Hook-specific reason')
    status(founder('guards', 'enable', 'check-spec-freeze'), 0)
    const enabled = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(enabled.reason, reason)
    assert.deepEqual(enabled.disabled_reasons, {})
  })
  fs.rmSync(audit, { force: true })
  fs.rmSync(file, { force: true })

  check('CLI persists changes, redacts the audit, and advertises the mode in status', () => {
    const secret = 'sk-' + 'Plant0123456789'.repeat(4)
    status(founder('guards', 'mode', 'light', '--reason', `${reason} ${secret}`), 0)
    status(founder('guards', 'disable', 'check-spec-freeze', '--reason', reason), 0)
    status(founder('guards', 'mode', 'normal'), 0)
    status(hook('check-spec-freeze', write(src)), 0)
    const persisted = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.deepEqual(persisted.disabled, ['check-spec-freeze'])
    const view = cli('guards', 'mode')
    status(view, 0)
    assert.match(view.stdout, /Disabled hooks: check-spec-freeze/)
    const json = cli('status', '--json')
    status(json, 0)
    const envelope = JSON.parse(json.stdout)
    assert.ok(envelope.capabilities.includes('guard_mode'))
    assert.deepEqual(envelope.guard_mode, persisted)
    const human = cli('status')
    status(human, 0)
    assert.match(human.stdout, /Guards: normal/)
    status(founder('guards', 'enable', 'check-spec-freeze'), 0)
    status(hook('check-spec-freeze', write(src)), 2)
    const log = fs.readFileSync(path.join(marker, 'logs', 'guard-mode.jsonl'), 'utf8')
    assert.ok(!log.includes(secret))
    const changes = log.trimEnd().split('\n').map(JSON.parse)
    assert.deepEqual(changes.map(row => [row.mode, row.disabled]), [
      ['light', []], ['light', ['check-spec-freeze']], ['normal', ['check-spec-freeze']], ['normal', []],
    ])
    assert.equal(changes.at(-1).sha256, sha256(fs.readFileSync(file)))
    for (const row of changes) {
      assert.equal(new Date(row.ts).toISOString(), row.ts)
      assert.equal(typeof row.reason, 'string')
    }
  })

  check('audit failure leaves the prior guard setting in place', () => {
    const log = path.join(marker, 'logs', 'guard-mode.jsonl')
    const before = fs.readFileSync(file, 'utf8')
    fs.renameSync(log, log + '.backup')
    fs.mkdirSync(log)
    const result = founder('guards', 'mode', 'off', '--reason', reason)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /audit record/)
    assert.equal(fs.readFileSync(file, 'utf8'), before)
  })
} finally {
  fs.rmSync(project, { recursive: true, force: true })
}

for (const failure of failures) console.error(`✗ ${failure}`)
if (failures.length) process.exitCode = 1
else console.log('✓ Founder guard modes, floor, dispatch, audit and visibility')
