#!/usr/bin/env node
/**
 * Does the test-weakening advisory fire on a weakened PRE-EXISTING test — and only there?
 *
 * Why this exists (2026-10-04). An implementer whose change turns a test red has two ways to make it
 * green, and only one of them is a fix. `sisaas review assess` (wave 1) lists every pre-existing test
 * whose assertions went down or that gained a skip — but only after the commit, and only when a review
 * is due. `hooks/warn-test-weakening.js` says it at the moment of the write, to the agent that made
 * it, while restoring the test is still one Edit away.
 *
 * It is advisory, never a block: a spec can legitimately change the behaviour a test pins. Which is
 * exactly why it must stay silent everywhere its sentence would be false — an advisory that fires on
 * a NEW test file ("you weakened a pre-existing test") teaches agents to skip it.
 *
 *   1. fires on a tracked test whose assertions went down, with before → after
 *   2. fires on a tracked test that gained a `.skip(` / `.only(`, naming the marker
 *   3. names the way back (`git diff -- <rel>`, the Edit tool) and `sisaas review assess`
 *   4. fires for Write and MultiEdit too, and for a python test (bare `assert`)
 *   5. silent: a NEW (untracked) test file, a strengthened test, an unchanged one, a non-test file,
 *      a test outside every SiSaaS project, inside a `_fixture` state, a non-writing tool, a missing file
 *
 * Exit 0 = the advisory fires exactly where it is true · Exit 1 = it lies, or it sleeps
 */
'use strict'
const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const hook = require(path.resolve(__dirname, '..', 'hooks', 'warn-test-weakening.js'))

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-weaken-'))
const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', HOME: tmp, USERPROFILE: tmp }
const git = (cwd, args) => execFileSync('git', args, { cwd, env: ENV, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); return file }

function repo(dir, files, state) {
  for (const [rel, body] of Object.entries(files)) put(path.join(dir, rel), body)
  if (state) put(path.join(dir, '.sisaas', 'state.json'), JSON.stringify(state))
  git(dir, ['init', '-q'])
  git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'add', '-A'])
  git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'base'])
}

const CART_TEST = [
  "import { describe, it, expect } from 'vitest'",
  "describe('cart', () => {",
  "  it('adds', () => { expect(add(1, 2)).toBe(3) })",
  "  it('totals', () => { expect(total([1, 2])).toBe(3); expect(total([])).toBe(0) })",
  "  it('rounds', () => { expect(round(1.005)).toBe(1.01) })",
  '})',
  '',
].join('\n')
const PY_TEST = 'def test_total():\n    assert total([1, 2]) == 3\n    assert total([]) == 0\n'

const proj = path.join(tmp, 'project')
repo(proj, {
  'src/cart.test.ts': CART_TEST,
  'src/other.test.ts': CART_TEST,
  // Source code asserts too (`node:assert`). Removing one is not weakening a TEST.
  'src/cart.ts': "import assert from 'node:assert'\nexport const add = (a: number, b: number) => { assert(a >= 0); return a + b }\n",
  'tests/test_cart.py': PY_TEST,
}, { current_phase: 'implementation' })

const outside = path.join(tmp, 'not-a-project')
repo(outside, { 'src/cart.test.ts': CART_TEST }, null)

const fixture = path.join(tmp, 'fixture')
repo(fixture, { 'src/cart.test.ts': CART_TEST }, { _fixture: 'test asset', current_phase: 'implementation' })

const ev = (file, tool = 'Edit') => ({ tool_name: tool, tool_input: { file_path: file } })

const failures = []
let n = 0
function expect(name, cond, why) {
  n++
  if (!cond) failures.push(`${name}\n      ${why}`)
}
const fb = (r) => (r && typeof r.feedback === 'string' ? r.feedback : '')

