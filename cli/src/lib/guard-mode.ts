import {
  closeSync, constants, existsSync, fstatSync, ftruncateSync, lstatSync, mkdirSync,
  openSync, renameSync, rmdirSync, rmSync, writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { statePath } from './layout'

export type GuardMode = 'normal' | 'light' | 'off'
export interface GuardModeSettings {
  mode: GuardMode
  reason: string
  set_at: string | null
  disabled: string[]
  disabled_reasons?: Record<string, string>
}

interface GuardModeRead {
  settings: GuardModeSettings
  unreadable: boolean
}

// Bundle the hook reader so the CLI and installed copies use the same policy.
export const { MODE_FILE, MODE_LOG, MODE_MAX_BYTES, MODES, FLOOR, CONFIGURABLE, readGuardMode, describeGuardMode } =
  require('../../../hooks/lib/guard-mode.js') as {
    MODE_FILE: string
    MODE_LOG: string
    MODE_MAX_BYTES: number
    MODES: GuardMode[]
    FLOOR: string[]
    CONFIGURABLE: string[]
    readGuardMode: (root: string) => GuardModeRead
    describeGuardMode: (result: GuardModeRead) => string
  }

const { logText } = require('../../../hooks/lib/project-log.js') as { logText: (text: string) => string }

export class GuardModeError extends Error {}

export function updateGuardMode(root: string, change: (current: GuardModeSettings) => GuardModeSettings) {
  if (!existsSync(statePath(root))) {
    throw new GuardModeError('Run the command from a SiSaaS project directory.')
  }
  const file = join(root, MODE_FILE)
  const marker = dirname(file)
  mkdirSync(marker, { recursive: true, mode: 0o700 })
  if (!lstatSync(marker).isDirectory()) throw new GuardModeError('Use a project with a real .sisaas directory.')
  const lock = file + '.lock'
  try {
    mkdirSync(lock, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    throw new GuardModeError('A guard mode change is locked. Retry once the other command finishes. If it was interrupted, remove the .sisaas/guard-mode.json.lock directory and retry.')
  }
  const temporary = join(lock, 'pending.json')
  try {
    const changed = change(readGuardMode(root).settings)
    const ts = new Date().toISOString()
    const reason = logText(changed.reason)
    const { mode, disabled } = changed
    const reasons = changed.disabled_reasons
    const saved = {
      mode, reason, set_at: ts, disabled,
      ...(reasons && { disabled_reasons: Object.fromEntries(disabled
        .filter(name => Object.hasOwn(reasons, name))
        .map(name => [name, logText(reasons[name])])) }),
    }
    const content = JSON.stringify(saved, null, 2) + '\n'
    if (Buffer.byteLength(content) > MODE_MAX_BYTES) {
      throw new GuardModeError('Supply a shorter --reason so the guard settings fit in the control file.')
    }
    writeFileSync(temporary, content, { flag: 'wx', mode: 0o600 })

    // Serialize the read/modify/write and audit append. If publication fails,
    // roll back the audit line while still holding the lock.
    const log = join(root, MODE_LOG)
    const logs = dirname(log)
    mkdirSync(logs, { recursive: true, mode: 0o700 })
    if (!lstatSync(logs).isDirectory()) throw new Error('Expected a project log directory.')
    const entry = lstatSync(log, { throwIfNoEntry: false })
    if (entry && !entry.isFile()) throw new Error('Expected a regular audit file.')
    const fd = openSync(log, constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY |
      constants.O_NONBLOCK | (constants.O_NOFOLLOW || 0), 0o600)
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile()) throw new Error('Expected a regular audit file.')
      try {
        const { set_at: _setAt, ...settings } = saved
        const sha256 = createHash('sha256').update(content).digest('hex')
        writeFileSync(fd, JSON.stringify({ ts, ...settings, sha256 }) + '\n')
        renameSync(temporary, file)
      } catch (error) {
        ftruncateSync(fd, stat.size)
        throw error
      }
    } finally {
      closeSync(fd)
    }
    return saved
  } finally {
    rmSync(temporary, { force: true })
    rmdirSync(lock)
  }
}
