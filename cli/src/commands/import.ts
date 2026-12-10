// Minimum import for implementation (phase-11-sdd, ss-leader, ss-spec-author, ss-implementer):
//   PRD and Architecture for behavior and stack; Design System for UI work only.
//   The feature list supplies story IDs, titles, statuses and acceptance criteria.
//   Derive the Markdown backlog that implementation and trace read from those same stories.
//   init supplies AGENTS.md, playbook and conventions. Environment readiness and per-story
//   specs belong to the existing transition checklist and implementation flow respectively.
//   The transition waits on reconciled scope, imported/skipped refinement and a human signature.

import { Command } from 'commander'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { TextDecoder } from 'node:util'
import { checkedFile } from '../lib/h1'
import { statePath } from '../lib/layout'
import { HARNESS_1, NON_BUILDING_RIGOR, TRANSITION_GATE, gateLogPhase, isGateApproval,
         isHarness1, nextPhase, readState, writeState } from '../lib/state'
import { PHASE_OUTPUTS } from './gate'
import { skipPhase } from './phase'
import { FEATURE_LIST_PATH, acceptanceOf, idOf, parseFeatureList } from './story'

const { redact } = require('../../../hooks/lib/secret-shapes.js') as { redact(text: string): string | null }

type Options = { prd: string; architecture: string; design?: string; backlog: string; dryRun?: boolean }
type Output = { to: string; bytes: Buffer; from: string }

const humanSignature = 'A human must run sisaas gate approve --phase transition in their own terminal or sign in sisaas panel.'
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const message = (err: unknown) => err instanceof Error ? err.message : String(err)
const safePath = (path: string) => (redact(path) ?? '[redacted]').replace(/[\u0000-\u001f\u007f]/g, ' ')

function writeOutputs(root: string, outputs: Output[], save: () => void): void {
  const plans = outputs.map(({ to, bytes }) => {
    const target = checkedFile(root, to)
    const existing = statSync(target, { throwIfNoEntry: false })
    return { target, bytes, mode: existing?.mode, before: existing ? readFileSync(target) : null,
      temporary: target + '.' + randomUUID() + '.tmp' }
  })
  const installed: typeof plans = []
  const createdDirs: string[] = []
  try {
    for (const plan of plans) {
      const parent = dirname(plan.target)
      const first = mkdirSync(parent, { recursive: true })
      if (first) {
        for (let dir = parent; dir !== dirname(first); dir = dirname(dir)) createdDirs.push(dir)
      }
      writeFileSync(plan.temporary, plan.bytes, { flag: 'wx', mode: plan.mode })
    }
    for (const plan of plans) {
      renameSync(plan.temporary, plan.target)
      installed.push(plan)
    }
    save()
  } catch (err) {
    for (const plan of installed.reverse()) {
      if (plan.before) writeFileSync(plan.target, plan.before)
      else rmSync(plan.target)
    }
    for (const plan of plans) rmSync(plan.temporary, { force: true })
    for (const dir of createdDirs.sort((a, b) => b.length - a.length)) rmdirSync(dir)
    throw err
  }
}

