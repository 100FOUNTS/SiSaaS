#!/usr/bin/env node
/**
 * SiSaaS — a story cannot be open for work on a spec that declares nothing
 *
 * **The defect.** A leader moved `UI-02` to `in_progress` and handed it to an implementer over a
 * spec directory containing only `requirements.md`. Its spec author had been killed by a rate
 * limit moments before writing `design.md`, `tasks.md` and the `.feature` file. The leader
 * checked that `specs/UI-02/` EXISTED and read that as the spec being finished — a directory
 * listing answering a question it was never asked (2026-09-08).
 *
 * The implementer stopped on its own and wrote no code, which is the system working: with no
 * file contract, `check-spec-freeze.js` has nothing to authorise even the first `Write` against,
 * and it fails closed. But that is an expensive way to find out. A whole agent was dispatched,
 * read the repo, and spent its budget discovering a fact that is one filesystem check away — and
 * the next leader to make the same mistake will pay it again.
 *
 * **What this asserts.** Every story at `in_progress` or `spec_ready` has:
 *
 *   1. a `tasks.md` — the implementer's order of work; without it there is no TDD sequence;
 *   2. a file that carries a SCOPE CONTRACT — the three headings the guard reads, in `design.md`
 *      or, for a `risk: low` story specced under the light-rigor allowance, merged into
 *      `requirements.md`. The fallback is the same one `check-spec-freeze.js` applies, so this
 *      check and the guard agree about what counts as specced.
 *
 * It deliberately does NOT count files or require a `.feature`: the light-rigor protocol lets a
 * `risk: low` story merge its design and skip the feature file when nothing branches for a user,
 * and a check that contradicts the protocol trains people to ignore the check. It asserts the
 * property whose absence actually blocks work, and nothing more.
 *
 * Exit 0 = every open story can be worked on. Exit 1 = a story is open over a spec that
 * authorises nothing.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()

const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')

console.log('')
console.log('SiSaaS — every open story has a spec that authorises work')
console.log('─'.repeat(64))

if (!fs.existsSync(statePath)) {
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}

const listPath = path.join(ROOT, 'specs', 'feature_list.json')
if (!fs.existsSync(listPath)) {
  console.log('  No specs/feature_list.json — no backlog to check against.')
  console.log('')
  process.exit(0)
}

const stories = (JSON.parse(fs.readFileSync(listPath, 'utf-8')).stories || [])
const open = stories.filter(s => s.status === 'in_progress' || s.status === 'spec_ready')

// Before the implementation phase there are legitimately no open stories. After it starts,
// finding none USUALLY means the status values stopped matching what this check looks for — §125.
//
// But there is a third case this gate used to fail on, and it is the one every finished run hits:
// **the implementation phase completed.** Measured on the dogfood project, 2026-09-22 — the last MVP
// story went to `done` and this gate flipped from green to red in the same move. A gate that goes
// red exactly when the work finishes teaches the reader to ignore it, which is the opposite of
// what §125 is protecting.
//
// The distinction is cheap and does not weaken §125, because §125's real question is *can this
// checker still see its data* — not *is the set non-empty*. So: if the ledger is readable, holds
// stories, every one of them carries a status this checker recognises, and at least one reached
// `done`, then the statuses ARE matching and there is genuinely nothing open. That is a pass, and
// it says so out loud. Anything else — an empty ledger, or a status this file does not know —
// still fails, which is the shape a moved directory or a renamed field actually produces.
const phase = JSON.parse(fs.readFileSync(statePath, 'utf-8')).current_phase
const AFTER_SPECS_EXIST = phase === 'implementation' || phase === 11
if (open.length === 0 && !AFTER_SPECS_EXIST) {
  console.log(`  No story is in_progress or spec_ready (phase: ${phase ?? 'unset'}) — nothing to check.`)
  console.log('')
  process.exit(0)
}
if (open.length === 0) {
  const KNOWN = new Set(['pending', 'spec_ready', 'in_progress', 'done', 'blocked'])
  const unknown = stories.filter(s => !KNOWN.has(s.status))
  const done = stories.filter(s => s.status === 'done')
  if (stories.length > 0 && unknown.length === 0 && done.length > 0) {
    console.log(`  ${stories.length} story(ies) in the ledger, ${done.length} done, none open — the`)
    console.log('  backlog is finished, not invisible. Every status is one this check recognises,')
    console.log('  which is the question §125 actually asks.')
    console.log('')
    process.exit(0)
  }
  if (unknown.length > 0) {
    console.log('')
    console.log('❌ A STORY CARRIES A STATUS THIS CHECK DOES NOT RECOGNISE')
    for (const s of unknown) console.log(`   ${s.id}: ${JSON.stringify(s.status)}`)
    console.log('')
    console.log('   This is the §125 shape: nothing is open, and the reason is that the status')
    console.log('   values stopped matching what this file looks for — not that the work is done.')
    console.log('')
    process.exit(1)
  }
}
requireScope('stories at in_progress or spec_ready', open.length, 1)

// The same three headings `check-spec-freeze.js` reads, matched at any depth. Only their
// PRESENCE is asked about here; the guard is what parses the rows.
// A numbered section heading is still that heading — see cli/src/lib/spec-scope.ts.
// `## 4. Files to CREATE` read as no contract at all, which disarms rather than weakens.
const CONTRACT_HEADING = /(?:^|\n)#+[ \t]*(?:\d+(?:\.\d+)*[.)]?[ \t]+)?Files to (?:CREATE|MODIFY)\b/i

const failures = []

for (const story of open) {
  const id = story.id || story.story_id || ''
  if (!id) continue
  const dir = path.join(ROOT, 'specs', id)
  const missing = []

  if (!fs.existsSync(dir)) {
    failures.push({ id, status: story.status, missing: ['the whole specs/' + id + '/ directory'] })
    continue
  }

  // A merged light-rigor spec puts the numbered TDD steps in `requirements.md` alongside the file
  // lists, and this check asked only whether a FILE existed.
  //
  // Found 2026-09-10 on the field run, twice on the same evening and in two different places. A spec author
  // wrote four specs in one pass, merged design AND the tasks into `requirements.md` under the
  // light-rigor allowance, and produced 18–25 `- [ ] T<n>.` rows per story. `check-spec-freeze.js`
  // has read merged file lists since 2026-09-03; `sisaas story start` was taught the same thing an
  // hour ago; this check was the third place holding the old assumption, and it kept reporting
  // three complete specs as incomplete after the dispatcher had already accepted them.
  //
  // The bar does not move: there must be numbered steps an implementer can follow, because without
  // them there is no TDD sequence. What changes is that it is no longer a claim about which FILE
  // they live in — a check that disagrees with the tool that acts on the same artifact teaches
  // people to ignore one of them, and it will be this one.
  const hasTasksFile = fs.existsSync(path.join(dir, 'tasks.md'))
  const reqPath = path.join(dir, 'requirements.md')
  const hasMergedTasks = fs.existsSync(reqPath) &&
    /^\s*[-*+]\s*\[[ xX]\]\s*T\d+[.)]/m.test(fs.readFileSync(reqPath, 'utf-8'))
  if (!hasTasksFile && !hasMergedTasks) {
    missing.push('tasks.md (or numbered `- [ ] T<n>.` steps inside requirements.md at light rigor)')
  }

  const contractIn = ['design.md', 'requirements.md'].find(f => {
    const p = path.join(dir, f)
    return fs.existsSync(p) && CONTRACT_HEADING.test(fs.readFileSync(p, 'utf-8'))
  })
  if (!contractIn) {
    missing.push(
      'a scope contract — no "Files to CREATE"/"Files to MODIFY" heading in design.md or requirements.md',
    )
  }

  if (missing.length > 0) {
    failures.push({ id, status: story.status, missing, has: fs.readdirSync(dir) })
  }
}

console.log(`  Checked ${open.length} open story(ies).`)
console.log('')

if (failures.length === 0) {
  console.log('  ✓ Every open story has a tasks list and a scope contract.')
  console.log('')
  process.exit(0)
}

console.log(`❌ ${failures.length} story(ies) are open over a spec that cannot authorise work:`)
console.log('')
for (const f of failures) {
  console.log(`   ${f.id}  (${f.status})`)
  for (const m of f.missing) console.log(`     missing: ${m}`)
  if (f.has) console.log(`     present: ${f.has.join(', ') || '(empty directory)'}`)
  console.log('')
}
console.log('   `check-spec-freeze.js` authorises every write against the file contract. With no')
console.log('   contract there is nothing to authorise, so the implementer is blocked on its very')
console.log('   first `Write` — after being dispatched, reading the repo, and spending its budget')
console.log('   to discover a fact this check finds instantly.')
console.log('')
console.log('   Either finish the spec (run ss-spec-author for that story) or move the story back')
console.log('   to `pending`. A story sitting in `in_progress` over an unfinished spec reads, to')
console.log('   every status report, as work in flight.')
console.log('')
console.log('   Measured: UI-02, 2026-09-08 — its spec author was killed by a rate limit after')
console.log('   writing requirements.md and before the other three files. The leader confirmed')
console.log('   the DIRECTORY existed and dispatched an implementer against it.')
console.log('')
process.exit(1)
