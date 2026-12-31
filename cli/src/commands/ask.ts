import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync } from 'fs'
import { answerQuestion, listQuestions, readAsk, writeAsk, type Question } from '../lib/questions'
import { openQuestionsPath } from '../lib/layout'
import { join } from 'path'
import { readState, parsePhaseArg, PhaseId, ALWAYS_HUMAN_GATES, TRANSITION_GATE, phaseList } from '../lib/state'
import { shellArtifact, SHELL_ARTIFACT_ADVICE } from '../lib/shell-artifact'

/**
 * The registry of questions only the founder can answer.
 *
 * **Why this exists.** The harness had `facts.json` + `facts verify` for FIGURES — owner,
 * grade, verification — and nothing at all for QUESTIONS. Facts only the founder could supply
 * were written into `progress/handoff/*.md` by whichever phase discovered them, and there they
 * stayed: eight handoff files, no index, nothing in `sisaas status`. Finding them at the end of
 * a run took a cross-file grep.
 *
 * Three reached the final gate unanswered, and one of them had already travelled three phases
 * deciding which capital figure was operative — `business` modelled both worlds and half that
 * work was discarded when the founder finally answered a question nobody had put in front of
 * them.
 *
 * **The cadence follows `gate_mode`, which is the founder's own axis for how often they want to
 * be stopped** — one knob, not two. Under `supervised`/`assisted` questions surface as they
 * appear; under `auto` they batch to the next human gate. The exception is narrow and worth
 * stating: if leaving a question open would make a later phase write something *false* rather
 * than merely branch, ask immediately in any mode.
 */

const FILE = 'open-questions.json' // display label; the path resolves per layout

/**
 * Harness-closable work still open, for the gate guards.
 *
 * Entries written before `closable_by` existed carry no value; they are read as `founder`,
 * which is what the registry meant at the time and is the reading that cannot retroactively
 * block a gate somebody already signed.
 */
export function outstandingWork(cwd = process.cwd()): Array<{ id: string; question: string; owner: string; cost?: string }> {
  return readAsk(cwd).questions
    .filter(q => q.closable_by === 'harness' && q.status === 'open')
    .map(q => ({ id: q.id, question: q.question, owner: String(q.owner ?? q.asked_by), cost: q.cost }))
}

/**
 * Founder questions still carrying no position at all, for the human gates.
 *
 * **A founder who does not answer has still decided something** — they have decided the project
 * proceeds without that fact — and the harness's job is to make that decision explicit and
 * conservative rather than leave a blank where a number should be. `assume` exists for exactly
 * this and nothing ever required it: `closable_by: harness` blocked, and the category that
 * needs a human went on reaching the final gate as an open question, which is the original
 * defect surviving inside its own fix.
 *
 * What counts as answered here is deliberately generous: an answer, an assumed position, or a
 * recorded refusal. Only a bare `open` with nothing behind it is a blank.
 */
export function unpositionedQuestions(cwd = process.cwd()): Array<{ id: string; question: string; askedBy: string; blocks?: string }> {
  return readAsk(cwd).questions
    .filter(q => (q.closable_by ?? 'founder') === 'founder' && q.status === 'open' && !q.assumed_position)
    .map(q => ({ id: q.id, question: q.question, askedBy: String(q.asked_by), blocks: q.blocks ? String(q.blocks) : undefined }))
}

/**
 * Founder questions that block the crossing and carry only an assumed position.
 *
 * Under `assisted` and `auto` they add no stop of their own: signing `transition` accepts them.
 * That is only a decision if the person signing can see them, so the review and the signature
 * both print this list.
 */
export function positionsAcceptedAtCrossing(cwd = process.cwd()): Array<{ id: string; position: string; revisit?: string }> {
  return readAsk(cwd).questions
    .filter(q => q.blocks === TRANSITION_GATE && (q.closable_by ?? 'founder') === 'founder' && q.status === 'assumed')
    .map(q => ({ id: q.id, position: q.assumed_position ?? '', revisit: q.revisit_trigger }))
}

