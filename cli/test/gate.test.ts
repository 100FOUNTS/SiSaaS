import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { approveGate, rejectGate } from '../src/commands/gate'
import { skipPhase } from '../src/commands/phase'
import { readProjectState } from '../src/lib/state'

let root: string
const log = vi.fn()

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sisaas-gate-'))
  mkdirSync(join(root, '.sisaas', 'progress'), { recursive: true })
  writeFileSync(join(root, '.sisaas', 'state.json'), JSON.stringify({
    gate_mode: 'auto',
    current_phase: 'definition',
    backlog_state: 'reconciled',
  }))
  writeFileSync(join(root, '.sisaas', 'progress', 'history.md'), '# History\n')
  log.mockClear()
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test('human approval seals the phase document and advances the current phase once', () => {
  const document = 'docs/strategy/Project Definition.md'
  const contents = '# Project Definition\n'
  mkdirSync(join(root, 'docs', 'strategy'), { recursive: true })
  writeFileSync(join(root, document), contents)
  const context = { root, state: readProjectState(root), log }
  const approval = { phase: 'definition', reason: 'Reviewed the scope' }

  expect(approveGate(approval, context)).toBe('approved')
  const saved = readProjectState(root)
  expect(saved.gates.definition).toBe('approved')
  expect(saved.current_phase).toBe('architecture')
  expect(saved.gate_log).toEqual([expect.objectContaining({
    phase: 'definition',
    approved_at: expect.any(String),
    approved_by: expect.any(String),
    reason: approval.reason,
    sha256: { [document]: createHash('sha256').update(contents).digest('hex') },
  })])
  expect(approveGate(approval, { ...context, state: saved })).toBe('unchanged')
  expect(readProjectState(root).gate_log).toHaveLength(1)
})

test('rejection persists the reason as a correction and in progress history', () => {
  const reason = 'The definition needs a clear buyer'

  expect(rejectGate({ phase: 'definition', reason }, { root, state: readProjectState(root), log })).toBe('rejected')
  const saved = readProjectState(root)
  expect(saved.gates.definition).toBe('needs_revision')
  expect(saved.current_phase).toBe('definition')
  expect(saved.gate_log).toEqual([])
  expect(saved.correction_log).toEqual([expect.objectContaining({
    phase: 'definition', category: 'gate-rejection', pattern: 'definition', what: reason,
  })])
  expect(readFileSync(join(root, '.sisaas', 'progress', 'history.md'), 'utf8')).toContain(reason)
})

test.each(['definition', 'refinement', 'transition'])('refuses agent approval of %s in auto mode', phase => {
  const state = readProjectState(root)

  expect(approveGate({ phase, byAgent: true, reason: 'Reviewed the evidence' }, { root, state, log })).toBe('refused')
  expect(log.mock.calls.flat().join('\n')).toContain('cannot be approved by an agent')
  expect(state.gates[phase]).toBe('pending')
  expect(readProjectState(root).gate_log).toEqual([])
})

test('human transition approval records the crossing and freezes the backlog', () => {
  const reason = 'Ready to build'
  expect(approveGate({ phase: 'transition', reason }, { root, state: readProjectState(root), log })).toBe('approved')

  expect(readProjectState(root)).toMatchObject({
    gates: { transition: 'approved' },
    backlog_state: 'frozen',
    mvp_backlog_frozen: true,
    mvp_backlog_frozen_at: expect.any(String),
    gate_log: [expect.objectContaining({ phase: 'transition', reason, sha256: {} })],
  })
})

test.each(['definition', 'refinement'] as const)('phase skip leaves the %s gate pending', phase => {
  const state = readProjectState(root)
  state.current_phase = phase

  expect(skipPhase(state, phase, 'phase skip')).toBe(false)
  expect(state.gates[phase]).toBe('pending')
  expect(state.current_phase).toBe(phase)
  expect(state.gate_log).toEqual([])
})
