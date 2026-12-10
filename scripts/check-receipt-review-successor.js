#!/usr/bin/env node
'use strict'
/**
 * A receipt's file that drifted is NOT broken when an approved slice review read the bytes there
 * now — and IS broken in every other case.
 *
 * build-first reviews slices (`sisaas review record`) and seals no receipt for them, so a slice that
 * rewrites a file an earlier story sealed left that receipt "modified after approval" forever: 36 of
 * 39 on the dogfood project after its Harness Parity epic (2026-10-07), all of it reviewed work. Both
 * verifiers now accept an approved review range as a successor. This runs BOTH — the CLI as built
 * (`cli/dist`) and the standalone `template/.sisaas/scripts/verify-receipts.js` CI uses — on one
 * fixture, because the two have drifted apart before and answered differently on one tree.
 *
 *   reviewed     last commit over the file inside an approved range          -> transferred, exit 0
 *   unreviewed   a later commit outside every range touches the file         -> broken, exit 1
 *   dirty        working tree differs from HEAD (an edit nobody committed)   -> broken, exit 1
 *   passive      the only covering record is `passive`                        -> broken, exit 1
 *
 * The last three are the controls: a successor rule that passed them would be an amnesty.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { spawnSync, execFileSync } = require('child_process')

const root = path.join(__dirname, '..')
const CLI = path.join(root, 'cli', 'dist', 'index.js')
const TEMPLATE = path.join(root, 'template', '.sisaas', 'scripts', 'verify-receipts.js')
if (!fs.existsSync(CLI)) {
  console.error('✗ cli/dist missing — run `npm run build` in cli/ first')
  process.exit(1)
}

const sha = (s) => crypto.createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex')

function fixture(kind) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rcpt-${kind}-`))
  const g = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim()
  g('init', '-q')
  g('config', 'user.email', 'check@example.com')
  g('config', 'user.name', 'check')
  g('config', 'core.autocrlf', 'false')
  fs.mkdirSync(path.join(dir, 'src'))
  fs.mkdirSync(path.join(dir, '.sisaas'))
  const v1 = 'export const a = 1\n'
  fs.writeFileSync(path.join(dir, 'src', 'a.ts'), v1)
  g('add', '.')
  g('commit', '-q', '-m', 'story A')
  const base = g('rev-parse', 'HEAD')
  fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 2\n')
  g('add', '.')
  g('commit', '-q', '-m', 'slice')
  const head = g('rev-parse', 'HEAD')
  if (kind === 'unreviewed') {
    fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 3\n')
    g('add', '.')
    g('commit', '-q', '-m', 'unreviewed change')
  }
  if (kind === 'dirty') fs.writeFileSync(path.join(dir, 'src', 'a.ts'), 'export const a = 4\n')
  // parity: an early seal caught a ledger file and another story's spec. The CLI never policed
  // them and the CI script did, so the two answered differently on one tree (2026-10-07).
  const extra = {}
  // injection: a receipt path is state.json content, which a pull request controls. Through a
  // shell (`execSync` with a quoted string) `$(...)` ran under /bin/sh on CI (review 2026-10-07).
  // The verifiers must call git with an argument vector; this asserts nothing was executed. It can
  // only go red where a POSIX shell interprets `$(...)` — Linux CI, not Windows cmd.exe.
  if (kind === 'injection') extra['src/$(touch PWNED).ts'] = sha('x\n')
  if (kind === 'ledger') {
    fs.mkdirSync(path.join(dir, 'specs', 'B-02'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.sisaas', 'HANDOFF.md'), 'now\n')
    fs.writeFileSync(path.join(dir, 'specs', 'B-02', 'design.md'), 'now\n')
    extra['.sisaas/HANDOFF.md'] = sha('then\n')
    extra['specs/B-02/design.md'] = sha('then\n')
  }
  const state = {
    receipts: [{
      story: 'A-01', status: 'approved', base_sha: base, head_sha: base,
      sealed_at: '2026-10-01T00:00:00Z', sealed_by: 'check',
      files: { 'src/a.ts': sha(v1), ...extra },
      sampled: [{ claim: 'c', command: 'x', result: 'y' }, { claim: 'd', command: 'x', result: 'y' }],
    }],
    review_log: [
      kind.startsWith('escalated')
        ? { base, head, outcome: 'escalated', note: 'ask:slice-fix' }
        : { base, head, outcome: kind === 'passive' ? 'passive' : 'approved' },
    ],
  }
  fs.writeFileSync(path.join(dir, '.sisaas', 'state.json'), JSON.stringify(state, null, 2))
  // escalated: an escalation counts only once the FOUNDER answered every ask it carries; an open or
  // merely assumed question does not (2026-10-07, the dogfood project slice C).
  if (kind.startsWith('escalated')) {
    const status = kind === 'escalated-answered' ? 'answered' : kind === 'escalated-assumed' ? 'assumed' : 'open'
    const questions = [{ id: 'slice-fix', status, closable_by: 'founder' }]
    // duplicate: the same id once answered and once open is NOT an answer (review 2026-10-07, F1).
    if (kind === 'escalated-duplicate') questions.splice(0, 1, { id: 'slice-fix', status: 'answered' }, { id: 'slice-fix', status: 'open' })
    fs.writeFileSync(path.join(dir, '.sisaas', 'open-questions.json'),
      JSON.stringify({ version: 1, questions }, null, 2))
  }
  return dir
}

const CASES = [
  { kind: 'reviewed', want: 0 },
  { kind: 'unreviewed', want: 1 },
  { kind: 'dirty', want: 1 },
  { kind: 'passive', want: 1 },
  { kind: 'ledger', want: 0 },
  { kind: 'escalated-answered', want: 0 },
  { kind: 'escalated-open', want: 1 },
  { kind: 'escalated-assumed', want: 1 },
  { kind: 'escalated-duplicate', want: 1 },
  // The fake path is missing, so the receipt is broken (exit 1) — what matters is the next check.
  { kind: 'injection', want: 1, noFile: 'PWNED' },
]

let failed = 0
for (const c of CASES) {
  const dir = fixture(c.kind)
  const runs = {
    cli: spawnSync(process.execPath, [CLI, 'receipt', 'verify'], { cwd: dir, encoding: 'utf8' }),
    template: spawnSync(process.execPath, [TEMPLATE], { cwd: dir, encoding: 'utf8' }),
  }
  for (const [name, r] of Object.entries(runs)) {
    const out = `${r.stdout}${r.stderr}`
    const executed = c.noFile && fs.existsSync(path.join(dir, c.noFile))
    const ok = !executed && r.status === c.want && (c.want === 1 || /→ review /.test(out))
    if (executed) console.log(`  ✗ ${name}: a receipt path was EXECUTED by a shell (${c.noFile} exists)`)
    if (ok) console.log(`  ✓ ${c.kind.padEnd(10)} ${name.padEnd(8)} exit ${r.status}`)
    else {
      failed++
      console.log(`  ✗ ${c.kind.padEnd(10)} ${name.padEnd(8)} exit ${r.status}, wanted ${c.want}`)
      console.log(out.split('\n').map((l) => `      ${l}`).join('\n'))
    }
  }
  fs.rmSync(dir, { recursive: true, force: true })
}

if (failed) {
  console.log(`\n✗ ${failed} verifier run(s) disagreed with the rule`)
  process.exit(1)
}
console.log('\n✓ both verifiers transfer reviewed bytes, and only reviewed bytes')
