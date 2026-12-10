#!/usr/bin/env node
/**
 * Does every file a story's tasks.md names appear in its design.md file lists?
 *
 * Why this exists (2026-09-03). Five stories in a row were blocked mid-implementation because
 * `tasks.md` told the implementer to touch a file that `design.md`'s CREATE / MODIFY / MUST-NOT
 * rows never declared. Every time the implementer stopped at the scope guard and reported —
 * the behaviour we want — and every time the leader's paperwork was what was wrong. A wasted
 * launch each time, for a mismatch that is mechanically checkable.
 *
 * On its first use it caught something worse than a wasted launch: a story's tasks.md instructing
 * an edit to ANOTHER story's sealed test file, contradicting a leader amendment written hours
 * earlier. Nobody would have seen that until an implementer was already running.
 *
 * PRE-LAUNCH check. Run before setting a story to in_progress:
 *     node scripts/check-spec-rows.js <project-root>            # every specced story
 *     node scripts/check-spec-rows.js <project-root> PIPE-04    # one story
 *     node scripts/check-spec-rows.js --self-test               # the fixtures (CI runs this)
 *
 * Exit 0 = every named file is declared or forbidden · 1 = at least one is not · 2 = bad usage.
 *
 * Run BARE from a directory that is not a project (no specs/, no state.json — this repository is
 * one), it says so and exits 0 (B7, 2026-10-05). It used to exit 2 there, which made "run every
 * scripts/check-*.js" impossible to keep green from the repo root, and a check that is red by
 * construction in the one place everybody runs it teaches people to skip it. A root given
 * EXPLICITLY that has no specs/ is still exit 2: that is a mistyped path, not "nothing here".
 * What CI runs is `--self-test`: two fixture projects under scripts/fixtures/spec-rows/, one
 * whose tasks.md names only declared files (must exit 0) and one naming a file design.md never
 * declares (must exit 1, naming it) — so the parser is proven able to fail, not only to pass.
 *
 * Deliberate limits, so the output is trusted rather than argued with:
 *  - Only paths containing a slash count. A bare filename in prose ("...as `foo.test.ts`") is a
 *    reference, not a target; flagging those produced false positives on the first run.
 *  - It cannot see a read-only import. The scope guard gates writes, so a file a task merely
 *    reads needs no row. Such a mention is still reported — judge it, do not add rows blindly.
 *  - A story with no tasks.md (a merged/light spec) has nothing to compare and passes trivially.
 *    That case is covered instead by check-spec-freeze's fail-closed path (finding R).
 *  - Run it PER STORY before a launch. The all-stories mode is noisy on a project mid-run:
 *    completed stories routinely gained rows by amendment while they were in flight, so their
 *    tasks.md and design.md legitimately disagree after the fact. The signal is the story you
 *    are about to arm, not the history.
 */
'use strict'

const fs = require('fs')
const path = require('path')

