#!/usr/bin/env node
/**
 * Unresolved conflicts could be committed without any guard. Inspect only ADDED lines,
 * requiring all three markers in one file so a prose quotation cannot block a commit.
 * Markdown's closed fenced examples are documentation, not merge conflicts; read the
 * whole indexed/new blob so unchanged fence openers still count. Unclosed fences do not
 * exempt anything. Internal git/read errors warn and exit 0 (fail open), never a false refusal.
 */
'use strict'
const fs = require('fs')
const { execFileSync } = require('child_process')
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] })
function fencedLines(lines) {
  const hidden = new Set()
  let fence = null
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (!m) continue
    if (!fence) {
      if (m[1][0] === '`' && m[2].includes('`')) continue
      fence = { char: m[1][0], length: m[1].length, start: i }
    } else if (m[1][0] === fence.char && m[1].length >= fence.length && /^\s*$/.test(m[2])) {
      for (let j = fence.start; j <= i; j++) hidden.add(j + 1)
      fence = null
    }
  }
  return hidden
}
function run() {
  const args = process.argv.slice(2)
  let range = null
  if (args[0] === '--range' && args.length === 3) range = args.slice(1)
  else if (args[0] === '--ci' && args.length === 1) {
    const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
    range = event.pull_request ? [event.pull_request.base.sha, event.pull_request.head.sha] : [event.before, event.after]
    if (!range[0] || /^0+$/.test(range[0])) range[0] = git('hash-object', '-t', 'tree', '--stdin').trim()
  } else if (args.length && !(args.length === 1 && args[0] === '--staged')) throw new Error('use --staged, --range BASE HEAD, or --ci')
  const diffArgs = range || ['--cached']
  const files = git('diff', ...diffArgs, '--name-only', '-z', '--diff-filter=ACM', '--no-renames').split('\0').filter(Boolean)
  const findings = []
  for (const file of files) {
    const patch = git('diff', ...diffArgs, '--no-ext-diff', '--no-textconv', '--no-renames', '--unified=0', '--', file)
    const blob = git('show', `${range ? range[1] : ''}:${file}`)
    const hidden = /\.(md|markdown|mdown)$/i.test(file) ? fencedLines(blob.split(/\r?\n/)) : new Set()
    const markers = new Set()
    let line = 0
    let inHunk = false
    for (const text of patch.split('\n')) {
      const hunk = text.match(/^@@ .* \+(\d+)(?:,\d+)? @@/)
      if (hunk) { line = Number(hunk[1]); inHunk = true; continue }
      if (!inHunk) continue
      if (text.startsWith('+')) {
        if (!hidden.has(line)) {
          const added = text.slice(1).replace(/\r$/, '')
          if (/^<<<<<<< /.test(added)) markers.add('start')
          if (/^=======$/.test(added)) markers.add('middle')
          if (/^>>>>>>> /.test(added)) markers.add('end')
        }
        line++
      } else if (text.startsWith(' ')) line++
    }
    if (markers.size === 3) findings.push(file)
  }
  if (findings.length) {
    console.error(`❌ Unresolved conflict markers in added lines: ${findings.map(f => JSON.stringify(f)).join(', ')}`)
    console.error('Resolve the conflicts, remove the markers, then run git add <file> and retry the commit (or push the resolution for CI).')
    return 1
  }
  console.log('✓ No complete conflict marker set in added lines')
  return 0
}
try { process.exitCode = run() } catch (error) {
  console.error(`⚠️ Conflict marker check NOT completed; continuing (fail open): ${error.message}`)
  process.exitCode = 0
}
