#!/usr/bin/env node
'use strict'

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { redact } = require('../hooks/lib/secret-shapes')

const root = path.resolve(__dirname, '..')
const workflow = path.join(root, '.github/workflows/harness-checks.yml')
const claudeInstall = /^ *npm (?:i|install) (?:-g|--global) @anthropic-ai\/claude-code(?:@[^\s]+)? *$/

function scalar(value) {
  const input = value.trim()
  if (input.startsWith('"')) return JSON.parse(input)
  if (input.startsWith("'")) {
    const quoted = input.match(/^'((?:[^']|'')*)'(?:\s+#.*)?$/)
    if (!quoted) throw new Error('Invalid single-quoted workflow value')
    return quoted[1].replace(/''/g, "'")
  }
  return input.replace(/\s+#.*$/, '')
}

// Read the step mappings used by this workflow. Indentation keeps shell text
// inside a literal block from being mistaken for workflow keys.
function readSteps(source) {
  const lines = source.split(/\r?\n/)
  const steps = []
  let listIndent = -1
  let stepIndent
  let step

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const content = line.trimStart()
    if (!content || content.startsWith('#')) continue
    const indent = line.length - content.length
    if (/^steps:\s*(?:#.*)?$/.test(content)) {
      listIndent = indent
      stepIndent = undefined
      step = undefined
      continue
    }
    if (listIndent === -1) continue
    if (indent <= listIndent) {
      listIndent = -1
      continue
    }

    let field = content
    if (content.startsWith('- ') && (stepIndent === undefined || indent === stepIndent)) {
      stepIndent = indent
      step = {}
      steps.push(step)
      field = content.slice(2)
    } else if (!step || indent !== stepIndent + 2) {
      continue
    }

    const property = field.match(/^(name|working-directory|run):\s*(.*)$/)
    if (!property) continue
    const [, key, value] = property
    if (key !== 'run' || !/^[|>]/.test(value)) {
      step[key] = scalar(value)
      continue
    }
    if (!/^\|[+-]?(?:\s+#.*)?$/.test(value)) {
      throw new Error('Use a literal (|) block for multiline workflow commands')
    }

    const body = []
    const keyIndent = stepIndent + 2
    let bodyIndent
    while (i + 1 < lines.length) {
      const next = lines[i + 1]
      const trimmed = next.trimStart()
      const nextIndent = next.length - trimmed.length
      if (trimmed && nextIndent <= keyIndent) break
      if (trimmed && bodyIndent === undefined) bodyIndent = nextIndent
      body.push(trimmed ? next.slice(bodyIndent) : '')
      i++
    }
    step.run = body.join('\n')
  }
  return steps.filter(step => step.run)
}

function main(args) {
  let only
  let list = false
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--list') {
      list = true
    } else if (args[i] === '--only' && args[i + 1] && !args[i + 1].startsWith('--')) {
      only = args[++i]
    } else {
      throw new Error('Usage: node scripts/run-checks.js [--list] [--only <substring>]')
    }
  }

  const steps = readSteps(fs.readFileSync(workflow, 'utf8'))
  if (!steps.length) throw new Error('No run steps found in the harness workflow')

  let matched = 0
  let passed = 0
  let failed = 0
  let skipped = 0
  for (const step of steps) {
    const name = step.name ?? step.run.split('\n').find(line => line.trim())
    if (only && !name.includes(only) && !step.run.includes(only)) continue
    matched++
    const label = redact(name) ?? '[redacted]'
    if (list) {
      console.log(label)
      continue
    }

    const lines = step.run.split('\n')
    const install = lines.some(line => claudeInstall.test(line))
    const command = lines.filter(line => !claudeInstall.test(line)).join('\n')
    const needsClaude = /\bcheck-e2e-claude\.js\b/.test(command)
    if (install && !command.trim()) {
      console.log(`SKIP  ${label} (local runs never install Claude Code globally)`)
      skipped++
      continue
    }
    if ((install || needsClaude) && process.env.RUN_E2E !== '1') {
      console.log(`SKIP  ${label} (requires installed Claude Code and RUN_E2E=1)`)
      skipped++
      continue
    }

    // Merge stderr into stdout in Bash so the tail preserves emission order.
    const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', 'exec 2>&1\n' + command], {
      cwd: path.resolve(root, step['working-directory'] ?? '.'),
      encoding: 'utf8',
      maxBuffer: 64 << 20,
    })
    if (result.status === 0) {
      console.log(`PASS  ${label}`)
      passed++
    } else {
      console.log(`FAIL  ${label}`)
      failed++
      const output = [result.stdout, result.stderr, result.error?.message, result.signal].filter(Boolean).join('\n')
      const safeOutput = redact(output) ?? '[redacted]'
      if (safeOutput) console.log(safeOutput.trimEnd().split(/\r?\n/).slice(-40).join('\n'))
    }
  }
  if (!matched) throw new Error('No run steps match --only. Use --list to see available steps.')
  if (!list) console.log(`${passed} passed, ${failed} failed, ${skipped} skipped`)
  return failed ? 1 : 0
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (error) {
  console.error(redact(error.message) ?? '[redacted]')
  process.exitCode = 1
}
