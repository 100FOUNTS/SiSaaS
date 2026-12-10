#!/usr/bin/env node
/**
 * Ceilings check — a declared limit must be a LIMIT, and it must still be one.
 *
 * **The defect this exists for.** A guard that cannot close some case writes the case down as a
 * "ceiling": a limit, declared out loud, so the next reader knows the guard is not total. That is
 * good practice and it is what keeps a file from reading as "this is covered" when it is not.
 *
 * It is also the easiest place in the whole method to hide work. 2026-09-15, the field run: six ceilings
 * were reviewed one by one after the founder asked whether they were really unfixable. Five were.
 * Their stated reasons were "would need a type pass", "would cost a re-review", "the window is
 * 200 characters" — costs, every one, and a cost is not an impediment. One of them turned out to
 * be guarding a hole through which the shell's own no-op walked straight past the guard that keeps
 * the secret scanner blocking.
 *
 * And a sixth had expired. It read "blocked because the file belongs to INF-31, which is in
 * flight" — INF-31 sealed hours earlier, the reason evaporated, and nothing noticed. A ceiling
 * whose reason has a shelf life needs something that watches the clock, because the author who
 * wrote it is not coming back to check.
 *
 * **What this asserts.**
 *
 *   1. Every ceiling declares one of three CATEGORIES, not free prose. The list is short on
 *      purpose: if a reason does not fit one of them, the thing is not a ceiling, it is an unfixed
 *      finding wearing the word.
 *
 *        · tool-cannot-see        the data is not observable from here at all
 *        · blocked-by:<STORY>     another story owns the file right now
 *        · needs-production-change  closing it means editing product code, out of this contract
 *
 *      "costs work", "needs a type pass", "would be a false red" are NOT categories. They are
 *      estimates, and an estimate is a reason to schedule something, never a reason to stop.
 *
 *   2. A `blocked-by:` ceiling EXPIRES. When the blocking story is no longer in flight, the reason
 *      is gone and this check says so by name, on the line where it was written.
 *
 *   3. A `blocked-by:` ceiling names a story that EXISTS. Blocking on a typo is blocking on
 *      nothing, and it would otherwise be permanent and invisible.
 *
 * Exit 0 = every ceiling is a real limit, today | Exit 1 = at least one is not
 */

'use strict'
const fs = require('fs')
const path = require('path')

const CWD = process.argv[2] || process.cwd()

// A ceiling marker: `CEILING(<category>)` followed by a colon and a human sentence. Matched in a
// comment or anywhere else — a marker in live code is still a claim about the guard.
const MARKER = /CEILING\(([^)]*)\)/g

const FIXED_CATEGORIES = new Set(['tool-cannot-see', 'needs-production-change'])
const BLOCKED_BY = /^blocked-by:([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)$/

/**
 * A limit declared in PROSE, with no marker — the form this check cannot judge.
 *
 * Without this rule the check is worse than absent. Run against the field run the hour it was written it
 * printed *"0 ceilings declared, every one still a real limit today"* and exited 0, over a tree
 * with more than eighty prose ceilings — twenty in a single file. A green light over exactly the
 * area it was built to watch, which is the same vacuous pass the whole method keeps paying for,
 * committed by the gate against that pass.
 *
 * The phrasing is deliberately narrow — the words people actually use to declare a limit, not
 * every sentence containing "cannot". A false red here costs one marker; a false green costs the
 * entire point of the check.
 */
// Built from parts so this file does not match ITSELF. An earlier draft spelled the phrases inline,
// and the needle sat inside its own haystack — the prose-id shape, in the detector for prose. The
// only thing saving it was that the harness repo is not a SiSaaS project, which is luck, not design.
const CEIL = 'ceil' + 'ing'
const EXH = 'exhaus' + 'ted'
const DECL = 'declar'
const PROSE_LIMIT = new RegExp(
  `\\b(?:${DECL}ed ${CEIL}|${CEIL}s? (?:${DECL}ed|left open|not closed)` +
  `|not ${EXH}|techo ${DECL}ado)\\b`,
  'i',
)

const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'coverage', '.sisaas'])
const SOURCE = /\.(ts|tsx|js|jsx|mjs|cjs|sql|md|ya?ml)$/

function sourceFiles(root) {
  const out = []
  const walk = (dir) => {
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (SKIP.has(e.name)) continue
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (SOURCE.test(e.name)) out.push(p)
    }
  }
  walk(root)
  return out
}

