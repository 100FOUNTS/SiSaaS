#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { CLI, distProblem } = require('./lib/cli-surface')

const stale = distProblem()
assert.ok(!stale, stale?.join('\n'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-import-'))
const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, XDG_CONFIG_HOME: tmp,
  GIT_CONFIG_NOSYSTEM: '1', NO_COLOR: '1' }

function run(cwd, args, input) {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, args, { cwd, env, input, encoding: 'utf8' })
  if (error) throw error
  return { status, stdout, output: stdout + stderr }
}

const cli = (cwd, ...args) => run(cwd, [CLI, ...args])
const hook = (root, name, tool_name, tool_input) => run(root,
  [path.join(__dirname, '..', 'hooks', name + '.js')], JSON.stringify({ cwd: root, tool_name, tool_input }))
const ok = result => {
  assert.equal(result.status, 0, result.output)
  return result.stdout
}
const refused = (result, ...messages) => {
  assert.equal(result.status, 1, result.output)
  for (const message of messages) assert.match(result.output, message)
}
const statePath = '.sisaas/state.json'
const read = (root, rel) => fs.readFileSync(path.join(root, rel))
const state = root => JSON.parse(read(root, statePath))
const write = (root, rel, value) => fs.writeFileSync(path.join(root, rel), value)
const status = root => JSON.parse(ok(cli(root, 'status', '--json')))
function pendingGate(root) {
  const requests = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: { name: 'sisaas_pending_gates', arguments: {} } },
  ]
  const input = requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n'
  const response = ok(run(root, [CLI, 'mcp'], input)).trim().split('\n').map(JSON.parse).find(reply => reply.id === 2)
  assert.equal(response.error, undefined)
  return JSON.parse(response.result.content[0].text)[0]
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex')

function fixture(name) {
  ok(cli(tmp, 'init', name, '--skip-git', '--no-gh', '--profile', 'balanced'))
  return path.join(tmp, name)
}

const paths = [
  ['prd', 'product.md', 'docs/strategy/PRD.md', '# Imported PRD\n'],
  ['architecture', 'stack.md', 'docs/operations/Architecture.md', '# Imported architecture\n'],
  ['design', 'tokens.md', 'docs/operations/Design System.md', '# Imported design\n'],
  ['backlog', 'stories.json', 'specs/feature_list.json', '\uFEFF' + JSON.stringify({ features: [
    { story_id: 'S-001', title: 'First story', status: 'pending',
      acceptance: ['S-001-R1. When opened, the app must show the home page.'] },
  ] }) + '\n'],
]

const args = paths.flatMap(([flag, file]) => ['--' + flag, path.join(tmp, file)])

function unchanged(root, before) {
  assert.deepEqual(fs.readdirSync(root, { recursive: true }).sort(), before.files)
  for (const [file, hash] of before.hashes) assert.equal(sha(read(root, file)), hash, file)
}

function snapshot(root) {
  const files = fs.readdirSync(root, { recursive: true }).sort()
  const hashes = files.filter(file => fs.lstatSync(path.join(root, file)).isFile())
    .map(file => [file, sha(read(root, file))])
  return { files, hashes }
}

