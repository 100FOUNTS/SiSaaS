#!/usr/bin/env node
// Piped-gate check — a gate whose exit status is thrown away by a pipe.
//
// In a shell pipeline, the status of `a | b` is the status of **b**. So `npm test | tail -3`
// exits 0 when the suite is red, and every caller that believes that exit believes a lie.
//
// This has now cost the harness twice, both times in a place that looked like plumbing:
//
//   2026-09-10 — `npm run build | tail -3` in the harness itself. tsup builds the bundle and the
//   types separately; the CJS build failed on one unescaped apostrophe, the .d.ts build succeeded,
//   the visible last lines were green, and the shell reported tail's 0. The next command ran the
//   PREVIOUS bundle without a word. That is why check-cli-smoke.js compares mtimes.
//
//   2026-09-15 — `npm test -- --passWithNoTests | tail -3` at template/init.sh:81, shipped into
//   every project the harness generates. init.sh is the script whose own header says "Run before
//   every session. If this fails, do not proceed." Nothing ever set FAILED, and `tail -3` ate the
//   count lines, so the output did not even carry the summary it was supposedly showing.
//
// The same day, in a project run, `sisaas trace --story X | tail -40; echo $?` printed 0 for a
// command that exits 1, and that 0 was published in a story's closing message as a fact.
//
// THE RULE: never pipe a gate you intend to believe. Capture the status first, show the output
// second. This check is the gate for that rule, because a rule with no gate is prose.
//
// CEILING — declared, not exhausted. This reads TEXT: there is no bash AST in this repo, so the
// class "pipelines this reader cannot see" is not enumerable and the honest word is NOT EXHAUSTED.
// Known blind: a pipeline assembled in a variable (`CMD="npm test | tail"; eval "$CMD"`), a gate
// invoked through a shell function defined elsewhere, and a gate inside a heredoc fed to another
// interpreter. What it DOES see is the only form that has actually bitten twice: a literal gate
// command piped to a literal filter, on one logical line.
//
// Exit 0 = no believed pipeline | Exit 1 = at least one

'use strict'
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')

// Commands whose EXIT is the verdict. Piping one of these discards the verdict.
const GATE_HEAD = new RegExp(
  // A gate head sits at the start of a command: line start (indented, or a YAML `- run:` step),
  // or right after a separator, or in a then/do body. Anchoring this is what keeps a gate word
  // MENTIONED inside a longer argument from reading as a gate INVOKED.
  '(?:^\\s*-?\\s*(?:run:\\s*)?|[;&|(]\\s*|\\bthen\\s+|\\bdo\\s+)' +
  '(?:npm\\s+(?:test|audit)\\b|npm\\s+run\\s+(?:build|lint|typecheck|test)[^\\s|]*' +
  '|npx?\\s+(?:vitest|tsc|playwright|sisaas)\\b|(?:^|\\s)(?:vitest|tsc|pytest)\\b' +
  '|node\\s+\\S*scripts/check-\\S+)'
)

// Filters that REPLACE the exit with their own. `grep` is included on purpose: `npm test | grep -q
// PASS` believes grep, and a suite that dies before printing anything is indistinguishable from one
// that printed the wrong thing. If a pipeline really means to believe the filter, it says so.
const SINK = /\|\s*(tail|head|sed|awk|tee|cat|sort|uniq|wc|tr|cut|jq|grep|less|more)\b/

// The escape hatch, required to carry a reason. Deliberately ugly to type.
const OPT_OUT = /#\s*exit-not-a-gate:\s*\S/

// A pipeline inside a command substitution is a VALUE, not a gate: its exit is discarded by
// design and the caller reads the string. `PY=$(python --version 2>&1 | grep -oE '[0-9]+')` is
// correct code and must never be reported.
function insideSubstitution(line) {
  const cut = line.search(SINK)
  if (cut < 0) return false
  const before = line.slice(0, cut)
  const opens = (before.match(/\$\(/g) || []).length
  const closes = (before.match(/\)/g) || []).length
  return opens > closes || /`[^`]*$/.test(before)
}

function findingsIn(text) {
  const out = []
  // Join backslash continuations so a pipeline split across lines is still one logical line.
  const raw = text.split(/\r?\n/)
  const logical = []
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i]
    let start = i
    while (/\\\s*$/.test(line) && i + 1 < raw.length) line = line.replace(/\\\s*$/, ' ') + raw[++i]
    logical.push([start + 1, line])
  }
  for (const [lineNo, line] of logical) {
    const code = line.replace(/^\s*#.*$/, '') // a whole-line comment is prose, not a pipeline
    if (!code.trim()) continue
    if (OPT_OUT.test(code)) continue
    if (!SINK.test(code)) continue
    if (!GATE_HEAD.test(code)) continue
    if (insideSubstitution(code)) continue
    out.push({ line: lineNo, text: line.trim() })
  }
  return out
}

