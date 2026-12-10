#!/usr/bin/env node
/**
 * Does the marker-id advisory fire exactly where a phase gate will read the marker?
 *
 * `hooks/check-marker-ids.js` tells the agent that just wrote a `[NEEDS CLARIFICATION]`
 * without an `ask:<id>` to register it, because "an unregistered marker blocks this phase's
 * gate". That sentence is only true inside a SiSaaS project. On 2026-10-04 it fired on a
 * Claude memory file under `~/.claude/projects/…/memory/` — no project, no phase, no gate —
 * because the hook checked the extension and never asked whose file it was. An advisory that
 * fires where its own reason does not hold is the one that teaches people to stop reading it.
 *
 *   1. reports an untagged marker in a project deliverable, and names the line
 *   2. silent for a tagged marker
 *   3. silent for the convention quoting its own placeholder
 *   4. silent under .sisaas/ (append-only history quotes old markers forever)
 *   5. silent outside every SiSaaS project — the 2026-10-04 defect
 *   6. silent inside a `_fixture` state with no real project above it
 *   7. silent for a non-markdown file
 *
 * Exit 0 = the advisory fires only where it is true · Exit 1 = it fires somewhere it lies
 */
'use strict'
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('fs')
const { join, resolve } = require('path')
const os = require('os')

const hook = require(resolve(__dirname, '..', 'hooks', 'check-marker-ids.js'))

const tmp = mkdtempSync(join(os.tmpdir(), 'sisaas-markers-'))
const proj = join(tmp, 'project')
mkdirSync(join(proj, '.sisaas', 'progress'), { recursive: true })
mkdirSync(join(proj, 'docs'), { recursive: true })
writeFileSync(join(proj, '.sisaas', 'state.json'), JSON.stringify({ current_phase: 'definition' }))

const UNTAGGED = 'intro\n[NEEDS CLARIFICATION — who signs the refund?]\n'
const ev = (file) => ({ tool_name: 'Write', tool_input: { file_path: file } })
const write = (file, body) => { mkdirSync(resolve(file, '..'), { recursive: true }); writeFileSync(file, body); return file }

const failures = []
let n = 0
function expect(name, cond, why) {
  n++
  if (!cond) failures.push(`${name}\n      ${why}`)
}

try {
  // 1
  let r = hook.run(ev(write(join(proj, 'docs', 'PRD.md'), UNTAGGED)))
  expect('reports an untagged marker in a deliverable', !!(r && r.feedback), 'an unregistered marker went unreported')
  expect('names the line', !!(r && /line 2\b/.test(r.feedback)), r ? r.feedback.slice(0, 120) : '')

  // 2
  r = hook.run(ev(write(join(proj, 'docs', 'PRD.md'), '[NEEDS CLARIFICATION: ask:refund-owner — who signs?]\n')))
  expect('silent for a tagged marker', !r, `reported anyway: ${r && r.feedback}`)

  // 3
  r = hook.run(ev(write(join(proj, 'docs', 'How.md'), 'Write it as `[NEEDS CLARIFICATION: ask:<id> — …]`.\n')))
  expect('silent for the convention quoting itself', !r, `reported anyway: ${r && r.feedback}`)

  // 4
  r = hook.run(ev(write(join(proj, '.sisaas', 'progress', 'history.md'), UNTAGGED)))
  expect('silent under .sisaas/', !r, 'append-only history would re-report the same marker forever')

  // 5
  r = hook.run(ev(write(join(tmp, 'elsewhere', 'memory', 'notes.md'), UNTAGGED)))
  expect('silent outside every SiSaaS project', !r,
    `fired on a file no phase gate will ever read: ${r && r.feedback.slice(0, 90)}`)

  // 6
  const fixture = join(tmp, 'fixture')
  write(join(fixture, '.sisaas', 'state.json'), JSON.stringify({ _fixture: 'test asset', current_phase: 'definition' }))
  r = hook.run(ev(write(join(fixture, 'docs', 'PRD.md'), UNTAGGED)))
  expect('silent inside a _fixture state with no project above', !r, 'a test asset is not a project')

  // 7
  r = hook.run(ev(write(join(proj, 'docs', 'notes.txt'), UNTAGGED)))
  expect('silent for a non-markdown file', !r, 'only markdown deliverables carry markers')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — marker-id advisory check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')
if (failures.length) {
  console.log('❌ THE MARKER ADVISORY FIRES WHERE ITS REASON DOES NOT HOLD (or stays quiet where it does)')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ The marker advisory fires only on files a phase gate will read.')
console.log('')