/**
 * Every id the registry holds, whatever its status — what `review record --outcome escalated`
 * checks its `ask:<id>` names against. Exported narrowly rather than exposing `readAsk`, so the
 * registry keeps one reader and its internals stay here (the rule `gate.ts` states for markers).
 */
export function questionIds(cwd = process.cwd()): Set<string> {
  return new Set(readAsk(cwd).questions.map(q => q.id))
}

export const askCommand = new Command('ask')
  .description('Questions only the founder can answer — the registry the handoff files were not')

// Every subcommand's free text passes through here. See lib/shell-artifact.ts: a value the
// shell rewrote is unrecoverable once written, so it is refused at the door rather than
// recorded and reported later.
askCommand.hook('preAction', (_t, actionCommand) => {
  const found = shellArtifact(...Object.values(actionCommand.opts() as Record<string, unknown>)
    .map(v => (typeof v === 'string' ? v : undefined)))
  if (found) {
    console.log('')
    console.log(chalk.red(`❌ '${found}' in the text you are recording — the shell expanded a variable.`))
    console.log(chalk.gray('   ' + SHELL_ARTIFACT_ADVICE))
    console.log(chalk.cyan(`   Re-run the same command with the value in single quotes, e.g.: sisaas ask assume --id <id> --position 'A$0.30 per transaction' --revisit '<what flips it>'`))
    console.log('')
    process.exit(1)
  }
})

/**
 * Phrases that describe work, not a question for the founder.
 *
 * Every one of these was written by a phase, about a gap, inside an entry filed as founder-only.
 * The clearest was literal: *"the desk-research pass is runnable by anyone"* — recorded in the
 * founder-question registry, where nothing would ever pick it up as work, and left open through
 * three re-runs of the phase it was holding down.
 */
const HARNESS_SMELL = /\b(desk[- ]research|desk pass|runnable by anyone|tier[- ]?1\b|\bT1\b|re-?run|publicly available|public record|lookup|wider sample|larger sample|n=\d+|recompute|reconcil)/i

function classifyGuard(text: string, closableBy: string, because?: string): void {
  if (closableBy !== 'founder') return
  const hit = text.match(HARNESS_SMELL)
  if (!hit || because) return
  console.log('')
  console.log(chalk.red('❌ Filed as founder-only, but it reads like work this harness can do.'))
  console.log(chalk.gray(`   The phrase that gives it away: "${hit[0]}"`))
  console.log('')
  console.log(chalk.white('   This matters because the two are not stored the same way. A founder'))
  console.log(chalk.white('   question waits for a human and that is correct. Harness-closable work'))
  console.log(chalk.white('   blocks its owner\'s gate and `refinement`, because the alternative —'))
  console.log(chalk.white('   recording it honestly and moving on — is indistinguishable from having'))
  console.log(chalk.white('   resolved it, and reads like rigour while it depresses the score.'))
  console.log('')
  console.log(chalk.cyan('   Either:  sisaas ask add … --closable-by harness --owner <phase> --cost "<what it takes>"'))
  console.log(chalk.cyan('   Or:      sisaas ask add … --closable-by founder --founder-only-because "<why a human is genuinely required>"'))
  console.log(chalk.gray('            (a claim about the world, recorded — not a flag to silence this)'))
  console.log('')
  process.exit(1)
}

type AddOpts = { id: string; question: string; phase: string; blocks?: string;
                 closableBy: string; owner?: string; cost?: string; founderOnlyBecause?: string }

/** A value as one double-quoted shell word — what `"…"` stood for before R4-11. */
const dq = (v: string) => `"${v.replace(/(["\\$`])/g, '\\$1')}"`

/**
 * The refused `ask add`, re-printed WHOLE with the values it had, and only `patch` changed
 * (R4-11, 2026-10-05). The suggestions used to rebuild the command from a few flags and `"…"`, and
 * dropped `--owner`: following one recorded the work under the ASKING phase — the wrong owner, and
 * the wrong gate blocked — with nothing saying so. A placeholder stays only where the refused call
 * genuinely had no value (`<what closing it takes>`, `<phase>`).
 */
