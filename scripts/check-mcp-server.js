#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createInterface } = require('node:readline')
const { CLI, distProblem } = require('./lib/cli-surface')

const hello = protocolVersion => ({ protocolVersion, capabilities: {}, clientInfo: { name: 'check', version: '1' } })
const documentPath = 'docs/operations/Environment Setup.md'
const phases = ['preflight', 'intake', 'market', 'definition', 'architecture', 'design',
  'legal', 'backlog', 'marketing', 'business', 'refinement', 'viability']

async function session(project, env, check) {
  const child = spawn(process.execPath, [CLI, 'mcp', '--project', project], { env })
  const closed = once(child, 'close')
  const timer = setTimeout(() => child.kill(), 30_000)
  child.stdin.on('error', () => {})
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  const lines = createInterface({ input: child.stdout })
  const replies = lines[Symbol.asyncIterator]()
  let id = 0
  const send = value => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n')
  const receive = async () => {
    const next = await replies.next()
    assert.ok(!next.done, 'MCP exited without a response: ' + stderr.trim())
    const reply = JSON.parse(next.value)
    assert.equal(reply.jsonrpc, '2.0')
    return reply
  }
  const request = async (method, params) => {
    const requestId = ++id
    send({ id: requestId, method, params })
    const reply = await receive()
    assert.equal(reply.id, requestId)
    return reply
  }
  const result = async (...args) => {
    const reply = await request(...args)
    assert.equal(reply.error, undefined, JSON.stringify(reply.error))
    return reply.result
  }
  const tool = async (name, args = {}, refusal) => {
    const response = await result('tools/call', { name: 'sisaas_' + name, arguments: args })
    assert.equal(response.content[0].type, 'text')
    const data = JSON.parse(response.content[0].text)
    if (refusal) {
      assert.equal(response.isError, true)
      assert.match(data.error, refusal)
    } else {
      assert.ok(!response.isError, JSON.stringify(data))
    }
    return data
  }
  try {
    await check({ child, send, receive, request, result, tool })
    child.stdin.end()
    assert.equal((await replies.next()).done, true, 'Unexpected stdout after the last response')
    assert.equal((await closed)[0], 0, stderr)
    assert.equal(stderr, '')
  } finally {
    clearTimeout(timer)
    lines.close()
    child.kill()
    await closed
  }
}

