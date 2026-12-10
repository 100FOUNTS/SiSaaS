import { expect, test } from 'vitest'
import { classify, reviewDue, SLICE_BUDGET_LINES } from '../src/lib/risk'
import type { ClassifyInput, DiffEntry } from '../src/lib/risk'

function change(path: string, overrides: Partial<DiffEntry> = {}): DiffEntry {
  return {
    path, status: 'M', oldMode: '100644', newMode: '100644',
    oldBlob: path + ':before', newBlob: path + ':after', added: 1, deleted: 1, ...overrides,
  }
}

function assess(entries: DiffEntry[], blobs = new Map<string, Buffer>(), overrides: Partial<ClassifyInput> = {}) {
  const added: ClassifyInput['added'] = new Map()
  for (const entry of entries) {
    if (!entry.added) continue
    const text = blobs.get(entry.newBlob)?.toString().trimEnd().split('\n') ?? ['fixture content']
    added.set(entry.path, {
      hunks: [[1, entry.added]],
      lines: Array.from({ length: entry.added }, (_, i) => ({ n: i + 1, text: text[i] ?? 'fixture content' })),
    })
  }
  return classify({
    entries, added, riskPaths: [],
    blob: sha => blobs.get(sha) ?? null,
    size: sha => blobs.get(sha)?.length ?? null,
    ...overrides,
  })
}

test('a large passive document does not outrank a small authentication edit', () => {
  const doc = change('specs/AUTH-02/design.md', { deleted: 5000 })
  const blobs = new Map([[doc.newBlob, Buffer.from('# Design notes\n')]])

  expect(assess([doc], blobs)).toMatchObject({ tier: 'passive', changed_lines: 5001, high: [] })
  expect(assess([doc, change('src/auth/session.ts')], blobs)).toMatchObject({
    tier: 'high',
    high: [expect.objectContaining({ code: 'hot_path', signal: 'auth', path: 'src/auth/session.ts' })],
  })
})

test('retains the risk of the old path when a sensitive file is renamed', () => {
  const entry = change('src/handler.ts', { status: 'R', oldPath: 'src/auth/handler.ts', added: 0, deleted: 0 })

  expect(assess([entry])).toMatchObject({
    tier: 'high',
    high: [expect.objectContaining({ code: 'hot_path', path: entry.oldPath })],
  })
})

test('a submodule pointer named like a document cannot be passive', () => {
  const doc = change('docs/design.md', { oldMode: '160000', newMode: '160000' })
  const blobs = new Map([[doc.newBlob, Buffer.from('Valid UTF-8 bytes\n')]])

  expect(assess([doc], blobs)).toMatchObject({
    tier: 'medium',
    medium: [expect.objectContaining({ detail: expect.stringContaining('submodule pointer') })],
  })
})

test('an exhausted scan budget cannot yield a passive verdict', () => {
  const doc = change('docs/design.md')
  const blobs = new Map([[doc.newBlob, Buffer.from('# Design notes\n')]])

  expect(assess([doc], blobs, { capBytes: 1 })).toMatchObject({
    tier: 'medium', medium: [expect.objectContaining({ code: 'scan_limit' })],
  })
})

test('a weakened auth test is medium but due even below the line budget', () => {
  const entry = change('src/auth/session.test.ts')
  const blobs = new Map([
    [entry.oldBlob, Buffer.from("test('session', () => expect(session()).toBe(true))")],
    [entry.newBlob, Buffer.from("test.skip('session', () => {})")],
  ])

  const result = assess([entry], blobs)
  expect(result).toMatchObject({
    tier: 'medium',
    high: [],
    tests_touched: [expect.objectContaining({
      assertions_before: 1, assertions_after: 0, skips_added: 1, weakened: true,
    })],
  })
  expect(reviewDue(result.tier, result.tests_touched, result.changed_lines, false))
    .toEqual({ due: true, reason: 'test_weakened' })
})

test('only authored lines count toward the inclusive medium review budget', () => {
  const beforeBudget = change('src/widget.ts', { added: SLICE_BUDGET_LINES - 2 })
  const atBudget = change('src/widget.ts', { added: SLICE_BUDGET_LINES - 1 })
  const lock = change('package-lock.json', { added: 1000, deleted: 1000 })
  const under = assess([beforeBudget, lock])
  const at = assess([atBudget, lock])

  expect(under).toMatchObject({ tier: 'medium', changed_lines: SLICE_BUDGET_LINES - 1 })
  expect(reviewDue(under.tier, under.tests_touched, under.changed_lines, false))
    .toEqual({ due: false, reason: 'under_budget' })
  expect(reviewDue(at.tier, at.tests_touched, at.changed_lines, false))
    .toEqual({ due: true, reason: 'slice_budget_reached' })
})