// ── self-test: the reader is worth nothing unless it goes red on the real forms ──────────────
const failures = []
let n = 0
function expect(label, cond, why) {
  n++
  if (!cond) failures.push(`${label}\n      ${why}`)
}

const MUST_CATCH = [
  ['the form that shipped in init.sh', '    npm test -- --passWithNoTests 2>&1 | tail -3'],
  ['the form that shipped a stale bundle', 'npm run build 2>&1 | tail -3'],
  ['a CLI gate whose exit was published', 'npx sisaas trace --story INF-33 | tail -40'],
  ['piped to grep, which believes grep', 'npm test | grep -q "passed"'],
  ['a harness check piped to a filter', 'node scripts/check-docs.js | tee log.txt'],
  ['split across a continuation', 'npm test -- \\\n  --passWithNoTests | tail -3'],
  ['after a semicolon', 'cd cli; npm run build | head -5'],
  ['inside an if-then body', 'if [ -f package.json ]; then npm test | tail -3; fi'],
]
for (const [label, src] of MUST_CATCH) {
  expect(`caught: ${label}`, findingsIn(src).length > 0,
    `this exact shape has already cost the harness a false green — the reader must see it:\n      ${src.trim()}`)
}

const MUST_NOT_CATCH = [
  ['a value captured from a substitution', "PY=$($BIN --version 2>&1 | grep -oE '[0-9]+\\.[0-9]+' | head -1)"],
  ['a predicate that IS the test', 'if command -v py && "$c" --version 2>&1 | grep -q "^Python 3"; then'],
  ['a count read into a variable', "hooks=$(ls hooks | grep -v '^hooks.json$' | wc -l)"],
  ['a listing for humans', "ls \"$SKILLS_DIR\" | sed 's|^|  /|'"],
  ['a whole-line comment quoting the bad form', '# never write `npm test | tail -3` here'],
  ['an explicit, reasoned opt-out', 'npm test | tail -3  # exit-not-a-gate: output is for the log only'],
]
for (const [label, src] of MUST_NOT_CATCH) {
  expect(`not a finding: ${label}`, findingsIn(src).length === 0,
    `a false red here teaches people to stop reading this check:\n      ${src.trim()}`)
}

// The positive control the other direction: the reader must be reading, not returning [].
expect('the reader is not simply empty',
  findingsIn('npm test | tail -3').length === 1 && findingsIn('echo hello').length === 0,
  'a reader that returns [] for everything passes every MUST_NOT_CATCH row above for free')

// ── the real sweep ───────────────────────────────────────────────────────────────────────────
function walk(dir, hits) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', '.next', 'coverage'].includes(e.name)) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, hits)
    else if (/\.(sh|bash|yml|yaml)$/.test(e.name)) hits.push(p)
  }
  return hits
}

const found = []
for (const file of walk(root, [])) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch { continue }
  for (const f of findingsIn(text)) found.push({ file: path.relative(root, file), ...f })
}

console.log('')
console.log('SiSaaS — piped-gate check')
console.log('─'.repeat(46))
console.log(`Self-test cases: ${n} · failed: ${failures.length}`)
console.log('')

if (failures.length) {
  console.log('❌ THE READER DOES NOT READ')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}

if (found.length) {
  console.log('❌ A GATE IS PIPED, SO ITS EXIT IS THE FILTER\'S')
  for (const f of found) {
    console.log(`  ✗ ${f.file}:${f.line}`)
    console.log(`      ${f.text}`)
  }
  console.log('')
  console.log('  In `a | b` the exit status is b\'s. Capture the status first, show the output second:')
  console.log('')
  console.log('      LOG=$(mktemp)')
  console.log('      if npm test > "$LOG" 2>&1; then tail -3 "$LOG"; pass "npm test"')
  console.log('      else tail -20 "$LOG"; fail "npm test exited $?"; fi')
  console.log('')
  console.log('  If the pipeline really is not a gate, say so where it lives:')
  console.log('      # exit-not-a-gate: <why the exit does not matter here>')
  console.log('')
  process.exit(1)
}

console.log('✅ no gate has its exit replaced by a pipe')
console.log('')
