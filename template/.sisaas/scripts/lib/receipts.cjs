'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { isDeepStrictEqual } = require('node:util')

const RECEIPTS_PATH = '.sisaas/receipts.jsonl'

class ReceiptLedgerError extends Error {}

function readReceiptLedger(root) {
  let text
  try {
    text = readFileSync(join(root, RECEIPTS_PATH), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { text: '', receipts: [] }
    throw new ReceiptLedgerError(`${RECEIPTS_PATH} could not be read (${error.code}).`)
  }

  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const receipts = lines.map((line, index) => {
    if (/^(?:(?:<{7,}|>{7,}|\|{7,})(?:[ \t].*)?|={7,})$/.test(line.trimEnd())) {
      throw new ReceiptLedgerError(`${RECEIPTS_PATH} has a conflict marker on line ${index + 1}. Resolve the Git merge, keeping the valid receipt lines from both branches, and retry.`)
    }
    try {
      const receipt = JSON.parse(line)
      if (typeof receipt?.story === 'string' && ['approved', 'failed', 'inconclusive'].includes(receipt.status)) {
        return receipt
      }
    } catch { /* Report the location without echoing receipt contents. */ }
    throw new ReceiptLedgerError(`${RECEIPTS_PATH} has an invalid receipt on line ${index + 1}.`)
  })
  return { text, receipts }
}

// A published migration batch can still be in state.json after an interruption or a racing read.
// Match the batch in order so two identical entries already present in legacy history survive.
function unloggedReceipts(logged, legacy) {
  if (!legacy.length) return []
  let published = 0
  for (let start = 0; start < logged.length; start++) {
    let count = 0
    while (count < legacy.length && isDeepStrictEqual(logged[start + count], legacy[count])) count++
    if (count === legacy.length) return []
    if (start + count === logged.length) published = Math.max(published, count)
  }
  return legacy.slice(published)
}

// Compare exact lines so distinct serializations are never silently merged.
function uniqueReceipts(text, published, pending = []) {
  const lines = text.split('\n')
  const seen = new Set()
  return published.concat(pending).filter((receipt, index) => {
    const line = index < published.length ? lines[index] : JSON.stringify(receipt)
    if (seen.has(line)) return false
    seen.add(line)
    return true
  })
}

function readReceipts(root, legacy = []) {
  const { text, receipts } = readReceiptLedger(root)
  const pending = unloggedReceipts(receipts, legacy ?? [])
  return uniqueReceipts(text, receipts, pending)
}

module.exports = { RECEIPTS_PATH, ReceiptLedgerError, readReceiptLedger, readReceipts, uniqueReceipts, unloggedReceipts }
