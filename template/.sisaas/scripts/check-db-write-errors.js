#!/usr/bin/env node
/**
 * SiSaaS — a database write whose error is never read
 *
 * **The defect.** supabase-js does not reject when a write fails. It RESOLVES, with
 * `{ data: null, error }`. So this line is not the happy path with the sad path omitted — it is
 * the sad path, silenced:
 *
 *     await admin.from('catalog_availability').upsert(rows, { onConflict: 'item_code' })
 *
 * Postgres rejects the payload, the promise resolves anyway, execution continues to the next
 * line, and the route reports `{ upserted: rows.length }` — a healthy, non-zero count over a
 * table that received nothing. The same shape holds for `.insert()`, `.update()` and
 * `.delete()`, and for every PostgREST-style client that returns its error instead of throwing.
 *
 * **Measured (the field run, 2026-09-07, harness finding #65).** Ten writes across six cron routes, every
 * one of them awaited and none of them checked. It surfaced only when a human said "run it
 * against the real database": the ingestion had been reporting success for days over empty and
 * half-written tables. Three stories were `done`, their unit suites green, their requirements
 * traced 6/6 and 7/7 covered — because a mocked write never fails, so the tests passed
 * identically before and after the defect existed. A parser that returns zero rows leaves an
 * empty table someone eventually notices; a write that fails in silence leaves PARTIAL data and
 * reports success, and nobody re-examines a table that said it filled correctly.
 *
 * **Why a check and not a convention.** The finding's own closing line names the reason: the
 * pattern is mechanically detectable. It was written down as a convention in that project's
 * `conventions.md`, and six routes shipped violating it anyway — three of them written AFTER the
 * convention. The manual census in the finding itself counted five routes; running this check
 * found a sixth. A rule enforced by attention is a rule that holds until the attention is
 * elsewhere.
 *
 * **What it asserts.** Every `.from(...)` chain that reaches a write verb destructures an
 * `error` binding from its result — `const { error } = await …`, `const { data, error } = await …`
 * and `const { error: upsertError } = await …` all satisfy it — or hands the whole result back
 * to a caller with `return`, which moves the obligation rather than dropping it.
 *
 * Parsing is dependency-free on purpose: this file is COPIED INTO generated projects and runs in
 * their CI, where the harness cannot assume a TypeScript compiler is installed or that the
 * project is TypeScript at all. Comments and string literals are blanked before scanning, so a
 * `.upsert(` inside a comment or a SQL string is not a finding.
 *
 * Exit 0 = every database write consumes its error. Exit 1 = at least one does not.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()

// Layout v2 (.sisaas/state.json) with the v1 root location as fallback — same resolution order
// every other project-scoped check uses, and the fixtures stay v1 so this fallback keeps a
// regression test.
const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')

console.log('')
console.log('SiSaaS — database writes consume their error')
console.log('─'.repeat(64))

if (!fs.existsSync(statePath)) {
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}
const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))

const WRITE_METHODS = new Set(['upsert', 'insert', 'update', 'delete'])

// `.from(` is also `Array.from(`, `Object.from(`, `Buffer.from(`. None of them can reach a write
// verb, but excluding them by name keeps the scan honest about what it is looking at.
const NOT_A_QUERY_BUILDER = /\b(Array|Object|Buffer|Date|Number|String|Promise|Uint8Array)$/

const SOURCE_DIRS = ['src', 'app', 'lib', 'pages', 'api', 'server', 'apps', 'packages', 'supabase']
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', '.turbo', '.vercel', 'dist', 'build', 'out', 'coverage',
  'vendor', '__snapshots__',
])
const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs)$/
const IS_TEST = /(\.test\.|\.spec\.|[/\\]__tests__[/\\])/

// Phases at which source code is expected to exist. Before implementation a project with no
// `src/` is a project that has not been built yet, which is a stated absence, not an empty scan.
// From implementation onward, finding nothing to scan means the glob stopped matching — §125.
const POST_CODE_PHASES = new Set(['implementation', 'testing', 'security', 'deploy', 'delivery', 'growth'])

function collectFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      collectFiles(path.join(dir, entry.name), acc)
      continue
    }
    if (!CODE_EXT.test(entry.name)) continue
    if (IS_TEST.test(entry.name)) continue
    acc.push(path.join(dir, entry.name))
  }
  return acc
}

/**
 * Blanks comments and string/template literal CONTENT, preserving every offset and newline so
 * reported line numbers stay true. Without this, the doc comment above this very function — which
 * contains `.upsert(` — would be a finding, and so would any SQL string mentioning one.
 */
