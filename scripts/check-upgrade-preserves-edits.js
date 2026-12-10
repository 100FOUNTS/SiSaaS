#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const cli = path.join(root, 'cli/dist/index.js')
const bundled = path.join(root, 'cli/template')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-preserves-edits-'))
const manifest = '.sisaas/installed-manifest.json'
const backups = '.sisaas/backups'
const settings = '.claude/settings.json'
const hook = '.claude/hooks/check-bash-write.js'
// An earlier shipped copy of the hook, kept as a fixture: its hash is in cli/src/data/shipped-hashes.json,
// and reading it from git history would break in any clone without that history.
const oldHook = fs.readFileSync(path.join(root, 'scripts/fixtures/upgrade-shipped/check-bash-write.js'))
const editedSettings = '{}\n'
const editedHook = '// project hook\n'
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel))
const put = (dir, rel, content) => fs.writeFileSync(path.join(dir, rel), content)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const snapshot = dir => fs.readdirSync(dir, { recursive: true }).sort().map(rel => {
  const stat = fs.lstatSync(path.join(dir, rel))
  return [rel, stat.mode, stat.mtimeMs, stat.isFile() ? hash(read(dir, rel)) : null]
})

function run(dir, args, template = bundled) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, SS_TEMPLATE_DIR: template },
  })
}

function success(result) {
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}

function project(name, template = bundled, inPlace = false) {
  const dir = path.join(temp, name)
  if (inPlace) {
    fs.mkdirSync(path.join(dir, '.claude'), { recursive: true })
    put(dir, settings, editedSettings)
  }
  success(run(temp, ['init', name, '--skip-git', '--no-gh', ...(inPlace ? ['--in-place'] : [])], template))
  return dir
}

function legacy(name) {
  const dir = project(name)
  fs.rmSync(path.join(dir, manifest), { force: true })
  return dir
}

function retained(dir) {
  return fs.readdirSync(path.join(dir, backups)).filter(name => name.startsWith('upgrade-')).sort()
}

let failures = 0
function check(label, probe) {
  try { probe(); console.log(`✓ ${label}`) }
  catch (error) { failures++; console.error(`✗ ${label}: ${error.message}`) }
}