/** Stories by id, with the status the backlog currently records. */
function storyStatus(root) {
  const byId = new Map()
  const p = path.join(root, 'specs', 'feature_list.json')
  if (!fs.existsSync(p)) return byId
  let doc
  try { doc = JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return byId }
  const rows = Array.isArray(doc) ? doc : (doc.stories || doc.features || [])
  for (const s of rows) if (s && s.id) byId.set(s.id, s.status || 'unknown')
  return byId
}

/**
 * Read every ceiling marker out of one file.
 *
 * Exported shape so the self-test can exercise it on synthetic text: a reader that only ever runs
 * over the real tree passes for free on a tree that happens to contain no ceilings, which is the
 * vacuous green this whole method keeps paying for.
 */
function ceilingsIn(text) {
  const found = []
  const lines = text.split(/\r?\n/)
  lines.forEach((line, i) => {
    // A marker inside backticks is being QUOTED, not declared. Without this the rule refuses the
    // document that states the rule: INF-38's own spec had to write `CEILING(...)` to say what an
    // invalid one looks like, and the check read `...` as a category and called it not-a-category.
    // A spec cannot state its own falsification criterion if quoting the syntax counts as using it
    // — the same MENTION-vs-USE distinction this run closed in the governor and in two guards.
    const withoutQuotes = line.replace(/`[^`]*`/g, (q) => ' '.repeat(q.length))
    MARKER.lastIndex = 0
    let m
    while ((m = MARKER.exec(withoutQuotes))) {
      found.push({ line: i + 1, category: m[1].trim(), text: line.trim() })
    }
  })
  return found
}

// ── self-test: the reader must read, and the rules must discriminate ─────────────────────────
const selfFailures = []
let selfCases = 0
const expectSelf = (label, cond, why) => {
  selfCases++
  if (!cond) selfFailures.push(`${label}\n      ${why}`)
}

expectSelf('the reader finds a marker at all',
  ceilingsIn('// CEILING(tool-cannot-see): the runtime is not observable offline').length === 1,
  'a reader that finds nothing would report every tree clean, which is the vacuous pass this file exists to refuse')

expectSelf('the reader finds the category, not just the marker',
  ceilingsIn('// CEILING(blocked-by:INF-31): waiting')[0].category === 'blocked-by:INF-31',
  'without the category every rule below is unreachable and this check asserts nothing')

expectSelf('ordinary prose is not a ceiling',
  ceilingsIn('// this has a ceiling of about 200 characters').length === 0,
  'a reader that matched the English word would fire on comments nobody meant as a declaration')

expectSelf('a category outside the three is refused',
  !FIXED_CATEGORIES.has('costs-work') && !BLOCKED_BY.test('costs-work'),
  'if any string were accepted, "costs work" would qualify and this check would license the exact defect it exists for')

expectSelf('blocked-by parses the story id',
  (BLOCKED_BY.exec('blocked-by:PDF-16') || [])[1] === 'PDF-16',
  'an id that does not parse cannot be looked up, and the expiry rule silently stops applying')

expectSelf('a marker QUOTED in backticks is not a declaration',
  ceilingsIn('a `CEILING(...)` whose prose says it is merely expensive is not a ceiling').length === 0,
  'without this the rule refuses the document that states the rule — a spec cannot write down its ' +
  'own falsification criterion, which is how INF-38\'s spec was rejected by the check it defines')

expectSelf('and a real marker on the same line as a quotation is still found',
  ceilingsIn('// CEILING(tool-cannot-see): unlike the `CEILING(bogus)` above, this one is real')
    .map((c) => c.category).join() === 'tool-cannot-see',
  'blanking the quotation must not blank the claim beside it, or the fix would hide real ceilings')

// The self-reference hazard, asserted as the property that actually protects against it.
//
// The first version of this row asserted that this file does not match its own needle, and it
// FAILED — correctly. Three lines match: the check's own failure banner, its summary line, and a
// docstring quoting its own output. Those cannot be reworded away without making the output worse,
// and rewording them would not have been the protection anyway.
//
// What protects is that this file is never in the swept corpus: it ships to `.sisaas/scripts/`, and
// `.sisaas` is in SKIP. So THAT is what gets pinned. The needles are still assembled from parts —
// cheap, and it keeps the hazard one step further away — but the load-bearing fact is the exclusion.
expectSelf('the directory this check ships into is excluded from its own sweep',
  SKIP.has('.sisaas'),
  'this file legitimately contains the phrases it looks for, in its own output. If its home were ' +
  'swept it would report itself forever, and the first person to see that would delete the check')

if (selfFailures.length) {
  console.log('')
  console.log('❌ THE CEILINGS READER DOES NOT READ')
  for (const f of selfFailures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}

// ── the real sweep ───────────────────────────────────────────────────────────────────────────
if (!fs.existsSync(path.join(CWD, 'specs')) && !fs.existsSync(path.join(CWD, '.sisaas'))) {
  console.log('')
  console.log('SiSaaS — ceilings check')
  console.log('─'.repeat(46))
  console.log(`not a SiSaaS project (${CWD}) — nothing to check`)
  console.log('')
  process.exit(0)
}

const status = storyStatus(CWD)
const OPEN = new Set(['in_progress', 'spec_ready', 'backlog'])
const problems = []
const undeclared = []
let total = 0

for (const file of sourceFiles(CWD)) {
  let text
  try { text = fs.readFileSync(file, 'utf-8') } catch { continue }
  const rel = path.relative(CWD, file).split(path.sep).join('/')

  // A limit stated in prose is a limit this check cannot judge — so it is reported, not skipped.
  // Counted per FILE, not per line: the remedy is the same one either way (mark them), and a
  // hundred identical rows would get this check turned off rather than read.
  if (!text.includes('CEILING(')) {
    const lines = text.split(/\r?\n/)
    const first = lines.findIndex((l) => PROSE_LIMIT.test(l))
    if (first !== -1) {
      undeclared.push({ rel, line: first + 1, text: lines[first].trim(),
        count: lines.filter((l) => PROSE_LIMIT.test(l)).length })
    }
    continue
  }

  for (const c of ceilingsIn(text)) {
    total++
    const blocked = BLOCKED_BY.exec(c.category)
    if (!blocked && !FIXED_CATEGORIES.has(c.category)) {
      problems.push({
        rel, line: c.line, text: c.text,
        why: `"${c.category}" is not a ceiling category. A cost is not an impediment — fix it instead.`,
      })
      continue
    }
    if (blocked) {
      const id = blocked[1]
      if (!status.has(id)) {
        problems.push({ rel, line: c.line, text: c.text, why: `blocked on ${id}, which is not a story in this backlog` })
      } else if (!OPEN.has(status.get(id))) {
        problems.push({
          rel, line: c.line, text: c.text,
          why: `blocked on ${id}, which is now "${status.get(id)}" — the reason EXPIRED. Close the ceiling or restate why.`,
        })
      }
    }
  }
}

console.log('')
console.log('SiSaaS — ceilings check')
console.log('─'.repeat(46))
console.log(
  `Self-test cases: ${selfCases} · ceilings declared: ${total} · problems: ${problems.length}` +
  ` · files stating a limit in prose: ${undeclared.length}`,
)
console.log('')

if (undeclared.length) {
  console.log('❌ A LIMIT IS STATED IN PROSE, WHERE NOTHING CAN JUDGE IT')
  for (const u of undeclared.sort((a, b) => b.count - a.count)) {
    console.log(`  ✗ ${u.rel}:${u.line}  (${u.count} line${u.count === 1 ? '' : 's'} in this file)`)
    console.log(`      ${u.text.slice(0, 110)}`)
  }
  console.log('')
  console.log('  Mark each one so its reason can be checked and can EXPIRE:')
  console.log('      // CEILING(tool-cannot-see): <what is not observable from here>')
  console.log('      // CEILING(blocked-by:INF-31): <which story owns the file>')
  console.log('      // CEILING(needs-production-change): <what product code it would take>')
  console.log('')
  console.log('  If a limit fits none of the three, it is not a limit — it is an unfixed finding.')
  console.log('')
}

if (problems.length) {
  console.log('❌ A DECLARED CEILING IS NOT A LIMIT')
  for (const p of problems) {
    console.log(`  ✗ ${p.rel}:${p.line}`)
    console.log(`      ${p.text}`)
    console.log(`      ${p.why}`)
  }
  console.log('')
  console.log('  A ceiling declares ONE of these, and nothing else:')
  console.log('    · tool-cannot-see          the data is not observable from here')
  console.log('    · blocked-by:<STORY>       another story owns the file right now')
  console.log('    · needs-production-change  closing it means editing product code')
  console.log('')
  console.log('  "costs work", "needs a type pass", "would be a false red" are estimates.')
  console.log('  An estimate is a reason to schedule something, never a reason to stop.')
  console.log('')
}

if (problems.length || undeclared.length) process.exit(1)

console.log(`✅ ${total} ceiling(s) declared, every one still a real limit today.`)
console.log('')
