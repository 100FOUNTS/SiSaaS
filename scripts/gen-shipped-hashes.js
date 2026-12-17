#!/usr/bin/env node
'use strict'

// Run after the CLI build, so current entries are checked against the actual bundle.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { COPY_DIRS, COPY_FILES, REPO_FILES, REPO_DIRS, copySource, copyHook } = require('../cli/scripts/copy-template')

const root = path.join(__dirname, '..')
const bundle = path.join(root, 'cli/template')
const output = path.join(root, 'cli/src/data/shipped-hashes.json')
// --out <file> writes the regenerated index elsewhere; the recorded versions are still read from `output`.
const outFlag = process.argv.indexOf('--out')
const target = outFlag === -1 ? output : process.argv[outFlag + 1]
if (!target) throw new Error('--out needs a file path.')
const digest = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)

function currentFiles(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const rel = prefix + entry.name
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? currentFiles(full, rel + '/') : [[rel, digest(fs.readFileSync(full))]]
  })
}

const current = currentFiles(bundle)
if (!current.length) throw new Error('Build the CLI before checking or generating shipped hashes.')

if (process.argv.includes('--check')) {
  const hashes = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')) : {}
  const missing = current.filter(([rel, hash]) => !hashes[rel]?.includes(hash))
  if (missing.length) {
    console.error('Missing current shipped hashes. Build the CLI, then run node scripts/gen-shipped-hashes.js.')
    for (const [rel] of missing) console.error('  ' + rel)
    process.exitCode = 1
  } else {
    console.log(`Shipped hashes cover all ${current.length} bundled files.`)
  }
} else {
  const git = (args, options) => execFileSync('git', args, { cwd: root, maxBuffer: 128 * 1024 * 1024, ...options })
  if (git(['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() !== 'false')
    throw new Error('A full checkout is required to generate shipped hashes.')

  const exact = new Map([...COPY_FILES.map(file => ['template/' + file, file]), ...REPO_FILES])
  const dirs = [
    ...COPY_DIRS.map(dir => ['template/' + dir, dir, copySource]),
    ...REPO_DIRS.map(([from, to]) => [from, to, copyHook]),
    // migrate-layout moved these files without changing their bytes.
    ...['docs/process', 'templates', 'rules', 'mcp-configs', 'scripts', 'hooks']
      .map(dir => ['template/' + dir, '.sisaas/' + path.posix.basename(dir), copySource]),
  ]
  for (const name of ['CHECKPOINTS.md', 'HANDOFF.md', 'skills-manifest.json'])
    exact.set('template/' + name, '.sisaas/' + name)

  const hashes = new Map()
  const add = (rel, hash) => {
    if (!hashes.has(rel)) hashes.set(rel, new Set())
    hashes.get(rel).add(hash)
  }
  // The public repo starts at one commit: versions shipped before it exist only in this file, so
  // git history adds to the record and never replaces it (scripts/check-shipped-hashes-keep.js).
  if (fs.existsSync(output))
    for (const [rel, recorded] of Object.entries(JSON.parse(fs.readFileSync(output, 'utf8'))))
      for (const hash of recorded) add(rel, hash)
  for (const [rel, hash] of current) add(rel, hash)

  // --full-history and -m include versions on merged branches and merge resolutions.
  // Raw NUL-delimited diffs provide both blob IDs and the paths they belonged to.
  const tokens = git(['log', 'HEAD', '--full-history', '--root', '-m', '--format=', '--raw', '-z',
    '--no-abbrev', '--no-renames', '--', ...new Set([...exact.keys(), ...dirs.map(([from]) => from)])],
  { encoding: 'utf8' }).split('\0')
  const destinations = new Map()
  for (let i = 0; i < tokens.length - 1; i += 2) {
    const [oldMode, newMode, oldId, newId] = tokens[i].trim().slice(1).split(' ')
    const source = tokens[i + 1]
    const targets = dirs.filter(([from, , filter]) => source.startsWith(from + '/') && filter(source))
      .map(([from, to]) => to + source.slice(from.length))
    if (exact.has(source)) targets.push(exact.get(source))
    if (!targets.length) continue
    for (const [mode, id] of [[oldMode, oldId], [newMode, newId]]) {
      if (!mode.startsWith('100')) continue
      if (!destinations.has(id)) destinations.set(id, new Set())
      for (const target of targets) destinations.get(id).add(target)
    }
  }

  // Batch blob reads and hash raw bytes, including binary files and exact line endings.
  const blobs = git(['cat-file', '--batch'], { input: [...destinations.keys()].join('\n') + '\n' })
  for (let offset = 0; offset < blobs.length;) {
    const newline = blobs.indexOf(10, offset)
    const [id, type, size] = blobs.toString('ascii', offset, newline).split(' ')
    if (type !== 'blob') throw new Error(`Git blob unavailable: ${id}`)
    const end = newline + 1 + Number(size)
    const hash = digest(blobs.subarray(newline + 1, end))
    for (const rel of destinations.get(id)) add(rel, hash)
    offset = end + 1
  }

  // Sidecars are verbatim copies of the criteria template.
  if (hashes.has('.sisaas/CHECKPOINTS.md'))
    hashes.set('CHECKPOINTS.upgrade.md', hashes.get('.sisaas/CHECKPOINTS.md'))

  const lines = [...hashes.keys()].sort().map(rel =>
    '  ' + JSON.stringify(rel) + ': ' + JSON.stringify([...hashes.get(rel)].sort()))
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, '{\n' + lines.join(',\n') + '\n}\n')
  console.log(`Generated shipped hashes for ${hashes.size} paths.`)
}
