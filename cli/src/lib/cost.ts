import { SiSaaSState, PhaseId, PHASE_ORDER, tokenUsagePhase, COST_WARN_RATIO } from './state'

/**
 * Measured cost against expected cost — the comparison `token_usage` never had.
 *
 * `track-token-usage.js` has recorded tokens per phase since Sprint 9A and `status` has
 * displayed them ever since. Nothing ever DECIDED with the number: no baseline, no threshold,
 * no comparison, so a phase costing twice what it used to looked exactly like a phase costing
 * what it always did. That is M1 verbatim — *instrumenting is not learning* — and it is the
 * complaint that started Sprint 17, still closed by instruction rather than by mechanism.
 *
 * What this adds is one ratio. It warns and never blocks, because a phase legitimately costs
 * more when it is doing more, and a control that stops work over a number nobody agreed to
 * gets removed rather than obeyed.
 */
export interface PhaseCost {
  phase: PhaseId
  used: number
  /** null when this phase has no baseline. Reported as unknown, never as "fine". */
  baseline: number | null
  ratio: number | null
  over: boolean
}

export interface CostReport {
  rows: PhaseCost[]
  /** Usage recorded under a key that resolves to no phase — `unknown`, or a stray hand edit. */
  unattributed: { key: string; used: number }[]
  totalUsed: number
  /** Sum of the baselines of the phases that actually ran. Comparable to `totalUsed`. */
  totalBaseline: number
  worst: PhaseCost | null
}

export function costReport(state: SiSaaSState): CostReport {
  const used = new Map<PhaseId, number>()
  const unattributed: { key: string; used: number }[] = []

  for (const [key, tokens] of Object.entries(state.token_usage ?? {})) {
    const phase = tokenUsagePhase(key)
    if (phase === null) { unattributed.push({ key, used: tokens }); continue }
    used.set(phase, (used.get(phase) ?? 0) + tokens)
  }

  const baselines = state.token_baseline ?? {}
  const rows: PhaseCost[] = [...used.entries()]
    .map(([phase, u]) => {
      const b = typeof baselines[phase] === 'number' && baselines[phase] > 0 ? baselines[phase] : null
      const ratio = b === null ? null : u / b
      return { phase, used: u, baseline: b, ratio, over: ratio !== null && ratio >= COST_WARN_RATIO }
    })
    .sort((a, b) => PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase))

  const totalUsed = rows.reduce((s, r) => s + r.used, 0) + unattributed.reduce((s, r) => s + r.used, 0)
  const totalBaseline = rows.reduce((s, r) => s + (r.baseline ?? 0), 0)

  const withRatio = rows.filter(r => r.ratio !== null)
  const worst = withRatio.length === 0
    ? null
    : withRatio.reduce((a, b) => ((b.ratio as number) > (a.ratio as number) ? b : a))

  return { rows, unattributed, totalUsed, totalBaseline, worst }
}

/** `2.3×` — the sentence a cost regression has to produce to be visible without measuring by hand. */
export function ratioLabel(r: number): string {
  return `${r.toFixed(1)}×`
}

/**
 * Thousands separators, pinned to en-US.
 *
 * A bare `toLocaleString()` follows the machine's locale, and on a Spanish-configured machine
 * 473000 renders as `473.000` — which reads as four hundred and seventy-three. A token count
 * that means different things on different laptops is not a measurement.
 */
export function formatTokens(n: number): string {
  return n.toLocaleString('en-US')
}

const storyTokenFormatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/** Keep the compact story labels in sync with the panel's formatter. */
export function formatStoryTokens(n: number): string {
  return `${storyTokenFormatter.format(n).toLowerCase()} tok`
}

export function storyTokens(state: SiSaaSState, id: string): number | null {
  const tokens = state.token_usage_by_story?.[id]
  return typeof tokens === 'number' && Number.isFinite(tokens) ? tokens : null
}
