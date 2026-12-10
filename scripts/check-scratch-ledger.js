#!/usr/bin/env node
// Agent scratch copies had no inventory; cleanup must never infer ownership from a directory name.
'use strict'
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert')
const { execFileSync, spawnSync } = require('child_process')
const root = path.resolve(__dirname, '..'), tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-journey-')))
const repo = path.join(tmp, 'owner')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
try {
  fs.mkdirSync(repo); git(repo, 'init'); git(repo, 'config', 'user.email', 'test@example.com'); git(repo, 'config', 'user.name', 'Test')
  fs.writeFileSync(path.join(repo, 'file'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base')
  fs.mkdirSync(path.join(repo, '.sisaas')); fs.writeFileSync(path.join(repo, '.sisaas/state.json'), '{}')
  const record = (tool, command) => {
    const r = spawnSync(process.execPath, [path.join(root, 'hooks/post-write-dispatch.js')], { cwd: repo, input: JSON.stringify({ tool_name: tool, session_id: 'owner-session', tool_input: { command }, tool_response: { exit_code: 0 } }), encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
  }
  const clean = path.join(tmp, 'clean'), dirty = path.join(tmp, 'dirty'), unknown = path.join(tmp, 'unknown')
  git(repo, 'worktree', 'add', '--detach', clean); record('Bash', `git worktree add --detach "${clean}"`)
  assert(fs.existsSync(path.join(repo, '.sisaas/scratch-ledger.jsonl')), 'creation must register a scratch artifact')
  git(repo, 'clone', repo, dirty); record('PowerShell', `git clone "${repo}" "${dirty}"`)
  fs.writeFileSync(path.join(dirty, 'untracked'), 'keep')
  git(repo, 'clone', repo, unknown)
  const cli = (...args) => {
    const r = spawnSync(process.execPath, [path.join(root, 'cli/dist/index.js'), 'scratch', ...args, '--json'], { cwd: repo, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout)
  }
  assert.equal(cli('list').length, 2)
  assert(cli('list').every(e => e.owner === 'owner-session'))
  const copy = path.join(tmp, 'copy')
  git(repo, 'clone', repo, copy); record('Monitor', `git clone "${repo}" "${copy}"`)
  const ledger = path.join(repo, '.sisaas/scratch-ledger.jsonl')
  const stat = fs.statSync(repo)
  fs.appendFileSync(ledger, JSON.stringify({ path: repo, kind: 'worktree', dev: stat.dev, ino: stat.ino, common: path.join(repo, '.git') }) + '\n')
  const result = cli('clean'); assert(result.some(x => x.reason === 'dirty'))
  assert(result.some(x => x.reason === 'main or owner worktree')); assert(!fs.existsSync(copy)); assert(!fs.existsSync(clean)); assert(fs.existsSync(dirty)); assert(fs.existsSync(unknown))
  assert(cli('clean').some(x => x.reason === 'missing'))
  console.log('PASS scratch journeys: registration, owner, clean, dirty, unregistered, repeated clean')
} finally { fs.rmSync(tmp, { recursive: true, force: true }) }