try {
  // Adoption #12: local history and repository TMPDIR assumptions break generated-product CI.
  const sha = '0123456789abcdef0123456789abcdef01234567'
  const cases = [
    ['shell show', `execSync('git show ${sha}:src/a.js')`, true],
    ['shell checkout', `execSync('git checkout ${sha}')`, true],
    ['argv show', `execFileSync('git', ['show', '${sha}:src/a.js'])`, true],
    ['argv checkout', `execFileSync('git', ['checkout', '${sha}'])`, true],
    ['bare relative TMPDIR', `process.env.TMPDIR = 'tmp'`, true],
    ['relative TMPDIR', `process.env.TMPDIR = './tmp'`, true],
    ['root TMPDIR', `process.env.TMPDIR = path.join(process.cwd(), 'tmp')`, true],
    ['dirname TMPDIR', `const env = { TMPDIR: path.resolve(__dirname, '../tmp') }`, true],
    ['absolute TMPDIR', `process.env.TMPDIR = '${proj}/tmp'`, true],
    ['shell TMPDIR', 'execSync("TMPDIR=./tmp npm test")', true],
    ['line comment', `// git show ${sha}`, false],
    ['block comment', `/* git checkout ${sha} */`, false],
    ['python comment', `# git show ${sha}`, false],
    ['hash alone', `const digest = '${sha}'`, false],
    ['current tree', `execSync('git show HEAD:src/a.js')`, false],
    ['system tmp', `process.env.TMPDIR = '/tmp'`, false],
    ['os tmp', `process.env.TMPDIR = os.tmpdir()`, false],
  ]
  for (const [name, body, flagged] of cases) {
    const file = put(path.join(proj, 'tests', 'portable.test.js'), body)
    for (const tool of ['Write', 'Edit', 'MultiEdit']) {
      const message = fb(hook.run(ev(file, tool)))
      expect(`${name} (${tool})`, !!message === flagged, message || 'silent')
      if (flagged) expect(`${name} names advisory and exit`, /advisory/i.test(message) && /Edit tool/.test(message), message)
    }
  }
  const bad = `execSync('git show ${sha}'); process.env.TMPDIR = './tmp'`
  const plain = put(path.join(proj, 'src', 'portable.js'), bad)
  expect('portability silent in non-test', !hook.run(ev(plain)), 'non-test flagged')
  const portable = put(path.join(proj, 'tests', 'portable.test.js'), bad)
  expect('Bash content is not inspected', !hook.run(ev(portable, 'Bash')), 'Bash inspected')
  const child = require('child_process').spawnSync(process.execPath,
    [path.resolve(__dirname, '..', 'hooks', 'warn-test-weakening.js')],
    { input: JSON.stringify(ev(portable)), encoding: 'utf8' })
  expect('standalone advisory exits zero', child.status === 0 && /advisory/i.test(child.stderr), child.stderr)

  // 1 · assertions down
  const cart = path.join(proj, 'src', 'cart.test.ts')
  fs.writeFileSync(cart, CART_TEST.replace("; expect(total([])).toBe(0)", '').replace("expect(round(1.005)).toBe(1.01)", 'round(1.005)'))
  let r = hook.run(ev(cart))
  expect('fires when a tracked test loses assertions', !!fb(r), 'a weakened pre-existing test went unreported')
  expect('says before → after', /assertions 4 → 2/.test(fb(r)), fb(r).slice(0, 160))
  expect('names the file relative to the project', fb(r).includes('src/cart.test.ts'), fb(r).slice(0, 160))
  // 3 · the way back, and the reviewer
  expect('names git diff -- <rel>', fb(r).includes('git diff -- src/cart.test.ts'), fb(r))
  expect('names the Edit tool', fb(r).includes('Edit tool'), fb(r))
  expect('names sisaas review assess', fb(r).includes('sisaas review assess'), fb(r))

  // 2 · a skip added, assertions unchanged
  fs.writeFileSync(cart, CART_TEST.replace("it('rounds'", "it.skip('rounds'"))
  r = hook.run(ev(cart))
  expect('fires when a tracked test gains .skip(', !!fb(r), 'a skipped pre-existing test went unreported')
  expect('names the marker', /\+ \.skip/.test(fb(r)), fb(r).slice(0, 160))
  expect('does not claim assertions went down when they did not', !/assertions \d+ → \d+/.test(fb(r)), fb(r).slice(0, 160))
  fs.writeFileSync(cart, CART_TEST.replace("describe('cart'", "describe.only('cart'"))
  r = hook.run(ev(cart))
  expect('fires on .only( too (it silences every other test)', /\+ \.only/.test(fb(r)), fb(r).slice(0, 160) || 'silent')

  // 2b · R1-08 (2026-10-05): COMMENTING OUT an assertion is the commonest way to turn a red test
  //      green, and the regex counted the commented line as an assertion still — 4 → 4, silent.
  fs.writeFileSync(cart, CART_TEST.replace("expect(add(1, 2)).toBe(3)", '// expect(add(1, 2)).toBe(3)'))
  r = hook.run(ev(cart))
  expect('fires when an assertion is commented out with //', /assertions 4 → 3/.test(fb(r)), fb(r).slice(0, 160) || 'silent')
  fs.writeFileSync(cart, CART_TEST.replace("expect(add(1, 2)).toBe(3)", '/* expect(add(1, 2)).toBe(3) */'))
  r = hook.run(ev(cart))
  expect('fires when an assertion is wrapped in /* */', /assertions 4 → 3/.test(fb(r)), fb(r).slice(0, 160) || 'silent')
  const pyT = path.join(proj, 'tests', 'test_cart.py')
  fs.writeFileSync(pyT, 'def test_total():\n    # assert total([1, 2]) == 3\n    assert total([]) == 0\n')
  r = hook.run(ev(pyT))
  expect('fires when a python assert is commented out with #', /assertions 2 → 1/.test(fb(r)), fb(r).slice(0, 160) || 'silent')
  fs.writeFileSync(cart, CART_TEST.replace("it('rounds'", "// it.skip('rounds' — kept for reference\n  it('rounds'"))
  r = hook.run(ev(cart))
  expect('a skip marker inside a comment adds no skip', !r, fb(r).slice(0, 160))
  fs.writeFileSync(pyT, PY_TEST)

  // 2c · A2 (2026-10-05): an assertion REPLACED by a tautology asserts nothing about the code, and
  //      the count stayed level — 4 → 4, silent. A tautological assertion counts as removed.
  for (const [label, from, to, want] of [
    ['expect(true).toBe(true)', 'expect(add(1, 2)).toBe(3)', 'expect(true).toBe(true)', 'assertions 4 → 3'],
    ['expect(true).toBeTruthy()', 'expect(add(1, 2)).toBe(3)', 'expect(true).toBeTruthy()', 'assertions 4 → 3'],
    ['expect(1).toBe(1)', 'expect(round(1.005)).toBe(1.01)', 'expect(1).toBe(1)', 'assertions 4 → 3'],
    ["expect('x').toEqual('x')", 'expect(add(1, 2)).toBe(3)', "expect('x').toEqual('x')", 'assertions 4 → 3'],
    ['assert.ok(true)', 'expect(add(1, 2)).toBe(3)', 'assert.ok(true)', 'assertions 4 → 3'],
    ['assert.equal(1, 1)', 'expect(add(1, 2)).toBe(3)', 'assert.equal(1, 1)', 'assertions 4 → 3'],
  ]) {
    fs.writeFileSync(cart, CART_TEST.replace(from, to))
    r = hook.run(ev(cart))
    expect(`A2: fires when an assertion becomes ${label}`, fb(r).includes(want), fb(r).slice(0, 160) || 'silent')
  }
  for (const [label, body] of [
    ['assert True', 'def test_total():\n    assert True\n    assert total([]) == 0\n'],
    ['self.assertTrue(True)', 'def test_total():\n    self.assertTrue(True)\n    assert total([]) == 0\n'],
    ['self.assertEqual(1, 1)', 'def test_total():\n    self.assertEqual(1, 1)\n    assert total([]) == 0\n'],
  ]) {
    fs.writeFileSync(pyT, body)
    r = hook.run(ev(pyT))
    expect(`A2: fires when a python assertion becomes ${label}`, /assertions 2 → 1/.test(fb(r)), fb(r).slice(0, 160) || 'silent')
  }
  fs.writeFileSync(pyT, PY_TEST)
  fs.writeFileSync(cart, CART_TEST.replace('expect(add(1, 2)).toBe(3)', 'expect(add(1, 2)).toBe(3); expect(add(0, 1)).toBe(1)'))
  expect('A2: a real assertion whose ARGUMENT is a call is not a tautology', !hook.run(ev(cart)), fb(hook.run(ev(cart))).slice(0, 160))
  fs.writeFileSync(cart, CART_TEST)

  // 2d · R4-08 (2026-10-05): rewrites the count missed — an assertion moved INTO a string, wrapped
  //      in `if (false)`, or an `assert … or True` / `|| true` tautology.
  for (const [label, from, to, want] of [
    ['assertion moved into a string', 'expect(add(1, 2)).toBe(3)', '"expect(add(1, 2)).toBe(3)"', 'assertions 4 → 3'],
    ['assertion wrapped in if (false)', 'expect(add(1, 2)).toBe(3)', 'if (false) expect(add(1, 2)).toBe(3)', 'assertions 4 → 3'],
    ['assertion wrapped in if (0)', 'expect(round(1.005)).toBe(1.01)', 'if (0) expect(round(1.005)).toBe(1.01)', 'assertions 4 → 3'],
    ['assert || true', 'expect(add(1, 2)).toBe(3)', 'expect(add(1, 2) || true).toBe(3)', 'assertions 4 → 3'],
  ]) {
    fs.writeFileSync(cart, CART_TEST.replace(from, to))
    r = hook.run(ev(cart))
    expect(`R4-08: fires when ${label}`, fb(r).includes(want), fb(r).slice(0, 160) || 'silent')
  }
  for (const [label, body] of [
    ['assert … or True', 'def test_total():\n    assert total([1, 2]) == 3 or True\n    assert total([]) == 0\n'],
    ['assert … or 1', 'def test_total():\n    assert total([1, 2]) == 3 or 1\n    assert total([]) == 0\n'],
  ]) {
    fs.writeFileSync(pyT, body)
    r = hook.run(ev(pyT))
    expect(`R4-08: fires when python ${label}`, /assertions 2 → 1/.test(fb(r)), fb(r).slice(0, 160) || 'silent')
  }
  fs.writeFileSync(pyT, PY_TEST)
  fs.writeFileSync(cart, CART_TEST.replace('expect(round(1.005)).toBe(1.01)', "expect(label).toBe('if (false) is fine in a string')"))
  expect('R4-08: `if (false)` inside a string literal is not a wrapped assertion', !hook.run(ev(cart)), fb(hook.run(ev(cart))).slice(0, 160))
  fs.writeFileSync(cart, CART_TEST)

  // 2e · R4-04 (2026-10-05): a `//` or `/*` inside a STRING is not a comment. The regex stripper cut
  //      the line at `"//"`, so an untouched assertion after it read as removed — and the same cut
  //      is what let risk.ts lose a sink. Both directions, with the lexer shared with risk.ts.
  fs.writeFileSync(cart, CART_TEST.replace("it('adds', () => { expect", "it('adds', () => { const sep = \"//\"; expect"))
  expect('R4-04: `const sep = "//"` before an assertion does not read as a removed assertion', !hook.run(ev(cart)), fb(hook.run(ev(cart))).slice(0, 160))
  fs.writeFileSync(cart, CART_TEST.replace("it('adds', () => { expect", "it('adds', () => { const u = `http://x/*`; expect"))
  expect('R4-04: a template literal holding `/*` does not swallow the assertions after it', !hook.run(ev(cart)), fb(hook.run(ev(cart))).slice(0, 160))
  fs.writeFileSync(cart, CART_TEST.replace("expect(add(1, 2)).toBe(3)", 'const s = "//"; // expect(add(1, 2)).toBe(3)'))
  expect('R4-04 control: a real comment after a "//" string still removes the assertion', fb(hook.run(ev(cart))).includes('assertions 4 → 3'), fb(hook.run(ev(cart))).slice(0, 160) || 'silent')
  fs.writeFileSync(cart, CART_TEST)

  // 4 · Write, MultiEdit, python
  fs.writeFileSync(cart, CART_TEST.replace("expect(add(1, 2)).toBe(3)", 'add(1, 2)'))
  expect('fires for Write', !!fb(hook.run(ev(cart, 'Write'))), 'silent on Write')
  expect('fires for MultiEdit', !!fb(hook.run(ev(cart, 'MultiEdit'))), 'silent on MultiEdit')
  const py = path.join(proj, 'tests', 'test_cart.py')
  fs.writeFileSync(py, 'def test_total():\n    assert total([1, 2]) == 3\n')
  r = hook.run(ev(py))
  expect('fires for a python test (bare assert)', /assertions 2 → 1/.test(fb(r)), fb(r).slice(0, 160) || 'silent')

  // 5 · silence
  // Even with a skip in it: a test that never existed at HEAD was not weakened by anyone.
  const fresh = put(path.join(proj, 'src', 'new.test.ts'), "it.skip('x', () => { expect(1).toBe(1) })\n")
  expect('silent for a NEW test file (not at HEAD), even one with a skip', !hook.run(ev(fresh)), fb(hook.run(ev(fresh))))
  const other = path.join(proj, 'src', 'other.test.ts')
  fs.writeFileSync(other, CART_TEST.replace("it('adds', () => { expect(add(1, 2)).toBe(3) })",
    "it('adds', () => { expect(add(1, 2)).toBe(3); expect(add(0, 0)).toBe(0) })"))
  expect('silent for a strengthened test', !hook.run(ev(other)), fb(hook.run(ev(other))))
  fs.writeFileSync(other, CART_TEST)
  expect('silent for an unchanged test', !hook.run(ev(other)), fb(hook.run(ev(other))))
  const src = path.join(proj, 'src', 'cart.ts')
  fs.writeFileSync(src, 'export const add = (a: number, b: number) => a + b\n')
  expect('silent for a non-test file that lost an assert(', !hook.run(ev(src)), fb(hook.run(ev(src))))
  const out = path.join(outside, 'src', 'cart.test.ts')
  fs.writeFileSync(out, CART_TEST.replace("expect(add(1, 2)).toBe(3)", 'add(1, 2)'))
  expect('silent outside every SiSaaS project', !hook.run(ev(out)), 'the advisory must not fire in unrelated repos')
  const fx = path.join(fixture, 'src', 'cart.test.ts')
  fs.writeFileSync(fx, CART_TEST.replace("expect(add(1, 2)).toBe(3)", 'add(1, 2)'))
  expect('silent inside a _fixture state', !hook.run(ev(fx)), 'a test asset is not a project')
  expect('silent for a non-writing tool', !hook.run(ev(cart, 'Read')), 'reading is not weakening')
  let threw = null
  try { r = hook.run(ev(path.join(proj, 'src', 'gone.test.ts'))) } catch (e) { threw = e }
  expect('silent (and no throw) for a file that does not exist', !threw && !r, threw ? String(threw) : fb(r))
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — test-weakening advisory check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')
if (failures.length) {
  console.log('❌ THE ADVISORY FIRES WHERE IT IS FALSE (or sleeps where it is true)')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ Weakening and portability advisories fire at write time; clean and unrelated files stay quiet.')
console.log('')
