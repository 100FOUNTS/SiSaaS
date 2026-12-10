import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'

// Bundle the hook's redactor so this also works in a CLI-only installation.
const { redact } = require('../../../hooks/lib/secret-shapes.js') as { redact: (text: string) => string | null }

export const ACTIVITY_LIMIT = 20
const GUARD_DUPLICATE_WINDOW_MS = 2_000

interface GuardBlock {
  ts: string
  hook: string
  tool: string
  reason: string
  target: string
}

interface Delegation {
  ts: string
  subagent_type: string
  description: string
  model?: string
}

const logsDir = (root: string) => join(root, '.sisaas', 'logs')
const seenFile = (dir: string) => join(dir, 'guard-blocks.seen')

function readOptional(file: string): string {
  try { return readFileSync(file, 'utf8') } catch { return '' }
}

function readEntries<T>(file: string, parse: (row: Record<string, unknown>, ts: string) => T | null): T[] {
  const entries: T[] = []
  for (const line of readOptional(file).split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      const row = JSON.parse(line)
      if (typeof row?.ts !== 'string' || !Number.isFinite(Date.parse(row.ts))) continue
      const entry = parse(row, row.ts)
      if (entry !== null) entries.push(entry)
    } catch { /* A corrupt or partially appended line does not invalidate the rest. */ }
  }
  return entries
}

const safeText = (value: unknown) => typeof value === 'string' ? redact(value) : null

export function readGuardBlocks(root: string, limit = ACTIVITY_LIMIT) {
  const dir = logsDir(root)
  // The plugin hook and the project's copy can both record one tool refusal.
  // Keep the first event so acknowledgement still refers to when the refusal occurred.
  const lastByToolTarget = new Map<string, number>()
  const entries = readEntries<GuardBlock>(join(dir, 'guard-blocks.jsonl'), (row, ts) => {
    const hook = safeText(row.hook), tool = safeText(row.tool)
    const reason = safeText(row.reason), target = safeText(row.target)
    return hook && tool && reason !== null && target !== null ? { ts, hook, tool, reason, target } : null
  }).filter(({ hook, tool, target, ts }) => {
    const key = JSON.stringify([hook, tool, target])
    const time = Date.parse(ts)
    const last = lastByToolTarget.get(key)
    if (last !== undefined && Math.abs(time - last) <= GUARD_DUPLICATE_WINDOW_MS) return false
    lastByToolTarget.set(key, time)
    return true
  })
  const seen = Date.parse(readOptional(seenFile(dir)).trim())
  const byHook = new Map<string, number>()
  let unacknowledged = 0
  for (const entry of entries) {
    if (Number.isFinite(seen) && Date.parse(entry.ts) <= seen) continue
    unacknowledged++
    byHook.set(entry.hook, (byHook.get(entry.hook) ?? 0) + 1)
  }
  return { recent: entries.slice(-limit), unacknowledged, byHook }
}

export function readDelegations(root: string, limit = ACTIVITY_LIMIT): Delegation[] {
  return readEntries<Delegation>(join(logsDir(root), 'delegations.jsonl'), (row, ts) => {
    const subagent_type = safeText(row.subagent_type), description = safeText(row.description)
    const model = row.model === undefined ? undefined : safeText(row.model)
    if (!subagent_type || description === null || model === null) return null
    return { ts, subagent_type, description, ...(model === undefined ? {} : { model }) }
  }).slice(-limit)
}

export function acknowledgeGuardBlocks(root: string): string {
  const dir = logsDir(root)
  mkdirSync(dir, { recursive: true })
  const temporary = mkdtempSync(join(dir, '.guard-blocks-seen-'))
  try {
    const seen = new Date().toISOString()
    const file = join(temporary, 'seen')
    writeFileSync(file, seen + '\n')
    renameSync(file, seenFile(dir))
    return seen
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}
