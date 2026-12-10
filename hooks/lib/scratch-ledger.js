// Scratch cleanup previously guessed ownership. Only recorded, unchanged Git identities are removable.
'use strict'
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const ledger = root => path.join(root, '.sisaas', 'scratch-ledger.jsonl')
function entries(root) {
  if (!fs.existsSync(ledger(root))) return []
  return fs.readFileSync(ledger(root), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
}
function identity(p) {
  const stat = fs.lstatSync(p)
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('not a real directory')
  if (fs.realpathSync(p) !== p || git(p, 'rev-parse', '--show-toplevel') !== p) throw Error('not a repository root')
  return { dev: stat.dev, ino: stat.ino, common: fs.realpathSync(git(p, 'rev-parse', '--path-format=absolute', '--git-common-dir')) }
}
function record(event, root = process.cwd()) {
  if (!['Bash', 'PowerShell', 'Monitor'].includes(event.tool_name || event.tool)) return
  const state = ['.sisaas/state.json', 'state.json'].map(p => path.join(root, p)).find(p => fs.existsSync(p))
  if (!state || Object.hasOwn(JSON.parse(fs.readFileSync(state)), '_fixture')) return
  const response = event.tool_response
  if (!response || response.is_error || (response.exit_code !== undefined && response.exit_code !== 0)) return
  const command = event.tool_input?.command || ''
  // Deliberately accept only literal, single git commands. Never evaluate shell text.
  if (/[\n\r;&|`$<>]/.test(command)) return
  const tokens = command.match(/"[^"\n]*"|'[^'\n]*'|[^\s"']+/g)?.map(t => t.replace(/^(['"])(.*)\1$/, '$2')) || []
  if (tokens[0] !== 'git') return
  let kind, destination
  if (tokens[1] === 'worktree' && tokens[2] === 'add') {
    const args = tokens.slice(3)
    while (args[0]?.startsWith('-')) {
      const flag = args.shift()
      if (['-b', '-B', '--reason'].includes(flag)) args.shift()
      else if (!['--detach', '--lock', '--force', '-f', '--checkout', '--no-checkout'].includes(flag)) return
    }
    kind = 'worktree'; destination = args[0]
  } else if (tokens[1] === 'clone') {
    const args = tokens.slice(2)
    while (args[0]?.startsWith('-')) {
      const flag = args.shift()
      if (['--branch', '-b', '--depth', '--origin', '-o'].includes(flag)) args.shift()
      else if (!['--local', '--no-hardlinks', '--single-branch', '--quiet', '-q'].includes(flag)) return
    }
    if (args.length !== 2) return
    kind = 'clone'; destination = args[1]
  } else return
  if (!destination) return
  const target = path.resolve(root, destination), id = identity(target)
  if (target === fs.realpathSync(root)) return
  if (kind === 'worktree' && id.common !== identity(fs.realpathSync(root)).common) return
  const prior = entries(root)
  if (prior.some(e => e.path === target && e.dev === id.dev && e.ino === id.ino)) return
  fs.mkdirSync(path.dirname(ledger(root)), { recursive: true })
  fs.appendFileSync(ledger(root), JSON.stringify({ path: target, kind, owner: event.session_id || 'unknown-session', at: new Date().toISOString(), ...id }) + '\n')
}
function clean(root) {
  return entries(root).map(entry => {
    let reason
    try {
      if (!fs.existsSync(entry.path)) reason = 'missing'
      else {
        const id = identity(entry.path), owner = fs.realpathSync(root)
        if (entry.path === owner || owner.startsWith(entry.path + path.sep) || (entry.kind === 'worktree' && entry.path === path.dirname(id.common))) reason = 'main or owner worktree'
        else if (id.dev !== entry.dev || id.ino !== entry.ino || id.common !== entry.common) reason = 'identity changed'
        else if (!['clone', 'worktree'].includes(entry.kind)) reason = 'invalid registration'
        else if (git(entry.path, 'status', '--porcelain', '--untracked-files=all', '--ignored').length) reason = 'dirty'
        else if (git(entry.path, 'submodule', 'status').length) reason = 'submodules'
        else {
          if (entry.kind === 'worktree') git(root, 'worktree', 'remove', '--', entry.path)
          else fs.rmSync(entry.path, { recursive: true })
          return { ...entry, removed: true }
        }
      }
    } catch { reason = 'unverifiable or removal failed' }
    return { ...entry, removed: false, reason, next: 'Inspect with git -C <path> status; retry sisaas scratch clean after resolving the reason.' }
  })
}
module.exports = { record, entries, clean }
