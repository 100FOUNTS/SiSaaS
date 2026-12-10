#!/usr/bin/env node
'use strict'

// The public repo starts at a single commit, so git history no longer holds the versions SiSaaS
// shipped before it. scripts/gen-shipped-hashes.js must keep every hash already recorded in
// cli/src/data/shipped-hashes.json; dropping one makes `sisaas upgrade` treat an untouched older
// install as a founder edit. Runs the generator for real and restores the file afterwards.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { requireScope } = require('./lib/scope')

const root = path.join(__dirname, '..')
const output = path.join(root, 'cli/src/data/shipped-hashes.json')
const before = fs.readFileSync(output)
const recorded = Object.entries(JSON.parse(before)).flatMap(([rel, hashes]) => hashes.map(h => [rel, h]))
requireScope('recorded shipped hashes', recorded.length)

try {
  execFileSync(process.execPath, [path.join(root, 'scripts/gen-shipped-hashes.js')], { cwd: root, stdio: 'pipe' })
  const after = JSON.parse(fs.readFileSync(output, 'utf8'))
  const lost = recorded.filter(([rel, hash]) => !after[rel]?.includes(hash))
  assert.equal(lost.length, 0,
    `Regenerating dropped ${lost.length} of ${recorded.length} recorded shipped hashes, e.g. ${lost.slice(0, 3).map(x => x.join(' ')).join(', ')}`)
  console.log(`✓ regenerating keeps all ${recorded.length} recorded shipped hashes`)
} finally {
  fs.writeFileSync(output, before)
}
