#!/usr/bin/env node
/**
 * SiSaaS — the dependency rules of the architecture are wired, not written
 *
 * **The defect.** `ss-clean-arch` carries a dependency table — domain imports nothing,
 * application never imports infrastructure, apps never import infrastructure directly —
 * and until this check the table was PROSE. The violations it names (Supabase calls inside
 * React components, business logic inside Edge Functions) were found by the skill's own
 * description in real projects, which is the proof they happen when nothing blocks them.
 * The criterion the architecture phase applies to every capability applies to its own
 * rules: written in a guide, or wired so it cannot happen. This is the wiring.
 *
 * **The contract.** The architecture phase materializes its dependency rules into
 * `docs/operations/arch-boundaries.json`:
 *
 *   { "rules": [ { "name": "app-no-infra",
 *                  "files": "apps/web/**",
 *                  "forbid": ["packages/infrastructure", "@supabase/supabase-js"],
 *                  "why": "apps reach infrastructure through the container, never directly" } ] }
 *
 * Each rule: the files it governs (one glob), the import substrings they may not contain,
 * and the reason — printed on every violation, because a rule that cannot say why gets
 * deleted the first time it is inconvenient.
 *
 * **Two modes.** `--staged` scans only the files staged in git — the pre-commit hook runs
 * this, so a violating import never lands in a commit. Default scans every governed file —
 * the project CI runs this, so a violation that arrived any other way (a merge, a hook
 * bypass, an edit from a machine without hooks) still fails the PR. Deterministic on
 * purpose: no model in a hook that fires on every checkpoint commit.
 *
 * A project with no `arch-boundaries.json` predates the rule (or genuinely has no layered
 * architecture — a marketing site). That is a stated absence, exit 0 — not a silent pass
 * over rules that exist.
 *
 * Exit 0 = no governed file crosses a declared boundary. Exit 1 = at least one does.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()
const CONFIG_REL = 'docs/operations/arch-boundaries.json'
const configPath = path.join(ROOT, CONFIG_REL)
const stagedMode = process.argv.includes('--staged')

const CODE_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '.go'])

console.log('')
console.log('SiSaaS — architecture boundaries check')
console.log('─'.repeat(46))

if (!fs.existsSync(configPath)) {
  console.log(`  No ${CONFIG_REL} — this project declares no boundaries (predates the rule,`)
  console.log('  or has no layered architecture). A stated absence, not a silent pass.')
  console.log('')
  process.exit(0)
}

let config
try { config = JSON.parse(fs.readFileSync(configPath, 'utf-8')) } catch (e) {
  console.log(`❌ ${CONFIG_REL} is not valid JSON: ${e.message}`)
  console.log('')
  process.exit(1)
}
const rules = Array.isArray(config.rules) ? config.rules : []
requireScope('boundary rules in arch-boundaries.json', rules.length)

/** One glob → regex. Supports ** (any depth) and * (within a segment). Anchored. */
function globToRe(glob) {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '')   // **/ → any depth including none
    .replace(/\*\*/g, '')     // ** → anything
    .replace(/\*/g, '[^/]*')        // *  → within one segment
    .replace(//g, '(?:.*/)?')
    .replace(//g, '.*')
  return new RegExp('^' + esc + '$')
}

function allFiles(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', 'build', '.next', 'coverage'].includes(e.name)) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) allFiles(full, acc)
    else acc.push(path.relative(ROOT, full).replace(/\\/g, '/'))
  }
  return acc
}

let candidates
if (stagedMode) {
  try {
    candidates = execSync('git diff --cached --name-only --diff-filter=ACMR', { encoding: 'utf-8' })
      .split('\n').map(s => s.trim()).filter(Boolean).map(s => s.replace(/\\/g, '/'))
  } catch {
    console.log('  Not a git repository or git unavailable — staged mode has nothing to scan.')
    console.log('')
    process.exit(0)
  }
  if (candidates.length === 0) {
    console.log('  Nothing staged — nothing to scan.')
    console.log('')
    process.exit(0)
  }
} else {
  candidates = allFiles(ROOT)
}
candidates = candidates.filter(f => CODE_EXT.has(path.extname(f).toLowerCase()))

