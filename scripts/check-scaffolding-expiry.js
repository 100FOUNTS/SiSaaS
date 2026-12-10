#!/usr/bin/env node
'use strict'
/**
 * Scaffolding that reaches a user surface has to name the story that retires it, and that
 * story has to be real and still open.
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────
 *
 * the field run, 2026-09-16. The founder opened the product, signed in,
 * and read **someone else's name and email** in their own profile: "Carlos Ramírez",
 * "carlos@example.com". The same fabricated person was in the sidebar of every private
 * screen. On the public landing there were three invented customers with names, countries,
 * profiles, five gold stars each, and a badge claiming a VERIFIED OUTCOME —
 * for a business that declares in eight places that it is not a registered migration agent
 * and cannot give migration advice.
 *
 * None of it was a bug. Every one of those was scaffolding that did its job.
 *
 * The SDD flow builds UI before the data exists, so a mock is the bridge, and that is
 * correct. What was missing is the other half: **nothing in the process ever scheduled the
 * bridge's removal.** One story even deleted a neighbouring mock for exactly this reason —
 * its comment reasons about why a written-once value rendered as a live figure is
 * dangerous — and left this one alive, because the file was not in its contract and the
 * scope guard refused, correctly. The knowledge existed and had nowhere to live.
 *
 * So the rule is not "no mocks". It is: **a mock that a user can see is a debt with a
 * named creditor and a due date.**
 *
 * ── WHAT IT CHECKS ─────────────────────────────────────────────────────────────────────
 *
 * For every production module under `src/` (never a test) that imports a scaffolding
 * module, the story that retires it must be named in a comment on the import, the story
 * must exist in `specs/feature_list.json`, and it must not be `done`.
 *
 *     // retired-by: UI-28
 *     import { MOCK_USER } from "@/lib/mock-data"
 *
 * The third rule is the one that would have caught the field run: a retiring story that already
 * closed while the mock is still imported means somebody said they would and did not. That
 * is the same shape as `check-ceilings.js`'s expired `blocked-by:` — a promise whose
 * deadline passed in silence.
 *
 * Counting is by FORM (the import declaration), never by the text "mock". A census by name
 * failed three separate times in this project's own history in a single day: it counted a
 * comment that said "No NavigatorWidget here" as mounting the widget, counted prose about
 * `lucide-react` as code that draws icons, and counted the comment explaining a removal as
 * the removed code itself.
 */

const fs = require('fs')
const path = require('path')

const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd()

/** A module whose whole purpose is to stand in for data that does not exist yet. */
const SCAFFOLDING = /(^|\/)(mock-data|mock|mocks|fixtures?|sample-data|placeholder-data)$/

/** `// retired-by: UI-28` — the story that owes this removal. */
const RETIRED_BY = /retired-by:\s*([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*)/

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', '.sisaas'])

function walk(dir, out = []) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name)) out.push(full)
  }
  return out
}

/** Every `import ... from "<spec>"`, with the line it sits on and the line above it. */
function imports(source) {
  const lines = source.split('\n')
  const found = []
  const re = /^\s*import\s[^'"]*from\s+['"]([^'"]+)['"]/
  lines.forEach((text, i) => {
    const m = re.exec(text)
    if (m) found.push({ spec: m[1], line: i + 1, above: lines[i - 1] ?? '', self: text })
  })
  return found
}

function readStories(projectRoot) {
  const p = path.join(projectRoot, 'specs', 'feature_list.json')
  if (!fs.existsSync(p)) return null
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf-8'))
    const list = Array.isArray(raw) ? raw : (raw.stories ?? raw.features ?? [])
    return new Map(list.map((s) => [s.id, s.status]))
  } catch {
    return null
  }
}

const srcRoot = path.join(root, 'src')
if (!fs.existsSync(srcRoot)) {
  console.log('check-scaffolding-expiry: no src/ here — not a project tree, nothing to check')
  process.exit(0)
}

const stories = readStories(root)
const problems = []
const accounted = []

for (const full of walk(srcRoot)) {
  const rel = path.relative(root, full).split(path.sep).join('/')
  const source = fs.readFileSync(full, 'utf-8')
  for (const imp of imports(source)) {
    if (!SCAFFOLDING.test(imp.spec)) continue

    const where = `${rel}:${imp.line}`
    const tag = RETIRED_BY.exec(imp.above) || RETIRED_BY.exec(imp.self)

    if (!tag) {
      problems.push(
        `${where}  imports "${imp.spec}" with no retiring story\n` +
        `      Add the story that removes it, on the line above:  // retired-by: <STORY>`,
      )
      continue
    }

    const story = tag[1]
    if (!stories) {
      problems.push(`${where}  names ${story}, and specs/feature_list.json could not be read`)
      continue
    }
    if (!stories.has(story)) {
      problems.push(
        `${where}  names ${story}, which is not a story in specs/feature_list.json\n` +
        `      A due date owed to nobody is not a due date.`,
      )
      continue
    }
    if (stories.get(story) === 'done') {
      problems.push(
        `${where}  names ${story}, which is DONE — and the scaffolding is still imported\n` +
        `      Somebody said they would retire it and closed the story without doing it.\n` +
        `      This is the direction that catches the silence: the promise expired.`,
      )
      continue
    }
    accounted.push(`${where}  → ${story} (${stories.get(story)})`)
  }
}

// Presence before absence. A sweep that walked nothing returns the same empty list as a
// clean tree, and this project has paid for that confusion more than once in one day.
const scanned = walk(srcRoot).length
if (scanned === 0) {
  console.log('✗ check-scaffolding-expiry read zero source files under src/ — the sweep is broken,')
  console.log('  not the tree. An empty result here would be indistinguishable from a clean one.')
  process.exit(1)
}

console.log(`check-scaffolding-expiry: ${scanned} production module(s) read under src/`)
if (accounted.length) {
  console.log('')
  console.log('  Scaffolding still wired to a user surface, each with the story that retires it:')
  for (const line of accounted) console.log(`    ${line}`)
}

if (problems.length) {
  console.log('')
  console.log(`✗ ${problems.length} scaffolding import(s) with no living owner`)
  console.log('')
  for (const p of problems) console.log(`    ${p}`)
  console.log('')
  console.log('  A mock that a user can see is a debt with a named creditor and a due date.')
  console.log('  the field run shipped a fabricated name and email to every signed-in screen for weeks,')
  console.log('  and three invented customers claiming verified outcomes to its public landing,')
  console.log('  because nothing in the process ever scheduled the scaffolding\'s removal.')
  process.exit(1)
}

console.log('')
console.log('✅ Every scaffolding import names a story that exists and is still open.')
