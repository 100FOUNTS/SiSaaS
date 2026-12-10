#!/usr/bin/env node
/**
 * Does the disarm warning fire exactly when the scope guard is asleep?
 *
 * `check-spec-freeze.js` enforces only against `in_progress` stories and exits 0 otherwise —
 * correct, but silent. On 2026-08-28 the leader moved status-row ownership away from agents
 * and applied it only at story close, so two whole stories were
 * implemented with the guard disarmed and nobody noticed until a reviewer's diff was the only
 * thing standing between scope creep and the repo.
 *
 * `hooks/warn-unguarded-write.js` makes that state audible. This proves it:
 *   1. silent when a story IS in_progress (the guard is doing its job)
 *   2. warns when nothing is in_progress and a code file is written
 *   3. names the spec_ready stories, so the reader knows which row is missing
 *   4. silent for harness paths (specs/, .sisaas/, .claude/ — never story-scoped)
 *   5. silent for non-code files and non-writing tools
 *   6. silent outside a SiSaaS project, and never throws on a missing/broken feature list
 *
 * Exit 0 = the disarm is audible · Exit 1 = a guard can sleep in silence again
 */
'use strict'
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('fs')
const { join, resolve } = require('path')
const os = require('os')

const hook = require(resolve(__dirname, '..', 'hooks', 'warn-unguarded-write.js'))

const tmp = mkdtempSync(join(os.tmpdir(), 'sisaas-disarm-'))
const proj = join(tmp, 'project')
mkdirSync(join(proj, '.sisaas'), { recursive: true })
mkdirSync(join(proj, 'specs'), { recursive: true })
mkdirSync(join(proj, 'src'), { recursive: true })
writeFileSync(join(proj, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation' }))

const setStories = (stories) =>
  writeFileSync(join(proj, 'specs', 'feature_list.json'), JSON.stringify({ stories }))

const ev = (file, tool = 'Write') => ({ tool_name: tool, tool_input: { file_path: file } })
const srcFile = join(proj, 'src', 'thing.ts')

const failures = []
let n = 0
function expect(name, cond, why) {
  n++
  if (!cond) failures.push(`${name}\n      ${why}`)
}

try {
  // 1
  setStories([{ id: 'A-1', status: 'in_progress' }, { id: 'B-2', status: 'spec_ready' }])
  let r = hook.run(ev(srcFile))
  expect('silent while a story is in_progress', !r, `warned anyway: ${r && r.feedback}`)

  // 2 + 3
  setStories([{ id: 'A-1', status: 'done' }, { id: 'B-2', status: 'spec_ready' }])
  r = hook.run(ev(srcFile))
  expect('warns when nothing is in_progress', !!(r && r.feedback), 'a disarmed guard stayed silent')
  expect('says the guard is disarmed', !!(r && /DISARMED/.test(r.feedback)), r ? r.feedback.slice(0, 90) : '')
  expect('names the spec_ready story', !!(r && /B-2/.test(r.feedback)), r ? r.feedback : '')

  // 3b — an open `sisaas tweak` lane lifts the spec freeze ON PURPOSE and records the real diff
  // when it closes. Warning "DISARMED" on every write inside it is the cry-wolf this hook must
  // not become (found 2026-10-05: it never read state.direct_lane). Closing the lane re-arms it.
  writeFileSync(join(proj, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation',
    direct_lane: { id: 'TWK-0001', what: 'logo takes the brand colour', opened_at: '2026-10-05T00:00:00Z', base_sha: 'abc' } }))
  r = hook.run(ev(srcFile))
  expect('silent inside an open direct lane (sisaas tweak)', !r, `warned inside the lane: ${r && r.feedback && r.feedback.slice(0, 90)}`)
  writeFileSync(join(proj, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'implementation', direct_lane: null }))
  r = hook.run(ev(srcFile))
  expect('warns again once the lane is closed (direct_lane: null)', !!(r && /DISARMED/.test(r.feedback)), 'closing the lane must re-arm the warning')

  // 4
  for (const p of ['specs/A-1/design.md', '.sisaas/progress/current.md', '.claude/hooks/x.js']) {
    r = hook.run(ev(join(proj, p)))
    expect(`silent for harness path ${p}`, !r, 'harness surfaces are never story-scoped')
  }

  // 5
  r = hook.run(ev(join(proj, 'notes.md')))
  expect('silent for a non-code file', !r, 'only code files carry story scope')
  r = hook.run(ev(srcFile, 'Read'))
  expect('silent for a non-writing tool', !r, 'reading is not writing')

  // 6
  r = hook.run(ev(join(tmp, 'elsewhere', 'x.ts')))
  expect('silent outside a SiSaaS project', !r, 'the hook must not fire in unrelated repos')
  writeFileSync(join(proj, 'specs', 'feature_list.json'), '{ not json')
  r = hook.run(ev(srcFile))
  expect('silent on an unparseable feature list', !r, 'must say nothing rather than guess')
  rmSync(join(proj, 'specs', 'feature_list.json'))
  r = hook.run(ev(srcFile))
  expect('silent when there is no feature list at all', !r, 'must not throw')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — scope-guard disarm warning check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')
if (failures.length) {
  console.log('❌ THE GUARD CAN STILL SLEEP IN SILENCE')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ A disarmed scope guard now says so, and stays quiet when it is armed.')
console.log('')
