#!/usr/bin/env node
// Exercise the project logs through the same stdin and exit codes as Claude Code.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const hooks = path.resolve(__dirname, '..', 'hooks')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-guard-log-'))
const failures = []
const secret = 'sk-' + 'Plant0123456789'.repeat(4)
const limit = 1024 * 1024

function check(label, run) {
  try { run() } catch (err) { failures.push(`${label}: ${err.message}`) }
}

function project(state = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'project-'))
  fs.mkdirSync(path.join(dir, '.sisaas'))
  fs.writeFileSync(path.join(dir, '.sisaas', 'state.json'), JSON.stringify(state))
  return dir
}

function runHook(hook, cwd, event, env = {}, hookDir = hooks) {
  const r = spawnSync(process.execPath, [path.join(hookDir, hook + '.js')], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: '', SISAAS_ALLOW_SECRET_READ: '', SISAAS_ALLOW_SHELL_WRITE: '', ...env },
    input: typeof event === 'string' ? event : JSON.stringify({ cwd, ...event }),
    encoding: 'utf8',
    timeout: 15000,
  })
  if (r.error) throw r.error
  return r
}

const tool = (tool_name, tool_input) => ({ tool_name, tool_input })
const bash = command => tool('Bash', { command })
const write = file_path => tool('Write', { file_path })
const logs = dir => path.join(dir, '.sisaas', 'logs')
const guardLog = dir => path.join(logs(dir), 'guard-blocks.jsonl')
const delegationLog = dir => path.join(logs(dir), 'delegations.jsonl')

function records(file) {
  if (!fs.existsSync(file)) return []
  const raw = fs.readFileSync(file, 'utf8')
  assert.ok(!raw.includes(secret), 'a planted credential reached disk')
  assert.ok(raw.endsWith('\n'), 'each JSONL record ends with a newline')
  return raw.trimEnd().split('\n').map(line => JSON.parse(line))
}

function timestamp(value) {
  assert.equal(new Date(value).toISOString(), value)
}

function refusal(hook, cwd, event, dir = cwd, env = {}) {
  const file = guardLog(dir)
  const before = records(file).length
  const r = runHook(hook, cwd, event, env)
  assert.equal(r.status, 2, 'refusal must still exit 2')
  const after = records(file)
  assert.equal(after.length, before + 1, 'refusal must append exactly one record')
  const { ts, ...entry } = after.at(-1)
  timestamp(ts)
  assert.deepEqual(entry, {
    hook,
    tool: event.tool_name || event.hook_event_name,
    reason: r.stderr.trimStart().split(/\r?\n/)[0].slice(0, 200),
    target: entry.target,
  })
  assert.equal(typeof entry.target, 'string')
  assert.ok(entry.target.length <= 200)
  return entry
}

function delegation(dir, cwd, event, env, hookDir) {
  const before = records(delegationLog(dir)).length
  const result = runHook('record-delegation', cwd, event, env, hookDir)
  assert.equal(result.status, 0)
  assert.equal(result.stdout + result.stderr, '')
  const after = records(delegationLog(dir))
  assert.equal(after.length, before + 1)
  const { ts, ...entry } = after.at(-1)
  timestamp(ts)
  return entry
}