function addAgain(opts: AddOpts, patch: Partial<Record<keyof AddOpts, string>>): string {
  const o = { ...opts, ...patch }
  const parts = [`sisaas ask add --id ${o.id} --question ${dq(o.question)} --phase ${o.phase} --closable-by ${o.closableBy}`]
  if (o.owner) parts.push(`--owner ${o.owner}`)
  if (o.cost) parts.push(`--cost ${o.cost.startsWith('<') ? `"${o.cost}"` : dq(o.cost)}`)
  if (o.founderOnlyBecause) parts.push(`--founder-only-because ${dq(o.founderOnlyBecause)}`)
  if (o.blocks) parts.push(`--blocks ${o.blocks}`)
  return parts.join(' ')
}

askCommand
  .command('add')
  .description('Record something a phase cannot answer for itself — a founder question, or work it could not do')
  .requiredOption('--id <slug>', 'Stable slug')
  .requiredOption('--question <text>', 'The question, as you would put it to the founder')
  .requiredOption('--phase <name>', 'The phase asking')
  .requiredOption('--closable-by <who>', 'founder | harness | post_build — WHO can close this')
  .option('--owner <phase>', 'For harness: the phase that must do the work (default: --phase)')
  .option('--cost <text>', 'For harness: what closing it takes, so nobody defers it thinking it is expensive')
  .option('--founder-only-because <text>', 'Why a question that reads as harness-closable genuinely needs a human')
  .option('--blocks <name>', 'A phase that cannot be trusted while this is open')
  .action((opts: AddOpts) => {
    const CLOSABLE = ['founder', 'harness', 'post_build']
    if (!CLOSABLE.includes(opts.closableBy)) {
      console.log(chalk.red(`❌ --closable-by must be one of: ${CLOSABLE.join(' | ')}`))
      console.log(chalk.cyan(`   Re-run with one of them: ${addAgain(opts, { closableBy: 'founder' })}`))
      process.exit(1)
    }
    classifyGuard(opts.question, opts.closableBy, opts.founderOnlyBecause)

    let owner: PhaseId | null = null
    if (opts.closableBy === 'harness') {
      owner = opts.owner ? parsePhaseArg(opts.owner) : parsePhaseArg(opts.phase)
      if (owner === null) {
        console.log(chalk.red(`❌ Unknown owner phase: ${opts.owner}`))
        console.log(chalk.gray(`   Phases: ${phaseList()}`))
        console.log(chalk.cyan(`   Re-run with one of them: ${addAgain(opts, { owner: '<phase>', cost: opts.cost ?? '<what it takes>' })}`))
        process.exit(1)
      }
      if (!opts.cost) {
        console.log(chalk.red('❌ --cost is required for harness-closable work.'))
        console.log(chalk.gray('   A gap deferred without its price is deferred on a guess about the price.'))
        console.log(chalk.gray('   Three were, in one run; all three turned out to cost near nothing.'))
        console.log(chalk.cyan(`   Re-run with it: ${addAgain(opts, { cost: '<what closing it takes>' })}`))
        process.exit(1)
      }
    }
    const asking = parsePhaseArg(opts.phase)
    if (asking === null) {
      console.log(chalk.red(`❌ Unknown phase: ${opts.phase}`))
      console.log(chalk.gray(`   Phases: ${phaseList()}`))
      console.log(chalk.cyan(`   Re-run with the phase asking, by name: ${addAgain(opts, { phase: '<phase>' })}`))
      process.exit(1)
    }
    const blocks = !opts.blocks ? null
      : opts.blocks === TRANSITION_GATE ? TRANSITION_GATE
      : parsePhaseArg(opts.blocks)
    if (opts.blocks && blocks === null) {
      console.log(chalk.red(`❌ Unknown phase: ${opts.blocks}`))
      console.log(chalk.gray(`   Valid: any phase name, or "${TRANSITION_GATE}" for the crossing into build.`))
      console.log(chalk.cyan(`   Re-run with one of them: ${addAgain(opts, { blocks: '<phase>' })}`))
      process.exit(1)
    }

    const file = readAsk()
    file.questions = [...file.questions.filter(q => q.id !== opts.id), {
      id: opts.id, question: opts.question, asked_by: asking,
      ...(blocks ? { blocks } : {}),
      closable_by: opts.closableBy as Question['closable_by'],
      ...(owner ? { owner } : {}),
      ...(opts.cost ? { cost: opts.cost } : {}),
      ...(opts.founderOnlyBecause ? { founder_only_because: opts.founderOnlyBecause } : {}),
      status: 'open', recorded_at: new Date().toISOString(),
    }]
    writeAsk(file)

    const state = readState()
    console.log('')
    console.log(chalk.green(`✅ Recorded: ${opts.id}`))
    console.log(chalk.gray(`   ${opts.question}`))

    if (opts.closableBy === 'harness') {
      console.log('')
      console.log(chalk.yellow(`   ⚠  This is WORK, not a question. Owner: ${owner}. Cost: ${opts.cost}`))
      console.log(chalk.white(`      It blocks \`gate approve --phase ${owner}\` and it blocks \`refinement\`.`))
      console.log(chalk.gray(`      Close it with: sisaas ask close --id ${opts.id} --with "<what was done and what came back>"`))
      console.log('')
      return
    }
    if (opts.closableBy === 'post_build') {
      console.log(chalk.gray(`   Not closable before build or first sale. Blocks nothing; not a failure to close.`))
      console.log('')
      return
    }
    if (state.gate_mode === 'auto') {
      const nextHuman = ALWAYS_HUMAN_GATES.join(' · ')
      console.log(chalk.gray(`   gate_mode: auto — batch this to the next human gate (${nextHuman}),`))
      console.log(chalk.gray(`   unless leaving it open would make a later phase write something FALSE.`))
    } else {
      console.log(chalk.gray(`   gate_mode: ${state.gate_mode} — put this to the founder now.`))
    }
    console.log('')
  })