// Only lines that pull code in — a forbidden string in a comment or a log message is
// not a dependency. Covers JS/TS import/require/export-from, Python import, Go import.
const IMPORT_LINE = /^\s*(?:import\b|export\s+.*\bfrom\b|const\s+.*=\s*require\s*\(|.*\brequire\s*\(\s*['"]|from\s+\S+\s+import\b|import\s*\()/

// …and that limit has teeth of its own that nobody could see. `process.env` is the entry that
// keeps being written into a `forbid` list, and it can NEVER fire, because a direct env read is
// an ordinary statement and the scan above returns before ever looking at it.
//
// Measured 2026-09-09 on the field run: three rules — `legal-entity-is-pure`, `diagnostic-tree-is-pure`
// and `tools-take-injected-deps` — each forbid `process.env`, and all three were inert. An
// implementer found it the only way it can be found: it injected a real `process.env` read into
// a governed file and watched this check pass. Three rules read as protection and provided none.
//
// **The obvious fix was tried first and was worse.** Scanning every line for statement-level
// entries produced eight hits over that project and not one was a violation: a doc comment
// describing the rule, a test NAMED after it, and the assertion string of the very check written
// to cover this gap. The header above already says why — "a forbidden string in a comment or a
// log message is not a dependency" — and a checker with no parser cannot tell a read from a
// mention of one. Stripping comments would not save it either, because the test that asserts the
// rule is not a comment.
//
// So the mechanism keeps its real scope, and stops implying a reach it does not have. An entry
// that cannot appear on an import line is now reported as unenforceable at startup, naming the
// rule, so the author writes a direct scan for it — which is exactly what that project did in
// `registry.test.ts` after hitting this. A limit stated out loud is a limit; one discovered by
// an implementer three rules later is a false green.
const NOT_AN_IMPORT_SPECIFIER = /^(?:process\.env|globalThis\.|window\.|document\.|eval\b|new Function\b)/

const inert = []
for (const rule of rules) {
  for (const bad of rule.forbid || []) {
    if (NOT_AN_IMPORT_SPECIFIER.test(bad)) inert.push({ rule: rule.name || '(unnamed)', bad })
  }
}

const violations = []
let governed = 0
for (const rule of rules) {
  if (!rule.files || !Array.isArray(rule.forbid) || rule.forbid.length === 0) {
    violations.push({ file: CONFIG_REL, line: 0, rule: rule.name || '(unnamed)', why: 'rule is missing `files` or a non-empty `forbid` — an unenforceable rule reads as protection and provides none', text: JSON.stringify(rule).slice(0, 100) })
    continue
  }
  const re = globToRe(rule.files)

  // `except` — the field whose absence kept a real rule narrow for weeks.
  //
  // Measured on the field run, 2026-09-09: `lib-modules-no-ai-sdk` globs `src/lib/*/*.ts`, exactly two
  // segments, so `src/lib/report/modules/*.ts` escapes it. Three separate specs flagged that as a
  // blind spot and none of them fixed it — because the obvious fix does not work. Widening to
  // `src/lib/**/*.ts` catches `src/lib/model/providers/*.ts`, the five adapters whose entire job
  // is importing an AI SDK. The narrow glob was not an oversight; it was the only thing the config
  // could say.
  //
  // A rule that cannot express its own exception gets written too narrow and silently governs
  // less than its name claims — which is the same failure as the inert `forbid` entries above,
  // arriving from the other direction. Now a rule can say what it means:
  //
  //     { "files": "src/lib/**/*.ts", "except": ["src/lib/model/providers/**"], "forbid": [...] }
  //
  // `except` is a list of the same glob syntax as `files`, and an omitted or empty one changes
  // nothing for every rule already written.
  const exceptions = Array.isArray(rule.except) ? rule.except.map(globToRe) : []

  for (const rel of candidates) {
    if (!re.test(rel)) continue
    if (exceptions.some(ex => ex.test(rel))) continue
    const full = path.join(ROOT, rel)
    if (!fs.existsSync(full)) continue
    governed++
    fs.readFileSync(full, 'utf-8').split('\n').forEach((line, i) => {
      if (!IMPORT_LINE.test(line)) return
      for (const bad of rule.forbid) {
        if (line.includes(bad)) {
          violations.push({ file: rel, line: i + 1, rule: rule.name || '(unnamed)', why: rule.why || '', text: line.trim().slice(0, 100), bad })
        }
      }
    })
  }
}

console.log(`Rules:             ${rules.length}`)

if (inert.length > 0) {
  console.log('')
  console.log(`⚠️  ${inert.length} forbid entr${inert.length === 1 ? 'y' : 'ies'} cannot be enforced by this check:`)
  console.log('')
  for (const { rule, bad } of inert) console.log(`   ${rule} — forbids ${JSON.stringify(bad)}`)
  console.log('')
  console.log('   This check only reads IMPORT lines, and these never appear on one. They are')
  console.log('   silently doing nothing today — the rule reads as protection and provides none.')
  console.log('')
  console.log('   Scanning every line was tried and is worse: over one real project it produced')
  console.log('   eight hits and zero violations — a doc comment describing the rule, a test named')
  console.log('   after it, and the assertion string of the check written to cover this very gap.')
  console.log('   Without a parser, this tool cannot tell a read from a mention of one.')
  console.log('')
  console.log('   Write a direct scan instead, in the story that owns the invariant — one that')
  console.log('   strips comments and asserts on implementation files only. `check-db-write-errors')
  console.log('   .test.ts` is the shape, and it self-checks against a synthetic violation.')
  console.log('')
  console.log('   This is a warning, not a failure: the rest of the rule may be enforceable, and')
  console.log('   an unenforceable line is worth knowing about, not worth blocking a build over.')
}
console.log(`Governed files:    ${governed} scanned${stagedMode ? ' (staged only)' : ''}`)
console.log('')

if (violations.length) {
  console.log('❌ AN IMPORT CROSSES A DECLARED ARCHITECTURE BOUNDARY')
  for (const v of violations) {
    console.log(`  ✗ ${v.file}:${v.line} — rule '${v.rule}'${v.bad ? ` forbids '${v.bad}'` : ''}`)
    console.log(`      ${v.text}`)
    if (v.why) console.log(`      why: ${v.why}`)
  }
  console.log('')
  console.log('  The fix is a port: define what the caller needs in the domain, implement it in')
  console.log('  infrastructure, wire them in the container — `ss-clean-arch` has the pattern.')
  console.log('  Editing arch-boundaries.json to admit the import is an architecture decision:')
  console.log('  it goes through an ADR in Architecture Decisions.md, not through this error.')
  console.log('')
  process.exit(1)
}

console.log('✅ No governed file crosses a declared boundary.')
console.log('')
