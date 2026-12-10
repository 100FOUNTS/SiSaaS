#!/usr/bin/env node
'use strict'
/**
 * A re-seal never polices LESS than the receipt it replaces, silently.
 *
 * The latest approved receipt is the one `verify` reads, so a re-seal that drops a file leaves it
 * watched by nobody. On the dogfood project (2026-10-07) re-sealing AUTH-01 after a review of its drift
 * sealed 27 files where the old receipt had 36: three UI components the story created fell out
 * because the contract row abbreviates siblings and the range of the re-seal did not touch them.
 *
 * Fixture: S-01 is sealed over a.ts and b.ts; a later commit changes only a.ts; S-01 is re-sealed
 * over that commit alone. The new receipt must still hold b.ts (carried forward at its bytes), and
 * the control row checks the carry did not invent a file the story never sealed.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync, execFileSync } = require('child_process')
const { readReceipts } = require('../template/.sisaas/scripts/lib/receipts.cjs')

const CLI = path.join(__dirname, '..', 'cli', 'dist', 'index.js')
if (!fs.existsSync(CLI)) {
  console.error('✗ cli/dist missing — run `npm run build` in cli/ first')
  process.exit(1)
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reseal-'))
const g = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' }).toString().trim()
const write = (rel, body) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), body)
}
const seal = (base, head) =>
  spawnSync(process.execPath, [
    CLI, 'receipt', 'seal', '--story', 'S-01', '--base', base, '--head', head, '--leaves-behind', 'nothing',
    '--sampled', 'tests pass :: npm test :: 1 passed', '--sampled', 'types clean :: tsc :: 0 errors',
  ], { cwd: dir, encoding: 'utf8' })

g('init', '-q')
g('config', 'user.email', 'check@example.com')
g('config', 'user.name', 'check')
g('config', 'core.autocrlf', 'false')
write('README.md', 'fixture\n')
write('.sisaas/state.json', JSON.stringify({ receipts: [] }, null, 2))
write('specs/S-01/requirements.md', '# S-01\n')
g('add', '.')
g('commit', '-q', '-m', 'base')
const base = g('rev-parse', 'HEAD')
write('src/a.ts', 'export const a = 1\n')
write('src/b.ts', 'export const b = 1\n')
write('src/other.ts', 'export const o = 1\n')
g('add', 'src/a.ts', 'src/b.ts')
g('commit', '-q', '-m', 'S-01')
const first = g('rev-parse', 'HEAD')

const failures = []
const r1 = seal(base, first)
if (r1.status !== 0) failures.push(`first seal failed:\n${r1.stdout}${r1.stderr}`)

write('src/a.ts', 'export const a = 2\n')
g('add', 'src/a.ts')
g('commit', '-q', '-m', 'change a only')
const second = g('rev-parse', 'HEAD')
const r2 = seal(first, second)
if (r2.status !== 0) failures.push(`re-seal failed:\n${r2.stdout}${r2.stderr}`)

const receipts = readReceipts(dir)
const latest = receipts.filter((r) => r.story === 'S-01' && r.status === 'approved').pop()
const sealed = Object.keys(latest?.files ?? {}).sort()
if (!sealed.includes('src/b.ts')) failures.push(`re-seal dropped src/b.ts: sealed [${sealed.join(', ')}]`)
else console.log('  ✓ re-seal carries forward src/b.ts, which the range did not touch')
if (!sealed.includes('src/a.ts')) failures.push(`re-seal lost the file it re-sealed: [${sealed.join(', ')}]`)
else console.log('  ✓ re-seal holds src/a.ts at its new bytes')
if (sealed.includes('src/other.ts')) failures.push('carry invented src/other.ts, which S-01 never sealed')
else console.log('  ✓ control: nothing the story never sealed is carried')

// A declared DIRECTORY is not a file the seal "missed". `git show base:public/` prints a tree
// listing while the working-tree read returns null, so it always "differed" and the seal refused
// with a race nobody ran (INFRA-01 and PIPE-01 on the dogfood project, 2026-10-07).
write('specs/S-02/design.md', [
  '# S-02', '', '## Files to CREATE', '', '| File | Why |', '| --- | --- |',
  '| `public/` | static assets |', '| `src/c.ts` | the code |', '',
].join('\n'))
write('public/logo.txt', 'v1\n')
g('add', 'specs/S-02/design.md', 'public/logo.txt')
g('commit', '-q', '-m', 'S-02 spec and assets')
const s2base = g('rev-parse', 'HEAD')
write('src/c.ts', 'export const c = 1\n')
write('public/logo.txt', 'v2\n')
g('add', 'src/c.ts', 'public/logo.txt')
g('commit', '-q', '-m', 'S-02')
const s2head = g('rev-parse', 'HEAD')
const r3 = spawnSync(process.execPath, [
  CLI, 'receipt', 'seal', '--story', 'S-02', '--base', s2base, '--head', s2head, '--leaves-behind', 'nothing',
  '--sampled', 'tests pass :: npm test :: 1 passed', '--sampled', 'types clean :: tsc :: 0 errors',
], { cwd: dir, encoding: 'utf8' })
if (r3.status !== 0) failures.push(`a declared directory made the seal refuse:\n${r3.stdout.slice(-600)}`)
else console.log('  ✓ a declared directory does not make the seal refuse as a "race"')

fs.rmSync(dir, { recursive: true, force: true })
if (failures.length) {
  for (const f of failures) console.log(`  ✗ ${f}`)
  process.exit(1)
}
console.log('\n✓ a re-seal never silently polices less than the receipt it replaces')
