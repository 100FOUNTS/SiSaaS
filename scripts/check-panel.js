#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { createInterface } = require('node:readline')
const { CLI, distProblem } = require('./lib/cli-surface')

const docPath = 'docs/operations/Environment Setup.md'
const csp = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'"

async function withPanel(root, env, check, terminal = true) {
  const args = [CLI, 'panel', '--port', '0', '--project', root, '--no-open']
  const child = terminal
    ? spawn('python3', [path.join(__dirname, 'lib', 'pty.py'), process.execPath, ...args], { env })
    : spawn(process.execPath, args, { env })
  const closed = once(child, 'close')
  const timeout = setTimeout(() => child.kill(), 30_000)
  const output = createInterface({ input: child.stdout })
  const lines = output[Symbol.asyncIterator]()
  let stderr = '', stdout = ''
  child.stdout.setEncoding('utf8').on('data', data => { stdout += data })
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data })
  try {
    let origin, token
    let line = await lines.next()
    while (!line.done) {
      const url = line.value.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=([a-f0-9]{64})/)
      if (url) {
        origin = new URL(url[0]).origin
        token = url[1]
        break
      }
      line = await lines.next()
    }
    assert.ok(token, 'Panel did not print its loopback URL. ' + stderr.trim())
    const code = terminal ? /^Signing code: ([A-Z2-9]{6})$/.exec((await lines.next()).value)?.[1] : undefined
    if (terminal) assert.ok(code, 'The founder terminal did not receive a signing code')

    async function request(endpoint, { status = 200, auth = true, headers, body } = {}) {
      const post = body !== undefined
      const data = post ? JSON.stringify(body) : undefined
      const result = await new Promise((resolve, reject) => {
        const req = http.request(origin + endpoint, {
          method: post ? 'POST' : 'GET',
          headers: {
            ...(auth ? { 'X-SiSaaS-Token': token } : {}),
            ...(post ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), Origin: origin } : {}),
            ...headers,
          },
        }, res => {
          let text = ''
          res.setEncoding('utf8').on('data', chunk => { text += chunk })
          res.on('error', reject)
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
        })
        req.setTimeout(5000, () => req.destroy(new Error('Panel request timed out')))
        req.on('error', reject)
        req.end(data)
      })
      assert.equal(result.status, status, endpoint.split('?')[0])
      assert.equal(result.headers['content-security-policy'], csp)
      assert.equal(result.headers['x-content-type-options'], 'nosniff')
      assert.equal(result.headers['referrer-policy'], 'no-referrer')
      assert.equal(result.headers['cache-control'], 'no-store')
      assert.equal(result.headers['x-frame-options'], 'DENY')
      assert.ok(!result.text.includes(token), 'Response contained the session token')
      if (endpoint.startsWith('/api/')) {
        assert.match(result.headers['content-type'], /^application\/json\b/)
        const parsed = JSON.parse(result.text)
        if (status >= 400) assert.equal(typeof parsed.error, 'string')
        return parsed
      }
      return result.text
    }

    await check({
      request, token, lines, code,
      sign: (gate, phrase, value = code, decision = 'approve', note) =>
        ({ gate, decision, phrase, code: value, ...(note ? { note } : {}) }),
    })
  } finally {
    clearTimeout(timeout)
    output.close()
    child.kill()
    await closed
    if (!terminal) assert.ok(!stdout.includes('Signing code:'), 'A non-TTY panel printed a signing code')
  }
}

