import { Command } from 'commander'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'
import { createInterface } from 'readline'
import * as h1 from '../lib/h1'
import { HARNESS_1, isHarness1, isPhaseId, PHASE_LABELS } from '../lib/state'

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const INSTRUCTIONS = 'SiSaaS Strategy runs from preflight through viability and produces documents. ' +
  'Read the current phase instructions and use sisaas_write_document to save its declared outputs. ' +
  'Ask the human to handle any phase steps that need terminal access. ' +
  'Gates are signed by a human outside the chat, in the terminal or the local panel.'

const prompts = HARNESS_1.map(name => ({ name, description: `SiSaaS Strategy instructions for ${PHASE_LABELS[name]}.` }))

class RpcError extends Error {
  constructor(public readonly code: number, message: string) { super(message) }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function phaseInstructions(phase: string): string {
  if (!isPhaseId(phase) || !isHarness1(phase)) throw new RpcError(-32602, 'Unknown Strategy phase.')
  const source = readFileSync(join(__dirname, 'phase-agents', `ss-${phase}.md`), 'utf8')
  return INSTRUCTIONS + '\n\n' + source.trim()
}

function tool(name: string, description: string, fields: string[], run: (args: Record<string, string>) => unknown,
              options: { optional?: string[]; writes?: boolean } = {}) {
  const properties = Object.fromEntries([...fields, ...(options.optional ?? [])].map(field => [field, { type: 'string' }]))
  const inputSchema = { type: 'object', properties, required: fields, additionalProperties: false }
  return {
    definition: { name: 'sisaas_' + name, description, inputSchema },
    run,
    writes: options.writes ?? false,
  }
}

function textResult(value: unknown, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError } : {}) }
}

function serve(root: string, version: string) {
  const tools = [
    tool('status', 'Read the project status.', [], () => h1.status(root)),
    tool('phase_instructions', 'Read the current Strategy phase instructions.', [], () => {
      const state = h1.projectState(root)
      if (!isHarness1(state.current_phase)) {
        h1.requireStrategy(state)
        throw new h1.StrategyError('There is no current Strategy phase. Check pending gates.')
      }
      return { phase: state.current_phase, instructions: phaseInstructions(state.current_phase) }
    }),
    tool('list_documents', 'List existing Strategy documents.', [], () => h1.listDocuments(root)),
    tool('read_document', 'Read a Strategy document by project-relative path.', ['path'],
      ({ path }) => h1.readDocument(root, path)),
    tool('write_document', 'Save a declared output of the current Strategy phase.', ['path', 'content'],
      ({ path, content }) => h1.writeDocument(root, path, content), { writes: true }),
    tool('list_comments', 'List document comments, optionally filtered by project-relative path.', [],
      ({ path }) => h1.listComments(root, path), { optional: ['path'] }),
    tool('add_comment', 'Add a comment to a document paragraph.', ['path', 'paragraph_id', 'text'],
      ({ path, paragraph_id, text }) => h1.addComment(root, { path, paragraph_id, text, author: 'mcp' }), { writes: true }),
    tool('resolve_comment', 'Mark a document comment resolved by ID.', ['id'],
      ({ id }) => h1.resolveComment(root, id), { writes: true }),
    tool('list_questions', 'List recorded questions and their statuses.', [], () => h1.listQuestions(root)),
    tool('answer_question', 'Record the human’s answer to a question by ID.', ['id', 'answer'],
      ({ id, answer }) => h1.answerQuestion(root, id, answer), { writes: true }),
    tool('pending_gates', 'Read pending gate readiness and blockers.', [], () => h1.pendingGates(root)),
  ]

  function callTool(params: Record<string, unknown>) {
    const selected = tools.find(item => item.definition.name === params.name)
    if (!selected) throw new RpcError(-32602, 'Unknown tool.')
    const args = params.arguments === undefined ? {} : params.arguments
    if (!isObject(args)) throw new RpcError(-32602, 'Tool arguments must be an object.')
    const schema = selected.definition.inputSchema
    for (const field of schema.required) {
      if (!Object.hasOwn(args, field)) throw new RpcError(-32602, `Missing tool argument: ${field}.`)
    }
    if (Object.entries(args).some(([key, value]) => !Object.hasOwn(schema.properties, key) || typeof value !== 'string')) {
      throw new RpcError(-32602, 'Tool arguments must match the input schema.')
    }
    try {
      if (selected.writes) h1.requireStrategy(h1.projectState(root))
      return textResult(selected.run(args as Record<string, string>))
    } catch (error) {
      return textResult({ error: error instanceof h1.StrategyError ? error.message : 'Could not complete the Strategy operation.' }, true)
    }
  }

  function dispatch(method: string, params: Record<string, unknown>) {
    switch (method) {
      case 'initialize': {
        const requested = params.protocolVersion
        if (typeof requested !== 'string') throw new RpcError(-32602, 'A protocolVersion string is required.')
        return {
          protocolVersion: VERSIONS.includes(requested) ? requested : VERSIONS[0],
          serverInfo: { name: 'sisaas', version },
          capabilities: { tools: {}, prompts: {} },
          instructions: INSTRUCTIONS,
        }
      }
      case 'ping': return {}
      case 'tools/list': return { tools: tools.map(item => item.definition) }
      case 'tools/call': return callTool(params)
      case 'prompts/list': return { prompts }
      case 'prompts/get': {
        const prompt = prompts.find(item => item.name === params.name)
        if (!prompt) throw new RpcError(-32602, 'Unknown Strategy prompt.')
        if (params.arguments !== undefined && (!isObject(params.arguments) || Object.keys(params.arguments).length)) {
          throw new RpcError(-32602, 'Strategy prompts take no arguments.')
        }
        return { description: prompt.description, messages: [{
          role: 'user', content: { type: 'text', text: phaseInstructions(prompt.name) },
        }] }
      }
      default: throw new RpcError(-32601, 'Method not found.')
    }
  }

  const output = (message: object) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  const error = (id: unknown, code: number, message: string) => output({ id, error: { code, message } })
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false })
  input.on('line', line => {
    let request: unknown
    try { request = JSON.parse(line) }
    catch { error(null, -32700, 'Parse error.'); return }

    if (!isObject(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string') {
      error(null, -32600, 'Invalid request.')
      return
    }
    const { id, params, method } = request
    // Notifications (including notifications/initialized) have no response and do not run tools.
    if (id === undefined) return
    if (typeof id !== 'string' && typeof id !== 'number' && id !== null) {
      error(null, -32600, 'Invalid request ID.')
      return
    }
    if (params !== undefined && !isObject(params)) {
      error(id, -32602, 'Parameters must be an object.')
      return
    }
    try {
      output({ id, result: dispatch(method, params ?? {}) })
    } catch (cause) {
      if (cause instanceof RpcError) error(id, cause.code, cause.message)
      else error(id, -32603, 'Internal error.')
    }
  })
}

export const mcpCommand = new Command('mcp')
  .description('Serve SiSaaS Strategy over MCP stdio')
  .option('--project <dir>', 'SiSaaS project directory (defaults to the current directory)')
  .action((opts: { project?: string }, command: Command) => {
    serve(resolve(opts.project ?? process.cwd()), command.parent?.version() ?? '0.2.0')
  })
