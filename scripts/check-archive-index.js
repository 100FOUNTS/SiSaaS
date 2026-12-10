#!/usr/bin/env node
/**
 * SiSaaS — the archive index must index the archive
 *
 * **The defect.** Closing a story writes an `archive-report.md` into
 * `.sisaas/progress/archive/<date>-<STORY>/`, and the leader is supposed to add one row to
 * `.sisaas/progress/archive/index.md`. The report is written by a mechanism. The row is written
 * by remembering. So the reports accumulate and the index does not.
 *
 * **Measured on the field run, 2026-09-09: 4 rows for 32 archived stories.** Twenty-eight closures left no
 * trace anywhere a future reader looks.
 *
 * That number matters because of what the index is FOR. `ss-spec-author` greps it during EXPLORE
 * — the file says so in its own header, "keep paths in backticks" — to find out whether a file it
 * is about to declare has been touched before, and what that cost last time. With 4 of 32 rows
 * present, that grep returns nothing for seven stories out of eight. It is not a stale document;
 * it is a lookup that quietly answers "no" to almost every question.
 *
 * The evidence is in the rows that DO exist: DATA-01's entry records a `check-spec-freeze.js`
 * parsing bug and says it was "worked around via Bash writes… worth a harness fix" — a real
 * finding, written down, in a file nobody could find it in. Two days later the same class of
 * bypass was rediscovered from scratch.
 *
 * **What this asserts:** every archived story directory has a row naming it in `index.md`. It does
 * NOT judge what the row says — that is the leader's account of the story, and a check that
 * graded prose would be inventing a standard. It checks that the account EXISTS, which is the
 * half that decays.
 *
 * Deliberately silent when there is no archive at all: a project that has closed no stories has
 * nothing to index, and a check that fires on an empty project teaches people to ignore it.
 *
 * Exit 0 = every archived story is findable. Exit 1 = the read side of the loop is broken.
 */
'use strict'

const fs = require('fs')
const path = require('path')

const ROOT = process.cwd()

const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')

console.log('')
console.log('SiSaaS — the archive index must index the archive')
console.log('─'.repeat(64))

if (!fs.existsSync(statePath)) {
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}

const archiveDir = [
  path.join(ROOT, '.sisaas', 'progress', 'archive'),
  path.join(ROOT, 'docs', 'run', 'archive'),
].find(p => fs.existsSync(p))

if (!archiveDir) {
  console.log('  No archive directory — no story has been closed yet, so there is nothing to index.')
  console.log('')
  process.exit(0)
}

// One directory per archived story. Names are `<date>-<STORY-ID>`, but the id is what matters and
// the date format is not this check's business — take the last hyphen-separated segment that looks
// like a story id, so `2026-09-07-DATA-01` yields `DATA-01`.
const STORY_IN_DIRNAME = /([A-Z][A-Z0-9]*-\d+)$/

const archived = []
for (const entry of fs.readdirSync(archiveDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const m = entry.name.match(STORY_IN_DIRNAME)
  if (m) archived.push({ dir: entry.name, story: m[1] })
}

if (archived.length === 0) {
  console.log('  Archive directory exists but holds no story folders — nothing to index.')
  console.log('')
  process.exit(0)
}

const indexPath = path.join(archiveDir, 'index.md')
const indexText = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf-8') : ''

// A story is indexed when its id appears anywhere in the file. Deliberately loose: the table
// shape has changed once already and pinning a column layout would make this check fail on
// formatting rather than on the thing it cares about.
const missing = archived.filter(a => !new RegExp(`\\b${a.story.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(indexText))

console.log(`  ${archived.length} archived story(ies) · ${archived.length - missing.length} indexed`)
console.log('')

if (missing.length === 0) {
  console.log('  ✓ Every archived story can be found from the index.')
  console.log('')
  process.exit(0)
}

console.log(`❌ ${missing.length} archived story(ies) are not in ${path.relative(ROOT, indexPath).replace(/\\/g, '/')}:`)
console.log('')
for (const m of missing) console.log(`   ${m.story.padEnd(12)} ${m.dir}`)
console.log('')
console.log('   The archive is written by a mechanism and indexed by remembering, so the reports')
console.log('   accumulate and the index does not. That is why this check exists.')
console.log('')
console.log('   It matters because of what the index is for: ss-spec-author greps it during')
console.log('   EXPLORE to learn whether a file it is about to declare has been touched before,')
console.log('   and what that cost. An index missing most of its rows is not a stale document —')
console.log('   it is a lookup that quietly answers "no" to almost every question, which is')
console.log('   indistinguishable from "nobody has been here" and far more expensive.')
console.log('')
console.log('   Add one row per story. What it says is your call — this check reads only whether')
console.log('   the story can be found, never how well it was described:')
console.log('')
console.log('       | Date | Story | Files touched | Effort est/real | Friction |')
console.log('       |---|---|---|---|---|')
console.log('       | 2026-09-09 | AGT-04 | `src/lib/chat/**`, … | 16h / 16h | tsc and 1826 green')
console.log('         tests over a route that could not build — segment config must be a literal |')
console.log('')
console.log('   The Friction column is the one that pays for itself. One existing row records a')
console.log('   scope-guard parsing bug and calls it "worth a harness fix"; nobody found it there,')
console.log('   and the same class of bypass was rediscovered from scratch two days later.')
console.log('')
process.exit(1)
