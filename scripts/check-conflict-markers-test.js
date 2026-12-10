#!/usr/bin/env node
/** A guard that only passes has proved nothing: exercise real staged and committed git blobs. */
'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const assert = require('assert')
const { spawnSync } = require('child_process')
const ROOT = path.resolve(__dirname, '..')
const checker = path.join(__dirname, 'check-conflict-markers.js')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-conflicts-'))
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  assert.strictEqual(r.status, 0, r.stderr)
  return r.stdout.trim()
}
const check = (expected, ...args) => {
  const r = spawnSync(process.execPath, [checker, ...args], { cwd: dir, encoding: 'utf8' })
  assert.strictEqual(r.status, expected, `${args.join(' ') || 'staged'} expected ${expected}: ${r.stdout}${r.stderr}`)
  if (expected === 1) assert.match(r.stderr, /git add/)
}
try {
  git('init', '-q')
  git('config', 'user.email', 'fixture@example.test')
  git('config', 'user.name', 'Fixture')
  git('checkout', '-qb', 'fixture-feature')
  const empty = git('hash-object', '-t', 'tree', '--stdin')
  let base = empty
  for (const [fixture, expected] of [['conflict-markers-fail', 1], ['conflict-markers-clean', 0], ['conflict-markers-single', 0], ['conflict-markers-fenced', 0]]) {
    for (const file of fs.readdirSync(dir)) if (file !== '.git') fs.rmSync(path.join(dir, file), { recursive: true })
    fs.cpSync(path.join(__dirname, 'fixtures', fixture), dir, { recursive: true })
    if (expected === 1) {
      const files = JSON.parse(fs.readFileSync(path.join(dir, 'staged.json'), 'utf8'))
      fs.rmSync(path.join(dir, 'staged.json'))
      for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), content)
    }
    git('add', '-A')
    if (expected === 1) {
      fs.mkdirSync(path.join(dir, '.sisaas/scripts'), { recursive: true })
      fs.copyFileSync(checker, path.join(dir, '.sisaas/scripts/check-conflict-markers.js'))
      git('config', 'core.hooksPath', '.git/hooks')
      const install = spawnSync('bash', [path.join(ROOT, 'template/.sisaas/hooks/install.sh')], { cwd: dir, encoding: 'utf8' })
      assert.strictEqual(install.status, 0, install.stderr)
      const hook = spawnSync('bash', [path.join(dir, '.git/hooks/pre-commit')], { cwd: dir, encoding: 'utf8' })
      fs.rmSync(path.join(dir, '.git/hooks/pre-commit'))
      assert.strictEqual(hook.status, 1, `pre-commit accepted staged conflict: ${hook.stdout}${hook.stderr}`)
    }
    check(expected)
    console.log(`✓ ${fixture}: staged exit ${expected}`)
    if (expected === 1) {
      fs.writeFileSync(path.join(dir, 'conflict.txt'), 'unstaged resolution\n')
      check(1)
      console.log('✓ unstaged resolution cannot hide staged conflict')
    }
    git('commit', '-qm', fixture)
    check(expected, '--range', base, 'HEAD')
    base = git('rev-parse', 'HEAD')
  }
  const conflict = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/conflict-markers-fail/staged.json'), 'utf8'))['conflict.txt']
  fs.writeFileSync(path.join(dir, 'existing.md'), '~~~text\nexample\n~~~\n')
  git('add', '-A')
  git('commit', '-qm', 'existing fence')
  fs.writeFileSync(path.join(dir, 'existing.md'), '~~~text\n' + conflict + '~~~\n')
  git('add', '-A')
  check(0)
  console.log('✓ unchanged tilde fence opener exempts newly added documentation')
  fs.writeFileSync(path.join(dir, 'existing.md'), '~~~text\n' + conflict + '```\n')
  git('add', '-A')
  check(1)
  console.log('✓ unmatched/unclosed fence does not conceal a conflict')
  fs.writeFileSync(path.join(dir, 'existing.md'), 'resolved\n')
  const parts = conflict.trimEnd().split('\n')
  fs.writeFileSync(path.join(dir, 'one.txt'), parts.slice(0, 2).join('\n') + '\n')
  fs.writeFileSync(path.join(dir, 'two.txt'), parts.slice(2).join('\n') + '\n')
  git('add', '-A')
  check(0)
  console.log('✓ separate files cannot assemble a conflict set')
  fs.writeFileSync(path.join(dir, 'old.txt'), conflict)
  git('add', '-A')
  git('commit', '-qm', 'pre-existing conflict for added-lines control')
  fs.appendFileSync(path.join(dir, 'old.txt'), 'new clean line\n')
  git('add', '-A')
  check(0)
  console.log('✓ unchanged old markers do not count as added lines')
  const event = path.join(dir, '.git/event.json')
  fs.writeFileSync(event, JSON.stringify({ before: '0'.repeat(40), after: git('rev-parse', 'HEAD') }))
  const ci = spawnSync(process.execPath, [checker, '--ci'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: event } })
  assert.strictEqual(ci.status, 1, ci.stdout + ci.stderr)
  console.log('✓ initial push checks empty-tree range, not the dirty worktree')
  const runCI = (payload, expected) => {
    fs.writeFileSync(event, JSON.stringify(payload))
    const result = spawnSync(process.execPath, [checker, '--ci'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: event } })
    assert.strictEqual(result.status, expected, result.stdout + result.stderr)
  }
  const badHead = git('rev-parse', 'HEAD')
  runCI({ pull_request: { base: { sha: empty }, head: { sha: badHead } } }, 1)
  runCI({ before: empty, after: badHead }, 1)
  fs.writeFileSync(path.join(dir, 'old.txt'), 'resolved\n')
  git('add', '-A')
  git('commit', '-qm', 'resolution')
  runCI({ before: badHead, after: git('rev-parse', 'HEAD') }, 0)
  const failed = spawnSync(process.execPath, [checker, '--range', 'missing-ref', 'HEAD'], { cwd: dir, encoding: 'utf8' })
  assert.strictEqual(failed.status, 0)
  assert.match(failed.stderr, /NOT completed.*fail open/)
  console.log('✓ PR and multi-commit push ranges reject conflicts; resolution passes; internal error warns and exits 0')
} finally {
  fs.rmSync(dir, { recursive: true, force: true })
}