export const importCommand = new Command('import')
  .description('Import Strategy documents and prepare them for human signature at the Transition Gate')
  .requiredOption('--prd <file>', 'Product requirements document (UTF-8)')
  .requiredOption('--architecture <file>', 'Technical architecture (UTF-8)')
  .option('--design <file>', 'Design system for UI stories (UTF-8)')
  .requiredOption('--backlog <file>', 'MVP story list (feature_list.json)')
  .option('--dry-run', 'Validate and print the plan without changing the project')
  .action((opts: Options) => {
    const root = process.cwd()
    try {
      const path = statePath(root)
      const before = existsSync(path) ? readFileSync(path) : null
      const initial = readState()
      if (initial.rigor === NON_BUILDING_RIGOR) throw new Error('Reduced rigor does not build. Import requires light or full rigor.')
      if (HARNESS_1.some(phase => initial.gates[phase] === 'approved') ||
          initial.gate_log.some(entry => isGateApproval(entry) && HARNESS_1.includes(gateLogPhase(entry.phase) as typeof HARNESS_1[number]))) {
        throw new Error('A Strategy gate has already been approved. Import requires a project without Strategy signatures.')
      }
      if (!isHarness1(initial.current_phase) || initial.harness === 'build' || initial.gates[TRANSITION_GATE] !== 'pending') {
        throw new Error('Import requires a Strategy project with its Transition Gate pending.')
      }

      const problems: string[] = []
      const outputs: Output[] = []
      const inputs = [
        ['prd', opts.prd, PHASE_OUTPUTS.definition[1]],
        ['architecture', opts.architecture, PHASE_OUTPUTS.architecture[0]],
        ['design', opts.design, PHASE_OUTPUTS.design[1]],
        ['backlog', opts.backlog, FEATURE_LIST_PATH],
      ] as const
      for (const [flag, source, to] of inputs) {
        if (source === undefined) continue
        const from = resolve(root, source)
        const label = `--${flag} (${safePath(from)})`
        let bytes: Buffer
        try {
          if (!statSync(from).isFile()) throw new Error()
          bytes = readFileSync(from)
        } catch {
          problems.push(`${label}: could not read a regular file.`)
          continue
        }

        let contents: string
        try { contents = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
        catch {
          problems.push(`${label}: expected UTF-8 text.`)
          continue
        }
        if (/[\u0000-\u0008\u000e-\u001f\u007f]/.test(contents) || !contents.trim()) {
          problems.push(`${label}: expected non-empty text.`)
          continue
        }

        if (flag === 'backlog') {
          try {
            const { stories } = parseFeatureList(contents, true)
            const sections = stories.map(story =>
              `## ${idOf(story)} — ${story.title}\n\n${acceptanceOf(story).map(criterion => `- ${criterion}`).join('\n')}`)
            outputs.push({ from, to: PHASE_OUTPUTS.backlog[0], bytes: Buffer.from('# MVP Backlog\n\n' + sections.join('\n\n') + '\n') })
          } catch (err) {
            problems.push(`${label}: ${message(err)}`)
          }
        }
        outputs.push({ from, to, bytes })
      }
      for (const { to } of outputs) {
        try { checkedFile(root, to) }
        catch { problems.push(`${to}: expected a regular destination and directories within the project.`) }
      }
      if (problems.length) throw new Error(problems.join('\n'))

      if (opts.dryRun) {
        console.log('Dry run — import plan:')
        for (const { from, to } of outputs) console.log(`  ${safePath(from)} → ${to}`)
        console.log('  Record provenance, skip Strategy gates and reconcile the backlog for transition review.')
      } else {
        const at = new Date().toISOString()
        initial.imported = { at, files: outputs.map(({ from, to, bytes }) => ({ from: safePath(from), to, sha256: digest(bytes) })) }
        for (const phase of HARNESS_1) skipPhase(initial, phase, 'imported', at)
        initial.current_phase = nextPhase('viability')
        initial.backlog_state = 'reconciled'
        initial.mvp_backlog_frozen = false
        initial.mvp_backlog_frozen_at = null
        initial.viability_score = null

        const lock = path + '.import-lock'
        mkdirSync(lock)
        try {
          if (!before || !readFileSync(path).equals(before)) throw new Error('Project state changed. Run the import again.')
          writeOutputs(root, outputs, () => {
            if (!before || !readFileSync(path).equals(before)) throw new Error('Project state changed. Run the import again.')
            writeState(initial, root)
          })
        } finally {
          rmdirSync(lock)
        }
        console.log('Documents imported. The Transition Gate is pending review.')
      }
      console.log(humanSignature)
    } catch (err) {
      console.error(redact(message(err)) ?? 'Import failed.')
      console.error('After resolving the issues above, rerun sisaas import with --dry-run to check the plan.')
      process.exitCode = 1
    }
  })