async function main() {
  const problem = distProblem()
  assert.ok(!problem, problem?.join('\n'))
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-mcp-'))
  const project = path.join(tmp, 'project')
  const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, XDG_CONFIG_HOME: tmp,
    GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' }
  const cli = (cwd, ...args) => execFileSync(process.execPath, [CLI, ...args], { cwd, env, encoding: 'utf8' })
  try {
    cli(tmp, 'init', 'project', '--skip-git', '--no-gh')
    cli(project, 'ask', 'add', '--id', 'first-customer', '--phase', 'preflight', '--closable-by', 'founder', '--question', 'Who is the first customer?')
    const document = path.join(project, documentPath)
    const statePath = path.join(project, '.sisaas/state.json')
    const commentsPath = path.join(project, '.sisaas/comments.jsonl')
    const setState = update => {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
      update(state)
      fs.writeFileSync(statePath, JSON.stringify(state))
    }
    const original = '# Setup\n\nRepeated.\n\nRepeated.\n\n- First\n- Second\n\n```text\n\ncode\n```\n\n| Item |\n| --- |\n| A |\n'
    fs.mkdirSync(path.dirname(document), { recursive: true })
    fs.writeFileSync(document, original)

    for (const version of ['2025-06-18', '2024-11-05', 'unsupported']) {
      await session(project, env, async ({ result }) => {
        assert.equal((await result('initialize', hello(version))).protocolVersion,
          version === 'unsupported' ? '2025-06-18' : version)
      })
    }

    await session(project, env, async ({ child, send, receive, request, result, tool }) => {
      const init = await result('initialize', hello('2025-03-26'))
      assert.equal(init.protocolVersion, '2025-03-26')
      assert.equal(init.serverInfo.name, 'sisaas')
      assert.match(init.instructions, /sisaas_write_document/)
      assert.ok(init.capabilities.tools && init.capabilities.prompts)
      send({ method: 'notifications/initialized' })
      assert.deepEqual(await result('ping'), {})

      const { tools } = await result('tools/list')
      const names = ['status', 'phase_instructions', 'list_documents', 'read_document', 'write_document',
        'list_comments', 'add_comment', 'resolve_comment', 'list_questions', 'answer_question', 'pending_gates']
      assert.deepEqual(tools.map(item => item.name).sort(), names.map(name => 'sisaas_' + name).sort())
      for (const item of tools) {
        assert.doesNotMatch(item.name + ' ' + item.description, /approve|sign\b|reject/i)
        assert.equal(item.inputSchema.type, 'object')
      }
      assert.deepEqual(await tool('status'), JSON.parse(cli(project, 'status', '--json')))
      const { prompts } = await result('prompts/list')
      assert.deepEqual(prompts.map(prompt => prompt.name), phases)
      const instructions = await tool('phase_instructions')
      assert.equal(instructions.phase, 'preflight')
      assert.ok(instructions.instructions.includes('ss-preflight'))
      for (const { name } of prompts) {
        const prompt = await result('prompts/get', { name })
        const source = fs.readFileSync(path.join(__dirname, '../agents', 'ss-' + name + '.md'), 'utf8')
        assert.ok(prompt.messages[0].content.text.includes(source.trim()))
        if (name === 'preflight') assert.equal(prompt.messages[0].content.text, instructions.instructions)
      }
      assert.equal((await request('prompts/get', { name: 'implementation' })).error.code, -32602)
      const docs = await tool('list_documents')
      assert.ok(docs.some(doc => doc.path === documentPath && doc.phase === 'preflight' && doc.title === 'Setup'))
      const [gate, ...otherGates] = await tool('pending_gates')
      const { blockers, ...gateDetails } = gate
      assert.deepEqual(otherGates, [])
      assert.deepEqual(gateDetails, {
        gate: 'preflight', phase: 'preflight', always_human: false, ready: false,
        phrase_approve: 'apruebo preflight', phrase_reject: 'rechazo preflight',
      })
      assert.ok(blockers.some(blocker => /criteria not evaluated/.test(blocker)))
      fs.writeFileSync(path.join(project, '.sisaas/CHECKPOINTS.md'), '## preflight — Pre-flight\n- [x] Setup exists\n')
      assert.equal((await tool('pending_gates'))[0].ready, true)
      assert.equal((await request('tools/call', { name: 'sisaas_read_document', arguments: { path: 7 } })).error.code, -32602)

      const doc = await tool('read_document', { path: documentPath })
      assert.equal(doc.title, 'Setup')
      assert.deepEqual(doc.paragraphs.map(p => p.kind), ['heading', 'text', 'text', 'list', 'code', 'table'])
      assert.equal(doc.paragraphs[0].level, 1)
      const paragraphId = doc.paragraphs[1].id
      assert.match(paragraphId, /^p-[0-9a-f]{10}$/)
      assert.equal(doc.paragraphs[2].id, paragraphId + '-2')
      const comment = await tool('add_comment', { path: documentPath, paragraph_id: paragraphId, text: 'Please confirm.' })
      assert.equal(comment.author, 'mcp')
      assert.equal(comment.resolved, false)
      assert.deepEqual(await tool('list_comments', { path: documentPath }), [comment])
      const firstEvent = fs.readFileSync(commentsPath, 'utf8')
      await tool('resolve_comment', { id: comment.id })
      assert.deepEqual(await tool('list_comments'), [{ ...comment, resolved: true }])
      const events = fs.readFileSync(commentsPath, 'utf8')
      assert.ok(events.startsWith(firstEvent) && events.trimEnd().split('\n').length === 2)

      const questions = await tool('list_questions')
      assert.deepEqual(questions.map(question => question.id), ['first-customer'])
      await tool('answer_question', { id: questions[0].id, answer: 'A workshop' })
      const recorded = JSON.parse(cli(project, 'ask', 'list', '--json'))
      assert.equal(recorded[0].status, 'answered')
      assert.equal(recorded[0].answer, 'A workshop')
      assert.deepEqual(await tool('list_questions'), recorded)

      const write = (p, content, refusal) => tool('write_document', { path: p, content }, refusal)
      const changed = 'An unrelated paragraph.\n\n' + original
      if (process.platform !== 'win32') fs.chmodSync(document, 0o600)
      await write(documentPath, changed)
      assert.equal(fs.readFileSync(document, 'utf8'), changed)
      if (process.platform !== 'win32') assert.equal(fs.statSync(document).mode & 0o777, 0o600)
      assert.equal((await tool('read_document', { path: documentPath })).paragraphs[2].id, paragraphId)
      await write('docs/strategy/PRD.md', 'Forbidden', /current phase/i)
      await tool('read_document', { path: '../outside.md' }, /Strategy document/i)
      await write('docs/operations/../../state.json', 'Forbidden', /Strategy document/i)
      const outside = path.join(tmp, 'outside.md')
      fs.writeFileSync(outside, 'Outside')
      fs.unlinkSync(document)
      fs.symlinkSync(outside, document, 'file')
      await tool('read_document', { path: documentPath }, /symbolic link/i)
      await write(documentPath, 'Forbidden', /symbolic link/i)
      assert.equal(fs.readFileSync(outside, 'utf8'), 'Outside')
      fs.unlinkSync(document)
      await write(documentPath, changed)

      cli(project, 'freeze', 'add', 'docs/operations')
      await write(documentPath, 'Forbidden', /frozen/i)
      cli(project, 'freeze', 'remove', 'docs/operations')
      setState(state => { state.gates.preflight = 'approved' })
      await write(documentPath, 'Forbidden', /already approved/i)
      setState(state => { state.harness = 'build'; state.gates.preflight = 'pending' })
      await write(documentPath, 'Forbidden', /Construcción runs in Claude Code/)
      await tool('resolve_comment', { id: comment.id }, /Construcción runs in Claude Code/)
      await tool('add_comment', { path: documentPath, paragraph_id: paragraphId, text: 'Forbidden' }, /Construcción runs in Claude Code/)
      await tool('answer_question', { id: questions[0].id, answer: 'Forbidden' }, /Construcción runs in Claude Code/)
      assert.equal((await tool('list_questions'))[0].answer, 'A workshop')
      assert.deepEqual(await tool('phase_instructions'), instructions)
      assert.equal((await tool('read_document', { path: documentPath })).title, 'Setup')
      assert.equal(fs.readFileSync(document, 'utf8'), changed)

      setState(state => {
        delete state.harness
        for (const phase of phases) state.gates[phase] = 'approved'
        state.current_phase = 'implementation'
      })
      const [crossing] = await tool('pending_gates')
      assert.equal(crossing.gate, 'transition')
      assert.equal(crossing.phase, 'viability')
      assert.equal(crossing.always_human, true)
      await tool('phase_instructions', {}, /no current Strategy phase/i)
      await write('docs/strategy/Viability Assessment.md', 'Forbidden', /current phase/i)
      setState(state => { state.gates.transition = 'approved' })
      assert.deepEqual(await tool('pending_gates'), [])
      await write(documentPath, 'Forbidden', /Construcción runs in Claude Code/)

      child.stdin.write('{malformed\n')
      const parseError = await receive()
      assert.equal(parseError.id, null)
      assert.equal(parseError.error.code, -32700)
      send({ id: true, method: 'ping' })
      assert.equal((await receive()).error.code, -32600)
      assert.equal((await request('unknown')).error.code, -32601)
      assert.equal((await request('tools/call', { name: 'sisaas_approve_gate' })).error.code, -32602)
      assert.deepEqual(await result('ping'), {})
    })
    console.log('MCP stdio session, Strategy data, and write boundaries passed')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
