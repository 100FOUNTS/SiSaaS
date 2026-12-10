#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { createHash } = require('node:crypto')
const { buildSync } = require('../cli/node_modules/esbuild')

const root = path.join(__dirname, '..')
const cli = path.join(root, 'cli/dist/index.js')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-receipts-'))
const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, GIT_CONFIG_NOSYSTEM: '1', FORCE_COLOR: '0' }
const statePath = dir => path.join(dir, '.sisaas/state.json')
const ledgerPath = dir => path.join(dir, '.sisaas/receipts.jsonl')
const rawState = dir => JSON.parse(fs.readFileSync(statePath(dir), 'utf8'))
const writeState = (dir, state) => fs.writeFileSync(statePath(dir), JSON.stringify(state, null, 2))
const lines = receipts => receipts.map(r => JSON.stringify(r) + '\n').join('')
const ledgerText = dir => fs.readFileSync(ledgerPath(dir), 'utf8')
const readLedger = dir => ledgerText(dir).trimEnd().split('\n').map(line => JSON.parse(line))
const hash = content => createHash('sha256').update(content).digest('hex')
const file = 'src/a.ts'
const content = 'export const a = 1\n'
const samples = ['tests pass :: npm test :: 1 passed', 'types clean :: tsc :: 0 errors']

function run(dir, cmd, args, { status = 0, ...opts } = {}) {
  const result = spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8', ...opts })
  if (result.error) throw result.error
  assert.equal(result.status, status, `${cmd} ${args.join(' ')}\n${result.stdout}${result.stderr}`)
  return result.stdout + result.stderr
}

const sisaas = (dir, args, status = 0) => run(dir, process.execPath, [cli, ...args], { status })
const git = (dir, ...args) => run(dir, 'git', args).trim()

function project(name) {
  const dir = path.join(tmp, name)
  sisaas(tmp, ['init', name, '--dir', dir, '--skip-git', '--no-gh'])
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'check')
  git(dir, 'config', 'user.email', 'check@example.com')
  fs.writeFileSync(path.join(dir, 'specs/feature_list.json'), JSON.stringify({ stories: [{ id: 'S-01' }] }))
  fs.mkdirSync(path.join(dir, 'specs/S-01'))
  fs.writeFileSync(path.join(dir, 'specs/S-01/requirements.md'), '# S-01\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'base')
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  fs.writeFileSync(path.join(dir, file), content)
  git(dir, 'add', file)
  git(dir, 'commit', '-q', '-m', 'story')
  return dir
}

function seal(dir) {
  sisaas(dir, ['receipt', 'seal', '--story', 'S-01', '--base', git(dir, 'rev-parse', 'HEAD^'),
    '--head', git(dir, 'rev-parse', 'HEAD'), '--leaves-behind', 'nothing',
    ...samples.flatMap(sample => ['--sampled', sample])])
}

function approved(dir) {
  return {
    story: 'S-01', status: 'approved', base_sha: git(dir, 'rev-parse', 'HEAD^'),
    head_sha: git(dir, 'rev-parse', 'HEAD'), files: { [file]: hash(content) },
    sealed_at: '2026-12-01T00:00:00.000Z', sealed_by: 'check', leaves_behind: 'nothing',
    sampled: samples.map(sample => {
      const [claim, command, result] = sample.split(' :: ')
      return { claim, command, result }
    }),
  }
}

let failures = 0
async function check(label, action) {
  try {
    await action()
    console.log(`  ✓ ${label}`)
  } catch (error) {
    failures++
    console.error(`  ✗ ${label}\n${error.stack}`)
  }
}