askCommand
  .command('answer')
  .description('Record the founder\'s actual answer')
  .requiredOption('--id <slug>', 'Which question')
  .requiredOption('--answer <text>', 'What the founder said')
  .action((opts: { id: string; answer: string }) => {
    if (!answerQuestion(process.cwd(), opts.id, opts.answer)) {
      console.log(chalk.red(`❌ No question with id "${opts.id}"`))
      console.log(chalk.cyan('   The open ids, and what each blocks: sisaas ask list — then re-run with the right --id.'))
      process.exit(1)
    }
    console.log('')
    console.log(chalk.green(`✅ ${opts.id} answered`))
    console.log(chalk.gray(`   Move any figure it produced into facts.json, with provenance.`))
    console.log('')
  })

askCommand
  .command('close')
  .description('Close harness-closable work by recording what was done and what came back')
  .requiredOption('--id <slug>', 'Which item')
  .requiredOption('--with <text>', 'What was actually done, and the result')
  .option('--negative', 'The work was done and produced no usable data. Requires --operative and --flips.')
  .option('--operative <text>', 'What reading stands in the meantime')
  .option('--flips <text>', 'What would overturn that reading, and who could do it')
  .action((opts: { id: string; with: string; negative?: boolean; operative?: string; flips?: string }) => {
    const file = readAsk()
    const q = file.questions.find(x => x.id === opts.id)
    if (!q) {
      console.log(chalk.red(`❌ No entry with id "${opts.id}"`))
      console.log(chalk.cyan('   The open harness work, by id: sisaas ask work — then re-run with the right --id.'))
      process.exit(1)
    }
    if (q.closable_by !== 'harness') {
      console.log(chalk.red(`❌ ${opts.id} is closable_by: ${q.closable_by}, not harness.`))
      console.log(chalk.gray('   A founder question closes with the founder\'s answer, or a stated position:'))
      console.log(chalk.cyan(`   sisaas ask answer --id ${opts.id} --answer "…"`))
      console.log(chalk.cyan(`   sisaas ask assume --id ${opts.id} --position "<the branch taken>" --revisit "<what flips it>"`))
      process.exit(1)
    }

    // A negative result is the case that most needs a stated position, and the one least likely
    // to get one. "We tried and got nothing" reads as diligence and settles nothing: whoever
    // reads it next cannot tell what the project is currently assuming, or what would change it.
    //
    // Measured: a phase recorded a Google Trends 429 as a Known Gap, in prose, honestly. It sat
    // through four viability re-runs. The adjacent-category proxy was operative the whole time —
    // correctly, and by accident, because nothing ever said so. The founder asked why the harness
    // had not taken a position, which is the right question: the assumed-position mechanism
    // existed and fired only for founder-only facts, so the one class of gap that can never be
    // answered was the one class that never got a reading.
    if (opts.negative && (!opts.operative || !opts.flips)) {
      console.log('')
      console.log(chalk.red('❌ A negative result needs a position, not just a record of the attempt.'))
      console.log('')
      console.log(chalk.white('   "We tried and got nothing" reads as diligence and settles nothing.'))
      console.log(chalk.white('   Whoever reads this next cannot tell what the project is currently'))
      console.log(chalk.white('   assuming in its place, or what would overturn it.'))
      console.log('')
      console.log(chalk.cyan(`   sisaas ask close --id ${opts.id} --with "…" --negative --operative "<what stands in the meantime>" --flips "<what would overturn it, and who could do it>"`))
      console.log('')
      console.log(chalk.gray('   Take the reading that is WORSE for the project where they differ.'))
      console.log(chalk.gray('   A conservative position makes the worst case auditable; an optimistic'))
      console.log(chalk.gray('   one is indistinguishable from inventing evidence downstream.'))
      console.log('')
      process.exit(1)
    }

    q.status = 'closed'; q.closed_with = opts.with
    if (opts.negative) {
      q.result = 'negative'
      q.assumed_position = opts.operative
      q.revisit_trigger = opts.flips
      q.direction = 'conservative'
    } else {
      q.result = 'obtained'
    }
    writeAsk(file)
    console.log('')
    console.log(chalk.green(`✅ ${opts.id} closed${opts.negative ? ' — negative result, position recorded' : ''}`))
    console.log(chalk.gray(`   ${opts.with}`))
    if (opts.negative) {
      console.log(chalk.cyan(`   operative meanwhile: ${opts.operative}`))
      console.log(chalk.gray(`   flips when: ${opts.flips}`))
    }
    console.log(chalk.gray(`   Any figure it produced belongs in facts.json, with provenance.`))
    console.log('')
  })

