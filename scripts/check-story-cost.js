#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const vm = require('node:vm')
const { CLI, distProblem } = require('./lib/cli-surface')

assert.ok(!distProblem(), distProblem()?.join('\n'))

const hook = path.resolve(__dirname, '../hooks/track-token-usage.js')
const shipped = path.resolve(__dirname, '../cli/template/.claude/hooks/track-token-usage.js')
const costs = { 'S-001': 45794, 'S-002': 1200, _unattributed: 314 }
const stories = [
  { story_id: 'S-001', title: 'First story', status: 'in_progress' },
  { id: 'S-002', title: 'Second story', status: 'done' },
  { id: 'S-003', title: 'Third story', status: 'pending' },
]

function project(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-story-cost-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  fs.mkdirSync(path.join(cwd, '.sisaas'))
  fs.mkdirSync(path.join(cwd, 'specs'))
  const state = path.join(cwd, '.sisaas', 'state.json')
  return {
    cwd,
    writeState: value => fs.writeFileSync(state, JSON.stringify(value)),
    readState: () => JSON.parse(fs.readFileSync(state, 'utf8')),
    featureList: value => fs.writeFileSync(path.join(cwd, 'specs', 'feature_list.json'), value),
    cli: (...args) => execFileSync(process.execPath, [CLI, ...args], {
      cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' },
    }),
  }
}

const turns = [
  { type: 'assistant', message: { usage: {
    input_tokens: 21000, output_tokens: 20000, cache_creation_input_tokens: 4794,
    cache_read_input_tokens: 1000000,
  } } },
  { type: 'user', message: { usage: { input_tokens: 1000000 } } },
].map(turn => JSON.stringify(turn)).join('\n') + '\n'

for (const [label, phase, list, expected, script = hook] of [
  ['a single in-progress story with a legacy id', 'implementation', '\uFEFF' + JSON.stringify({ features: stories }), { 'S-001': 45794 }],
  ['two in-progress stories', 'implementation', JSON.stringify(stories.map(s => ({ ...s, status: 'in_progress' })).slice(0, 2)), { _unattributed: 45794 }],
  ['no in-progress story in a later phase', 'growth', JSON.stringify({ stories: stories.slice(1) }), { _unattributed: 45794 }],
  ['the shipped hook on a legacy build phase', 14, JSON.stringify([{ id: 'S-004', status: 'in_progress' }]), { 'S-004': 45794 }, shipped],
  ['Strategy phase', 'viability', JSON.stringify({ stories }), undefined],
  ['invalid JSON', 'implementation', '{', { _unattributed: 45794 }],
  ['invalid feature list shape', 'implementation', '{"stories":{}}', { _unattributed: 45794 }],
  ['missing feature list', 'implementation', undefined, { _unattributed: 45794 }],
]) {
  test(`hook accounts for ${label}`, t => {
    const p = project(t)
    const key = `phase_${phase}`
    p.writeState({ current_phase: phase, token_usage: { [key]: 3, phase_preflight: 7 } })
    if (list !== undefined) p.featureList(list)
    const transcript = path.join(p.cwd, 'transcript.jsonl')
    fs.writeFileSync(transcript, turns)
    const runHook = () => {
      const out = execFileSync(process.execPath, [script], {
        cwd: p.cwd, encoding: 'utf8', input: JSON.stringify({ transcript_path: transcript }),
      })
      assert.equal(out, '')
    }
    runHook()
    const first = p.readState()
    assert.deepEqual(first.token_usage, { [key]: 45797, phase_preflight: 7 })
    assert.deepEqual(first.token_usage_by_story, expected)
    runHook()
    assert.deepEqual(p.readState(), first, 'The cursor prevents recounting a turn')
    fs.appendFileSync(transcript, turns)
    runHook()
    const second = p.readState()
    assert.deepEqual(second.token_usage, { [key]: 91591, phase_preflight: 7 })
    assert.deepEqual(second.token_usage_by_story,
      expected && Object.fromEntries(Object.entries(expected).map(([id, total]) => [id, total * 2])))
  })
}

function cliProject(t) {
  const p = project(t)
  p.featureList(JSON.stringify({ stories }))
  p.writeState({ current_phase: 'implementation', token_usage: { phase_implementation: 473000 },
    token_usage_by_story: costs })
  return p
}

