import {
  accessSync, chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync,
  realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual, TextDecoder } from 'node:util'
import { codexEntry, editCodexTable, readCodexTable } from './setup-toml'

const { redact } = require('../../../hooks/lib/secret-shapes.js') as {
  redact(text: string): string | null
}

export const clients = ['claude-code', 'claude-desktop', 'codex', 'opencode'] as const
export type Client = typeof clients[number]

interface Target {
  client: Client
  file: string
  key: string
  group?: 'mcp' | 'mcpServers'
}

export class SetupError extends Error {}

export function redactOutput(text: string): string {
  return redact(text) ?? '[REDACTED]'
}

export function display(text: string): string {
  return redactOutput(text).replace(/[\x00-\x1f\x7f]/g, c => JSON.stringify(c).slice(1, -1))
}

export function clientTarget(client: Client, project: string, global: boolean): Target {
  const override = process.env.SISAAS_SETUP_HOME
  const home = override || homedir()
  const xdg = override ? join(home, '.config') : process.env.XDG_CONFIG_HOME || join(home, '.config')
  const slug = basename(project).normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'
  const key = `sisaas-${slug}`

  switch (client) {
    case 'claude-code':
      return {
        client, group: 'mcpServers', key: global ? key : 'sisaas',
        file: global ? resolve(home, '.claude.json') : join(project, '.mcp.json'),
      }
    case 'claude-desktop': {
      const folder = process.platform === 'darwin' ? join(home, 'Library', 'Application Support')
        : process.platform === 'win32' ? override || process.env.APPDATA || join(home, 'AppData', 'Roaming')
        : join(home, '.config')
      return { client, group: 'mcpServers', key, file: resolve(folder, 'Claude', 'claude_desktop_config.json') }
    }
    case 'codex':
      return { client, key, file: resolve(home, '.codex', 'config.toml') }
    case 'opencode':
      return {
        client, group: 'mcp', key: global ? key : 'sisaas',
        file: global ? resolve(xdg, 'opencode', 'opencode.json') : join(project, 'opencode.json'),
      }
  }
}

export function launcher(project: string): { launch: string[]; reason: string } {
  const windows = process.platform === 'win32'
  const args = ['mcp', '--project', project]
  const nodeLaunch = [process.execPath, resolve(__filename), ...args]
  const extensions = windows ? (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';') : ['']
  for (const dir of process.env.PATH?.split(delimiter) ?? []) {
    for (const extension of extensions) {
      const candidate = resolve(dir, `sisaas${extension}`)
      try {
        if (!statSync(candidate).isFile()) continue
        accessSync(candidate, windows ? constants.F_OK : constants.X_OK)
        // MCP clients can spawn executables directly, but npm's Windows shims require a shell.
        if (windows && !/^\.(exe|com)$/i.test(extension)) {
          return { launch: nodeLaunch, reason: "using Node and this CLI because the 'sisaas' shim on PATH requires a shell" }
        }
        return { launch: [windows ? candidate : 'sisaas', ...args], reason: "The 'sisaas' executable was found on PATH" }
      } catch { /* Try the next candidate. */ }
    }
  }
  return {
    launch: nodeLaunch,
    reason: "using Node and this CLI because 'sisaas' was not found on PATH",
  }
}

interface Snapshot {
  bytes: Buffer
  mode: number
  symlink: boolean
}

export function readConfig(file: string): Snapshot | undefined {
  let entry
  try { entry = lstatSync(file) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  const info = entry.isSymbolicLink() ? statSync(file) : entry
  if (!info.isFile()) throw new SetupError('The config path must point to a regular file.')
  return { bytes: readFileSync(file), mode: info.mode & 0o777, symlink: entry.isSymbolicLink() }
}

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new SetupError('The config and its MCP server map must be JSON objects.')
  }
  return value as Record<string, unknown>
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string') ? value : []
}