askCommand
  .command('reclassify')
  .description('Move an item between founder / harness / post_build — the only way past a block that is not doing the work')
  .requiredOption('--id <slug>', 'Which item')
  .requiredOption('--closable-by <who>', 'founder | harness | post_build')
  .requiredOption('--reason <text>', 'Why the previous classification was wrong')
  .option('--owner <phase>', 'For harness: the phase that must do the work')
  .option('--cost <text>', 'For harness: what closing it takes')
  .action((opts: { id: string; closableBy: string; reason: string; owner?: string; cost?: string }) => {
    const file = readAsk()
    const q = file.questions.find(x => x.id === opts.id)
    if (!q) {
      console.log(chalk.red(`❌ No entry with id "${opts.id}"`))
      console.log(chalk.cyan('   Every open id, founder and harness alike: sisaas ask list — then re-run with the right --id.'))
      process.exit(1)
    }
    const CLOSABLE = ['founder', 'harness', 'post_build']
    if (!CLOSABLE.includes(opts.closableBy)) {
      console.log(chalk.red(`❌ --closable-by must be one of: ${CLOSABLE.join(' | ')}`))
      console.log(chalk.cyan(`   Re-run with one of them: sisaas ask reclassify --id ${opts.id} --closable-by founder --reason "…"`))
      process.exit(1)
    }
    // Reclassifying INTO founder is the escape hatch from a block. It is deliberately the one
    // that demands a claim about the world rather than a shrug: the reason is stored, printed
    // by `ask list`, and readable by whoever signs the gate this unblocked.
    const from = q.closable_by
    q.closable_by = opts.closableBy as Question['closable_by']
    if (opts.closableBy === 'founder') q.founder_only_because = opts.reason
    if (opts.closableBy === 'harness') {
      const owner = opts.owner ? parsePhaseArg(opts.owner) : q.asked_by
      if (owner === null) {
        console.log(chalk.red(`❌ Unknown owner phase: ${opts.owner}`))
        console.log(chalk.gray(`   Phases: ${phaseList()}`))
        console.log(chalk.cyan(`   Re-run with one of them: sisaas ask reclassify --id ${opts.id} --closable-by harness --owner <phase> --reason "…"`))
        process.exit(1)
      }
      q.owner = owner
      if (opts.cost) q.cost = opts.cost
    }
    writeAsk(file)
    console.log('')
    console.log(chalk.green(`✅ ${opts.id}: ${from} → ${opts.closableBy}`))
    console.log(chalk.gray(`   ${opts.reason}`))
    if (opts.closableBy === 'founder' && from === 'harness') {
      console.log('')
      console.log(chalk.yellow('   This unblocked a gate. The reason above is now the record of why,'))
      console.log(chalk.gray('   and `ask list` prints it beside the question from here on.'))
    }
    console.log('')
  })

