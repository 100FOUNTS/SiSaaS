#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const cli = path.resolve(__dirname, '../cli/dist/index.js')
assert.ok(fs.existsSync(cli), 'Build the CLI before running this check.')
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-setup-')))
const project = path.join(tmp, 'Client Demo')
const home = path.join(tmp, 'setup-home')
const emptyPath = path.join(tmp, 'empty-path')
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
const env = {
  ...process.env, HOME: path.join(tmp, 'ignored-home'), USERPROFILE: path.join(tmp, 'ignored-home'),
  APPDATA: path.join(tmp, 'ignored-appdata'), XDG_CONFIG_HOME: path.join(tmp, 'ignored-xdg'),
  SISAAS_SETUP_HOME: home, PATH: emptyPath,
}
const desktopDir = process.platform === 'darwin' ? 'Library/Application Support/Claude'
  : process.platform === 'win32' ? 'Claude' : '.config/Claude'
const slug = 'sisaas-client-demo'
const launch = [process.execPath, cli, 'mcp', '--project', project]
const json = data => JSON.stringify(data, null, 2) + '\n'
const codexEntry = (cmd, key = slug) => [
  `[mcp_servers.${key}]`, `command = ${JSON.stringify(cmd[0])}`,
  `args = [${cmd.slice(1).map(value => JSON.stringify(value)).join(', ')}]`, '',
].join('\r\n')
const read = file => fs.readFileSync(file, 'utf8')
const backups = file => !fs.existsSync(path.dirname(file)) ? [] : fs.readdirSync(path.dirname(file))
  .filter(name => name.startsWith(path.basename(file) + '.sisaas-backup-'))
  .map(name => path.join(path.dirname(file), name))

function call(args, { cwd = tmp, searchPath = emptyPath, status = 0 } = {}) {
  const run = spawnSync(process.execPath, [cli, ...args], {
    cwd, env: { ...env, PATH: searchPath }, encoding: 'utf8',
  })
  const output = run.stdout + run.stderr
  assert.equal(run.status, status, output)
  return output
}

const desktop = path.join(home, desktopDir, 'claude_desktop_config.json')
const codex = path.join(home, '.codex/config.toml')
const claude = path.join(project, '.mcp.json')
const opencode = path.join(project, 'opencode.json')
const toml = [
  '# Preferences', 'model  = "example" # keep this style', 'notes = """',
  `[mcp_servers.${slug}]`, '"""', '', '[mcp_servers.other]',
  "command = 'other'", 'args = [', '  "[not a table]", # keep', ']', '',
  '# A trailing comment', '',
].join('\r\n')
const other = { command: 'other', args: ['--read-only'], env: { SERVICE_TOKEN: '${SERVICE_TOKEN}' } }
const cases = [
  ['claude-code', claude, 'mcpServers', 'sisaas'],
  ['claude-desktop', desktop, 'mcpServers', slug],
  ['codex', codex],
  ['opencode', opencode, 'mcp', 'sisaas'],
]
const setup = (agent, ...flags) => call(['setup', ...(agent ? [agent] : []), '--project', 'Client Demo', ...flags])
function snapshotTree(dir = tmp) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name)
    return entry.isDirectory() ? [[file], ...snapshotTree(file)] : [[file, read(file)]]
  })
}

