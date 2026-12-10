#!/usr/bin/env node
/**
 * SiSaaS — a story count with no provenance
 *
 * A progress document is allowed to say how many stories are done. What it is not allowed to do
 * is say so as a bare present-tense fact, because that sentence is false within hours and nothing
 * else in the harness can see it go false. `gate verify` seals bytes, so a claim that rotted
 * still hashes correctly. `check-state-claims.js` compares documents against `state.json` fields;
 * a story count lives in `specs/feature_list.json` and had no equivalent.
 *
 * **Measured, twice, on the same file.** the field run's `.sisaas/progress/current.md` opened with
 * *"15 of 49 stories"* while the ledger said 32 — seventeen stories and three days stale, and it
 * was the first thing every new session read. It was rewritten on 2026-09-09 with a warning
 * paragraph at the top explaining that exact failure. By 2026-09-10 the rewritten file said
 * *"33 of 52"* against a real 47 of 56. The warning did not save it. Nothing that has to be
 * re-typed by hand stays true.
 *
 * **What this enforces is the rule the document itself already states:** *"Every figure below
 * carries the commit it was taken at."* So a count is fine in either of two shapes —
 *
 *   1. it matches `specs/feature_list.json` right now, or
 *   2. it carries provenance: a commit sha or a date, on the line or just above it.
 *
 * Shape 2 is why this is not merely a freshness check. A historical figure is worth keeping, and
 * `at 45bbcea — 175 files / 1472 tests` stays true forever. A bare `33 of 52` is not a record of
 * anything; it is a claim about now that stopped being about now.
 *
 * Exit 0 = every story count is current or carries its provenance.
 * Exit 1 = a document states a count as a present fact, and the ledger disagrees.
 */
'use strict'

const fs = require('fs')
const path = require('path')

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd()

const listPath = path.join(ROOT, 'specs', 'feature_list.json')
if (!fs.existsSync(listPath)) {
  console.log('not a SiSaaS project (no specs/feature_list.json), nothing to check')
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

const total = stories.length
const done = stories.filter(s => s.status === 'done').length

// Where a count would be written by hand. Deliberately narrow: prose anywhere in the repo may
// discuss counts, and a check that fires on a blog post is one that gets switched off.
const SEARCH = ['.sisaas/progress', 'docs/operations', 'README.md', 'HANDOFF.md']

// "33 of 52 stories", "33 de 52 historias", "**33/52 stories**". The unit word is required —
// without it this matches every ratio in every document, including line numbers and versions.
const COUNT = /\b(\d{1,4})\s*(?:of|de|\/)\s*(\d{1,4})\s+(?:stories|historias)\b/gi
// Provenance: a git sha, or a date. Either one turns a claim into a record.
const PROVENANCE = /\b[0-9a-f]{7,40}\b|\b20\d\d-\d\d-\d\d\b|\b\d{1,2}\s+de\s+\w+\s+de\s+20\d\d\b/i

const files = []
for (const entry of SEARCH) {
  const full = path.join(ROOT, entry)
  if (!fs.existsSync(full)) continue
  const st = fs.statSync(full)
  if (st.isFile()) { files.push(full); continue }
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) { walk(p); continue }
      if (/\.md$/i.test(e.name)) files.push(p)
    }
  }
  walk(full)
}

const stale = []
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  for (let i = 0; i < lines.length; i++) {
    for (const m of lines[i].matchAll(COUNT)) {
      const claimedDone = Number(m[1])
      const claimedTotal = Number(m[2])
      if (claimedDone === done && claimedTotal === total) continue
      // Provenance may sit on the line, or on one of the three lines above it — a table row
      // under an `at <sha>` heading is the shape the doctrine actually asks for.
      const context = lines.slice(Math.max(0, i - 3), i + 1).join('\n')
      if (PROVENANCE.test(context)) continue
      stale.push({
        file: path.relative(ROOT, file).replace(/\\/g, '/'),
        line: i + 1,
        claim: m[0].trim(),
      })
    }
  }
}

console.log('')
console.log('SiSaaS — story counts stated as present fact')
console.log('─'.repeat(46))
console.log(`Ledger: ${done} of ${total} done · scanned ${files.length} document(s)`)
console.log('')

if (stale.length === 0) {
  console.log('✅ Every story count is either current or carries the commit or date it was taken at.')
  console.log('')
  process.exit(0)
}

console.log('❌ A DOCUMENT STATES A STORY COUNT THAT THE LEDGER DENIES')
console.log('')
for (const s of stale) {
  console.log(`  ✗ ${s.file}:${s.line}  claims "${s.claim}"`)
}
console.log('')
console.log(`  specs/feature_list.json says ${done} of ${total}.`)
console.log('')
console.log('  Two ways to fix each one, and they are different decisions:')
console.log('')
console.log('    · it is meant to describe NOW    → correct the number')
console.log('    · it is a record of a past run   → give it its provenance, a commit sha or a')
console.log('                                       date, on the line or just above it')
console.log('')
console.log('  The second is not a loophole. "at 45bbcea — 175 files / 1472 tests" stays true')
console.log('  forever; a bare "33 of 52" is a claim about now that stopped being about now.')
console.log('')
process.exit(1)
