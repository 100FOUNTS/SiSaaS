#!/usr/bin/env node
'use strict'

// The public repo starts at a single commit, so git history no longer holds the versions SiSaaS
// shipped before it. scripts/gen-shipped-hashes.js must keep every hash already recorded in
// cli/src/data/shipped-hashes.json; dropping one makes `sisaas upgrade` treat an untouched older
// install as a founder edit. Runs the generator for real, into a temp file: writing the index back
// in place made cli/src newer than cli/dist, and every later step that refuses a stale bundle went
// red in CI (2026-12-10). So this also asserts that the source file was left alone.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { requireScope } = require('./lib/scope')

const root = path.join(__dirname, '..')
const output = path.join(root, 'cli/src/data/shipped-hashes.json')
const before = fs.readFileSync(output)
const { mtimeMs } = fs.statSync(output)
const recorded = Object.entries(JSON.parse(before)).flatMap(([rel, hashes]) => hashes.map(h => [rel, h]))
requireScope('recorded shipped hashes', recorded.length)

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-hashes-'))
try {
  const regenerated = path.join(tmp, 'shipped-hashes.json')
  execFileSync(process.execPath, [path.join(root, 'scripts/gen-shipped-hashes.js'), '--out', regenerated], { cwd: root, stdio: 'pipe' })
  assert.ok(fs.statSync(output).mtimeMs === mtimeMs && fs.readFileSync(output).equals(before),
    'This check must not write to cli/src: it makes the built CLI look stale to the steps after it')
  const after = JSON.parse(fs.readFileSync(regenerated, 'utf8'))
  const lost = recorded.filter(([rel, hash]) => !after[rel]?.includes(hash))
  assert.equal(lost.length, 0,
    `Regenerating dropped ${lost.length} of ${recorded.length} recorded shipped hashes, e.g. ${lost.slice(0, 3).map(x => x.join(' ')).join(', ')}`)
  console.log(`✓ regenerating keeps all ${recorded.length} recorded shipped hashes`)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