function blankNonCode(src) {
  const out = src.split('')
  let i = 0
  const n = src.length
  const blank = (from, to) => {
    for (let k = from; k < to && k < n; k++) if (out[k] !== '\n') out[k] = ' '
  }
  while (i < n) {
    const c = src[i]
    const next = src[i + 1]
    if (c === '/' && next === '/') {
      let j = i + 2
      while (j < n && src[j] !== '\n') j++
      blank(i, j); i = j; continue
    }
    if (c === '/' && next === '*') {
      let j = i + 2
      while (j < n && !(src[j] === '*' && src[j + 1] === '/')) j++
      blank(i, Math.min(j + 2, n)); i = j + 2; continue
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < n) {
        if (src[j] === '\\') { j += 2; continue }
        if (src[j] === c) break
        j++
      }
      blank(i + 1, j); i = j + 1; continue
    }
    i++
  }
  return out.join('')
}

/** Index just past the `)` matching the `(` at `open`, or -1 if unbalanced. */
function skipBalanced(code, open) {
  let depth = 0
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++
    else if (code[i] === ')') {
      depth--
      if (depth === 0) return i + 1
    }
  }
  return -1
}

// What has to sit immediately before the `.from(` for the write to be checked. Both patterns are
// anchored at the end of the preceding text, which is what keeps them from matching some EARLIER
// statement's binding: `[\w$.]*$` cannot cross a `;`, a `(` or a `)`, so the destructuring has to
// belong to this write.
//
// The first draft walked backwards to the nearest `;`, `{` or `}` instead, on the reasoning that
// those delimit a statement. They do not, when the statement OPENS with a destructuring pattern:
// `const { error } = await admin.from(…)` contains a `}` of its own, the walk stopped there, and
// the two correctly-written writes in this check's own fixture were reported as violations. The
// fixture caught it on the first run — which is the entire argument for a fixture that contains
// compliant code as well as broken code.
// `const { error } = await admin` … and also `const { error } = await (supabase as unknown as {…})`.
//
// The second alternative exists because the first form alone produced a FALSE POSITIVE that kept a
// project's CI red. the field run, `a data-store module`:
//
//     const { error } = await (supabase as unknown as {
//       from: (t: string) => { upsert: (…) => Promise<{ error: unknown }> };
//     })
//       .from(SNAPSHOT_TABLE)
//       .upsert(snapshotToRow(snapshot), { onConflict: "case_id" });
//
// The error IS destructured and IS thrown four lines later. But the receiver is a parenthesised
// type assertion, so the text between `=` and the `.from(` ends in `})` rather than in an
// identifier, and `[A-Za-z_$][\w$.]*$` could not match it. A guard that names a compliant line is
// worse than one that misses a violation: it teaches its readers that its output needs triage,
// and the next real finding gets triaged away with it.
//
// `[^;]*\)` rather than `[\s\S]*\)` on purpose. A statement separator between the destructuring and
// the write means they are two different statements, and bridging across one would turn this into a
// FALSE NEGATIVE — `const { error } = await somethingElse();` followed by an unchecked
// `await admin.from(x).update(y)` must still be reported.
//
// **A character-count lookbehind cannot express that, and trying twice taught why.** The first
// attempt widened the tail to `[^;]*\)`, reasoning that a `;` proves two statements. That is true
// of statements and false of TYPE LITERALS: the assertion above contains
// `upsert: (…) => Promise<{ error: unknown }>;` — a semicolon at brace depth 2. So the question is
// not "is there a semicolon", it is "is there a semicolon **at depth zero**", and the answer needs
// a scan, not a pattern. `statementStart` below walks backwards tracking (), {} and [] depth and
// stops at the first `;` with every depth at zero, which is exactly the statement boundary.
const BINDS_ERROR = /\{[^{}]*\berror\b[^{}]*\}\s*=\s*(?:await\s+)?[\s\S]*$/
const HANDS_OFF = /\breturn\s+(?:await\s+)?[A-Za-z_$][\w$.]*\s*$/
const LOOKBEHIND = 400

