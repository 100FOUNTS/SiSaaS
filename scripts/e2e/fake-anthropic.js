#!/usr/bin/env node
// A fake Anthropic Messages API — the model replaced by a script, everything else real.
//
// Every SiSaaS hook is tested by piping a crafted JSON event into the script. That proves the
// script's logic, not that Claude Code loads hooks/hooks.json, matches the tool, runs the hook,
// honours exit 2 and hands the message back to the model. gentle-ai solved the same problem the
// same way ("keep the agent real and replace only its reasoning"): a local HTTP server impersonates
// the model API and returns a scripted sequence of turns. This is that server; the runner that
// drives the real `claude` binary against it is scripts/check-e2e-claude.js.
//
// What it answers (2026-10-04, against Claude Code 2.1.289 — the shapes are what that version was
// SEEN to send, recorded in the runner's header, not what any document promised):
//
//   POST /v1/messages              a MAIN turn (the request carries the session's tool list —
//                                  `tools` naming Write or Read) gets the next scripted turn; the
//                                  turn index is the number of assistant messages already in the
//                                  request, so a retried or duplicated request is served the SAME
//                                  turn instead of skipping one. Anything else (no tools: a title,
//                                  a summary, a small-model side request) gets a short text
//                                  `end_turn`. `stream: true` → SSE, otherwise one JSON message.
//   POST /v1/messages/count_tokens {"input_tokens": 10}
//   GET  /v1/models                a one-model list
//   HEAD / GET anything else       200 — connectivity probes
//   CONNECT host:port, or an       REFUSED (403) and logged as `external`: the runner points
//   absolute-form proxy request    HTTPS_PROXY/HTTP_PROXY here, so a request that tried to leave
//                                  the machine is a line in the log instead of a silent success.
//
// Every request is logged (method, url, headers with credentials redacted, the FULL body) to an
// in-memory array and, when `logFile` is given, as one JSONL line — the secret journey greps every
// body for a planted value, so nothing may be truncated.
//
// A script is an array of turns: { tool: { name, input } } | { text }.
//
// Usage (by hand, for experiments):
//   node scripts/e2e/fake-anthropic.js --script turns.json --log requests.jsonl [--port 0]
// prints `listening http://127.0.0.1:<port>` and serves until killed.

'use strict'
const http = require('http')
const fs = require('fs')

const REDACT = /^(x-api-key|authorization|proxy-authorization|cookie)$/i

function redactHeaders(h) {
  const out = {}
  for (const [k, v] of Object.entries(h || {})) out[k] = REDACT.test(k) ? '<redacted>' : v
  return out
}

/** A request is a main-loop turn when it carries the session's tool list. */
function isMainTurn(body) {
  return !!(body && Array.isArray(body.tools) &&
    body.tools.some(t => t && (t.name === 'Write' || t.name === 'Read')))
}

/** The turn to serve: one per assistant message already in the conversation. */
function turnIndex(body) {
  return (Array.isArray(body.messages) ? body.messages : []).filter(m => m && m.role === 'assistant').length
}

function toolUseId(index) {
  // The real ids are `toolu_01` + 22 base62 characters; keep the shape, make it traceable.
  return 'toolu_01' + ('E2E' + String(index).padStart(4, '0') + 'ScriptedTurnFake').slice(0, 22)
}

/** The content blocks and stop reason of one turn. */
function turnContent(turn, index) {
  if (turn && turn.tool) {
    return {
      blocks: [{ type: 'tool_use', id: toolUseId(index), name: turn.tool.name, input: turn.tool.input || {} }],
      stop: 'tool_use',
    }
  }
  return { blocks: [{ type: 'text', text: String((turn && turn.text) || 'Done.') }], stop: 'end_turn' }
}

function sse(res, events) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    'connection': 'keep-alive',
    'request-id': 'req_e2e_fake',
  })
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
  res.end()
}

function streamEvents(model, msgId, blocks, stop) {
  const events = [{
    type: 'message_start',
    message: {
      id: msgId, type: 'message', role: 'assistant', model, content: [],
      stop_reason: null, stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    },
  }, { type: 'ping' }]
  blocks.forEach((b, i) => {
    if (b.type === 'tool_use') {
      events.push({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } })
      events.push({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } })
    } else {
      events.push({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } })
      events.push({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: b.text } })
    }
    events.push({ type: 'content_block_stop', index: i })
  })
  events.push({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 12 } })
  events.push({ type: 'message_stop' })
  return events
}

function json(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, { 'content-type': 'application/json', 'request-id': 'req_e2e_fake' })
  res.end(body)
}

/**
 * Starts the server on 127.0.0.1 and an ephemeral port.
 * @param {{ script?: Array, logFile?: string, port?: number }} opts
 * @returns {Promise<{ port: number, baseUrl: string, requests: object[], served: object[], close: () => Promise<void> }>}
 */
