#!/usr/bin/env node
/**
 * SiSaaS — work the backlog document does not mention
 *
 * `sisaas trace` already checks one direction: every acceptance criterion in `backlog.md` must
 * reach a `requirements.md`, and it reports "N dropped from backlog" when one goes missing. It
 * has never checked the reverse, and the reverse is where a whole story hides.
 *
 * A run legitimately opens stories after the MVP backlog is frozen — a defect found in flight, a
 * gap four stories collided with, a departure that earned its own ticket. Those land in
 * `specs/feature_list.json`, which is the ledger every command reads. They do not land in
 * `docs/operations/backlog.md`, which is the document a HUMAN reads to know what is being built,
 * and which a signed gate seals.
 *
 * **Measured on the field run, 2026-09-10: thirteen stories and 66 hours existed only in the ledger.**
 * Four of them were already `done`. The backlog document was not wrong about anything it said —
 * it simply did not mention a fifth of the run, and nothing could see that.
 *
 * The freeze is not the problem and this check does not ask anyone to edit a frozen section. It
 * asks for an APPENDIX: a post-freeze section listing what arrived after, which preserves the
 * freeze exactly and stops the document understating the work. Omission is not how you keep a
 * document honest about a scope that grew.
 *
 * Exit 0 = every story in the ledger appears in the backlog document.
 * Exit 1 = the document does not mention work the ledger records.
 */
'use strict'

const fs = require('fs')
const path = require('path')

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd()

const listPath = path.join(ROOT, 'specs', 'feature_list.json')
const docPath = path.join(ROOT, 'docs', 'operations', 'backlog.md')

if (!fs.existsSync(listPath)) {
  console.log('not a SiSaaS project (no specs/feature_list.json), nothing to check')
  process.exit(0)
}
if (!fs.existsSync(docPath)) {
  console.log('no docs/operations/backlog.md yet — the backlog phase has not produced one')
  process.exit(0)
}

let stories
try {
  const raw = JSON.parse(fs.readFileSync(listPath, 'utf8'))
  stories = Array.isArray(raw) ? raw : (raw.stories || raw.features || [])
} catch (e) {
  console.error(`✗ specs/feature_list.json is not readable JSON: ${e.message}`)
  process.exit(1)
}

const doc = fs.readFileSync(docPath, 'utf8')

const absent = []
for (const s of stories) {
  const id = s.id || s.story_id
  if (!id) continue
  // Word-boundary so `PDF-0` cannot match `PDF-05`, and `-` is escaped rather than a range.
  if (new RegExp(`\\b${id.replace(/-/g, '\\-')}\\b`).test(doc)) continue
  absent.push({ id, status: s.status || 'unknown', effort: s.effort || 0, post: !!s.added_post_freeze })
}

console.log('')
console.log('SiSaaS — work the backlog document does not mention')
console.log('─'.repeat(60))
console.log(`Ledger: ${stories.length} story(ies) · backlog.md: ${doc.split('\n').length} lines`)
console.log('')

if (absent.length === 0) {
  console.log('✅ Every story in the ledger appears in the backlog document.')
  console.log('')
  process.exit(0)
}

const hours = absent.reduce((n, a) => n + a.effort, 0)
const done = absent.filter(a => a.status === 'done').length

console.log(`❌ ${absent.length} STORY(IES) EXIST ONLY IN THE LEDGER — ${hours}h`)
console.log('')
for (const a of absent) {
  console.log(`  ✗ ${a.id.padEnd(10)} ${a.status.padEnd(12)} ${String(a.effort).padStart(3)}h` +
              (a.post ? '   opened after the freeze' : '   NOT marked post-freeze — was it ever in the backlog?'))
}
console.log('')
if (done > 0) {
  console.log(`  ${done} of them ${done === 1 ? 'is' : 'are'} already DONE. The document describes a`)
  console.log('  smaller product than the one that has been built.')
  console.log('')
}
console.log('  `sisaas trace` checks the other direction — every backlog criterion must reach a')
console.log('  requirements.md — and reports "dropped from backlog". Nothing checked this one, so')
console.log('  a story could be specced, built, reviewed, sealed and shipped without the document')
console.log('  a human reads ever naming it.')
console.log('')
console.log('  THE FIX IS AN APPENDIX, NOT AN EDIT TO A FROZEN SECTION. The freeze is stamped at')
console.log('  the Transition Gate and it should stay exactly where it is. Add a section —')
console.log('')
console.log('      ## Added after the freeze')
console.log('')
console.log('  — and list what arrived, with the reason each one was opened. That keeps the freeze')
console.log('  intact and stops the document understating the work. A scope that grew is an')
console.log('  ordinary fact; a document that hides the growth by omission is not.')
console.log('')
process.exit(1)