try {
  check('init records installed bytes and leaves in-place project files out of the manifest', () => {
    const dir = project('init-manifest')
    const installed = JSON.parse(read(dir, manifest))
    assert.equal(installed.version, 1)
    assert.equal(installed.harness_version, JSON.parse(read(dir, '.sisaas/state.json')).harness_version)
    assert.equal(installed.files[settings], hash(read(dir, settings)))
    assert.equal(installed.files[hook], hash(read(dir, hook)))
    assert.match(read(dir, '.gitignore').toString(), /^\/?\.sisaas\/backups\/$/m)
    const existing = project('in-place', bundled, true)
    assert.equal(read(existing, settings).toString(), editedSettings)
    assert.equal(JSON.parse(read(existing, manifest)).files[settings], undefined)
  })

  check('legacy project keeps founder edits and upgrades historical repo-copy bytes', () => {
    const dir = legacy('legacy')
    assert.notDeepEqual(oldHook, read(bundled, hook), 'old hook fixture must differ from the bundle')
    put(dir, settings, editedSettings)
    put(dir, hook, oldHook)
    fs.rmSync(path.join(dir, '.gitignore'))
    execFileSync('git', ['init', '-q'], { cwd: dir })
    const out = success(run(dir, ['upgrade', '-y']))
    assert.ok(read(dir, settings).equals(Buffer.from(editedSettings)), 'project settings were overwritten')
    assert.match(out, /A guard file differs from every version SiSaaS shipped/)
    assert.ok(out.includes(`sisaas upgrade --take ${settings}`))
    assert.deepEqual(read(dir, hook), read(bundled, hook))
    const installed = JSON.parse(read(dir, manifest))
    assert.equal(installed.files[hook], hash(read(dir, hook)))
    assert.equal(installed.files[settings], undefined)
    const [backup] = retained(dir)
    assert.ok(out.includes(`${backups}/${backup}`))
    const beforeImage = `${backups}/${backup}/${hook}`
    assert.deepEqual(read(dir, beforeImage), oldHook)
    execFileSync('git', ['check-ignore', '-q', beforeImage], { cwd: dir })
  })

  check('manifest recognizes installed bytes outside git history and retains kept baselines', () => {
    const oldTemplate = path.join(temp, 'old-template')
    fs.cpSync(bundled, oldTemplate, { recursive: true })
    const locallyInstalled = '// locally built harness hook\n'
    put(oldTemplate, hook, locallyInstalled)
    const dir = project('with-manifest', oldTemplate)
    put(dir, settings, editedSettings)
    success(run(dir, ['upgrade', '-y']))
    assert.deepEqual(read(dir, hook), read(bundled, hook))
    assert.ok(read(dir, settings).equals(Buffer.from(editedSettings)), 'project settings were overwritten')
    assert.equal(JSON.parse(read(dir, manifest)).files[settings], hash(read(bundled, settings)))
  })

  check('--take overwrites only the selected edits and --force overwrites every edit', () => {
    const dir = project('take')
    put(dir, settings, editedSettings)
    put(dir, hook, editedHook)
    success(run(dir, ['upgrade', '-y', '--take', settings]))
    assert.deepEqual(read(dir, settings), read(bundled, settings))
    assert.equal(read(dir, hook).toString(), editedHook)
    assert.equal(read(dir, `${backups}/${retained(dir)[0]}/${settings}`).toString(), editedSettings)
    put(dir, settings, editedSettings)
    success(run(dir, ['upgrade', '-y', '--take', settings, '--take', hook]))
    assert.deepEqual(read(dir, settings), read(bundled, settings))
    assert.deepEqual(read(dir, hook), read(bundled, hook))
    for (const text of ['// third upgrade\n', '// fourth upgrade\n']) {
      put(dir, settings, editedSettings)
      put(dir, hook, text)
      success(run(dir, ['upgrade', '-y', '--force']))
      assert.deepEqual(read(dir, settings), read(bundled, settings))
      assert.deepEqual(read(dir, hook), read(bundled, hook))
    }
    const kept = retained(dir)
    assert.equal(kept.length, 3)
    assert.equal(read(dir, `${backups}/${kept[2]}/${hook}`).toString(), '// fourth upgrade\n')
    assert.equal(read(dir, `${backups}/${kept[0]}/${hook}`).toString(), editedHook)
  })

  check('upgrade and doctor flag unrecognized guard changes and take restores the shipped copy', () => {
    const dir = project('guard-drift')
    const guard = '.claude/hooks/check-freeze.js'
    const edited = Buffer.concat([read(dir, guard), Buffer.from('\n// fixture edit\n')])
    put(dir, guard, edited)
    put(dir, settings, editedSettings)
    const upgraded = run(dir, ['upgrade', '--yes'])
    const doctor = run(dir, ['doctor'])
    assert.equal(upgraded.status, 0, upgraded.stderr)
    assert.equal(doctor.status, 1, doctor.stdout + doctor.stderr)
    for (const result of [upgraded, doctor]) {
      const out = result.stdout + result.stderr
      assert.match(out, /A guard file differs from every version SiSaaS shipped/)
      for (const rel of [guard, settings]) assert.ok(out.includes(`sisaas upgrade --take ${rel}`))
    }
    assert.deepEqual(read(dir, guard), edited)
    success(run(dir, ['upgrade', '--yes', '--take', guard, '--take', settings]))
    assert.deepEqual(read(dir, guard), read(bundled, guard))
    assert.equal(run(dir, ['doctor']).status, 0)
  })

  check('--force leaves linked destinations in place and upgrades other files', () => {
    const dir = project('linked-dest')
    const decoy = path.join(temp, 'linked-decoy')
    fs.writeFileSync(decoy, 'outside')
    fs.unlinkSync(path.join(dir, hook))
    fs.symlinkSync(decoy, path.join(dir, hook))
    put(dir, settings, editedSettings)
    const result = run(dir, ['upgrade', '--yes', '--force'])
    const out = result.stdout + result.stderr
    assert.equal(result.status, 0, out)
    assert.match(out, /Kept.*non-regular/i)
    assert.ok(out.includes(hook))
    assert.equal(fs.readlinkSync(path.join(dir, hook)), decoy)
    assert.equal(fs.readFileSync(decoy, 'utf8'), 'outside')
    assert.deepEqual(read(dir, settings), read(bundled, settings))
  })

  check('an upgrade with only manifest bookkeeping creates no backup or zero-file report', () => {
    const dir = project('no-op')
    // Start with identical harness bytes, then simulate a missing installation baseline.
    success(run(dir, ['upgrade', '--yes']))
    fs.rmSync(path.join(dir, backups), { recursive: true, force: true })
    fs.unlinkSync(path.join(dir, manifest))
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = run(dir, ['upgrade', '--yes'])
      const out = result.stdout + result.stderr
      assert.equal(result.status, 0, out)
      assert.doesNotMatch(out, /0 file\(s\) updated/)
      assert.equal(fs.existsSync(path.join(dir, backups)), false)
    }
    assert.equal(JSON.parse(read(dir, manifest)).files[settings], hash(read(dir, settings)))
  })

  check('trace ignores test files in upgrade backups', () => {
    const dir = project('trace')
    const specDir = path.join(dir, 'specs', 'BACKUP-01')
    const archived = path.join(dir, backups, 'upgrade-2026-12-09T06-00-00.000Z')
    fs.mkdirSync(specDir)
    fs.mkdirSync(archived, { recursive: true })
    fs.writeFileSync(path.join(archived, 'removed.test.js'), '// covers BACKUP-01-R1\n')
    const result = run(dir, ['trace', '--reverse'])
    assert.ok(!result.stdout.includes('removed.test.js'), 'trace treated an archived test as live')
    success(result)
  })

  check('--dry-run classifies all four cases and leaves the complete tree untouched', () => {
    const dir = legacy('dry-run')
    put(dir, settings, editedSettings)
    put(dir, hook, oldHook)
    fs.rmSync(path.join(dir, 'init.sh'))
    const before = snapshot(dir)
    const out = success(run(dir, ['upgrade', '--dry-run', '-y']))
    for (const kind of ['new', 'stale', 'modified', 'current']) assert.match(out, new RegExp(`\\b[1-9][0-9]* ${kind}\\b`))
    assert.ok(out.includes(`sisaas upgrade --take ${settings}`))
    assert.deepEqual(snapshot(dir), before)
  })
} finally {
  fs.rmSync(temp, { recursive: true, force: true })
}
if (failures) process.exitCode = 1