function startFakeAnthropic({ script = [], logFile = null, port = 0 } = {}) {
  const requests = []   // every request, in arrival order
  const served = []     // every MAIN turn served: { seq, index, overrun, kind }
  let seq = 0
  let msgN = 0

  const record = (entry) => {
    entry.seq = ++seq
    entry.at = new Date().toISOString()
    requests.push(entry)
    if (logFile) fs.appendFileSync(logFile, JSON.stringify(entry) + '\n')
    return entry
  }

  const server = http.createServer((req, res) => {
    const chunks = []
    req.on('data', c => chunks.push(c))
    req.on('error', () => { try { res.destroy() } catch { /* gone */ } })
    req.on('end', () => {
      const bodyText = Buffer.concat(chunks).toString('utf8')
      const url = req.url || '/'
      const entry = { method: req.method, url, headers: redactHeaders(req.headers), body: bodyText, kind: 'unknown' }

      // An absolute-form URL is a proxy request for another host: refuse it, loudly.
      if (/^[a-z]+:\/\//i.test(url)) {
        entry.kind = 'external'
        record(entry)
        return json(res, 403, { type: 'error', error: { type: 'forbidden', message: 'e2e: no request may leave this machine' } })
      }

      const pathOnly = url.split('?')[0]
      try {
        if (req.method === 'POST' && pathOnly === '/v1/messages/count_tokens') {
          entry.kind = 'count_tokens'
          record(entry)
          return json(res, 200, { input_tokens: 10 })
        }
        if (req.method === 'POST' && pathOnly === '/v1/messages') {
          let body = null
          try { body = JSON.parse(bodyText) } catch { /* below */ }
          if (!body) {
            entry.kind = 'unparseable'
            record(entry)
            return json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'e2e: body is not JSON' } })
          }
          const model = body.model || 'claude-e2e-fake'
          const msgId = `msg_e2e_${String(++msgN).padStart(4, '0')}`
          let blocks
          let stop
          if (isMainTurn(body)) {
            const index = turnIndex(body)
            const overrun = index >= script.length
            entry.kind = 'main'
            entry.turn = index
            entry.overrun = overrun
            ;({ blocks, stop } = overrun
              ? { blocks: [{ type: 'text', text: 'e2e: script exhausted' }], stop: 'end_turn' }
              : turnContent(script[index], index))
            record(entry)
            served.push({ seq: entry.seq, index, overrun })
          } else {
            entry.kind = 'side'
            blocks = [{ type: 'text', text: 'OK' }]
            stop = 'end_turn'
            record(entry)
          }
          if (body.stream) return sse(res, streamEvents(model, msgId, blocks, stop))
          return json(res, 200, {
            id: msgId, type: 'message', role: 'assistant', model, content: blocks,
            stop_reason: stop, stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 12, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
          })
        }
        if (req.method === 'GET' && pathOnly === '/v1/models') {
          entry.kind = 'models'
          record(entry)
          return json(res, 200, {
            data: [{ type: 'model', id: 'claude-e2e-fake', display_name: 'E2E fake', created_at: '2026-01-01T00:00:00Z' }],
            has_more: false, first_id: 'claude-e2e-fake', last_id: 'claude-e2e-fake',
          })
        }
        if (req.method === 'HEAD' || req.method === 'GET') {
          entry.kind = 'probe'
          record(entry)
          if (req.method === 'HEAD') { res.writeHead(200); return res.end() }
          return json(res, 200, {})
        }
        record(entry)
        return json(res, 404, { type: 'error', error: { type: 'not_found_error', message: `e2e: no route for ${req.method} ${pathOnly}` } })
      } catch (e) {
        entry.kind = 'server-error'
        entry.error = String(e && e.stack || e)
        record(entry)
        try { json(res, 500, { type: 'error', error: { type: 'api_error', message: 'e2e: fake server threw' } }) } catch { /* gone */ }
      }
    })
  })

  // An HTTPS request through a proxy opens with CONNECT. Nothing is tunnelled anywhere.
  server.on('connect', (req, socket) => {
    record({ method: 'CONNECT', url: req.url, headers: redactHeaders(req.headers), body: '', kind: 'external' })
    try { socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n') } catch { /* gone */ }
  })
  server.on('clientError', (err, socket) => { try { socket.destroy() } catch { /* gone */ } })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const actual = server.address().port
      resolve({
        port: actual,
        baseUrl: `http://127.0.0.1:${actual}`,
        requests,
        served,
        close: () => new Promise(r => {
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
          server.close(() => r())
        }),
      })
    })
  })
}

module.exports = { startFakeAnthropic, isMainTurn, turnIndex }

if (require.main === module) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }
  const scriptFile = arg('--script')
  const script = scriptFile ? JSON.parse(fs.readFileSync(scriptFile, 'utf8')) : []
  startFakeAnthropic({ script, logFile: arg('--log') || null, port: Number(arg('--port') || 0) })
    .then(s => console.log(`listening ${s.baseUrl}`))
    .catch(e => { console.error(`fake-anthropic: ${e.message}`); process.exit(1) })
}
