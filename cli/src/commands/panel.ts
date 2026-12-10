import { spawn } from 'node:child_process'
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { Command, InvalidArgumentError } from 'commander'
import * as h1 from '../lib/h1'
import { statePath } from '../lib/layout'
import type { readDelegations, readGuardBlocks } from '../lib/activity-log'
import { storyTokens } from '../lib/cost'
import { latestStoryReceipts } from '../lib/state'
import { supportUrl } from '../lib/support'
import { approveGate, rejectGate } from './gate'
import { idOf, readFeatureList } from './story'

const { redact } = require('../../../hooks/lib/secret-shapes.js') as { redact(text: string): string | null }

const ADDRESS = '127.0.0.1'
const BODY_LIMIT = 64 * 1024
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
}

class PanelError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}

function send(res: ServerResponse, status: number, text: string, contentType: string) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': contentType })
  res.end(text)
}

function json(res: ServerResponse, status: number, value: unknown) {
  send(res, status, JSON.stringify(value), 'application/json')
}

function matches(value: string | null | undefined, expected: string): boolean {
  if (typeof value !== 'string') return false
  const input = Buffer.from(value)
  const secret = Buffer.from(expected)
  return input.length === secret.length && timingSafeEqual(input, secret)
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const tooLarge = () => new PanelError(400, 'El cuerpo de la solicitud supera los 64 KiB.')
  if (Number(req.headers['content-length']) > BODY_LIMIT) throw tooLarge()
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new PanelError(400, 'La solicitud debe contener JSON.')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > BODY_LIMIT) throw tooLarge()
    chunks.push(chunk)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>
    }
  } catch { /* Report parse and shape errors with the same response. */ }
  throw new PanelError(400, 'Se esperaba un objeto JSON válido.')
}

function field(body: Record<string, unknown>, name: string): string {
  const value = body[name]
  if (typeof value !== 'string' || !value.trim()) throw new PanelError(400, `Completá el campo ${name}.`)
  return value
}

function strategy<T>(operation: () => T, status: number, message: string): T {
  try { return operation() }
  catch (error) {
    if (error instanceof h1.StrategyError) throw new PanelError(status, message)
    throw error
  }
}

function questions(root: string) {
  return h1.listQuestions(root)
    .filter(q => q.status === 'open' && (q.closable_by ?? 'founder') === 'founder')
    .map(q => {
      const elapsed = Date.now() - Date.parse(q.recorded_at)
      return {
        id: q.id, asked_by: q.asked_by, title: q.question, body: '', found: q.founder_only_because ?? '',
        days_open: Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed / 86_400_000)) : 0,
      }
    })
}

function build(root: string) {
  const status = h1.status(root) as {
    guards: Pick<ReturnType<typeof readGuardBlocks>, 'recent'>
    delegations: { recent: ReturnType<typeof readDelegations> }
  }
  const state = h1.projectState(root)
  const latest = latestStoryReceipts(state.receipts)
  const stories = (readFeatureList(root)?.stories ?? []).filter(story => story && idOf(story)).map(story => {
    const id = idOf(story)
    const receipt = latest.get(id)
    const review = receipt?.status === 'approved' ? 'approved'
      : receipt?.status === 'failed' ? 'rejected' : receipt?.status === 'inconclusive' ? 'pending' : null
    return {
      id,
      title: String(story.title ?? ''),
      status: story.status ?? 'unknown',
      review,
      receipt: receipt !== undefined,
      tokens: storyTokens(state, id),
      cost_usd: null,
    }
  })
  return {
    stories,
    unattributed_tokens: storyTokens(state, '_unattributed') ?? 0,
    guard_blocks: status.guards.recent,
    delegations: status.delegations.recent.map(({ ts, subagent_type, description }) => ({ ts, subagent_type, description })),
  }
}

function signing() {
  const terminal = !!process.stdout.isTTY
  const issued = new Set<string>()
  let code = ''
  let wrong = 0
  const enabled = () => !!code && wrong < 5

  function rotate() {
    if (code) issued.add(code)
    do {
      code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')
    } while (issued.has(code))
    if (terminal) console.log(`Signing code: ${code}`)
  }

  return {
    enabled,
    start() {
      if (terminal) rotate()
    },
    check(value: string) {
      if (matches(value, code)) { wrong = 0; return }
      wrong++
      if (wrong === 5) {
        console.log('Panel signing is locked. Restart the panel to sign again.')
        throw new PanelError(403, 'La firma está bloqueada. Reiniciá el panel.')
      }
      throw new PanelError(403, 'El código de firma es incorrecto.')
    },
    rotate,
    redact(text: string, token: string) {
      return redact(text.replaceAll(token, '[redacted]').replaceAll(code, '[redacted]')) ?? '[redacted]'
    },
  }
}

