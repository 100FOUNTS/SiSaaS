#!/usr/bin/env node
'use strict'
/**
 * `sisaas upgrade` must never destroy a tick or leave mixed versions after a failed copy.
 *
 * It already has, twice. On one project it took 264 evidence ticks the first time; the fix took
 * CHECKPOINTS.md out of the unconditional upgrade list and split the record into EVIDENCE.md.
 * Then on the dogfood project, 2026-10-05 (commit 6ac99b9), it took 7 ticks to 0 anyway: that project
 * HAD an EVIDENCE.md, so `checkpointsPlan` chose `refresh` and overwrote CHECKPOINTS.md as a pure
 * template — while a leader had ticked eight implementation items, with their evidence, straight
 * into the template. The tick was in the wrong file. Destroying it was still the worse error,
 * because an unticked box reads exactly like an unchecked one to whoever signs.
 *
 * Nothing caught either regression, because nothing tested `upgrade` at all. This does, against
 * the CLI as built (`cli/dist`) and the template it ships, so it runs anywhere:
 *
 *   with-tick  EVIDENCE.md exists AND the template carries a tick  -> the tick survives
 *   no-tick    EVIDENCE.md exists, the template is clean           -> refreshed in place
 *
 * The second row is the control: a check that only ever proved "nothing was touched" would pass
 * just as well if upgrade had stopped refreshing anything.
 * SIGKILL journeys additionally prove replay, missing-image refusal, and git exclusion.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync, execFileSync } = require('child_process')

const root = path.join(__dirname, '..')
const CLI = path.join(root, 'cli', 'dist', 'index.js')
const TEMPLATE_CK = path.join(root, 'cli', 'template', '.sisaas', 'CHECKPOINTS.md')

if (!fs.existsSync(CLI) || !fs.existsSync(TEMPLATE_CK)) {
  console.error('✗ cli/dist or cli/template missing — run `npm run build` in cli/ first')
  process.exit(1)
}

const template = fs.readFileSync(TEMPLATE_CK, 'utf8')
const TARGET = '- [ ] **Model routing followed'
if (!template.includes(TARGET)) {
  // A guard whose fixture silently stopped matching proves nothing — say so, do not pass.
  console.error(`✗ the template no longer contains "${TARGET}" — update this check's fixture`)
  process.exit(1)
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-upgrade-'))
const git = (dir, args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })

function project(name, withTick) {
  const dir = path.join(tmp, name)
  fs.mkdirSync(path.join(dir, '.sisaas'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.sisaas', 'state.json'),
    JSON.stringify({ project: name, current_phase: 'implementation', core: 'software' }, null, 2))
  fs.writeFileSync(path.join(dir, '.sisaas', 'EVIDENCE.md'), '# EVIDENCE\n')
  fs.writeFileSync(path.join(dir, '.sisaas', 'CHECKPOINTS.md'),
    withTick ? template.replace(TARGET, '- [x] **Model routing followed') : template)
  git(dir, ['init', '-q', '-b', 'main'])
  git(dir, ['config', 'user.name', 'fixture'])
  git(dir, ['config', 'user.email', 'fixture@example.com'])
  git(dir, ['add', '-A'])
  git(dir, ['commit', '-qm', 'fixture'])
  return dir
}

const ticks = (dir) =>
  (fs.readFileSync(path.join(dir, '.sisaas', 'CHECKPOINTS.md'), 'utf8').match(/^\s*[-*]\s*\[[xX~]\]/gm) || []).length

const failures = []
for (const [name, withTick, wantTicksAfter, wantSays] of [
  ['with-tick', true, 1, /NOT touched/],
  ['no-tick', false, 0, /refreshed in place/],
]) {
  const dir = project(name, withTick)
  const r = spawnSync(process.execPath, [CLI, 'upgrade', '-y'], { cwd: dir, encoding: 'utf8' })
  const out = (r.stdout || '') + (r.stderr || '')
  const after = ticks(dir)
  const said = out.split('\n').find(l => l.includes('CHECKPOINTS.md:')) || ''
  const ok = r.status === 0 && after === wantTicksAfter && wantSays.test(said)
  console.log(`${ok ? '✓' : '✗'} ${name.padEnd(10)} exit ${r.status}, ticks after ${after} (want ${wantTicksAfter}) — ${said.trim().slice(0, 90)}`)
  if (!ok) failures.push(name)
}

// Use inert fixtures so validation failures cannot remove project data.
for (const invalid of ['outside-backup', 'outside-scope', 'linked-journal', 'linked-backup', 'linked-parent']) {
  const dir = fs.realpathSync(project(invalid, false))
  const file = path.join(dir, '.sisaas/upgrade-journal.json')
  const decoy = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'decoy-')))
  const backup = path.join(dir, '.sisaas/backups/upgrade-2026-12-09T06-00-00.000Z')
  fs.mkdirSync(path.dirname(backup))
  if (invalid === 'linked-backup') fs.symlinkSync(decoy, backup, 'dir')
  else fs.mkdirSync(backup)
  const images = [[path.join(dir, invalid === 'outside-scope' ? 'src/absent.ts' : 'init.sh'), null]]
  if (invalid === 'linked-parent') {
    fs.symlinkSync(decoy, path.join(dir, '.claude'), 'dir')
    images.push([path.join(dir, '.claude/settings.json'), null])
  }
  const journal = { version: 1, backup: invalid === 'outside-backup' ? decoy : backup, images, parents: [] }
  const source = invalid === 'linked-journal' ? path.join(decoy, 'journal.json') : file
  fs.writeFileSync(source, JSON.stringify(journal))
  if (source !== file) fs.symlinkSync(source, file)
  const before = tree(dir)
  const result = spawnSync(process.execPath, [CLI, 'status'], { cwd: dir, encoding: 'utf8' })
  const ok = result.status === 1 && tree(dir) === before && fs.existsSync(decoy) &&
    /recovery refused/.test(result.stderr) && /sisaas upgrade/.test(result.stderr)
  console.log(`${ok ? '✓' : '✗'} rejects ${invalid} without changes`)
  if (!ok) failures.push(invalid)
}

// Older upgrades used numbered before-images under the operating system's temp root.
{
  const dir = fs.realpathSync(project('legacy-journal', false))
  const backup = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-upgrade-before-'))
  const dest = path.join(dir, 'init.sh')
  const image = path.join(backup, '0')
  const file = path.join(dir, '.sisaas/upgrade-journal.json')
  try {
    fs.writeFileSync(dest, '# new bytes\n')
    fs.writeFileSync(image, '# before bytes\n')
    fs.writeFileSync(file, JSON.stringify({ version: 1, backup, images: [[dest, image]], parents: [] }))
    const result = spawnSync(process.execPath, [CLI, 'status'], { cwd: dir, encoding: 'utf8' })
    const ok = result.status === 0 && fs.readFileSync(dest, 'utf8') === '# before bytes\n' &&
      !fs.existsSync(file) && !fs.existsSync(backup)
    console.log(`${ok ? '✓' : '✗'} recovers a legacy temporary backup`)
    if (!ok) failures.push('legacy-backup')
  } finally {
    fs.rmSync(backup, { recursive: true, force: true })
  }
}

// A failed copy used to warn and continue, leaving new files and overwritten bytes behind.
// Inject after real copies (including a partial write) so this works even as root/on Windows.
function tree(dir) {
  const entries = {}
  function walk(base, rel = '') {
    for (const name of fs.readdirSync(base)) {
      if (!rel && name === '.git') continue
      const key = rel ? `${rel}/${name}` : name
      const file = path.join(base, name)
      const st = fs.lstatSync(file)
      entries[key] = [st.mode, st.isDirectory() ? 'directory' : st.isSymbolicLink() ? fs.readlinkSync(file) : fs.readFileSync(file).toString('base64')]
      if (st.isDirectory()) walk(file, key)
    }
  }
  walk(dir)
  return JSON.stringify(entries)
}
for (const withTick of [true, false]) {
  const dir = project(`rollback-${withTick}`, withTick)
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), 'old settings\n')
  if (!withTick) fs.writeFileSync(path.join(dir, '.sisaas', 'CHECKPOINTS.md'), '# Old criteria\n')
  const before = tree(dir)
  const injector = path.join(tmp, 'fail-copy.cjs')
  fs.writeFileSync(injector, `
    const fs = require('fs')
    const copy = fs.cpSync
    let count = 0
    fs.cpSync = function(src, dest, opts) {
      const result = copy(src, dest, opts)
      if (src.startsWith(${JSON.stringify(path.join(root, 'cli', 'template') + path.sep)}) && ++count === 5) {
        fs.writeFileSync(dest, 'partial write')
        throw new Error('injected mid-apply failure')
      }
      return result
    }
  `)
  const r = spawnSync(process.execPath, ['--require', injector, CLI, 'upgrade', '-y', '--take', '.claude/settings.json',
    ...(!withTick ? ['--take', '.sisaas/CHECKPOINTS.md'] : [])], { cwd: dir, encoding: 'utf8' })
  const out = (r.stdout || '') + (r.stderr || '')
  const identical = tree(dir) === before
  const ok = r.status === 1 && identical && /injected mid-apply failure/.test(out) && /sisaas upgrade/.test(out) && !/file\(s\) updated/.test(out)
  console.log(`${ok ? '✓' : '✗'} rollback tick=${withTick}: exit ${r.status}, byte-identical tree=${identical}`)
  if (!ok) failures.push(`rollback-${withTick}`)
}

// SIGKILL bypasses all in-process error handlers. The check-only preload supplies
// the kill point; production has no environment-controlled fault injection.
for (const command of ['upgrade', 'doctor', 'status']) {
  const dir = project(`killed-${command}`, false)
  fs.mkdirSync(path.join(dir, '.claude'))
  fs.writeFileSync(path.join(dir, '.claude/settings.json'), 'old settings\n')
  const before = tree(dir)
  const injector = path.join(tmp, 'kill-copy.cjs')
  fs.writeFileSync(injector, `
    const fs = require('fs'), copy = fs.cpSync
    let count = 0
    fs.cpSync = function(src, dest, opts) {
      const result = copy(src, dest, opts)
      if (process.env.SISAAS_CHECK_KILL_UPGRADE === '1' &&
          src.startsWith(${JSON.stringify(path.join(root, 'cli', 'template') + path.sep)}) && ++count === 5)
        process.kill(process.pid, 'SIGKILL')
      return result
    }
  `)
  const killed = spawnSync(process.execPath, ['--require', injector, CLI, 'upgrade', '-y', '--take', '.claude/settings.json'], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, SISAAS_CHECK_KILL_UPGRADE: '1' },
  })
  const journal = path.join(dir, '.sisaas/upgrade-journal.json')
  const recorded = fs.existsSync(journal)
  const ignored = spawnSync('git', ['check-ignore', '-q', '.sisaas/upgrade-journal.json'], { cwd: dir }).status === 0
  if (!ignored) failures.push(`journal-not-ignored-${command}`)
  if (recorded) {
    const mixedBeforeDryRun = tree(dir)
    const dryRun = spawnSync(process.execPath, [CLI, 'upgrade', '--dry-run'], { cwd: dir, encoding: 'utf8' })
    if (dryRun.status !== 1 || tree(dir) !== mixedBeforeDryRun || !/Interrupted upgrade pending/.test(dryRun.stderr)) {
      failures.push(`dry-run-recovery-${command}`)
    }
    const data = JSON.parse(fs.readFileSync(journal, 'utf8'))
    const image = data.images.find(([, image]) => image)[1]
    fs.renameSync(image, image + '.missing')
    const mixed = tree(dir)
    const refused = spawnSync(process.execPath, [CLI, command], { cwd: dir, encoding: 'utf8' })
    const message = (refused.stdout || '') + (refused.stderr || '')
    const safe = refused.status === 1 && tree(dir) === mixed && message.includes(image) && message.includes('sisaas upgrade')
    console.log(`${safe ? '✓' : '✗'} ${command}: missing image refuses without changing tree`)
    if (!safe) failures.push(`missing-image-${command}`)
    fs.renameSync(image + '.missing', image)
  } else failures.push(`missing-image-${command}`)
  // Decline the next apply after recovery to expose the original tree for
  // byte/mode/path comparison before a subsequent real upgrade.
  const recovered = spawnSync(process.execPath, [CLI, command], {
    cwd: dir, encoding: 'utf8', input: 'n\n',
  })
  const identical = tree(dir) === before
  const completed = spawnSync(process.execPath, [CLI, 'upgrade', '-y'], { cwd: dir, encoding: 'utf8' })
  const ok = killed.signal === 'SIGKILL' && recorded && identical && !fs.existsSync(journal) && completed.status === 0
  console.log(`${ok ? '✓' : '✗'} SIGKILL → ${command}: journal=${recorded}, byte-identical=${identical}, next upgrade=${completed.status}`)
  if (!ok) failures.push(`SIGKILL-${command}`)
}

fs.rmSync(tmp, { recursive: true, force: true })

if (failures.length) {
  console.log('')
  console.log(`❌ sisaas upgrade destroyed or mishandled evidence: ${failures.join(', ')}`)
  process.exit(1)
}
console.log('')
console.log('✅ upgrade keeps every tick, and still refreshes a template that has none.')
