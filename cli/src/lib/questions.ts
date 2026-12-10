import { existsSync, readFileSync, writeFileSync } from 'fs'
import { openQuestionsPath } from './layout'
import type { PhaseId } from './state'

export interface Question {
  id: string
  question: string
  asked_by: PhaseId
  /**
   * What cannot be trusted while this is open — a phase, or `transition`.
   *
   * `transition` is not in `PHASE_ORDER` (it is a gate, not a runnable phase), so it does not
   * parse as a PhaseId. It still has to be nameable here: "this legal question blocks the
   * crossing into build" is the single most important thing a blocking question can say, and
   * the first real use of this command hit the rejection immediately.
   */
  blocks?: PhaseId | 'transition'
  /**
   * WHO can close this — the field whose absence made the registry a place things went to rest.
   *
   * The registry described itself as "questions only the founder can answer", so that is what
   * it collected: one category, and every gap that did not fit went into prose inside some
   * document's Known Gaps section, where no list ever walks. A run measured three gaps that
   * were **not** founder-only — a desk pass the phase's own registry entry described as
   * "runnable by anyone", an HTTP 429 on a page the same phase was already fetching with
   * `agent-browser` twice, and a figure whose conservative version the owning phase computed
   * and then did not make operative. None of the three was ever recorded as a question. All
   * three depressed the viability score, and the founder had no way to tell which of them were
   * closable until asking directly.
   *
   * - `founder`   — genuinely only the founder: their capital, their company's ASIC date, their
   *                 decision. Batches to a human gate per `gate_mode`.
   * - `harness`   — this harness can close it: desk research, a re-run with the right tool, an
   *                 arithmetic reconciliation. **This is work, not a question**, and it blocks
   *                 its owner's gate and `refinement` absolutely.
   * - `post_build` — unanswerable until something is built or sold. Not a failure to close.
   */
  closable_by: 'founder' | 'harness' | 'post_build'
  /** For `harness`: the phase that must do the work. Defaults to the phase that asked. */
  owner?: PhaseId
  /** For `harness`: what closing it costs, so nobody defers it believing it is expensive. */
  cost?: string
  /** Why a question that reads as harness-closable is nonetheless founder-only. A claim, on the record. */
  founder_only_because?: string
  status: 'open' | 'answered' | 'assumed' | 'closed'
  answer?: string
  /** For `harness`: what was actually done, and what came back. */
  closed_with?: string
  /**
   * Whether the work produced data or produced nothing.
   *
   * A negative result is still a closed item — the work happened — but it is the case that
   * most needs a stated position and least often gets one, so `close --negative` demands an
   * operative reading and a revisit trigger, exactly as `assume` does for a founder fact.
   */
  result?: 'obtained' | 'negative'
  /** For `assumed`: the position taken, and which way it leans. */
  assumed_position?: string
  direction?: 'conservative' | 'optimistic'
  revisit_trigger?: string
  recorded_at: string
}

interface AskFile { version: 1; questions: Question[] }

export function readAsk(cwd = process.cwd()): AskFile {
  const p = openQuestionsPath(cwd)
  if (!existsSync(p)) return { version: 1, questions: [] }
  try { return JSON.parse(readFileSync(p, 'utf-8')) as AskFile }
  catch { return { version: 1, questions: [] } }
}

export function writeAsk(file: AskFile, cwd = process.cwd()): void {
  writeFileSync(openQuestionsPath(cwd), JSON.stringify(file, null, 2) + '\n', 'utf-8')
}

export function listQuestions(root: string, blocking?: Question['blocks'] | null): Question[] {
  const { questions } = readAsk(root)
  return blocking ? questions.filter(q => q.blocks === blocking && q.status === 'open') : questions
}

export function answerQuestion(root: string, id: string, answer: string): Question | undefined {
  const file = readAsk(root)
  const question = file.questions.find(q => q.id === id)
  if (!question) return undefined
  question.status = 'answered'
  question.answer = answer
  writeAsk(file, root)
  return question
}
