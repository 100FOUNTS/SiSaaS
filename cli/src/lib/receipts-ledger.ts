import { randomUUID } from 'node:crypto'
import {
  closeSync, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { StoryReceipt } from './state'

const { RECEIPTS_PATH, ReceiptLedgerError, readReceiptLedger, readReceipts, uniqueReceipts, unloggedReceipts } =
  require('../../../template/.sisaas/scripts/lib/receipts.cjs') as {
    RECEIPTS_PATH: string
    ReceiptLedgerError: typeof Error
    readReceiptLedger(root: string): { text: string; receipts: StoryReceipt[] }
    readReceipts(root: string, legacy?: StoryReceipt[]): StoryReceipt[]
    uniqueReceipts(text: string, published: StoryReceipt[], pending: StoryReceipt[]): StoryReceipt[]
    unloggedReceipts(logged: StoryReceipt[], legacy: StoryReceipt[]): StoryReceipt[]
  }

export { RECEIPTS_PATH, ReceiptLedgerError, readReceipts }

function removeEmptyLock(lock: string): void {
  try {
    rmdirSync(lock)
  } catch (error) {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  }
}

function recoverLock(lock: string): void {
  let entries: string[]
  try {
    entries = readdirSync(lock)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  for (const owner of entries) {
    const pid = /^(\d+)-/.exec(owner)
    if (!pid) continue
    try {
      process.kill(Number(pid[1]), 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') rmSync(join(lock, owner), { force: true })
    }
  }
  // An acquired lock always contains its owner. This cannot remove a new writer's lock.
  removeEmptyLock(lock)
}

export function withReceiptLock<T>(root: string, write: () => T): T {
  const lock = join(root, RECEIPTS_PATH) + '.lock'
  mkdirSync(dirname(lock), { recursive: true })
  const staging = mkdtempSync(lock + '.')
  const owner = `${process.pid}-${basename(staging)}`
  const wait = new Int32Array(new SharedArrayBuffer(4))
  const deadline = Date.now() + 5000
  try {
    // Like the project log, serialize writers with a directory lock. Publish the owner
    // with the directory so recovery cannot mistake a paused writer for an abandoned lock.
    writeFileSync(join(staging, owner), '', { mode: 0o600 })
    for (;;) {
      try {
        renameSync(staging, lock)
        break
      } catch (error) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
        if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${RECEIPTS_PATH}. Retry the SiSaaS command.`)
        recoverLock(lock)
        Atomics.wait(wait, 0, 0, 10)
      }
    }
    try {
      return write()
    } finally {
      unlinkSync(join(lock, owner))
      removeEmptyLock(lock)
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

function syncDirectory(dir: string): void {
  if (process.platform === 'win32') return
  const fd = openSync(dir, 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}

export function replaceAtomically(file: string, text: string, mode = 0o666): void {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    const fd = openSync(temp, 'wx', mode)
    try {
      writeFileSync(fd, text)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, file)
    // Persist the rename before a legacy state write can remove the other copy.
    syncDirectory(dirname(file))
  } finally {
    rmSync(temp, { force: true })
  }
}

export function publishReceipts(root: string, legacy: StoryReceipt[], added: StoryReceipt[] = []): StoryReceipt[] {
  const { text, receipts } = readReceiptLedger(root)
  const pending = unloggedReceipts(receipts, legacy).concat(added)
  const file = join(root, RECEIPTS_PATH)
  if (pending.length) {
    // Keep the exact published prefix. A rename exposes either the old file or complete new lines.
    const separator = text && !text.endsWith('\n') ? '\n' : ''
    const lines = pending.map(receipt => JSON.stringify(receipt) + '\n').join('')
    replaceAtomically(file, text + separator + lines, 0o600)
  } else if (legacy.length) {
    // The previous writer may have stopped between publishing and syncing the rename.
    syncDirectory(dirname(file))
  }
  return uniqueReceipts(text, receipts, pending)
}
