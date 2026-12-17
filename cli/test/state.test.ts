import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readProjectState, writeState } from '../src/lib/state'

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return { ...fs, openSync: vi.fn(fs.openSync) }
})

let root: string
let stateFile: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sisaas-state-'))
  mkdirSync(join(root, '.sisaas'))
  stateFile = join(root, '.sisaas', 'state.json')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

test('hydrates a minimal state without inventing provenance or review history', () => {
  writeFileSync(stateFile, '{"project":"Fixture"}')

  expect(readProjectState(root)).toMatchObject({
    project: 'Fixture',
    harness_version: '',
    current_phase: 'preflight',
    gate_mode: 'human',
    rigor: 'full',
    testing_mode: 'full',
    backlog_state: 'draft',
    gates: { definition: 'pending', transition: 'pending' },
    review_log: [],
    transition_sha: null,
  })
})

test('migrates a legacy state in place when it is saved', () => {
  const legacyFile = join(root, 'state.json')
  writeFileSync(legacyFile, JSON.stringify({
    phase_11_mode: 'semi',
    gate_mode: 'supervised',
    rigor: 'normal',
    current_phase: 4.5,
    gates: { phase_03: 'approved', transition_harness_2: 'pending' },
    mvp_backlog_frozen: true,
  }))

  const state = readProjectState(root)
  expect(state).toMatchObject({
    implementation_mode: 'semi',
    build_shape: 'per-story',
    gate_mode: 'human',
    rigor: 'full',
    current_phase: 'design',
    gates: { definition: 'approved', design: 'pending', transition: 'pending' },
    backlog_state: 'frozen',
    mvp_backlog_frozen: true,
  })
  writeState(state, root)
  expect(JSON.parse(readFileSync(legacyFile, 'utf8'))).not.toHaveProperty('phase_11_mode')
  expect(existsSync(stateFile)).toBe(false)
})

test('round-trips an updated snapshot and leaves no temporary file', () => {
  writeFileSync(stateFile, '{}')
  const state = readProjectState(root)
  state.project = 'Fixture v2'
  state.backlog_state = 'reconciled'
  state.gates.definition = 'approved'

  writeState(state, root)

  expect(readProjectState(root)).toEqual(state)
  expect(existsSync(stateFile + '.tmp')).toBe(false)
})

test('preserves the prior snapshot if staging the replacement fails', () => {
  const original = '{"project":"Before"}'
  writeFileSync(stateFile, original)
  const state = readProjectState(root)
  // Windows directory modes cannot force a staging failure.
  const failure = Object.assign(new Error('Cannot create staging file'), { code: 'EACCES' })
  vi.mocked(openSync).mockImplementationOnce(() => { throw failure })
  state.project = 'After'

  expect(() => writeState(state, root)).toThrow(failure)
  expect(readFileSync(stateFile, 'utf8')).toBe(original)
})
