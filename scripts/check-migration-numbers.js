#!/usr/bin/env node
/**
 * SiSaaS — two migrations must never share a number
 *
 * **The defect.** Two stories ran concurrently. Each design told its implementer, correctly, to
 * resolve its migration number at implementation time: run `ls supabase/migrations/`, take the
 * next free number, and update the "Files to CREATE" row. Both ran it within the same few
 * minutes, both saw `0023` as the highest, and both wrote `0024` (the field run, 2026-09-08).
 *
 * Neither agent did anything wrong. "Read the current maximum, then write maximum+1" is a
 * read-modify-write, and nothing in the protocol says it assumes a single writer — the harness
 * added concurrent stories long after that instruction was written.
 *
 * **Why it has to be a check rather than a better instruction.** There is no instruction that
 * fixes it. Any wording of "pick the next free number" races the same way; the only race-free
 * alternatives (timestamps, random suffixes) throw away the readable ordering the numbers exist
 * for. So the collision is allowed to happen and is caught immediately, which is cheap — a
 * rename and a spec row — instead of at apply time, which is not.
 *
 * **What it costs when it is not caught.** Migration runners order by filename. Two files
 * sharing a prefix have no defined order between them, so a schema that depends on both applies
 * differently depending on the runner, the filesystem, or the day. And the failure appears far
 * from its cause: not in the story that collided, but in whatever later migration assumed one
 * of them ran first.
 *
 * It was caught this time because a human happened to read `git status` and see two `0024_`
 * files. That is not a mechanism.
 *
 * Exit 0 = every migration number is unique. Exit 1 = at least two share one.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()

const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')

console.log('')
console.log('SiSaaS — migration numbers are unique')
console.log('─'.repeat(64))

if (!fs.existsSync(statePath)) {
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}

// Where migrations live differs by stack. Each is checked independently: two directories may
// legitimately both hold an `0001`, and only a collision INSIDE one of them is a defect.
const MIGRATION_DIRS = [
  'supabase/migrations',
  'migrations',
  'db/migrate',
  'prisma/migrations',
  'alembic/versions',
]

// A leading run of digits, then a separator. `0024_hybrid_search.sql`, `001-init.sql`,
// `20260908_add_column.sql` all resolve to their own numeric prefix.
const NUMBERED = /^(\d+)[_-]/

const present = MIGRATION_DIRS
  .map(d => path.join(ROOT, d))
  .filter(d => fs.existsSync(d) && fs.statSync(d).isDirectory())

if (present.length === 0) {
  console.log('  No migrations directory in this project — nothing to check.')
  console.log(`  (Looked for: ${MIGRATION_DIRS.join(', ')})`)
  console.log('')
  process.exit(0)
}

const collisions = []
let counted = 0

for (const dir of present) {
  const byNumber = new Map()
  for (const entry of fs.readdirSync(dir)) {
    const match = NUMBERED.exec(entry)
    if (!match) continue
    // `0024` and `24` are the same migration number wearing different padding, and a runner
    // that sorts as text puts them nowhere near each other. Compared numerically on purpose.
    const n = String(parseInt(match[1], 10))
    if (!byNumber.has(n)) byNumber.set(n, [])
    byNumber.get(n).push(entry)
    counted++
  }
  for (const [n, files] of byNumber) {
    if (files.length > 1) {
      collisions.push({ dir: path.relative(ROOT, dir).replace(/\\/g, '/'), number: n, files })
    }
  }
}

requireScope('numbered migration files', counted, 1)

console.log(`  ${counted} numbered migration(s) across ${present.length} director(y/ies).`)
console.log('')

if (collisions.length === 0) {
  console.log('  ✓ No two migrations share a number.')
  console.log('')
  process.exit(0)
}

console.log(`❌ ${collisions.length} migration number(s) claimed more than once:`)
console.log('')
for (const c of collisions) {
  console.log(`   ${c.dir} — number ${c.number}:`)
  for (const f of c.files) console.log(`     ${f}`)
  console.log('')
}
console.log('   Migration runners order by filename, so two files sharing a prefix have no')
console.log('   defined order between them. The schema then applies differently depending on the')
console.log('   runner, the filesystem, or the day — and the failure surfaces far from its cause,')
console.log('   in whatever later migration assumed one of them ran first.')
console.log('')
console.log('   Usually nobody made a mistake. Two stories running concurrently each ran')
console.log('   `ls` to take the next free number, and both saw the same highest one. That is a')
console.log('   read-modify-write, and the instruction to do it was written when one story ran')
console.log('   at a time.')
console.log('')
console.log('   Fix: renumber the later story to the next genuinely free number, and update the')
console.log('   path in its design.md "Files to CREATE" row — the scope guard reads that row')
console.log('   literally, so the rename is blocked until the row moves with it.')
console.log('')
process.exit(1)