function loadEntry(target: Target, snapshot: Snapshot | undefined) {
  // Keep BOM and line endings when writing a JSON file and reject undecodable input.
  const raw = snapshot ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(snapshot.bytes) : ''
  const bom = raw.startsWith('\uFEFF') ? '\uFEFF' : ''
  const text = raw.slice(bom.length)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  if (!target.group) {
    const { owned, launch } = readCodexTable(text, target.key)
    return {
      current: owned.length > 0, launch,
      update(next?: string[]) {
        const entry = next ? codexEntry(target.key, next, eol) : ''
        // A generated table consists of three consecutive statements.
        const unchanged = owned.length === 3 &&
          text.slice(owned[0].start, owned[2].end) === entry
        return {
          text: unchanged || (!next && !owned.length) ? raw : bom + editCodexTable(text, owned, entry),
          added: entry.trimEnd(),
        }
      },
    }
  }

  const data = snapshot ? object(JSON.parse(text)) : {}
  const group = target.group
  const servers = Object.hasOwn(data, group) ? object(data[group]) : {}
  const current = Object.hasOwn(servers, target.key)
  const value = servers[target.key]
  let launch: string[] = []
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const server = object(value)
    if (group === 'mcp') launch = asStrings(server.command)
    else if (typeof server.command === 'string') launch = [server.command, ...asStrings(server.args)]
  }
  return {
    current, launch,
    update(next?: string[]) {
      let added = ''
      if (next) {
        const entry = group === 'mcp' ? { type: 'local', command: next, enabled: true }
          : { command: next[0], args: next.slice(1) }
        if (isDeepStrictEqual(entry, value)) return { text: raw, added }
        added = JSON.stringify({ [target.key]: entry }, null, 2).split('\n').slice(1, -1).join('\n')
        servers[target.key] = entry
        data[group] = servers
      } else {
        if (!current) return { text: raw, added }
        delete servers[target.key]
      }
      return { text: bom + JSON.stringify(data, null, 2).replace(/\n/g, eol) + eol, added }
    },
  }
}

function launchProject(launch: string[]): string | undefined {
  const index = launch.indexOf('--project')
  if (index > 1 && launch[index - 1] === 'mcp' && launch[index + 1]) return resolve(launch[index + 1])
}

function sameProject(configured: string | undefined, project: string): boolean {
  if (!configured) return false
  if (configured === project) return true
  try { return realpathSync.native(configured) === realpathSync.native(project) } catch { return false }
}

export function registration(target: Target, project: string): 'registered' | 'not registered' | 'unreadable' {
  try {
    const entry = loadEntry(target, readConfig(target.file))
    return sameProject(launchProject(entry.launch), project) ? 'registered' : 'not registered'
  } catch { return 'unreadable' }
}

export function planEdit(target: Target, project: string, snapshot: Snapshot | undefined, launch?: string[]) {
  let entry
  try { entry = loadEntry(target, snapshot) } catch {
    throw new SetupError('Check the MCP configuration syntax and use a dedicated server table or object.')
  }
  const registeredProject = launchProject(entry.launch)
  if (target.key !== 'sisaas' && registeredProject && !sameProject(registeredProject, project)) {
    throw new SetupError('This registration name belongs to another project. Choose a distinct project directory name.')
  }
  if ((launch ?? [project]).some(arg => redact(arg) !== arg || arg.includes('${'))) {
    throw new SetupError('Use a project and CLI path without credential-shaped text or variable references.')
  }

  const { text, added } = entry.update(launch)
  const next = Buffer.from(text, 'utf8')
  if (snapshot ? next.equals(snapshot.bytes) : next.length === 0) return undefined
  return { next, added, replacing: entry.current }
}

function writeBackup(file: string, bytes: Buffer): string {
  const now = Date.now()
  // Each snapshot has a timestamp, even when add and remove run in the same second.
  for (let offset = 0; ; offset += 1000) {
    const timestamp = new Date(now + offset).toISOString().slice(0, 19).replace(/[-:]/g, '')
    const backup = `${file}.sisaas-backup-${timestamp}`
    let fd: number
    try { fd = openSync(backup, 'wx', 0o600) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      throw error
    }
    try {
      writeFileSync(fd, bytes)
    } catch (error) {
      closeSync(fd)
      unlinkSync(backup)
      throw error
    }
    closeSync(fd)
    return backup
  }
}

function verifyUnchanged(file: string, snapshot: Snapshot | undefined): void {
  const current = readConfig(file)
  if (current?.symlink) throw new SetupError('Edit the symlink target directly or use a regular config file.')
  if (snapshot?.mode !== current?.mode || (snapshot && !current?.bytes.equals(snapshot.bytes))) {
    throw new SetupError('The config changed during setup. Re-run setup to apply the edit to the latest version.')
  }
}

export function saveConfig(file: string, snapshot: Snapshot | undefined, next: Buffer): void {
  mkdirSync(dirname(file), { recursive: true })
  const lock = `${file}.sisaas-setup-lock`
  const temp = `${file}.sisaas-tmp-${randomUUID()}`
  try { mkdirSync(lock) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new SetupError('Setup is already editing this config. Retry once it finishes. If interrupted, remove the stale .sisaas-setup-lock directory.')
    }
    throw error
  }
  try {
    verifyUnchanged(file, snapshot)
    if (snapshot) console.log(`Snapshot saved to ${display(writeBackup(file, snapshot.bytes))}`)
    writeFileSync(temp, next, { flag: 'wx', mode: 0o600 })
    if (snapshot) chmodSync(temp, snapshot.mode)
    verifyUnchanged(file, snapshot)
    renameSync(temp, file)
  } finally {
    try { unlinkSync(temp) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    } finally {
      // Only this process can own the lock directory.
      rmdirSync(lock)
    }
  }
}
