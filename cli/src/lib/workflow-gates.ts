import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { harnessRoot } from './state'

/**
 * A project check, as `scripts/lib/project-checks.js` declares it. Read at RUNTIME from the
 * harness repo rather than copied here, deliberately: a second list of the same checks is a
 * second thing somebody has to keep true by hand, and the first time somebody forgets, it is
 * wrong in the direction that reads as fine.
 */
interface ProjectCheck {
  script: string
  why: string
}

export interface GateGap {
  /** `scripts/check-open-findings.js` — the path as the declaration writes it. */
  script: string
  /** `.sisaas/scripts/check-open-findings.js` — where it lives inside a project. */
  installed: string
  /** The defect it exists for, in one line. */
  why: string
  /** The workflow step to paste, taken verbatim from the template. `null` if the template has none. */
  step: string | null
}

export interface GateAudit {
  repo: string
  workflow: string
  workflowExists: boolean
  declared: number
  named: number
  /** Shipped into the project, and the project's own workflow never names it. */
  unnamed: GateGap[]
  /** Declared by the harness and never shipped into this project at all. */
  absent: GateGap[]
}

/**
 * The gaps, written out so they can be obeyed: every missing gate named, and for the ones already
 * on disk, the exact step to paste and the exact file to paste it into.
 *
 * Shared by `story start` (where it blocks a dispatch) and `story gates` (where it is the whole
 * command), because a second copy of this text is a second thing that goes stale — and the
 * smoke test drives the second surface, so the message the smoke asserts on is the one an
 * implementer actually reads.
 */
export function reportGateGaps(gates: GateAudit, write: (s: string) => void): void {
  const total = gates.unnamed.length + gates.absent.length
  const one = total === 1
  write(`❌ This project runs ${gates.named} of ${gates.declared} project gates — ${total} ${one ? 'is' : 'are'} installed nowhere ${one ? 'it' : 'they'} can fail.`)
  write('')
  if (!gates.workflowExists) {
    write(`   ${gates.workflow} does not exist, so NO gate runs in this project's CI.`)
    write('')
  }
  for (const g of gates.unnamed) {
    write(`   ${g.installed} — shipped, and this project's workflow never names it`)
    write(`      ${g.why.slice(0, 160)}`)
  }
  for (const g of gates.absent) {
    write(`   ${g.installed} — declared by the harness, never shipped to this project`)
  }
  write('')
  if (gates.unnamed.length > 0) {
    write(`   Paste into ${gates.workflow}, alongside the steps already there:`)
    write('')
    for (const g of gates.unnamed) {
      if (g.step) { write(g.step); write('') }
      else write(`      - run: node ${g.installed}`)
    }
  }
  if (gates.absent.length > 0) {
    write('   For the ones that never arrived, ship them first, then add their steps:')
    write('     npx sisaas upgrade')
    write('')
  }
}

/** The step block in a workflow that runs `basename`, verbatim, comments included. */
function stepFor(workflowText: string, basename: string): string | null {
  const lines = workflowText.split(/\r?\n/)
  const starts: number[] = []
  lines.forEach((l, i) => { if (/^ {6}- name:/.test(l)) starts.push(i) })
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s]
    const to = s + 1 < starts.length ? starts[s + 1] : lines.length
    const block = lines.slice(from, to)
    if (block.some(l => l.includes(basename))) {
      while (block.length && block[block.length - 1].trim() === '') block.pop()
      return block.join('\n')
    }
  }
  return null
}

/**
 * Which project checks this project has, and which of them its own CI actually runs.
 *
 * Returns `null` when the question cannot be asked — no harness repo reachable, or no
 * declaration to read. `null` means UNKNOWN, never "all good": this whole module exists because
 * a mechanism that cannot see its subject reports zero and reads as a pass.
 *
 * TWO gaps, not one, because they have two different remedies and the measurement found both:
 *
 *   `unnamed`  the check file is IN the project and the workflow does not name it. the field run, measured
 *              2026-09-15: `check-open-findings.js` — shipped, correct, proven red against its own
 *              fixture, and never run in CI once.
 *   `absent`   the check was never shipped to the project at all. the dogfood project, measured the
 *              same day: 5 of the 14 declared checks are on disk, and its workflow names exactly
 *              those 5. Reporting only `unnamed` would have called that project CLEAN while it
 *              runs five gates out of fourteen — the vacuous pass this story exists to prevent,
 *              reproduced inside the fix for it.
 */
export function auditProjectGates(cwd: string): GateAudit | null {
  const repo = harnessRoot()
  if (!repo) return null

  const declPath = join(repo, 'scripts', 'lib', 'project-checks.js')
  if (!existsSync(declPath)) return null
  let checks: ProjectCheck[]
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require(declPath) as { PROJECT_CHECKS?: ProjectCheck[] }
    if (!Array.isArray(mod.PROJECT_CHECKS) || mod.PROJECT_CHECKS.length === 0) return null
    checks = mod.PROJECT_CHECKS
  } catch {
    return null
  }

  const workflow = join(cwd, '.github', 'workflows', 'sisaas-gates.yml')
  const workflowExists = existsSync(workflow)
  const text = workflowExists ? readFileSync(workflow, 'utf-8') : ''

  const templatePath = join(repo, 'template', '.github', 'workflows', 'sisaas-gates.yml')
  const templateText = existsSync(templatePath) ? readFileSync(templatePath, 'utf-8') : ''

  const unnamed: GateGap[] = []
  const absent: GateGap[] = []
  let named = 0

  for (const c of checks) {
    const basename = c.script.split('/').pop() as string
    const installed = `.sisaas/${c.script}`
    const gap: GateGap = {
      script: c.script,
      installed,
      why: c.why,
      step: templateText ? stepFor(templateText, basename) : null,
    }
    if (!existsSync(join(cwd, '.sisaas', ...c.script.split('/')))) { absent.push(gap); continue }
    if (text.includes(basename)) named++
    else unnamed.push(gap)
  }

  return { repo, workflow, workflowExists, declared: checks.length, named, unnamed, absent }
}
