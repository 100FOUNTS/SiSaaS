#!/usr/bin/env node
/**
 * --text searched only correction.what, so captured blockers, deploy incidents and security
 * findings could never be retrieved. Execute the reader against the shapes written by
 * hooks/ss-learn-capture.js (cli/src/lib/learning.ts delegates to it), in an isolated HOME.
 * Old observations previously competed equally with current lessons; freeze the reader clock
 * to prove per-event review boundaries without changing stored observations.
 * Gate revisions and completion have no narrative; their metadata must not become text hits.
 */
'use strict'

const assert = require('assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-memory-'))
const failures = []
let checks = 0
try {
  const dir = path.join(tmp, '.claude', 'ss-learning')
  fs.mkdirSync(dir, { recursive: true })
  const shapes = [
    { event: 'correction', phase: 'testing', what: 'Quartz regression', category: 'other', pattern: '', cascade: [] },
    { event: 'phase11_blocker', story: 'story-01', content: 'BLOCKER: Cobalt dependency' },
    { event: 'security_finding', findings: ['High vulnerability', 'Amber injection'] },
    { event: 'deploy_incident', content: 'Rollback after Indigo incident' },
    { event: 'gate_revision', gate: 'testing', phase: 'testing' },
    { event: 'project_complete', viability_score: 8, corrections_by_phase: { testing: 1 }, total_corrections: 1, skipped_tools: [], start_phase: 0 },
  ]
  const write = entries => fs.writeFileSync(path.join(dir, 'observations.jsonl'), entries.map(e =>
    JSON.stringify({ ts: '2026-11-17', pid: 'fixture', project: 'metadataonly', ...e })).join('\n') + '\n')
  const clock = path.join(tmp, 'clock.cjs')
  fs.writeFileSync(clock, 'Date.now = () => Date.parse("2026-11-17T00:00:00Z")\n')
  const query = (text, flags = [], json = true) => {
    const r = spawnSync(process.execPath, ['--require', clock, path.join(__dirname, 'ss-memory.js'), 'query',
      '--text', text, '--include-own', ...(json ? ['--json'] : []), '--limit', '20', ...flags], {
      env: { ...process.env, HOME: tmp, USERPROFILE: tmp }, encoding: 'utf-8', cwd: tmp,
    })
    assert.equal(r.status, 0, r.stderr)
    return json ? JSON.parse(r.stdout) : r.stdout
  }
  const check = (label, fn) => {
    checks++
    try { fn(); console.log(`✓ ${label}`) } catch (e) { failures.push(label); console.error(`✗ ${label}: ${e.message}`) }
  }
  write(shapes)
  for (const [token, event] of [['quartz', 'correction'], ['cobalt', 'phase11_blocker'],
    ['amber', 'security_finding'], ['indigo', 'deploy_incident']]) {
    check(`${event} is retrieved by its narrative`, () => {
      const hits = query(token.toUpperCase())
      assert.deepEqual(hits.map(e => e.event), [event])
      assert.equal(hits[0].score, 1)
    })
  }
  check('metadata and events without narrative are not text hits', () => {
    assert.deepEqual(query('metadataonly testing project_complete'), [])
  })
  // Spread tokens over all narrative fields: the cap is per entry, not per field,
  // and a token repeated across fields earns only its original one point.
  write([{ event: 'correction', what: 'alpha bravo charlie', content: 'alpha delta', findings: ['alpha echo', 'foxtrot'] }])
  check('a token in multiple fields scores once', () => assert.equal(query('alpha')[0].score, 1))
  check('tokens across fields share the five-point cap', () =>
    assert.equal(query('alpha bravo charlie delta echo foxtrot')[0].score, 5))
  check('a nonmatching token returns no observations', () => assert.deepEqual(query('unmatched'), []))
  const policies = { correction: 180, gate_revision: 90, project_complete: 365,
    phase11_blocker: 30, security_finding: 90, deploy_incident: 90, unknown_event: 30 }
  for (const [event, days] of Object.entries(policies)) {
    const now = Date.parse('2026-11-17T00:00:00Z')
    const boundary = now - days * 86400000
    write([
      { event, ts: new Date(boundary + 1).toISOString(), what: 'quartz', project: 'fresh' },
      { event, ts: new Date(boundary).toISOString(), what: 'quartz quartz', project: 'expired' },
    ])
    check(`${event}: exact review boundary and opt-in`, () => {
      assert.deepEqual(query('quartz', ['--fresh-only']).map(e => [e.project, e.freshness]), [['fresh', 'fresh']])
      assert.deepEqual(query('quartz').map(e => [e.project, e.freshness]),
        [['fresh', 'fresh'], ['expired', 'needs_review']])
    })
  }
  write([{ event: 'correction', ts: '2020-01-01', what: 'quartz alpha bravo charlie delta' },
    { event: 'correction', ts: '2026-11-16', what: 'quartz' }])
  check('fresh results precede stale results even with a lower relevance score', () =>
    assert.deepEqual(query('quartz alpha bravo charlie delta').map(e => e.freshness),
      ['fresh', 'needs_review']))
  for (const ts of [undefined, 'invalid', '2026-11-18']) {
    write([{ event: 'correction', ts, what: 'quartz' }])
    check(`untrustworthy timestamp ${ts} requires review`, () => {
      assert.deepEqual(query('quartz', ['--fresh-only']), [])
      assert.equal(query('quartz')[0].freshness, 'needs_review')
    })
  }
  write([{ event: 'correction', ts: '2026-11-16', what: 'quartz' },
    { event: 'correction', ts: '2020-01-01', what: 'quartz' }])
  check('human output labels both freshness states and explains the default exit', () => {
    const output = query('quartz', [], false)
    assert.match(output, /fresh/)
    assert.match(output, /needs_review/)
    assert.match(output, /--fresh-only/)
  })

  const resolve = (...flags) => spawnSync(process.execPath,
    [path.join(__dirname, 'ss-memory.js'), 'resolve', ...flags], {
      env: { ...process.env, HOME: tmp, USERPROFILE: tmp }, encoding: 'utf-8', cwd: tmp,
    })
  write([{ event: 'correction', pattern: 'quartz-gap', what: 'quartz' },
    { event: 'correction', pattern: 'other-gap', what: 'quartz' },
    { event: 'correction', what: 'quartz' }])
  const original = fs.readFileSync(path.join(dir, 'observations.jsonl'), 'utf8')
  check('resolve validates required arguments without writing', () => {
    assert.equal(resolve('--pattern', 'quartz-gap').status, 1)
    assert.equal(fs.existsSync(path.join(dir, 'resolutions.jsonl')), false)
  })
  check('resolve appends provenance and hides only exact source patterns', () => {
    assert.equal(resolve('--pattern', 'quartz-gap', '--by', 'harness-quartz').status, 0)
    assert.equal(query('quartz').length, 2)
    const hit = query('quartz', ['--include-resolved']).find(e => e.pattern === 'quartz-gap')
    assert.equal(hit.status, 'resolved')
    assert.equal(hit.resolution.by, 'harness-quartz')
    assert.ok(Number.isFinite(Date.parse(hit.resolution.ts)))
    assert.match(query('quartz', ['--include-resolved'], false), /resolved.*harness-quartz/)
    assert.equal(fs.readFileSync(path.join(dir, 'observations.jsonl'), 'utf8'), original)
  })
  check('resolution history is append-only and last valid record wins', () => {
    const file = path.join(dir, 'resolutions.jsonl')
    const before = fs.readFileSync(file, 'utf8')
    assert.equal(resolve('--pattern', 'quartz-gap', '--by', 'harness-quartz-v2').status, 0)
    assert.ok(fs.readFileSync(file, 'utf8').startsWith(before))
    fs.appendFileSync(file, '{broken}\nnull\n{}\n' + JSON.stringify({ pattern: 'quartz-gap', by: '', ts: 'invalid' }) + '\n')
    assert.equal(query('quartz', ['--include-resolved'])[0].resolution.by, 'harness-quartz-v2')
  })

  check('resolved history preserves provenance and still obeys freshness filtering', () => {
    const provenance = { source_kind: 'correction_log', source_path: 'state.json',
      source_record: 'a'.repeat(64), pid_resolution: 'directory' }
    write([{ event: 'correction', pattern: 'quartz-gap', what: 'quartz', provenance,
      ts: '2000-01-01T00:00:00Z' },
      { event: 'correction', pattern: 'other-gap', what: 'quartz',
        ts: '2026-11-17T00:00:00Z' }])
    assert.equal(query('quartz').length, 1)
    const history = query('quartz', ['--include-resolved'])
    assert.equal(history[0].pattern, 'other-gap')
    assert.deepEqual(history[1].provenance, provenance)
    assert.equal(history[1].freshness, 'needs_review')
    assert.equal(history[1].status, 'resolved')
    assert.equal(query('quartz', ['--include-resolved', '--fresh-only']).length, 1)
  })

  const suggest = (candidate, json = true) => {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'ss-memory.js'),
      'suggest-pattern', candidate, ...(json ? ['--json'] : [])], {
      env: { ...process.env, HOME: tmp, USERPROFILE: tmp }, encoding: 'utf8', cwd: tmp,
    })
    assert.equal(r.status, 0, r.stderr || r.stdout)
    return json ? JSON.parse(r.stdout) : r.stdout
  }
  write([{ pattern: 'gap-without-entry', pid: 'a' }, { pattern: 'gap-without-entry', pid: 'a' },
    { pattern: 'gap-without-entry', pid: 'b' }, { pattern: 'underestimated-cost' },
    { pattern: 'gap-around-budget' }, { pattern: '' }, {}, { pattern: 42 }])
  check('pattern overlap finds documented synonyms with observation and project counts', () => {
    assert.deepEqual(suggest('gap-without-way-in'),
      [{ pattern: 'gap-without-entry', count: 3, projects: 2 }])
  })
  check('pattern matching normalizes words and detects a small typo', () => {
    assert.equal(suggest('GAP without entry')[0].count, 3)
    assert.equal(suggest('underestimated-cots')[0].pattern, 'underestimated-cost')
  })
  check('one shared token, unrelated words and empty candidates do not suggest', () => {
    for (const candidate of ['gap', 'gap-near-here', 'totally unrelated', '   ']) {
      assert.deepEqual(suggest(candidate), [])
    }
  })
  check('human suggestions show names and both counts', () => {
    assert.match(suggest('gap-without-way-in', false), /gap-without-entry.*3 observation.*2 project/)
  })
  check('ss-learn checks a candidate before choosing a canonical pattern', () => {
    assert.match(fs.readFileSync(path.join(__dirname, '../skills/ss-learn/SKILL.md'), 'utf8'),
      /suggest-pattern "<candidate name or words>"/)
  })
  fs.unlinkSync(path.join(dir, 'observations.jsonl'))
  check('missing pattern store returns an empty list', () => assert.deepEqual(suggest('gap-without-entry'), []))

} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(`${checks - failures.length}/${checks} checks passed`)
process.exitCode = failures.length ? 1 : 0