askCommand
  .command('work')
  .description('Harness-closable work still open, grouped by the phase that owes it')
  .option('--phase <name>', 'Only what this phase owes')
  .option('--json', 'Machine-readable')
  .action((opts: { phase?: string; json?: boolean }) => {
    const file = readAsk()
    let qs = file.questions.filter(q => q.closable_by === 'harness' && q.status === 'open')
    if (opts.phase) {
      const p = parsePhaseArg(opts.phase)
      if (p === null) {
        console.log(chalk.red(`❌ Unknown phase: ${opts.phase}`))
        console.log(chalk.gray(`   Phases: ${phaseList()}`))
        console.log(chalk.cyan('   Re-run with one of them, or without --phase for all of it: sisaas ask work'))
        process.exit(1)
      }
      qs = qs.filter(q => (q.owner ?? q.asked_by) === p)
    }
    if (opts.json) { console.log(JSON.stringify(qs, null, 2)); return }

    console.log('')
    console.log(chalk.bold('SiSaaS — work this harness owes itself'))
    console.log(chalk.gray('─'.repeat(64)))
    console.log('')
    if (!qs.length) { console.log(chalk.green('  ✅ Nothing outstanding.')); console.log(''); return }

    const byOwner = new Map<string, typeof qs>()
    for (const q of qs) {
      const k = String(q.owner ?? q.asked_by)
      byOwner.set(k, [...(byOwner.get(k) ?? []), q])
    }
    for (const [owner, items] of byOwner) {
      console.log(chalk.yellow(`  ${owner} — ${items.length}`))
      for (const q of items) {
        console.log(`    ${chalk.bold(q.id)}  ${chalk.gray(q.cost ?? 'cost not recorded')}`)
        console.log(`      ${q.question}`)
      }
      console.log('')
    }
    console.log(chalk.gray('  Each blocks its owner\'s gate, and all of them block `refinement`.'))
    console.log(chalk.gray('  Do the work and `ask close`, or `ask reclassify` with a reason.'))
    console.log('')
  })