/** The same parse the scope guard performs — kept deliberately identical in shape. */
function parseDesignScope(designPath) {
  if (!fs.existsSync(designPath)) return null
  const text = fs.readFileSync(designPath, 'utf-8')
  const section = (heading) => {
    // `(?:^|\n)` and `[ \t]*`, never `^` with the `m` flag: `m` redefines `$` as end-of-line and
    // the lazy capture collapses to nothing. See check-spec-freeze.js for the full story.
    const re = new RegExp(`(?:^|\\n)##+[ \\t]*${heading}[^\\n]*\\n([\\s\\S]*?)(?=\\n##|$)`, 'i')
    const m = re.exec(text)
    if (!m) return []
    const looksLikePath = (t) => /[/\\]/.test(t) || /\.[a-z0-9]+$/i.test(t)
    const out = []
    for (const line of m[1].split('\n')) {
      if (!/^\s*(?:[-*+]\s*|\d+[.)]\s*|\|\s*)(?:\*\*|__|\*|_)?\s*`/.test(line)) continue
      for (const t of line.matchAll(/`([^`]+)`/g)) {
        const p = t[1].trim().replace(/\\/g, '/').replace(/^\.\//, '')
        if (p && looksLikePath(p)) out.push(p)
      }
    }
    return out
  }
  return {
    create: section('Files to CREATE'),
    modify: section('Files to MODIFY'),
    forbid: section('Files that MUST NOT be modified'),
  }
}

/** Every path-looking token tasks.md names. Requires a slash: prose references are not targets. */
function pathsNamedInTasks(tasksPath) {
  if (!fs.existsSync(tasksPath)) return null
  const text = fs.readFileSync(tasksPath, 'utf-8')
  const out = new Set()
  for (const m of text.matchAll(/`([^`]+)`/g)) {
    const p = m[1].trim().replace(/\\/g, '/')
    if (/^(src|scripts|supabase)\//.test(p) && /\.[a-z0-9]+$/i.test(p)) out.add(p)
    else if (p === 'package.json' || p === 'pnpm-lock.yaml') out.add(p)
  }
  return [...out]
}

/**
 * Does any declared row cover this path?
 *
 * No RegExp is built here on purpose. The first draft assembled one from the glob, using a
 * sentinel character in a `.replace()` — and the tool parameter encoded that sentinel as a real
 * NUL byte, in the very file written to stop silent spec mistakes. check-nul-bytes.js caught it
 * (finding F, seventh occurrence this run). The two glob shapes these specs actually use are
 * `dir/**` and `prefix*`; matching them directly needs no escaping, no sentinel, and cannot
 * carry an invisible byte.
 */
function covers(declared, p) {
  for (const d of declared) {
    if (d === p) return true
    if (d.endsWith('/**') && p.startsWith(d.slice(0, -2))) return true
    if (d.endsWith('**') && p.startsWith(d.slice(0, -2))) return true
    if (d.endsWith('*') && !d.slice(0, -1).includes('*') && p.startsWith(d.slice(0, -1))) return true
  }
  return false
}

/** A project is a directory with a state.json (layout v2 or v1) or a specs/ directory. */
function looksLikeProject(dir) {
  return fs.existsSync(path.join(dir, 'specs')) ||
    fs.existsSync(path.join(dir, '.sisaas', 'state.json')) || fs.existsSync(path.join(dir, 'state.json'))
}

function selfTest() {
  const { spawnSync } = require('child_process')
  const FIX = path.join(__dirname, 'fixtures', 'spec-rows')
  const cases = [
    { name: 'pass', want: 0, says: 'every named file declared or forbidden' },
    { name: 'fail', want: 1, says: 'src/app/registry.ts' },
  ]
  const bad = []
  for (const c of cases) {
    const dir = path.join(FIX, c.name)
    if (!fs.existsSync(path.join(dir, 'specs'))) { bad.push(`${c.name}: fixture missing (${dir})`); continue }
    const r = spawnSync(process.execPath, [__filename, dir], { encoding: 'utf8' })
    const out = (r.stdout || '') + (r.stderr || '')
    if (r.status !== c.want || !out.includes(c.says)) {
      bad.push(`${c.name}: exit ${r.status} (wanted ${c.want}), output ${out.includes(c.says) ? 'names' : 'does NOT name'} "${c.says}"\n      ${out.trim().split('\n').join('\n      ')}`)
    }
  }
  if (bad.length) {
    console.error('✗ check-spec-rows self-test FAILED — the check cannot tell a declared file from an undeclared one:')
    for (const b of bad) console.error(`    ${b}`)
    process.exit(1)
  }
  console.log(`✓ check-spec-rows self-test: ${cases.length} fixture project(s) under scripts/fixtures/spec-rows/ — the declared one passes, the undeclared row is named and fails`)
  process.exit(0)
}

function main() {
  if (process.argv[2] === '--self-test') selfTest()
  const explicit = process.argv[2] !== undefined
  const root = process.argv[2] || process.cwd()
  const only = process.argv[3] || null
  const specsDir = path.join(root, 'specs')
  if (!explicit && !looksLikeProject(root)) {
    console.log(`Spec rows: ${root} is not a SiSaaS project (no specs/, no state.json) — nothing to compare.`)
    console.log('  This is a pre-launch check for a PROJECT: node scripts/check-spec-rows.js <project-root> [<story-id>]')
    console.log('  To prove the check itself can fail:      node scripts/check-spec-rows.js --self-test')
    process.exit(0)
  }
  if (!fs.existsSync(specsDir)) {
    console.error(`no specs/ directory under ${root}`)
    console.error('  Pass the root of a SiSaaS project — the directory holding specs/ — or omit it to use the current one.')
    process.exit(2)
  }

  const stories = fs.readdirSync(specsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && (!only || e.name === only))
    .map((e) => e.name)
    .sort()

  let failures = 0
  let checked = 0
  for (const id of stories) {
    const dir = path.join(specsDir, id)
    const named = pathsNamedInTasks(path.join(dir, 'tasks.md'))
    if (named === null) continue                        // merged/light spec: nothing to compare
    // design.md first, then requirements.md — kept identical to check-spec-freeze's fallback
    // (§X). If these two ever disagree about where the rows live, this check goes green while
    // the guard blocks, which is the worst of both.
    const scope = parseDesignScope(path.join(dir, 'design.md'))
               || parseDesignScope(path.join(dir, 'requirements.md'))
    if (scope === null) {
      console.log(`FAIL ${id}: tasks.md names ${named.length} file(s) and neither design.md nor requirements.md declares them`)
      failures++
      continue
    }
    checked++
    const declared = [...scope.create, ...scope.modify, ...scope.forbid]
    const missing = named.filter((p) => !covers(declared, p)).sort()
    if (missing.length === 0) {
      console.log(`ok   ${id}: ${named.length} named, all declared or forbidden`)
    } else {
      failures++
      console.log(`FAIL ${id}: ${missing.length} file(s) tasks.md names that design.md does not declare`)
      for (const p of missing) console.log(`       ${p}`)
    }
  }

  console.log('')
  if (failures === 0) {
    console.log(`Spec rows: ${checked} story(ies) checked, every named file declared or forbidden.`)
    process.exit(0)
  }
  console.log(`Spec rows: ${failures} story(ies) with undeclared files.`)
  console.log('An implementer will stop at the scope guard on each. Add the rows to design.md —')
  console.log('one path per row, in backticks, under CREATE / MODIFY / MUST NOT — before launching.')
  console.log('A file a task only READS needs no row: the guard gates writes. Judge each one.')
  process.exit(1)
}

main()