/**
 * Index of the first character of the statement containing `index`, found by walking backwards
 * with depth counters and stopping at the first `;` that sits outside every bracket.
 *
 * Cheap, and cheap on purpose — this file has no parser by design, and the alternative to a
 * ten-line backwards scan is a TypeScript dependency in a check that must run anywhere.
 */
function statementStart(code, index) {
  let paren = 0, brace = 0, bracket = 0
  for (let i = index - 1; i >= 0; i--) {
    const c = code[i]
    if (c === ')') paren++
    else if (c === '(') { if (paren === 0) return i + 1; paren-- }
    else if (c === '}') brace++
    else if (c === '{') { if (brace === 0) return i + 1; brace-- }
    else if (c === ']') bracket++
    else if (c === '[') { if (bracket === 0) return i + 1; bracket-- }
    else if (c === ';' && paren === 0 && brace === 0 && bracket === 0) return i + 1
  }
  return 0
}

function findUncheckedWrites(rawSource) {
  const code = blankNonCode(rawSource)
  const found = []
  const fromCall = /\.from\s*\(/g
  let match

  while ((match = fromCall.exec(code)) !== null) {
    const receiver = code.slice(Math.max(0, match.index - 12), match.index)
    if (NOT_A_QUERY_BUILDER.test(receiver)) continue

    let cursor = skipBalanced(code, match.index + match[0].length - 1)
    if (cursor < 0) continue

    // Walk the postfix chain: `.from(t).update(f).eq(a, b).is(c, null)` is one statement, and the
    // write verb can sit anywhere in it.
    let writeMethod = null
    for (;;) {
      const link = /^\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(code.slice(cursor))
      if (!link) break
      if (!writeMethod && WRITE_METHODS.has(link[1])) writeMethod = link[1]
      const open = cursor + link[0].length - 1
      const close = skipBalanced(code, open)
      if (close < 0) break
      cursor = close
    }
    if (!writeMethod) continue

    // The STATEMENT this write belongs to, not a fixed character count. `LOOKBEHIND` still caps
    // it so a pathological file cannot make this quadratic, but the statement boundary is what
    // decides — see `statementStart`.
    const stmt = Math.max(statementStart(code, match.index), match.index - LOOKBEHIND)
    const before = code.slice(Math.max(0, stmt), match.index)
    if (BINDS_ERROR.test(before) || HANDS_OFF.test(before)) continue

    found.push({
      method: writeMethod,
      line: code.slice(0, match.index).split('\n').length,
    })
  }
  return found
}

const files = SOURCE_DIRS.flatMap(dir => collectFiles(path.join(ROOT, dir)))
const phase = state.current_phase

if (files.length === 0 && !POST_CODE_PHASES.has(phase) && phase !== 11) {
  console.log(`  No source files yet (phase: ${phase ?? 'unset'}) — nothing to check.`)
  console.log('  Code is not expected before the implementation phase; this is a stated absence.')
  console.log('')
  process.exit(0)
}

requireScope('source files to scan for database writes', files.length, 1)

const violations = []
for (const file of files) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/')
  for (const hit of findUncheckedWrites(fs.readFileSync(file, 'utf-8'))) {
    violations.push({ file: rel, ...hit })
  }
}

console.log(`  Scanned ${files.length} source file(s).`)
console.log('')

if (violations.length === 0) {
  console.log('  ✓ Every .from(...) write consumes its error.')
  console.log('')
  process.exit(0)
}

console.log(`❌ ${violations.length} database write(s) never read their error:`)
console.log('')
for (const v of violations) {
  console.log(`   ${v.file}:${v.line} — .${v.method}() result is discarded`)
}
console.log('')
console.log('   supabase-js does NOT reject when a write fails — it resolves with')
console.log('   `{ data: null, error }`. Each line above therefore continues to the next')
console.log('   statement after Postgres refused the write, and whatever count or status the')
console.log('   caller reports afterwards is reporting success over data that never landed.')
console.log('')
console.log('   Fix: destructure the error and act on it.')
console.log('')
console.log('       const { error } = await admin.from(table).upsert(rows, { onConflict })')
console.log('       if (error) throw new Error(`upsert into ${table} failed: ${error.message}`)')
console.log('')
console.log('   Measured: the field run 2026-09-07 — ten of these across six ingestion routes, every unit')
console.log('   test green in both directions, three stories closed as done over empty tables.')
console.log('   Harness finding #65.')
console.log('')
process.exit(1)