askCommand
  .command('assume')
  .description('Close a question the founder did not answer, with a labelled conservative position')
  .requiredOption('--id <slug>', 'Which question')
  .requiredOption('--position <text>', 'The branch being taken')
  .requiredOption('--revisit <text>', 'What flips it, and who can do it')
  .option('--direction <dir>', 'conservative | optimistic', 'conservative')
  .action((opts: { id: string; position: string; revisit: string; direction: string }) => {
    const file = readAsk()
    const q = file.questions.find(x => x.id === opts.id)
    if (!q) {
      console.log(chalk.red(`❌ No question with id "${opts.id}"`))
      console.log(chalk.cyan('   The open ids, and what each blocks: sisaas ask list — then re-run with the right --id.'))
      process.exit(1)
    }

    q.status = 'assumed'
    q.assumed_position = opts.position
    q.direction = opts.direction === 'optimistic' ? 'optimistic' : 'conservative'
    q.revisit_trigger = opts.revisit
    writeAsk(file)

    console.log('')
    console.log(chalk.green(`✅ ${opts.id} closed with an assumed position`))
    console.log(chalk.gray(`   ${opts.position}`))
    if (q.direction === 'optimistic') {
      // Assuming a FACT nobody gave is fabrication — that is why this harness refuses to assume
      // a runway. Assuming a conservative POSITION, labelled and reversible, is the opposite: it
      // makes the worst case explicit and cannot flatter the project. An optimistic assumption
      // has neither property, so it gets said out loud rather than passing quietly.
      console.log('')
      console.log(chalk.yellow(`   ⚠  direction: optimistic — this ASSUMPTION FLATTERS the project.`))
      console.log(chalk.gray(`      A conservative position makes the worst case explicit and auditable.`))
      console.log(chalk.gray(`      An optimistic one is indistinguishable from inventing evidence downstream.`))
    }
    console.log('')
  })

askCommand
  .command('list')
  .description('Everything still open, and what it blocks')
  .option('--blocking <phase>', 'Only questions that block this phase')
  .option('--json', 'Machine-readable')
  .action((opts: { blocking?: string; json?: boolean }) => {
    const blocking = !opts.blocking ? null
      : opts.blocking === TRANSITION_GATE ? TRANSITION_GATE
      : parsePhaseArg(opts.blocking)
    const qs = listQuestions(process.cwd(), blocking)

    if (opts.json) { console.log(JSON.stringify(qs, null, 2)); return }

    const open    = qs.filter(q => q.status === 'open')
    const assumed = qs.filter(q => q.status === 'assumed' || q.result === 'negative')

    console.log('')
    console.log(chalk.bold('SiSaaS — Questions for the founder'))
    console.log(chalk.gray('─'.repeat(64)))
    console.log('')

    if (qs.length === 0) { console.log(chalk.gray('  Nothing recorded.')); console.log(''); return }

    if (open.length) {
      console.log(chalk.yellow(`  OPEN — ${open.length}`))
      for (const q of open) {
        console.log(`    ${chalk.bold(q.id)}  ${chalk.gray(`asked by ${q.asked_by}`)}` +
                    (q.blocks ? chalk.red(`  blocks ${q.blocks}`) : ''))
        console.log(`      ${q.question}`)
        // An item is founder-only either because it always was, or because somebody said so to
        // get past a gate. Those are different situations and the second one is the one worth
        // re-reading later, so it travels with the question rather than sitting in the JSON.
        if (q.founder_only_because) {
          console.log(chalk.yellow(`      founder-only because: ${q.founder_only_because}`))
        }
      }
      console.log('')
    }
    if (assumed.length) {
      console.log(chalk.cyan(`  ASSUMED — ${assumed.length}  (closed with a position, not an answer)`))
      for (const q of assumed) {
        const dir = q.direction === 'optimistic' ? chalk.yellow(q.direction) : chalk.gray(q.direction!)
        console.log(`    ${chalk.bold(q.id)}  ${dir}`)
        console.log(`      ${q.assumed_position}`)
        console.log(chalk.gray(`      flips when: ${q.revisit_trigger}`))
      }
      console.log('')
    }

    // An open question is not a blocker by itself — it becomes one at the freeze, where a scope
    // nobody settled gets signed as though it were decided.
    if (open.length) {
      console.log(chalk.gray('  `refinement` must not freeze while a question touching SCOPE is open.'))
      console.log(chalk.gray('  Close each with `sisaas ask answer` or `sisaas ask assume`.'))
      console.log('')
    }
  })
