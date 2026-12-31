import {
  SiSaaSState, Profile, Rigor, GateMode, BuildShape, ImplementationMode, TestingMode, StoryRisk,
  RIGOR_PHASES, TESTING_MODE_APPLIES, NON_BUILDING_RIGOR, PhaseId,
} from './state'

/**
 * Profiles — one word for the whole "how much process" decision.
 *
 * Every value below is an ordinary axis; a profile only chooses them together so they cannot
 * contradict each other. Overrides stay possible (`sisaas axis set …`) and are recorded as
 * `explicit`, which is what makes the profile read as `fast*` afterwards.
 */
export interface ProfileAxes {
  rigor: Rigor
  gate_mode: GateMode
  build_shape: BuildShape
  implementation_mode: ImplementationMode
  testing_mode: TestingMode
  story_risk_default: StoryRisk
}

export const PROFILES: Record<Profile, ProfileAxes & { summary: string; when: string }> = {
  explore: {
    rigor: 'reduced', gate_mode: 'human', build_shape: 'per-story',
    implementation_mode: 'semi', testing_mode: 'batched', story_risk_default: 'low',
    summary: 'plan only — 8 phases at reduced depth, never builds',
    when: 'validating an idea before spending on code',
  },
  fast: {
    rigor: 'light', gate_mode: 'auto', build_shape: 'build-first',
    implementation_mode: 'autonomous', testing_mode: 'batched', story_risk_default: 'low',
    summary: 'all 12 phases at reduced depth · you sign definition, refinement and the crossing into build, an agent signs the rest · build everything, then test and review once',
    when: 'speed; the product is tested end to end with the reference cases instead of story by story',
  },
  balanced: {
    rigor: 'full', gate_mode: 'human', build_shape: 'per-story',
    implementation_mode: 'semi', testing_mode: 'batched', story_risk_default: 'normal',
    summary: 'all 12 phases at full depth · you sign every gate · per story with 1 pause · mutation at the end',
    when: 'moderate risk',
  },
  strict: {
    rigor: 'full', gate_mode: 'human', build_shape: 'per-story',
    implementation_mode: 'supervised', testing_mode: 'full', story_risk_default: 'normal',
    summary: 'all 12 phases at full depth · you sign every gate · per story with 3 pauses · mutation per story',
    when: 'payments, health, sensitive personal data',
  },
}

export const PROFILE_AXES: (keyof ProfileAxes)[] =
  ['rigor', 'gate_mode', 'build_shape', 'implementation_mode', 'testing_mode', 'story_risk_default']

/**
 * Axes whose value is recorded but means nothing for this project, and why.
 *
 * The defect this answers: `build-first` with `testing_mode: full` printed as if mutation would
 * run per story; `reduced` with `implementation_mode: supervised` printed three pauses per story
 * for a project that can never write code. A knob that does nothing must say so.
 */
export function inertAxes(state: Pick<SiSaaSState, 'rigor' | 'build_shape' | 'core'>): Partial<Record<keyof ProfileAxes, string>> {
  const out: Partial<Record<keyof ProfileAxes, string>> = {}
  if (state.rigor === NON_BUILDING_RIGOR) {
    const why = 'rigor: reduced never builds'
    out.build_shape = why
    out.implementation_mode = why
    out.testing_mode = why
    out.story_risk_default = why
    return out
  }
  if (state.build_shape === 'build-first') {
    out.implementation_mode = 'build-first pauses once, at the end'
    out.testing_mode = 'build-first has no per-story mutation; the whole product is tested once'
    out.story_risk_default = 'build-first has no per-story ceremony to scale'
  }
  if (state.core && !TESTING_MODE_APPLIES[state.core]) {
    out.testing_mode = `core: ${state.core} ships no maintained product code`
  }
  return out
}

/** Axes that differ from the profile and are not inert — what makes it read `fast*`. */
export function profileDrift(state: SiSaaSState): (keyof ProfileAxes)[] {
  if (!state.profile) return []
  const base = PROFILES[state.profile]
  const inert = inertAxes(state)
  return PROFILE_AXES.filter(k => !inert[k] && String(state[k]) !== String(base[k]))
}

export function profileLabel(state: SiSaaSState): string {
  if (!state.profile) return 'custom (predates profiles)'
  return profileDrift(state).length > 0 ? `${state.profile}*` : state.profile
}

/** The four phases `reduced` does not run. */
export const REDUCED_DROPS: PhaseId[] =
  RIGOR_PHASES.full.filter(p => !RIGOR_PHASES.reduced.includes(p))

export interface ProfileChange {
  axes: { axis: keyof ProfileAxes; from: string; to: string }[]
  reopened: PhaseId[]   // skipped → pending
  skipped: PhaseId[]    // pending → skipped
  keptApproved: PhaseId[]
}

/**
 * Apply a profile to a project, init or mid-run. Mutates `state`.
 *
 * Mid-run the gates are the state, so a rigor change acts only on what has not run: moving off
 * `reduced` reopens its four dropped phases that are `skipped`; moving onto it skips the ones
 * still `pending`. An approved gate is never touched. `implementation`'s shape and pauses take
 * effect the next time the leader starts or resumes it.
 */
export function applyProfile(state: SiSaaSState, profile: Profile, reason: string): ProfileChange {
  const target = PROFILES[profile]
  const change: ProfileChange = { axes: [], reopened: [], skipped: [], keptApproved: [] }

  if (state.rigor !== target.rigor && (state.rigor === NON_BUILDING_RIGOR || target.rigor === NON_BUILDING_RIGOR)) {
    for (const ph of REDUCED_DROPS) {
      const g = state.gates[ph]
      if (target.rigor === NON_BUILDING_RIGOR) {
        if (g === 'pending') { state.gates[ph] = 'skipped'; change.skipped.push(ph) }
        else if (g === 'approved') change.keptApproved.push(ph)
      } else if (g === 'skipped') {
        state.gates[ph] = 'pending'; change.reopened.push(ph)
      }
    }
  }

  for (const axis of PROFILE_AXES) {
    const from = String(state[axis])
    const to = String(target[axis])
    if (from !== to) change.axes.push({ axis, from, to });
    (state as unknown as Record<string, unknown>)[axis] = target[axis]
    state.axis_origins = {
      ...state.axis_origins,
      [axis]: { value: to, origin: 'derived', from: 'profile' },
    }
  }

  // A profile replaces every override, so the reasons that defended them no longer apply.
  state.axis_reasons = { profile: reason }
  state.profile = profile
  return change
}
