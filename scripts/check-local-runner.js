#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-check-runner-'))
const runner = path.join(root, 'scripts/run-checks.js')
const fixturePath = path.join(root, 'scripts') + path.delimiter + process.env.PATH
const run = (args = [], optIn = '0') => {
  const result = spawnSync(process.execPath, [runner, ...args], {
    cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, RUN_E2E: optIn, PATH: fixturePath },
  })
  if (result.error) throw result.error
  return { status: result.status, output: result.stdout + result.stderr }
}

try {
  // The runner reads only this fixture, so this check can itself run in CI.
  for (const dir of ['.github/workflows', 'scripts', 'hooks/lib', 'cli']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true })
  }
  fs.copyFileSync(path.join(__dirname, 'run-checks.js'), runner)
  fs.copyFileSync(path.join(__dirname, '../hooks/lib/secret-shapes.js'), path.join(root, 'hooks/lib/secret-shapes.js'))
  fs.writeFileSync(path.join(root, '.github/workflows/harness-checks.yml'), `jobs:
  contracts:
    steps:
      - uses: actions/checkout@v4
      - name: Shell block
        run: |
          value=preserved
          test "$value" = preserved
          touch cli/from-root
      - name: CLI directory
        run: test -f from-root
        working-directory: cli
      - name: Pipeline failure
        run: |
          for ((i=1; i<=45; i++)); do echo "line-$i"; done
          echo "last stderr line" >&2
          false | true
          echo "continued after failure"
      - name: Claude setup and E2E
        run: |
          npm i -g @anthropic-ai/claude-code@0.0.0
          node scripts/check-e2e-claude.js
      - name: Later check
        run: test -d scripts
`)
  // The fixture's npm cannot install anything even if the runner regresses.
  fs.writeFileSync(path.join(root, 'scripts/npm'), '#!/bin/sh\necho "global install attempted" >&2\nexit 42\n', { mode: 0o755 })
  fs.writeFileSync(path.join(root, 'scripts/check-e2e-claude.js'), "require('node:fs').writeFileSync('e2e-ran', '')\n")

  const listed = run(['--list'])
  assert.equal(listed.status, 0, listed.output)
  assert.deepEqual(listed.output.trim().split('\n'), [
    'Shell block', 'CLI directory', 'Pipeline failure', 'Claude setup and E2E', 'Later check',
  ])
  assert.equal(fs.existsSync(path.join(root, 'cli/from-root')), false)

  const all = run()
  assert.equal(all.status, 1, all.output)
  assert.match(all.output, /PASS +Shell block\nPASS +CLI directory\nFAIL +Pipeline failure/)
  assert.match(all.output, /last stderr line/)
  assert.match(all.output, /line-45/)
  assert.doesNotMatch(all.output, /^line-1$|continued after failure|global install attempted/m)
  assert.match(all.output, /SKIP +Claude setup and E2E.*RUN_E2E=1/)
  assert.match(all.output, /PASS +Later check\n3 passed, 1 failed, 1 skipped\s*$/)
  assert.equal(fs.existsSync(path.join(root, 'e2e-ran')), false)

  const selected = run(['--only', 'from-root'])
  assert.equal(selected.status, 0, selected.output)
  assert.match(selected.output, /PASS +Shell block\nPASS +CLI directory\n2 passed, 0 failed, 0 skipped\s*$/)

  for (const flags of [[], ['--list']]) {
    const unmatched = run([...flags, '--only', 'no-such-step'])
    assert.equal(unmatched.status, 1, unmatched.output)
    assert.match(unmatched.output, /No run steps match/)
  }

  const e2e = run(['--only', 'Claude setup'], '1')
  assert.equal(e2e.status, 0, e2e.output)
  assert.match(e2e.output, /PASS +Claude setup and E2E\n1 passed, 0 failed, 0 skipped\s*$/)
  assert.equal(fs.existsSync(path.join(root, 'e2e-ran')), true)

  console.log('local runner OK · step order, Bash, filters, failure output and E2E opt-in')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