function openBrowser(url: string) {
  const windows = process.platform === 'win32'
  const [command, args] = process.platform === 'darwin' ? ['open', [url]] as const
    : windows ? ['cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`]] as const
    : ['xdg-open', [url]] as const
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: windows })
  child.on('error', () => console.error('Could not open the browser. Open the panel URL printed above.'))
  child.unref()
}

function serve(root: string, port: number, open: boolean) {
  const token = randomBytes(32).toString('hex')
  const signatures = signing()
  const html = readFileSync(join(__dirname, 'panel', 'index.html'), 'utf8')

  function sign(body: Record<string, unknown>) {
    if (!signatures.enabled()) throw new PanelError(403, 'La firma está deshabilitada. Iniciá el panel desde tu terminal.')
    const { gate, decision, phrase, code, note } = body
    if (typeof gate !== 'string' || (decision !== 'approve' && decision !== 'reject') ||
        (note !== undefined && typeof note !== 'string')) {
      throw new PanelError(400, 'Indicá un gate, una decisión y una nota válida si corresponde.')
    }
    const verb = decision === 'approve' ? 'apruebo' : 'rechazo'
    if (typeof phrase !== 'string' || phrase.trim() !== `${verb} ${gate}`) {
      throw new PanelError(403, 'La frase de firma es incorrecta.')
    }
    signatures.check(typeof code === 'string' ? code : '')

    const pending = h1.pendingGates(root).find(entry => entry.gate === gate)
    if (!pending) throw new PanelError(409, 'El gate no está pendiente de firma en Estrategia.')
    if (decision === 'approve' && !pending.ready) {
      throw new PanelError(409, 'El gate todavía no está listo.\n' + pending.blockers.join('\n'))
    }

    const reason = note?.trim() ? signatures.redact(note.trim(), token) : undefined
    const details: string[] = []
    const context = {
      root, state: h1.projectState(root), signedInPanel: true,
      log: (line?: string) => { if (line?.trim()) details.push(stripVTControlCharacters(line).trim()) },
    }
    h1.requireStrategy(context.state)
    const result = decision === 'approve'
      ? approveGate({ phase: gate, reason }, context)
      : rejectGate({ phase: gate, reason: ['signed in panel', reason].filter(Boolean).join(' — ') }, context)
    if (result === 'refused' || result === 'unchanged') {
      throw new PanelError(409, 'El CLI rechazó la firma.\n' + signatures.redact(details.join('\n'), token))
    }
    signatures.rotate()
    return { ok: true, gate, decision }
  }

  const reads: Record<string, (url: URL) => unknown> = {
    '/api/status': () => ({ ...h1.status(root) as Record<string, unknown>, support_url: supportUrl() }),
    '/api/docs': () => ({ docs: h1.listDocuments(root) }),
    '/api/doc': url => {
      const path = url.searchParams.get('path')
      if (!path) throw new PanelError(400, 'Indicá la ruta del documento.')
      return strategy(() => ({ ...h1.readDocument(root, path), comments: h1.listComments(root, path) }),
        400, 'La ruta no corresponde a un documento disponible de Estrategia.')
    },
    '/api/questions': () => ({ questions: questions(root) }),
    '/api/gates': () => ({ signing: signatures.enabled() ? 'enabled' : 'disabled', pending: h1.pendingGates(root) }),
    '/api/build': () => build(root),
  }
  const writes: Record<string, (body: Record<string, unknown>) => unknown> = {
    '/api/comment': body => {
      const path = field(body, 'path'), paragraph_id = field(body, 'paragraph_id'), text = field(body, 'text')
      const comment = strategy(() => h1.addComment(root, { path, paragraph_id, text, author: 'panel' }),
        400, 'El documento o el párrafo ya no está disponible.')
      return { ok: true, comment }
    },
    '/api/comment/resolve': body => {
      strategy(() => h1.resolveComment(root, field(body, 'id')), 404, 'No se encontró el comentario.')
      return { ok: true }
    },
    '/api/answer': body => {
      strategy(() => h1.answerQuestion(root, field(body, 'id'), field(body, 'answer')), 404, 'No se encontró la pregunta.')
      return { ok: true }
    },
    '/api/sign': sign,
  }

  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host
      const listening = server.address()
      const actualPort = listening && typeof listening !== 'string' ? listening.port : port
      if ((host !== `${ADDRESS}:${actualPort}` && host !== `localhost:${actualPort}`) ||
          req.headers['sec-fetch-site']?.toLowerCase() === 'cross-site') {
        throw new PanelError(403, 'Origen de la solicitud no permitido.')
      }
      const origin = 'http://' + host
      if (req.method === 'POST' && req.headers.origin !== undefined && req.headers.origin !== origin) {
        throw new PanelError(403, 'Origen de la solicitud no permitido.')
      }
      // Only accept origin-form request targets, so the Host check also covers the target.
      if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
        throw new PanelError(400, 'Ruta de solicitud inválida.')
      }
      const url = new URL(req.url, origin)
      if (req.method === 'GET' && url.pathname === '/') {
        const authorized = matches(url.searchParams.get('t'), token)
        send(res, authorized ? 200 : 401, authorized ? html : 'abrí el enlace que imprimió sisaas panel',
          authorized ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8')
        return
      }
      if (url.pathname.startsWith('/api/')) {
        const header = req.headers['x-sisaas-token']
        if (!matches(typeof header === 'string' ? header : undefined, token)) {
          throw new PanelError(401, 'Abrí el enlace que imprimió sisaas panel.')
        }
        if (req.method === 'GET' && Object.hasOwn(reads, url.pathname)) {
          json(res, 200, reads[url.pathname](url))
          return
        }
        if (req.method === 'POST' && Object.hasOwn(writes, url.pathname)) {
          const body = await readBody(req)
          if (url.pathname !== '/api/sign') {
            strategy(() => h1.requireStrategy(h1.projectState(root)), 403, 'Esta acción solo está disponible en Estrategia.')
          }
          json(res, 200, writes[url.pathname](body))
          return
        }
      }
      throw new PanelError(404, 'No se encontró la página solicitada.')
    } catch (error) {
      req.resume()
      if (!res.destroyed) {
        if (error instanceof PanelError) json(res, error.status, { error: error.message })
        else json(res, 500, { error: 'No se pudo completar la operación en el proyecto.' })
      }
    }
  })
  // This JSON API does not use HTTP expectations. Own the response so it has
  // the same security headers as all other responses.
  const refuseExpectation = (req: IncomingMessage, res: ServerResponse) => {
    req.resume()
    json(res, 400, { error: 'La solicitud contiene un encabezado Expect inválido.' })
  }
  server.on('checkContinue', refuseExpectation)
  server.on('checkExpectation', refuseExpectation)
  server.on('clientError', (_error, socket) => socket.destroy())
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE'
      ? 'Panel port is already in use. Run sisaas panel --port 0 to use a free port.'
      : `Could not bind the panel server (${error.code ?? 'unknown'}). Run sisaas panel from a terminal that allows loopback connections.`)
    process.exitCode = 1
    server.close()
  })
  server.listen(port, ADDRESS, () => {
    const bound = server.address()
    if (!bound || typeof bound === 'string') return
    const url = `http://${ADDRESS}:${bound.port}/?t=${token}`
    console.log(url)
    signatures.start()
    if (open && process.stdout.isTTY) openBrowser(url)
  })
}

export const panelCommand = new Command('panel')
  .description('Serve the local SiSaaS panel')
  .option('--port <n>', 'Port to bind (defaults to a free port)', value => {
    if (!/^\d+$/.test(value) || Number(value) > 65535) throw new InvalidArgumentError('Expected a port from 0 to 65535.')
    return Number(value)
  }, 0)
  .option('--project <dir>', 'SiSaaS project directory (defaults to the current directory)')
  .option('--no-open', 'Do not open a browser')
  .action((opts: { port: number; project?: string; open: boolean }) => {
    const root = resolve(opts.project ?? process.cwd())
    // Every endpoint reads the project's state: outside a project they would all answer 500.
    if (!existsSync(statePath(root))) {
      console.error(`No SiSaaS project at ${root} (no .sisaas/state.json). Run it inside a project, pass --project <dir>, or start one with: sisaas init <name>`)
      process.exitCode = 1
      return
    }
    try { serve(root, opts.port, opts.open) }
    catch {
      console.error('Could not load the panel HTML. Rebuild from the CLI directory with `npm run build`.')
      process.exitCode = 1
    }
  })