try {
  const dir = project({ current_phase: 'implementation', frozen_paths: ['frozen'] })
  const outside = fs.mkdtempSync(path.join(tmp, 'outside-'))
  const nested = path.join(dir, 'src')
  fs.mkdirSync(nested)
  fs.mkdirSync(path.join(dir, 'specs'))
  const list = path.join(dir, 'specs', 'feature_list.json')
  fs.writeFileSync(list, '[]')

  check('secret read finds the project from a nested cwd', () => {
    const entry = refusal('check-secret-read', nested, tool('Read', { file_path: '../.env.local' }), dir)
    assert.equal(entry.target, '../.env.local')
  })
  check('secret read logs a shell target owned by another project', () => {
    const command = 'cat "' + path.join(dir, '.env.local').replace(/\\/g, '/') + '"'
    assert.equal(refusal('check-secret-read', outside, bash(command), dir).target, command)
  })
  check('transition gate logs in the project that owns the target', () => {
    const file = path.join(dir, 'src', 'page.tsx')
    assert.equal(refusal('check-transition-gate', outside, write(file), dir).target, file)
  })
  check('freeze logs in the project that owns the target', () => {
    const file = path.join(dir, 'frozen', 'page.tsx')
    assert.equal(refusal('check-freeze', outside, write(file), dir).target, file)
  })
  check('destructive command redacts before truncating', () => {
    const command = 'git reset --hard && echo ' + 'x'.repeat(162) + ' ' + secret + ' ' + 'x'.repeat(200)
    const { target } = refusal('check-destructive-command', dir, bash(command))
    assert.equal(target.length, 200)
    assert.ok(target.includes('[REDACTED:'), 'credential crossing the cutoff must be redacted')
    assert.ok(!target.includes(secret.slice(0, 12)), 'no credential prefix may survive the cutoff')
  })
  check('destructive command logs in a project named by its target', () => {
    refusal('check-destructive-command', outside, bash('rm -rf ' + path.join(dir, 'src').replace(/\\/g, '/')), dir)
  })
  check('spec freeze logs its refusal', () => {
    refusal('check-spec-freeze', dir, write(path.join(dir, 'src', 'page.tsx')))
  })
  check('shell write logs in the project that owns the target', () => {
    refusal('check-bash-write', outside, bash('echo x > "' + path.join(dir, 'src', 'page.tsx').replace(/\\/g, '/') + '"'), dir)
  })
  check('shell write keeps the target project when its state cannot be parsed', () => {
    const broken = project()
    fs.writeFileSync(path.join(broken, '.sisaas', 'state.json'), '{')
    const command = 'echo x > "' + path.join(broken, 'src', 'page.tsx').replace(/\\/g, '/') + '"'
    refusal('check-bash-write', outside, bash(command), broken)
  })
  check('heavy command logs its refusal', () => {
    refusal('check-heavy-command', dir, bash('find / -name page.tsx'))
  })
  check('Stop-family hooks log their exit 2', () => {
    const transcript_path = path.join(dir, 'transcript.jsonl')
    fs.writeFileSync(transcript_path, '{"type":"user","message":{"content":"continue"}}\n')
    fs.writeFileSync(list, '[{"id":"ST-1","status":"in_progress"}]')
    refusal('check-leader-idle', dir, { hook_event_name: 'Stop', transcript_path })
    refusal('check-report-cap', dir, {
      hook_event_name: 'SubagentStop', agent_type: 'ss-implementer',
      last_assistant_message: 'A report line\n'.repeat(41),
    })
  })
  if (process.platform !== 'win32') {
    check('InsAIts logs an exit 2 relayed from its monitor', () => {
      const bin = path.join(tmp, 'bin')
      fs.mkdirSync(bin)
      fs.writeFileSync(path.join(bin, 'python3'), '#!/bin/sh\nprintf "\\nTest monitor refusal\\n" >&2\nexit 2\n', { mode: 0o700 })
      refusal('insaits-security-wrapper', dir, bash('echo fixture'), dir, { SS_ENABLE_INSAITS: '1', PATH: bin + path.delimiter + process.env.PATH })
    })
  }

  check('no .sisaas directory leaves a refusal untouched', () => {
    const r = runHook('check-heavy-command', outside, bash('find / -name page.tsx'))
    assert.equal(r.status, 2)
    assert.ok(!fs.existsSync(path.join(outside, '.sisaas')))
  })
  check('logging failures leave refusal and delegation exit codes untouched', () => {
    const broken = project()
    fs.writeFileSync(logs(broken), 'not a directory')
    const r = runHook('check-transition-gate', broken, write('src/app.ts'))
    assert.equal(r.status, 2)
    const d = runHook('record-delegation', broken, tool('Agent', { description: 'Review' }))
    assert.equal(d.status, 0)
    assert.equal(d.stdout + d.stderr, '')
  })
  check('rotation keeps the newest half in complete JSON lines', () => {
    const rotated = project()
    fs.mkdirSync(logs(rotated))
    const file = guardLog(rotated)
    const rows = []
    for (let i = 0; i < 4200; i++) {
      rows.push(JSON.stringify({
        ts: '2026-12-09T00:00:00.000Z', hook: 'fixture', tool: 'Bash',
        reason: 'Test rotation', target: String(i).padStart(4, '0') + 'é'.repeat(95),
      }) + '\n')
    }
    const size = Buffer.byteLength(rows[0])
    const count = Math.floor(limit / size) + 1
    fs.writeFileSync(file, rows.slice(0, count).join(''))
    const result = runHook('check-destructive-command', rotated, bash('git reset --hard'))
    assert.equal(result.status, 2)
    const after = records(file)
    assert.ok(fs.statSync(file).size <= limit / 2 + size, 'the log must shrink to about 512 KiB')
    assert.ok(Math.abs(after.length - count / 2) < 3, 'the log must keep about half the lines')
    assert.equal(after.at(-1).hook, 'check-destructive-command')
    assert.deepEqual(after.slice(0, -1), rows.slice(count - after.length + 1, count).map(line => JSON.parse(line)))
    assert.deepEqual(fs.readdirSync(logs(rotated)), ['guard-blocks.jsonl'])
  })

  check('Agent and Task record only the bounded, redacted fields', () => {
    const event = tool('Agent', { subagent_type: 'ss-reviewer', description: secret + ' ' + 'x'.repeat(300), model: 'sonnet', prompt: 'omit me' })
    assert.deepEqual(delegation(dir, outside, event, { CLAUDE_PROJECT_DIR: dir }), {
      subagent_type: 'ss-reviewer', description: ('[REDACTED:api-key] ' + 'x'.repeat(300)).slice(0, 200), model: 'sonnet',
    })
    assert.deepEqual(delegation(dir, nested, tool('Task', { subagent_type: 'ss-implementer', description: 'Build story' })), {
      subagent_type: 'ss-implementer', description: 'Build story',
    })
  })
  check('non-delegation, malformed input, and a projectless delegation stay silent', () => {
    const before = records(delegationLog(dir)).length
    for (const [cwd, event] of [[dir, '{'], [dir, tool('Read', {})], [outside, tool('Task', { description: 'No project' })]]) {
      const r = runHook('record-delegation', cwd, event)
      assert.equal(r.status, 0)
      assert.equal(r.stdout + r.stderr, '')
    }
    assert.ok(!fs.existsSync(path.join(outside, '.sisaas')))
    assert.equal(records(delegationLog(dir)).length, before)
  })
  check('delegation is registered for exactly Task and Agent in both runtimes and records once', () => {
    const settings = path.resolve(hooks, '..', 'template', '.claude', 'settings.json')
    for (const file of [path.join(hooks, 'hooks.json'), settings]) {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
      const group = manifest.hooks.PreToolUse.find(g => g.hooks.some(h => h.command.endsWith('/record-delegation.js') || h.command.endsWith('/record-delegation.js"')))
      assert.deepEqual(group?.matcher.split('|').sort(), ['Agent', 'Task'], path.basename(file))
    }
    const ownHooks = path.join(dir, '.claude', 'hooks')
    fs.cpSync(hooks, ownHooks, { recursive: true })
    fs.copyFileSync(settings, path.join(dir, '.claude', 'settings.json'))
    const event = tool('Task', { description: 'Record once' })
    const before = records(delegationLog(dir)).length
    const plugin = runHook('record-delegation', dir, event)
    assert.equal(plugin.status, 0)
    assert.equal(plugin.stdout + plugin.stderr, '')
    assert.equal(records(delegationLog(dir)).length, before)
    delegation(dir, dir, event, {}, ownHooks)
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

for (const failure of failures) console.error('✗ ' + failure)
if (failures.length) process.exitCode = 1
else console.log('Guard and delegation logs preserve exit codes, redact credentials, and keep bounded project-local records.')