const cases = {
  'imports evidence and waits for a human signature'() {
    const root = fixture('happy')
    const launched = state(root)
    assert.equal(status(root).imported, null)
    assert.match(ok(cli(root, 'import', ...args)), /sisaas gate approve --phase transition/)
    const imported = state(root)
    assert.equal(imported.current_phase, 'implementation')
    assert.equal(imported.gates.transition, 'pending')
    assert.equal(imported.gates.implementation, 'pending')
    assert.equal(imported.backlog_state, 'reconciled')
    assert.equal(imported.viability_score, null)
    assert.equal(imported.imported.files.length, paths.length + 1)
    assert.ok(Number.isFinite(Date.parse(imported.imported.at)))
    for (const [, file, dest, contents] of paths) {
      assert.equal(read(root, dest).toString(), contents)
      assert.deepEqual(imported.imported.files.find(entry => entry.to === dest),
        { from: path.join(tmp, file), to: dest, sha256: sha(Buffer.from(contents)) })
    }
    const backlog = 'docs/operations/backlog.md'
    assert.match(read(root, backlog).toString(), /S-001-R1/)
    assert.deepEqual(imported.imported.files.find(entry => entry.to === backlog),
      { from: path.join(tmp, 'stories.json'), to: backlog, sha256: sha(read(root, backlog)) })
    for (const phase of Object.keys(launched.gates).filter(phase => ![
      'transition', 'implementation', 'testing', 'security', 'deploy', 'delivery', 'growth',
    ].includes(phase))) {
      assert.equal(imported.gates[phase], 'skipped', phase)
      const record = imported.gate_log.find(entry => entry.phase === phase)
      assert.equal(record?.reason, 'imported', phase)
      assert.equal(record?.approved_at, undefined, phase)
    }
    const pending = status(root)
    assert.deepEqual(pending.imported, imported.imported)
    assert.equal(pending.harness, 'strategy')
    assert.match(pending.why.join('\n'), /imported.*viability/i)
    assert.match(pending.why.join('\n'), /criteria not evaluated|nothing is ticked/)
    assert.doesNotMatch(pending.why.join('\n'), /refinement is skipped/)
    refused(cli(root, 'gate', 'approve', '--phase', 'transition'), /no reason given/)
    const codeWrite = () => hook(root, 'check-transition-gate', 'Write', { file_path: path.join(root, 'src', 'main.ts') })
    const blocked = codeWrite()
    assert.equal(blocked.status, 2)
    assert.match(blocked.output, /refinement.*imported/i)
    assert.equal(hook(root, 'check-human-gate', 'Bash', { command: 'sisaas gate approve --phase transition' }).status, 2)
    assert.equal(state(root).gates.transition, 'pending')
    const checkpoint = '.sisaas/CHECKPOINTS.md'
    const criteria = read(root, checkpoint).toString().replace(/(^## Transition Gate[^\n]*\n)([\s\S]*?)(?=^## )/m,
      (_, heading, body) => heading + body.replaceAll('- [ ]', '- [~]')
        .replace('- [~] `docs/operations/Architecture.md`', '- [x] `docs/operations/Architecture.md`'))
    write(root, checkpoint, criteria)
    assert.equal(status(root).next, 'sisaas gate approve --phase transition')
    const gate = pendingGate(root)
    assert.equal(gate.gate, 'transition')
    assert.equal(gate.ready, true)
    assert.equal(gate.imported_without_viability, true)
    const tampered = { ...imported, backlog_state: 'draft' }
    write(root, statePath, JSON.stringify(tampered))
    assert.equal(pendingGate(root).ready, false)
    refused(cli(root, 'gate', 'approve', '--phase', 'transition'), /backlog.*not reconciled/)
    write(root, statePath, JSON.stringify(imported))
    ok(cli(root, 'gate', 'approve', '--phase', 'transition'))
    assert.equal(state(root).gates.transition, 'approved')
    assert.equal(state(root).backlog_state, 'frozen')
    assert.equal(codeWrite().status, 0)
    const spec = hook(root, 'check-spec-freeze', 'Write', { file_path: path.join(root, 'src', 'main.ts') })
    assert.equal(spec.status, 2, 'The imported backlog must still be readable to the per-story scope guard')
  },
  'aggregates bad documents and story fields before writing'() {
    const root = fixture('invalid')
    const before = snapshot(root)
    const missing = 'missing-' + 'ghp_' + 'A'.repeat(28)
    write(tmp, 'empty.md', '  \n')
    write(tmp, 'binary.md', Buffer.from([0, 255, 1]))
    write(tmp, 'invalid.json', JSON.stringify([{ id: '', title: ' ' }, { id: 'S-002', acceptance: [] }]))
    const result = cli(root, 'import', '--prd', path.join(tmp, missing), '--architecture', path.join(tmp, 'empty.md'),
      '--design', path.join(tmp, 'binary.md'), '--backlog', path.join(tmp, 'invalid.json'))
    refused(result, /--prd.*read/, /--architecture.*non-empty/, /--design.*text/,
      /Story 1.*id/, /Story 1.*title/, /Story 1.*acceptance/, /Story 2.*title/, /Story 2.*acceptance/)
    assert.ok(!result.output.includes(missing))
    unchanged(root, before)
  },
  'refuses an already signed Strategy gate'() {
    const root = fixture('approved')
    ok(cli(root, 'gate', 'approve', '--phase', 'preflight', '--reason', 'fixture'))
    const before = snapshot(root)
    refused(cli(root, 'import', ...args), /Strategy gate.*approved/i)
    unchanged(root, before)
  },
  'refuses reduced rigor'() {
    const root = fixture('reduced')
    write(root, statePath, JSON.stringify({ ...state(root), rigor: 'reduced' }))
    const before = snapshot(root)
    refused(cli(root, 'import', ...args), /reduced/i)
    unchanged(root, before)
  },
  'prints a dry-run plan without writing'() {
    const root = fixture('dry-run')
    const before = snapshot(root)
    const plan = ok(cli(root, 'import', ...args.filter((_, i) => i !== 4 && i !== 5), '--dry-run'))
    assert.match(plan, /docs\/strategy\/PRD\.md/)
    assert.match(plan, /docs\/operations\/Architecture\.md/)
    assert.match(plan, /specs\/feature_list\.json/)
    assert.match(plan, /sisaas gate approve --phase transition/)
    unchanged(root, before)
  },
}

try {
  for (const [, file, , contents] of paths) write(tmp, file, contents)
  for (const [name, check] of Object.entries(cases)) {
    try { check(); console.log('✓ ' + name) }
    catch (error) { console.error('✗ ' + name + '\n' + error.message); process.exitCode = 1 }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