try {
  fs.mkdirSync(project)
  fs.mkdirSync(emptyPath)
  const initial = snapshotTree()
  const list = setup(null, '--list')
  for (const [agent, file] of cases) {
    const line = list.split('\n').find(line => line.includes(agent) && line.includes(file))
    assert.match(line ?? '', /not registered/)
  }
  assert.deepEqual(snapshotTree(), initial, 'list must be read-only')

  for (const [agent, file, group, key] of cases) {
    const entry = agent === 'opencode' ? { type: 'local', command: launch, enabled: true }
      : { command: launch[0], args: launch.slice(1) }
    const original = group ? json({ before: ['keep'], [group]: { other }, after: true }) : toml
    const withEntry = group ? json({ before: ['keep'], [group]: { other, [key]: entry }, after: true })
      : toml + codexEntry(launch)
    const verifyEntry = () => {
      if (group) assert.deepEqual(JSON.parse(read(file))[group][key], entry)
      else assert.ok(read(file).trimEnd().endsWith(codexEntry(launch).trimEnd().replace(/\r\n/g, "\n")))
    }

    const beforePreview = snapshotTree()
    assert.match(setup(agent, '--dry-run'), /^\+.*(?:sisaas|command)/m)
    assert.deepEqual(snapshotTree(), beforePreview, `${agent} preview must create no directories or files`)
    assert.match(setup(agent), /Node.*not found.*PATH/i)
    verifyEntry()
    const fresh = snapshotTree()
    setup(agent)
    assert.deepEqual(snapshotTree(), fresh, `${agent} repeat must be byte-identical and make no backup`)
    assert.equal(backups(file).length, 0, `${agent} fresh file needs no backup`)

    put(file, original)
    const beforeEdit = snapshotTree()
    setup(agent, '--dry-run')
    assert.deepEqual(snapshotTree(), beforeEdit, `${agent} preview must not write a snapshot`)
    const added = setup(agent)
    assert.ok(read(file) === withEntry, `${agent} preserves unrelated configuration bytes`)
    const [backup] = backups(file)
    assert.equal(backups(file).length, 1)
    assert.match(backup, /\.sisaas-backup-\d{8}T\d{6}$/)
    assert.ok(added.includes(backup), `${agent} reports the snapshot path`)
    assert.ok(read(backup) === original, `${agent} snapshot contains exactly the previous bytes`)
    if (process.platform !== 'win32') assert.equal(fs.statSync(backup).mode & 0o777, 0o600)

    const afterEdit = snapshotTree()
    setup(agent)
    assert.deepEqual(snapshotTree(), afterEdit, `${agent} repeat skips writes and snapshots`)
    assert.match(setup(agent, '--remove', '--dry-run'), /^-.*sisaas/m)
    assert.deepEqual(snapshotTree(), afterEdit, `${agent} removal preview is read-only`)
    setup(agent, '--remove')
    assert.ok(read(file) === original, `${agent} removal restores the original config`)
    assert.equal(backups(file).length, 2)
    const afterRemoval = snapshotTree()
    setup(agent, '--remove')
    assert.deepEqual(snapshotTree(), afterRemoval, `${agent} removal repeat skips writes and snapshots`)
    setup(agent)
  }

  const registered = snapshotTree()
  const updated = setup(null, '--list')
  const doctor = call(['doctor'], { cwd: project }).split('\n').find(line => line.includes('MCP clients'))
  for (const [agent, file] of cases) {
    const row = updated.split('\n').find(line => line.includes(agent) && line.includes(file))
    assert.match(row ?? '', /\bregistered\b/)
    assert.doesNotMatch(row, /not registered/)
    assert.ok(doctor?.includes(agent), `doctor reports ${agent}`)
  }
  assert.deepEqual(snapshotTree(), registered, 'list and doctor remain read-only with entries')

  if (process.platform !== 'win32') {
    const alias = path.join(tmp, 'alias', 'Client Demo')
    fs.mkdirSync(path.dirname(alias))
    fs.symlinkSync(project, alias, 'dir')
    const row = call(['setup', '--list', '--project', alias]).split('\n').find(line => line.includes('claude-desktop'))
    assert.match(row ?? '', /\(registered\)/, 'a project path alias resolves to the same registration')
    fs.unlinkSync(alias)
  }

  const bin = path.join(tmp, 'bin')
  const executable = path.join(bin, process.platform === 'win32' ? 'sisaas.cmd' : 'sisaas')
  put(executable, 'This file must never be executed by setup.')
  fs.chmodSync(executable, 0o755)
  const onPath = call(['setup', 'claude-code', '--project', project], { searchPath: bin })
  const entry = JSON.parse(read(claude)).mcpServers.sisaas
  if (process.platform === 'win32') {
    assert.match(onPath, /Node.*sisaas.*shim.*PATH.*shell/i)
    assert.deepEqual(entry, { command: launch[0], args: launch.slice(1) })
    const run = spawnSync(entry.command, [entry.args[0], '--version'], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stdout.trim(), require('../cli/package.json').version)
  } else {
    assert.match(onPath, /sisaas.*found.*PATH/)
    assert.deepEqual(entry, { command: 'sisaas', args: launch.slice(2) })
  }

  for (const [agent, file] of [
    ['claude-code', path.join(home, '.claude.json')],
    ['opencode', path.join(home, '.config/opencode/opencode.json')],
  ]) {
    setup(agent, '--global')
    assert.ok(read(file).includes(`"${slug}"`))
    assert.match(setup(null, '--list', '--global').split('\n').find(line => line.includes(file)) ?? '', /registered/)
    setup(agent, '--global', '--remove')
    assert.ok(!read(file).includes(`"${slug}"`))
  }

  const prefix = '[mcp_servers.other]\ncommand = "other"\n\n'
  const suffix = '# Heading for next table\n[profiles.dev]\nmodel = "example"  # preserved\n'
  put(codex, prefix + `["mcp_servers" . '${slug}'] # old\ncommand = "old"\nargs = [\n  "old",\n]\n` + suffix)
  setup('codex')
  assert.ok(read(codex).startsWith(prefix) && read(codex).endsWith(suffix))
  assert.equal(read(codex).split(slug).length - 1, 1, 'replace a quoted TOML table in place')
  setup('codex', '--remove')
  assert.equal(read(codex), prefix + suffix)

  const opaque = 'a private value with spaces'
  const token = 'ghp_' + 'a'.repeat(24)
  put(desktop, json({ mcpServers: { [slug]: { command: 'previous', env: { SECRET: opaque } } } }))
  for (const flags of [['--dry-run'], ['--dry-run', '--remove']]) {
    const preview = setup('claude-desktop', ...flags)
    assert.ok(!preview.includes(opaque), 'diff must mask existing values')
  }
  const parseError = call(['setup', 'claude-code', '--unexpected=' + token], { status: 1 })
  assert.ok(!parseError.includes(token), 'option errors must redact credential-shaped arguments')
  const secretProject = path.join(tmp, token)
  fs.mkdirSync(secretProject)
  const refused = call(['setup', 'claude-code', '--project', secretProject], { status: 1 })
  assert.ok(!refused.includes(token), 'a credential-shaped path must stay out of output')
  assert.ok(!fs.existsSync(path.join(secretProject, '.mcp.json')))
  put(claude, `{broken "${token}"`)
  const invalid = call(['setup', 'claude-code', '--project', project], { status: 1 })
  assert.ok(!invalid.includes(token) && read(claude).includes(token), 'parse errors leave files intact and never echo contents')

  const another = path.join(tmp, 'other', 'Client Demo')
  fs.mkdirSync(another, { recursive: true })
  setup('claude-desktop')
  const collision = snapshotTree()
  const elsewhere = call(['setup', '--list', '--project', another]).split('\n').find(line => line.includes('claude-desktop'))
  assert.match(elsewhere ?? '', /not registered/)
  call(['setup', 'claude-desktop', '--project', another, '--remove'], { status: 1 })
  assert.deepEqual(snapshotTree(), collision, 'a same-slug project cannot remove another project registration')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('✓ Setup registers all four MCP clients, snapshots only edits, preserves neighboring config, and lists registrations read-only.')
