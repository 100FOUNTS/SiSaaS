import { execFileSync } from 'child_process'
import { createHash, randomUUID } from 'crypto'
import { appendFileSync, chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { basename, dirname, join, relative } from 'path'
import { PHASE_OUTPUTS, gateReadiness } from '../commands/gate'
import { openQuestionsPath, SISAAS_DIR } from './layout'
import { gateAtHand } from './next-step'
import { listQuestions as listRegistryQuestions, answerQuestion as recordAnswer } from './questions'
import { ALWAYS_HUMAN_GATES, HARNESS_1, isHarness1, isPhaseId, readProjectState, TRANSITION_GATE,
         type PhaseId, type SiSaaSState } from './state'

const { frozenPathMatch } = require('../../../hooks/lib/frozen-paths.js') as {
  frozenPathMatch(frozen: unknown, path: string): string | undefined
}
const { redact } = require('../../../hooks/lib/secret-shapes.js') as { redact(text: string): string | null }

export class StrategyError extends Error {}

export interface Paragraph {
  id: string
  kind: 'heading' | 'text' | 'list' | 'code' | 'table'
  text: string
  level?: number
}

interface DocumentEntry { path: string; phase: PhaseId; title: string }

export interface Comment {
  id: string
  path: string
  paragraph_id: string
  text: string
  author: 'panel' | 'mcp' | 'cli'
  ts: string
  resolved: boolean
}

type Resolution = { id: string; ts: string; resolved: true }
const COMMENTS_PATH = join(SISAAS_DIR, 'comments.jsonl')

/** Contract paths can be absent before the phase runs. Refuse aliases of other files. */
export function checkedFile(root: string, path: string) {
  const parts = path.split(/[\\/]/)
  let full = root
  for (const [i, part] of parts.entries()) {
    full = join(full, part)
    const entry = lstatSync(full, { throwIfNoEntry: false })
    if (!entry) continue
    if (entry.isSymbolicLink()) throw new StrategyError('Symbolic links cannot be used for Strategy files.')
    if (i === parts.length - 1 ? !entry.isFile() : !entry.isDirectory()) {
      throw new StrategyError('Expected a regular Strategy file and directories.')
    }
  }
  return full
}

function declaredPath(root: string, path: string): string {
  if (!HARNESS_1.some(phase => PHASE_OUTPUTS[phase].includes(path))) {
    throw new StrategyError('Path must match a declared Strategy document.')
  }
  return checkedFile(root, path)
}

function paragraphsOf(markdown: string, path: string): Paragraph[] {
  const lines = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: Paragraph[] = []
  const counts = new Map<string, number>()
  function add(kind: Paragraph['kind'], text: string, level?: number) {
    const normalized = text.normalize('NFC').trim().replace(/\s+/g, ' ')
    const key = 'p-' + createHash('sha1').update(normalized).digest('hex').slice(0, 10)
    const count = (counts.get(key) ?? 0) + 1
    counts.set(key, count)
    blocks.push({ id: count === 1 ? key : `${key}-${count}`, kind, text, ...(level ? { level } : {}) })
  }
  if (path.endsWith('.json')) {
    add('code', markdown)
    return blocks
  }

  const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/
  const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/
  const list = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/
  const tableRule = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
  const tableStarts = (i: number) => lines[i].includes('|') && tableRule.test(lines[i + 1] ?? '')
  for (let i = 0; i < lines.length;) {
    if (!lines[i].trim()) { i++; continue }
    const start = i++
    const heading = lines[start].match(atx)
    const setext = lines[i]?.match(/^ {0,3}(=+|-+)\s*$/)
    const opening = lines[start].match(fence)
    if (heading) {
      add('heading', (heading[2] ?? '').replace(/(?:^|\s+)#+\s*$/, '').trim(), heading[1].length)
    } else if (opening) {
      const closer = new RegExp('^ {0,3}' + opening[1][0] + '{' + opening[1].length + ',}\\s*$')
      while (i < lines.length && !closer.test(lines[i])) i++
      if (i < lines.length) i++
      add('code', lines.slice(start, i).join('\n'))
    } else if (tableStarts(start)) {
      i++
      while (i < lines.length && lines[i].includes('|') && !atx.test(lines[i])) i++
      add('table', lines.slice(start, i).join('\n'))
    } else if (list.test(lines[start])) {
      while (i < lines.length && (list.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))) i++
      add('list', lines.slice(start, i).join('\n'))
    } else if (setext) {
      add('heading', lines[start].trim(), setext[1][0] === '=' ? 1 : 2)
      i++
    } else {
      while (i < lines.length && lines[i].trim() && !atx.test(lines[i]) &&
             !fence.test(lines[i]) && !list.test(lines[i]) && !tableStarts(i)) i++
      add('text', lines.slice(start, i).join('\n').trim())
    }
  }
  return blocks
}

function readDeclaredDocument(full: string, path: string) {
  if (!lstatSync(full, { throwIfNoEntry: false })) throw new StrategyError('This Strategy document has not been written yet.')
  const paragraphs = paragraphsOf(readFileSync(full, 'utf8'), path)
  const title = paragraphs.find(p => p.kind === 'heading' && p.level === 1 && p.text)?.text
    ?? basename(path).replace(/\.(md|json)$/i, '')
  return { path, title, paragraphs }
}

export function listDocuments(root: string): DocumentEntry[] {
  const documents = new Map<string, DocumentEntry>()
  for (const phase of HARNESS_1) {
    for (const path of PHASE_OUTPUTS[phase]) {
      if (documents.has(path) || !lstatSync(join(root, path), { throwIfNoEntry: false })) continue
      try {
        const { title } = readDeclaredDocument(checkedFile(root, path), path)
        documents.set(path, { path, phase, title })
      } catch (error) {
        if (!(error instanceof StrategyError)) throw error
      }
    }
  }
  return [...documents.values()]
}

export function readDocument(root: string, path: string) {
  return readDeclaredDocument(declaredPath(root, path), path)
}

export function listComments(root: string, path?: string): Comment[] {
  if (path !== undefined) declaredPath(root, path)
  const file = checkedFile(root, COMMENTS_PATH)
  if (!lstatSync(file, { throwIfNoEntry: false })) return []
  const comments = new Map<string, Comment>()
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    const event = JSON.parse(line) as Comment | Resolution
    if ('path' in event) comments.set(event.id, event)
    else if (event.resolved) {
      const comment = comments.get(event.id)
      if (comment) comment.resolved = true
    }
  }
  return [...comments.values()].filter(comment => path === undefined || comment.path === path)
}

function appendCommentEvent(root: string, event: Comment | Resolution) {
  const path = checkedFile(root, COMMENTS_PATH)
  mkdirSync(join(root, SISAAS_DIR), { recursive: true })
  appendFileSync(path, JSON.stringify(event) + '\n', 'utf8')
}

export function addComment(root: string, input: Pick<Comment, 'path' | 'paragraph_id' | 'text' | 'author'>): Comment {
  const { path, paragraph_id, text, author } = input
  if (!text.trim()) throw new StrategyError('Comment text is required.')
  if (!readDocument(root, path).paragraphs.some(p => p.id === paragraph_id)) {
    throw new StrategyError('Paragraph not found. Read the current document for its paragraph IDs.')
  }
  const comment = { path, paragraph_id, text, author, id: randomUUID(), ts: new Date().toISOString(), resolved: false }
  appendCommentEvent(root, comment)
  return comment
}

export function resolveComment(root: string, id: string): Comment {
  const comment = listComments(root).find(item => item.id === id)
  if (!comment) throw new StrategyError('Comment not found.')
  if (!comment.resolved) appendCommentEvent(root, { id, ts: new Date().toISOString(), resolved: true })
  return { ...comment, resolved: true }
}

export function listQuestions(root: string) {
  checkedFile(root, relative(root, openQuestionsPath(root)))
  return listRegistryQuestions(root)
}

export function answerQuestion(root: string, id: string, answer: string) {
  checkedFile(root, relative(root, openQuestionsPath(root)))
  const question = recordAnswer(root, id, answer)
  if (!question) throw new StrategyError('Question not found. Use the ID from the questions list.')
  return question
}

export function projectState(root: string): SiSaaSState {
  try { return readProjectState(root) }
  catch { throw new StrategyError('Could not read project state. Use a SiSaaS project with a readable state.json.') }
}

export function requireStrategy(state: SiSaaSState): void {
  if (state.harness === 'build' || state.gates[TRANSITION_GATE] === 'approved') {
    throw new StrategyError('Construcción runs in Claude Code')
  }
}

export function pendingGates(root: string) {
  const state = projectState(root)
  const { key: gate, complete } = gateAtHand(state.gates)
  if (complete || (gate !== TRANSITION_GATE && !(isPhaseId(gate) && isHarness1(gate)))) return []
  const { ready, missing, importedWithoutViability } = gateReadiness(state, gate, false, root)
  return [{
    gate,
    phase: gate === TRANSITION_GATE ? 'viability' : gate,
    always_human: ALWAYS_HUMAN_GATES.includes(gate),
    ready,
    ...(importedWithoutViability ? { imported_without_viability: true } : {}),
    blockers: missing.map(reason => redact(reason) ?? '[redacted]'),
    phrase_approve: `apruebo ${gate}`,
    phrase_reject: `rechazo ${gate}`,
  }]
}

export function writeDocument(root: string, path: string, content: string) {
  const state = projectState(root)
  requireStrategy(state)
  const full = declaredPath(root, path)
  const phase = state.current_phase
  if (!isHarness1(phase) || !PHASE_OUTPUTS[phase].includes(path)) {
    throw new StrategyError('Only declared Strategy outputs of the current phase can be written.')
  }
  if (state.gates[phase] === 'approved') throw new StrategyError('The current phase gate is already approved.')
  if (state.gates[phase] === 'skipped') throw new StrategyError('The current phase is skipped.')
  if (frozenPathMatch(state.frozen_paths, path)) {
    throw new StrategyError('The document is inside a frozen path. See sisaas freeze list.')
  }
  mkdirSync(dirname(full), { recursive: true })
  const existing = lstatSync(full, { throwIfNoEntry: false })
  const mode = existing ? existing.mode & 0o777 : undefined
  const temporary = full + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temporary, content, { flag: 'wx', encoding: 'utf8', mode })
    if (mode !== undefined) chmodSync(temporary, mode)
    renameSync(temporary, full)
  } finally {
    rmSync(temporary, { force: true })
  }
  return { path }
}

export function status(root: string): unknown {
  try {
    const output = execFileSync(process.execPath, [join(__dirname, 'index.js'), 'status', '--json'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15_000, maxBuffer: 8 << 20,
    })
    return JSON.parse(output)
  } catch {
    throw new StrategyError('Could not read project status. Run sisaas status --json in the project directory.')
  }
}