async function main() {
  // Exercise the actual readState() API, whose full receipt objects are not exposed by the CLI.
  const reader = path.join(tmp, 'read-receipts.cjs')
  buildSync({
    stdin: { contents: "console.log(JSON.stringify(require('./cli/src/lib/state').readState().receipts))", resolveDir: root },
    outfile: reader, bundle: true, platform: 'node', logLevel: 'silent',
  })
  const receipts = dir => JSON.parse(run(dir, process.execPath, [reader]))
  const freeze = (dir, name) => sisaas(dir, ['freeze', 'add', name])
  const verify = (dir, status = 0) => {
    const standalone = run(dir, process.execPath, ['.sisaas/scripts/verify-receipts.js'], { status })
    const builtin = sisaas(dir, ['receipt', 'verify'], status)
    return standalone + builtin
  }

  await check('seals and reseals append complete receipt lines, and readState returns them', () => {
    const dir = project('seal')
    seal(dir)
    assert(!Object.hasOwn(rawState(dir), 'receipts'), 'seal left receipts in state.json')
    const first = ledgerText(dir)
    assert.equal(first.trimEnd().split('\n').length, 1)
    assert(first.endsWith('\n'))
    assert.deepEqual(receipts(dir), readLedger(dir))
    assert.deepEqual(receipts(dir)[0].files, approved(dir).files)
    assert.deepEqual(receipts(dir)[0].sampled, approved(dir).sampled)
    seal(dir)
    assert(ledgerText(dir).startsWith(first))
    assert.equal(readLedger(dir).length, 2)
    assert.deepEqual(receipts(dir), readLedger(dir))
    sisaas(dir, ['tweak', 'start', 'fixture follow-up'])
    sisaas(dir, ['tweak', 'done', '--not-verified'])
    assert.equal(readLedger(dir).at(-1).story, 'TWK-0001')
    assert.equal(readLedger(dir).length, 3)
    assert.deepEqual(rawState(dir).direct_lane_log[0].files, [])
    assert(!Object.hasOwn(rawState(dir), 'receipts'))
  })

  await check('older projects get the union driver on upgrade, and parallel receipts merge', () => {
    const dir = project('union')
    const attributes = path.join(dir, '.gitattributes')
    // Simulate a project carrying the previous shipped attributes, without a new manifest baseline.
    const shipped = fs.readFileSync(attributes, 'utf8')
    assert.match(shipped, /^\.sisaas\/receipts\.jsonl merge=union$/m)
    fs.writeFileSync(attributes, shipped.replace(/\n# Seals from parallel branches[^\n]+\n\.sisaas\/receipts\.jsonl merge=union\n$/, ''))
    fs.unlinkSync(path.join(dir, '.sisaas/installed-manifest.json'))
    sisaas(dir, ['upgrade', '--yes'])
    const base = approved(dir)
    const append = receipt => fs.appendFileSync(ledgerPath(dir), lines([receipt]))
    const commit = message => {
      git(dir, 'add', '.sisaas/receipts.jsonl', '.gitattributes')
      git(dir, 'commit', '-qm', message)
    }
    append(base)
    // Check the merge itself as well as the driver's presence.
    commit('ledger base')
    git(dir, 'checkout', '-qb', 'other')
    const other = { ...base, reason: 'other receipt' }
    append(other)
    commit('other appends')
    git(dir, 'checkout', '-q', 'main')
    const main = { ...base, reason: 'main receipt' }
    append(main)
    commit('main appends')
    const merge = spawnSync('git', ['merge', '--no-edit', 'other'], { cwd: dir, env, encoding: 'utf8' })
    assert.equal(merge.status, 0, merge.stdout + merge.stderr)
    assert.equal(fs.readFileSync(attributes, 'utf8'), shipped)
    sisaas(dir, ['status'])
    assert.deepEqual(receipts(dir).map(receipt => receipt.reason).sort(), ['main receipt', 'other receipt', undefined])
  })

  await check('status diagnoses a conflicted ledger and accepts it after resolving the merge', () => {
    const dir = project('conflict')
    const attributes = path.join(dir, '.gitattributes')
    fs.appendFileSync(attributes, '\n.sisaas/receipts.jsonl merge=text\n')
    const base = approved(dir)
    const left = { ...base, reason: 'left' }
    const right = { ...base, reason: 'right' }
    const commit = (receipts, message) => {
      fs.writeFileSync(ledgerPath(dir), lines(receipts))
      git(dir, 'add', '.gitattributes', '.sisaas/receipts.jsonl')
      git(dir, 'commit', '-qm', message)
    }
    commit([base], 'ledger base')
    git(dir, 'checkout', '-qb', 'right')
    commit([base, right], 'right appends')
    git(dir, 'checkout', '-q', 'main')
    commit([base, left], 'left appends')
    run(dir, 'git', ['merge', '--no-edit', 'right'], { status: 1 })
    assert.match(sisaas(dir, ['status'], 1), /resolve the Git merge/i)
    commit([base, left, right], 'resolve ledger conflict')
    sisaas(dir, ['status'])
    assert.deepEqual(receipts(dir), [base, left, right])
  })

  await check('the reader drops exact duplicate lines and preserves distinct receipts', () => {
    const dir = project('duplicate-lines')
    const first = approved(dir)
    const second = { ...first, reason: 'another receipt' }
    fs.writeFileSync(ledgerPath(dir), lines([first, second, first]))
    sisaas(dir, ['status'])
    assert.deepEqual(receipts(dir), [first, second])
  })

  await check('first state write migrates legacy receipts in order and preserves the other logs', () => {
    const dir = project('legacy')
    const base = approved(dir)
    const legacy = Array.from({ length: 114 }, (_, index) => ({
      ...base, story: `S-${1 + index % 79}`,
      files: Object.fromEntries(Array.from({ length: 17 }, (_, n) => [`src/features/feature-${index}/component-${n}.ts`, hash(`${index}:${n}`)])),
      sampled: base.sampled.map(s => ({ ...s, result: 'review output '.repeat(32) })),
      reason: 'recorded review context '.repeat(31),
    }))
    const gate_log = [{ reason: 'gate record', evidence: 'x'.repeat(88000) }]
    const correction_log = [{ category: 'other', pattern: 'fixture', reason: 'keep this record' }]
    writeState(dir, { ...rawState(dir), receipts: legacy, gate_log, correction_log })
    const before = fs.statSync(statePath(dir)).size
    assert.deepEqual(receipts(dir), legacy)
    freeze(dir, 'src/one')
    assert(!Object.hasOwn(rawState(dir), 'receipts'), 'first state write kept the legacy key')
    const after = fs.statSync(statePath(dir)).size
    assert.deepEqual(readLedger(dir), legacy)
    assert.deepEqual(receipts(dir), legacy)
    assert.deepEqual(rawState(dir).gate_log, gate_log)
    assert.deepEqual(rawState(dir).correction_log, correction_log)
    const migrated = ledgerText(dir)
    freeze(dir, 'src/two')
    assert.equal(ledgerText(dir), migrated)
    console.log(`    Synthetic state.json (114 receipts, 79 stories): ${before} → ${after} bytes`)
  })

  await check('a published migration prefix or full batch is reused after interruption', () => {
    const dir = project('interrupted')
    const first = approved(dir)
    const legacy = [first, first, { ...first, reason: 'resealed' }]
    for (const count of [1, legacy.length]) {
      writeState(dir, { ...rawState(dir), receipts: legacy })
      fs.writeFileSync(ledgerPath(dir), lines(legacy.slice(0, count)))
      assert.deepEqual(receipts(dir), [legacy[0], legacy[2]], 'a pending migration counted published receipts twice')
      freeze(dir, `src/retry-${count}`)
      assert(!Object.hasOwn(rawState(dir), 'receipts'))
      assert.equal(ledgerText(dir), lines(legacy))
    }
  })

  await check('a killed writer exposes either complete ledger version and releases its lock on retry', () => {
    const preload = path.join(tmp, 'interrupt-receipts.cjs')
    fs.writeFileSync(preload, `
      const fs = require('node:fs')
      const path = require('node:path')
      const rename = fs.renameSync
      fs.renameSync = (from, to) => {
        if (path.basename(to) !== 'receipts.jsonl') return rename(from, to)
        if (process.env.RECEIPT_INTERRUPTION === 'after') rename(from, to)
        process.kill(process.pid, 'SIGKILL')
      }
    `)
    for (const interruption of ['before', 'after']) {
      const dir = project(`kill-${interruption}`)
      const first = approved(dir)
      const old = { ...first, story: 'EARLIER' }
      fs.writeFileSync(ledgerPath(dir), lines([old]))
      writeState(dir, { ...rawState(dir), receipts: [first] })
      const interrupted = spawnSync(process.execPath, ['--require', preload, cli, 'freeze', 'add', 'src/interrupted'], {
        cwd: dir, env: { ...env, RECEIPT_INTERRUPTION: interruption },
      })
      assert.equal(interrupted.signal, 'SIGKILL')
      assert.equal(ledgerText(dir), lines(interruption === 'before' ? [old] : [old, first]))
      assert.deepEqual(rawState(dir).receipts, [first])
      assert.deepEqual(receipts(dir), [old, first])
      freeze(dir, 'src/recovered')
      assert(!Object.hasOwn(rawState(dir), 'receipts'))
      assert.equal(ledgerText(dir), lines([old, first]))
      assert(!fs.existsSync(ledgerPath(dir) + '.lock'))
    }
  })

  await check('a receipt-only commit stays out of review candidates', () => {
    const dir = project('risk')
    const base = git(dir, 'rev-parse', 'HEAD')
    seal(dir)
    git(dir, 'add', '.sisaas/receipts.jsonl')
    git(dir, 'commit', '-q', '-m', 'receipt only')
    assert.match(sisaas(dir, ['review', 'assess', '--base', base], 1), /nothing to assess/)
  })

  await check('CLI, CI verifier and pre-commit keep checking ledger hashes with legacy fallback', () => {
    const dir = project('verify')
    const receipt = approved(dir)
    const tampered = { ...receipt, files: { [file]: hash('tampered') } }
    const state = rawState(dir)
    const bin = path.join(dir, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'sisaas'), '#!/bin/sh\nexec "$SISAAS_TEST_NODE" "$SISAAS_TEST_CLI" "$@"\n', { mode: 0o755 })
    const precommit = (status) => run(dir, 'bash', ['.sisaas/hooks/pre-commit'], {
      status, env: { ...env, PATH: bin + path.delimiter + env.PATH, SISAAS_TEST_NODE: process.execPath, SISAAS_TEST_CLI: cli },
    })
    writeState(dir, { ...state, receipts: [receipt] })
    assert.doesNotMatch(verify(dir), /no approved receipts/i)
    precommit(0)
    writeState(dir, { ...state, receipts: [tampered] })
    assert.match(precommit(1), /receipt no longer matches/)

    writeState(dir, state)
    fs.writeFileSync(ledgerPath(dir), lines([receipt]))
    assert.doesNotMatch(verify(dir), /no approved receipts/i)
    precommit(0)
    fs.writeFileSync(ledgerPath(dir), lines([tampered]))
    assert.match(verify(dir, 1), /modified after approval/)
    assert.match(precommit(1), /receipt no longer matches/)
    fs.appendFileSync(ledgerPath(dir), '{"story":')
    assert.match(verify(dir, 1), /receipts\.jsonl/)
    precommit(1)
  })

  await check('agent Write, Edit and shell writes to the ledger are refused with the owning command', () => {
    const dir = project('guard')
    const hook = (script, tool_name, tool_input) => run(dir, process.execPath, [path.join(root, 'hooks', script)], {
      status: 2, input: JSON.stringify({ tool_name, tool_input, cwd: dir }),
    })
    for (const tool of ['Write', 'Edit']) {
      assert.match(hook('check-freeze.js', tool, { file_path: ledgerPath(dir), content: '' }), /sisaas receipt seal/)
    }
    for (const [tool, command] of [
      ['Bash', 'SISAAS_ALLOW_SHELL_WRITE=1 echo x >> .sisaas/receipts.jsonl'],
      ['PowerShell', 'Add-Content .sisaas/receipts.jsonl x'],
    ]) {
      assert.match(hook('check-bash-write.js', tool, { command }), /sisaas receipt seal/)
    }
    assert.match(hook('check-freeze.js', 'Write', {
      file_path: statePath(dir), content: JSON.stringify({ ...rawState(dir), receipts: [approved(dir)] }),
    }), /sisaas receipt seal/)
  })

  await check('concurrent seals preserve every record after migrating legacy state', async () => {
    const dir = project('concurrent')
    const legacy = approved(dir)
    writeState(dir, { ...rawState(dir), receipts: [legacy] })
    const reasons = Array.from({ length: 8 }, (_, i) => `concurrent ${i}: ${'long reason '.repeat(350)}`)
    const results = await Promise.allSettled(reasons.map(reason => promisify(execFile)(process.execPath,
      [cli, 'receipt', 'seal', '--story', 'S-01', '--status', 'inconclusive', '--reason', reason], { cwd: dir, env })))
    for (const result of results) if (result.status === 'rejected') throw result.reason
    const [migrated, ...added] = readLedger(dir)
    assert.deepEqual(migrated, legacy)
    assert.deepEqual(added.map(r => r.reason).sort(), reasons.sort())
    assert(!Object.hasOwn(rawState(dir), 'receipts'))
  })
}

main().finally(() => fs.rmSync(tmp, { recursive: true, force: true })).then(() => {
  process.exitCode = failures ? 1 : 0
}).catch(error => {
  console.error(error)
  process.exitCode = 1
})