test('story list displays measured tokens for active and completed stories', t => {
  const output = cliProject(t).cli('story', 'list')
  assert.match(output, /S-001[^\n]*45\.8k tok/)
  assert.match(output, /S-002[^\n]*1\.2k tok/)
})

test('cost displays story tokens separately from phase totals in Build', t => {
  const p = cliProject(t)
  const output = p.cli('cost')
  assert.match(output, /implementation\s+473,000/)
  assert.match(output, /Tokens per story/)
  assert.match(output, /S-001[^\n]*45\.8k tok/)
  assert.match(output, /Unattributed[^\n]*314 tok/)
  p.writeState({ ...p.readState(), current_phase: 'viability' })
  assert.doesNotMatch(p.cli('cost'), /Tokens per story/)
})

test('status JSON advertises and exports story token totals', t => {
  const p = cliProject(t)
  const status = JSON.parse(p.cli('status', '--json'))
  assert.ok(status.capabilities.includes('story_cost'))
  assert.deepEqual(status.stories.tokens_by_story, costs)
  const state = p.readState()
  delete state.token_usage_by_story
  p.writeState(state)
  assert.deepEqual(JSON.parse(p.cli('status', '--json')).stories.tokens_by_story, {})
})

test('panel Build API exposes measured and unknown tokens with the legacy cost field', t => {
  const p = cliProject(t)
  // Exercise the built request handler without requiring permission to bind a socket.
  const preload = path.join(p.cwd, 'mock-http.js')
  fs.writeFileSync(preload, `
    require('node:crypto').randomBytes = size => Buffer.alloc(size)
    require('node:http').createServer = handle => ({
      on() {},
      address() { return { port: 12345 } },
      listen() {
        const headers = { host: '127.0.0.1:12345', 'x-sisaas-token': '0'.repeat(64) }
        handle({ method: 'GET', url: '/api/build', headers, resume() {} }, {
          writeHead(status) { require('node:assert/strict').equal(status, 200) },
          end(body) { process.stdout.write(body) },
        })
      },
    })
  `)
  const output = execFileSync(process.execPath, ['--require', preload, CLI, 'panel', '--no-open'],
    { cwd: p.cwd, encoding: 'utf8' })
  const payload = JSON.parse(output.trim().split('\n').at(-1))
  assert.deepEqual(payload.stories.map(({ id, tokens, cost_usd }) => ({ id, tokens, cost_usd })), [
    { id: 'S-001', tokens: 45794, cost_usd: null },
    { id: 'S-002', tokens: 1200, cost_usd: null },
    { id: 'S-003', tokens: null, cost_usd: null },
  ])
  assert.equal(payload.unattributed_tokens, 314)
})

test('panel renders story tokens, unknown costs and unattributed tokens as text', () => {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.textContent = '' }
    addEventListener() {}
    setAttribute() {}
    appendChild(child) { this.children.push(child) }
    get firstChild() { return this.children[0] }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1) }
    set innerHTML(_) { assert.fail('Panel data must be rendered with textContent') }
  }
  const elements = new Map()
  const document = {
    createElement: tag => new Element(tag),
    createTextNode: text => Object.assign(new Element('#text'), { textContent: text }),
    addEventListener() {},
    querySelectorAll: () => [],
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element(id))
      return elements.get(id)
    },
  }
  const html = fs.readFileSync(path.join(path.dirname(CLI), 'panel/index.html'), 'utf8')
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
    .replace('  // ---------- boot ----------', '  globalThis.render = renderBuild;')
  const sandbox = { document, setInterval() {} }
  vm.runInNewContext(script, sandbox)
  const build = { stories: [
    { id: 'S-001', tokens: 45794, cost_usd: null },
    { id: 'S-002', tokens: null, cost_usd: null },
  ], unattributed_tokens: 314 }
  sandbox.render(build)
  const table = elements.get('stories')
  const cells = (element, tag) => [
    ...(element.tag === tag ? [element.textContent] : []),
    ...element.children.flatMap(child => cells(child, tag)),
  ]
  const rowCosts = () => cells(table, 'td').filter((_, i) => i % 6 === 5)
  assert.deepEqual(rowCosts(), ['45.8k tok', '—'])
  assert.deepEqual(cells(table, 'p'), ['Tokens sin atribuir: 314 tok'])
  sandbox.render({ ...build, unattributed_tokens: 0 })
  assert.deepEqual(cells(table, 'p'), [])
})
