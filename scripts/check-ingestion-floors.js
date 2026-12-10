#!/usr/bin/env node
/**
 * SiSaaS — an ingestion route must know how little is too little
 *
 * **The defect.** A cron fetches an official register, parses it, writes what it parsed, and
 * reports `{ upserted: rows.length }`. If the source changes shape — a redesign, a table that
 * renders client-side, a heading that moved — the parser returns fewer rows, or none, and the
 * route reports success over whatever it got. Nothing is thrown. Nothing is logged. The number
 * in the response is real; it is just far too small, and nobody has anything to compare it to.
 *
 * **Measured, three times in one week on one project (the field run, 2026-09-07/09):**
 *
 *   catalog_items   returned 0 rows      the parser took a table of contents heading
 *   catalog_availability       returned 10 of 916   the source's table renders client-side; the fetch
 *                                           only ever saw the first page
 *   regional_availability   lost a region       one request header dropped part of the dataset
 *
 * Every one of them shipped green. The unit suites passed, because a mocked fetch returns the
 * fixture it was given. The integration tests passed, because they asserted `count > 0` — which
 * is true of ten rows out of nine hundred and sixteen. `catalog_availability` sat at 1% of its content
 * for days, and was found by a human comparing the number against what a NATIONAL REGISTER
 * should plausibly hold, not by anything automatic.
 *
 * **The fix that worked, generalised.** The repaired route now declares what it expects and
 * compares against it in the same run. A count is meaningless alone: `10` is a triumph for a
 * five-source authority table and a catastrophe for a shortage list. Only the route knows which
 * it is, so only the route can say — and if it does not say, no one downstream can.
 *
 * **What this asserts:** every route under an ingestion path either compares its produced count
 * against a declared floor, or explains in a comment why it cannot. It does NOT check the floor's
 * value — that is the story author's judgement, and a check that guessed it would be inventing a
 * fact. It checks that the judgement was MADE.
 *
 * Deliberately satisfied by a comment as well as by code, because some routes genuinely cannot
 * have one — a monitor whose whole job is to report zero changes, a source with a legitimately
 * variable size. A check that cannot be answered honestly gets worked around dishonestly.
 *
 * Exit 0 = every ingestion route declares a floor or says why not. Exit 1 = at least one counts
 * without knowing what the count should be.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()

const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')

console.log('')
console.log('SiSaaS — ingestion routes know how little is too little')
console.log('─'.repeat(64))

if (!fs.existsSync(statePath)) {
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}

// Where scheduled ingestion lives, by stack convention. A project with none of these is a
// project that ingests nothing, which is a stated absence rather than a silent pass.
const INGESTION_DIRS = [
  'src/app/api/cron',
  'app/api/cron',
  'src/jobs',
  'jobs',
  'src/workers',
]

const CODE = /\.(ts|js|mts|mjs)$/
const IS_TEST = /(\.test\.|\.spec\.)/

// A floor is DECLARED when the module names an expected minimum and compares against it. Both
// halves matter: a constant nobody reads is decoration, and a comparison against a literal
// buried in an `if` is invisible to the next reader.
const DECLARES_FLOOR = /\b(MIN_[A-Z_]*|[A-Z_]*_MIN|[A-Z_]*FLOOR[A-Z_]*|EXPECTED_[A-Z_]*)\b/
const COMPARES = /[<>]=?|\.length\s*[<>]|Math\.(min|max)/

// The honest escape hatch, and it must be explicit. A monitor that reports "nothing changed" has
// no floor to declare; a source of genuinely variable size has none either. Saying so in one
// line is a decision on the record — leaving it silent is not.
const EXPLAINS_WHY_NOT = /no\s+(row\s+)?floor|sin\s+piso|floor:\s*n\/?a|variable\s+by\s+design/i

function collect(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) { collect(full, acc); continue }
    if (!CODE.test(entry.name) || IS_TEST.test(entry.name)) continue
    acc.push(full)
  }
  return acc
}

const routes = INGESTION_DIRS.flatMap(d => collect(path.join(ROOT, d)))

if (routes.length === 0) {
  console.log(`  No ingestion routes in this project — nothing to check.`)
  console.log(`  (Looked for: ${INGESTION_DIRS.join(', ')})`)
  console.log('')
  process.exit(0)
}

requireScope('ingestion route modules', routes.length, 1)

const missing = []
for (const file of routes) {
  const src = fs.readFileSync(file, 'utf-8')
  const rel = path.relative(ROOT, file).replace(/\\/g, '/')
  if (EXPLAINS_WHY_NOT.test(src)) continue
  if (DECLARES_FLOOR.test(src) && COMPARES.test(src)) continue
  missing.push(rel)
}

console.log(`  ${routes.length} ingestion route(s) examined.`)
console.log('')

if (missing.length === 0) {
  console.log('  ✓ Every ingestion route declares an expected floor, or says why it has none.')
  console.log('')
  process.exit(0)
}

console.log(`❌ ${missing.length} ingestion route(s) count without knowing what the count should be:`)
console.log('')
for (const m of missing) console.log(`   ${m}`)
console.log('')
console.log('   A row count means nothing on its own. Ten rows is a triumph for a five-source')
console.log('   authority table and a catastrophe for a national shortage list — and only this')
console.log('   route knows which it is. If it does not say, nothing downstream can tell the')
console.log('   difference between a healthy run and a source that changed shape overnight.')
console.log('')
console.log('   Declare what you expect and compare in the same run:')
console.log('')
console.log('       const MIN_EXPECTED_ROWS = 400   // the register held 916 on 2026-09-09;')
console.log('                                       // a floor well below it catches collapse')
console.log('                                       // without going red when the list changes')
console.log('       if (rows.length < MIN_EXPECTED_ROWS) {')
console.log('         throw new Error(`parsed ${rows.length} rows, expected at least ${MIN_EXPECTED_ROWS} — source may have changed shape`)')
console.log('       }')
console.log('')
console.log('   If this route genuinely has no floor — a monitor whose job is to report zero')
console.log('   changes, a source of legitimately variable size — say so in a comment ("no row')
console.log('   floor: …" / "sin piso: …") and this check accepts it. What it will not accept is')
console.log('   silence, because silence and a broken parser look identical.')
console.log('')
console.log('   Measured: three routes on one project in one week returned 0, 10-of-916, and')
console.log('   7-states-of-8. All three reported success. All three had green tests asserting')
console.log('   `count > 0`, which ten rows out of nine hundred satisfies perfectly.')
console.log('')
process.exit(1)