async function main() {
  const stale = distProblem()
  assert.ok(!stale, stale?.join('\n'))
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-panel-'))
  const project = path.join(tmp, 'project')
  const control = path.join(tmp, 'control')
  const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, XDG_CONFIG_HOME: tmp,
    GIT_CONFIG_NOSYSTEM: '1', NO_COLOR: '1' }
  const cli = (cwd, args, extra) => execFileSync(process.execPath, [CLI, ...args],
    { cwd, env, encoding: 'utf8', ...extra })
  const write = (p, value) => {
    fs.mkdirSync(path.dirname(p), { recursive: true })
    fs.writeFileSync(p, typeof value === 'string' ? value : JSON.stringify(value))
  }
  const statePath = path.join('.sisaas', 'state.json')
  const readState = root => JSON.parse(fs.readFileSync(path.join(root, statePath), 'utf8'))
  try {
    cli(tmp, ['init', 'project', '--skip-git', '--no-gh'])
    cli(project, ['ask', 'add', '--id', 'buyer', '--phase', 'preflight', '--closable-by', 'founder',
      '--question', 'Who buys first?'])
    write(path.join(project, docPath), '# Environment Setup\n\nA paragraph.\n')
    write(path.join(project, '.sisaas', 'CHECKPOINTS.md'), '## preflight\n\n- [x] Verified the environment\n')
    write(path.join(project, 'specs', 'feature_list.json'), {
      features: [{ story_id: 'S-001', title: 'First story', status: 'in_progress' },
        { id: 'S-002', title: 'Second story', status: 'done' }],
    })
    const state = readState(project)
    state.receipts = [{ story: 'S-002', status: 'approved', sealed_at: '2026-12-09T01:00:00.000Z' }]
    state.token_usage_by_story = { 'S-001': 45794, _unattributed: 314 }
    write(path.join(project, statePath), state)
    const guard = { ts: '2026-12-09T01:00:00.000Z', hook: 'check-freeze', tool: 'Write', reason: 'Frozen', target: 'src/a.ts' }
    write(path.join(project, '.sisaas', 'logs', 'guard-blocks.jsonl'), JSON.stringify(guard) + '\n')
    const delegation = { ts: guard.ts, subagent_type: 'ss-reviewer', description: 'Review', model: 'test-model' }
    write(path.join(project, '.sisaas', 'logs', 'delegations.jsonl'), JSON.stringify(delegation) + '\n')

    const preset = 'ABC234'
    const supportUrl = 'https://example.test/support'
    await withPanel(project, { ...env, NODE_ENV: 'test', SISAAS_PANEL_TEST_CODE: preset, SISAAS_SUPPORT_URL: '' }, async ({ request, sign }) => {
      assert.equal((await request('/api/gates')).signing, 'disabled')
      assert.equal((await request('/api/status')).support_url, null)
      await request('/api/sign', { status: 403, body: sign('preflight', 'apruebo preflight', preset) })
      assert.equal(readState(project).gates.preflight, 'pending')
    }, false)

    await withPanel(project, { ...env, SISAAS_SUPPORT_URL: supportUrl }, async ({ request, token, code, sign }) => {
      assert.match(await request('/', { status: 401, auth: false }), /abrí el enlace que imprimió sisaas panel/)
      const doc = '/api/doc?path=' + encodeURIComponent(docPath)
      for (const endpoint of ['/api/status', '/api/docs', doc, '/api/questions', '/api/gates', '/api/build']) {
        await request(endpoint, { status: 401, auth: false })
      }
      await request('/api/sign', { status: 401, auth: false, body: {} })
      await request('/api/status?t=' + token, { status: 401, auth: false })
      await request('/api/status', { status: 403, headers: { Host: 'example.test' } })
      await request('/api/status', { status: 403, headers: { 'Sec-Fetch-Site': 'cross-site' } })
      await request('/api/answer', { status: 403, headers: { Origin: 'https://example.test' }, body: {} })
      const html = await request('/?t=' + token, { auth: false })
      assert.equal(html === fs.readFileSync(path.join(path.dirname(CLI), 'panel/index.html'), 'utf8'), true,
        'Panel served the built HTML')
      assert.deepEqual(await request('/api/status'), {
        ...JSON.parse(cli(project, ['status', '--json'])), support_url: supportUrl,
      })
      const { docs } = await request('/api/docs')
      assert.ok(docs.some(d => d.path === docPath && d.title === 'Environment Setup' && d.phase === 'preflight'))
      let document = await request(doc)
      assert.equal(document.title, 'Environment Setup')
      assert.equal(document.path, docPath)
      assert.deepEqual(document.comments, [])
      const paragraph = document.paragraphs.find(p => p.kind === 'text' && p.text === 'A paragraph.')
      assert.equal(typeof paragraph.id, 'string')
      await request('/api/doc?path=..%2F.sisaas%2Fstate.json', { status: 400 })
      await request('/api/comment', { status: 400, body: { path: docPath, paragraph_id: paragraph.id, text: 'x'.repeat(65536) } })
      const { ok, comment } = await request('/api/comment', { body: { path: docPath, paragraph_id: paragraph.id, text: 'Clarify this.' } })
      assert.equal(ok, true)
      assert.equal(comment.author, 'panel')
      assert.equal(comment.paragraph_id, paragraph.id)
      assert.equal(comment.resolved, false)
      assert.deepEqual((await request(doc)).comments, [comment])
      assert.deepEqual(await request('/api/comment/resolve', { body: { id: comment.id } }), { ok: true })
      document = await request(doc)
      assert.deepEqual(document.comments, [{ ...comment, resolved: true }])
      const input = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'sisaas_list_comments', arguments: { path: docPath } } }) + '\n'
      const mcp = JSON.parse(cli(tmp, ['mcp', '--project', project], { input }))
      assert.deepEqual(JSON.parse(mcp.result.content[0].text), document.comments)

      assert.deepEqual((await request('/api/questions')).questions, [{
        id: 'buyer', asked_by: 'preflight', title: 'Who buys first?', body: '', found: '', days_open: 0,
      }])
      assert.deepEqual(await request('/api/answer', { body: { id: 'buyer', answer: 'Local shops.' } }), { ok: true })
      assert.deepEqual(await request('/api/questions'), { questions: [] })
      assert.equal(JSON.parse(cli(project, ['ask', 'list', '--json'])).find(q => q.id === 'buyer').answer, 'Local shops.')
      assert.deepEqual(await request('/api/build'), {
        stories: [
          { id: 'S-001', title: 'First story', status: 'in_progress', review: null, receipt: false, tokens: 45794, cost_usd: null },
          { id: 'S-002', title: 'Second story', status: 'done', review: 'approved', receipt: true, tokens: null, cost_usd: null },
        ],
        unattributed_tokens: 314,
        guard_blocks: [guard],
        delegations: [{ ts: delegation.ts, subagent_type: delegation.subagent_type, description: delegation.description }],
      })

      const gates = await request('/api/gates')
      assert.deepEqual(gates, { signing: 'enabled', pending: [{
        gate: 'preflight', phase: 'preflight', always_human: false, ready: true, blockers: [],
        phrase_approve: 'apruebo preflight', phrase_reject: 'rechazo preflight',
      }] })
      assert.ok(!JSON.stringify(gates).includes(code))
      await request('/api/sign', { status: 403, body: sign('preflight', 'Apruebo preflight') })
      await request('/api/sign', { status: 403, body: sign('preflight', 'apruebo preflight', '000000') })
      fs.cpSync(project, control, { recursive: true })
      cli(control, ['gate', 'approve', '--phase', 'preflight'])
      assert.deepEqual(await request('/api/sign', { body: sign('preflight', ' apruebo preflight ') }),
        { ok: true, gate: 'preflight', decision: 'approve' })
      const expected = readState(control)
      const actual = readState(project)
      assert.equal(actual.gates.preflight, 'approved')
      const signed = actual.gate_log.at(-1)
      assert.equal(signed.reason, 'signed in panel')
      assert.ok(Number.isFinite(Date.parse(signed.approved_at)))
      delete signed.reason
      signed.approved_at = expected.gate_log.at(-1).approved_at
      assert.deepEqual(actual, expected)
      await request('/api/sign', { status: 403, body: sign('intake', 'apruebo intake') })
    })

    await withPanel(project, env, async ({ request, lines, code, sign }) => {
      const blocked = (await request('/api/gates')).pending[0]
      assert.equal(blocked.gate, 'intake')
      assert.equal(blocked.ready, false)
      const refusal = await request('/api/sign', { status: 409, body: sign('intake', 'apruebo intake') })
      assert.ok(blocked.blockers.every(b => refusal.error.includes(b)))
      for (let i = 0; i < 5; i++) {
        await request('/api/sign', { status: 403, body: sign('intake', 'rechazo intake', '000000', 'reject') })
      }
      assert.match((await lines.next()).value, /locked.*restart/i)
      await request('/api/sign', { status: 403, body: sign('intake', 'rechazo intake', code, 'reject') })
    })

    await withPanel(project, env, async ({ request, code, sign }) => {
      assert.deepEqual(await request('/api/sign', { body: sign('intake', 'rechazo intake', code, 'reject', 'More evidence') }),
        { ok: true, gate: 'intake', decision: 'reject' })
      const state = readState(project)
      assert.equal(state.gates.intake, 'needs_revision')
      assert.equal(state.correction_log.at(-1).what, 'signed in panel — More evidence')
    })

    const crossing = readState(project)
    crossing.current_phase = 'implementation'
    crossing.backlog_state = 'reconciled'
    for (const gate of Object.keys(crossing.gates)) crossing.gates[gate] = 'approved'
    crossing.gates.transition = 'pending'
    crossing.gates.implementation = 'pending'
    write(path.join(project, statePath), crossing)
    write(path.join(project, '.sisaas', 'CHECKPOINTS.md'), '## Transition Gate\n\n- [x] Reviewed the crossing\n')
    await withPanel(project, env, async ({ request, code, sign }) => {
      const [pending] = (await request('/api/gates')).pending
      assert.equal(pending.gate, 'transition')
      assert.equal(pending.always_human, true)
      assert.equal(pending.ready, true)
      await request('/api/sign', { body: sign('transition', 'apruebo transition') })
      const state = readState(project)
      assert.equal(state.gates.transition, 'approved')
      assert.equal(state.backlog_state, 'frozen')
      assert.equal(state.gate_log.at(-1).phase, 'transition')
      assert.equal(state.gate_log.at(-1).reason, 'signed in panel')
    })
    console.log('Panel check passed · static bundle, loopback auth, API, shared mutations, and signing')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
