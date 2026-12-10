import { readFileSync, existsSync } from 'fs'
import { statePath as layoutStatePath, openQuestionsPath, handoffLegacyPath } from './layout'
import { join, dirname, relative, sep } from 'path'
import chalk from 'chalk'
import { RECEIPTS_PATH, ReceiptLedgerError, publishReceipts, readReceipts, replaceAtomically, withReceiptLock } from './receipts-ledger'

/**
 * The version of the harness a run was produced by.
 *
 * **What this replaces.** Until 2026-08-11 `init` copied the 24 phase-agent files into every
 * project's `.claude/agents/` — 448 KB — and the stated reason was that a pinned copy makes a
 * run reproducible. It did not. Both copies were executable (`sisaas:ss-backlog` from the
 * installed plugin, `ss-backlog` from the project) and **nothing declared which one runs**;
 * in the last full run the orchestrator invoked the plugin's, so the project's copies never
 * participated and were stale before the run ended. Copying files reproduces nothing if
 * nobody guarantees they are the ones executed.
 *
 * A version stamp does what the copy claimed to do, and it is the mechanism the gate seal
 * already uses for documents: record which version produced the signature, and someone can
 * install that version and repeat it.
 *
 * **Why `.claude-plugin/plugin.json` is the authority.** The thing being versioned is the
 * *plugin* — that is what carries the one executable agent roster, and its manifest is what
 * Claude Code reads when installing it. The root `package.json` versions the npm packaging of
 * the same tree and currently agrees (both 1.1.0); it is the fallback, not the source.
 * `cli/package.json` (0.2.0) is deliberately NOT consulted: it versions the CLI build, which
 * is a different artifact from the roster, and reading it would stamp a project with a number
 * that says nothing about which agents ran.
 */
export const UNKNOWN_HARNESS_VERSION = 'unknown'

/**
 * The installed plugin's root — the directory holding `.claude-plugin/`.
 *
 * Walked up from the compiled CLI (`<root>/cli/dist/index.js`) rather than from `process.cwd()`,
 * which is the project. Anchored on `.claude-plugin/` and never on a `package.json`, because
 * `cli/package.json` sits one level up from the compiled bundle and carries the same `name`
 * with a different version — matching on the name would silently pick it.
 */
export function harnessRoot(): string | null {
  let dir = __dirname
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, '.claude-plugin', 'plugin.json'))) return dir
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

/**
 * The installed harness version, or `'unknown'`.
 *
 * `'unknown'` is a real answer and never a zero: a CLI installed without the plugin tree
 * beside it genuinely cannot say which roster it would invoke, and recording a guess would be
 * worse than recording the gap — a stamp exists to be trusted at reproduction time.
 */
export function harnessVersion(): string {
  const root = harnessRoot()
  if (root === null) return UNKNOWN_HARNESS_VERSION
  for (const rel of [['.claude-plugin', 'plugin.json'], ['package.json']]) {
    try {
      const v = (JSON.parse(readFileSync(join(root, ...rel), 'utf-8')) as { version?: unknown }).version
      if (typeof v === 'string' && v.trim()) return v.trim()
    } catch { /* try the fallback */ }
  }
  return UNKNOWN_HARNESS_VERSION
}

export type GateStatus = 'pending' | 'approved' | 'skipped' | 'needs_revision' | 'revising'

// 'gate-rejection' follows the precedent set by 'retro': a distinct kind of
// entry that lives in the SAME log so ss-learn picks it up alongside everything
// else, but stays filterable by category. A separate array would be a second
// place to look, and the lesson of §67 is that memory nobody reads is the
// problem — not memory that is missing.
export type CorrectionCategory =
  | 'scope' | 'tech-stack' | 'data-model' | 'ux' | 'pricing'
  // `market` and `language` are the two widest-cascading corrections there are, and
  // both were missing: a market pivot invalidates Phase 2 outright and reaches 3, 4,
  // 6, 8 and 9, while a product-language change rewrites every Phase 4.5, 8 and 11
  // string. Logged as `other` they are invisible to `ss-learn`'s pattern matching —
  // which is where a recurring pivot would otherwise have been caught.
  | 'market' | 'language'
  | 'legal' | 'content' | 'process' | 'other' | 'retro' | 'gate-rejection'

export interface CorrectionEntry {
  date: string
  phase: PhaseId
  what: string
  category: CorrectionCategory
  pattern: string
  cascade_checked: PhaseId[]
  updates_required: PhaseId[]
  /** Logged with `--immaterial`: the figure moved, no conclusion did, no gate was touched. */
  immaterial?: boolean
}

/**
 * How much the SDD cycle interrupts, and whether stories may run concurrently.
 *
 * Renamed from `Phase11Mode` / `phase_11_mode` on 2026-09-08. The phases stopped being numbers
 * long before that, and the renaming pass covered the phases and the prose that referred to
 * them — not the STATE SCHEMA, where the number went on living as a key name in sixteen places.
 * A checker reads documents; nothing read the shape of the record itself, so the one place the
 * old dialect could survive unexamined is exactly where it did.
 *
 * `readState` migrates the old key and DROPS it, rather than leaving both on disk: two keys for
 * one decision is the two-sources-of-truth defect this file already refuses elsewhere.
 */
/**
 * How many times `implementation` stops for a human PER STORY. Only meaningful when
 * `build_shape` is `per-story`; under `build-first` there are no per-story stops and this
 * axis is inert (see `inertAxes`).
 */
export type ImplementationMode = 'supervised' | 'semi' | 'autonomous'

export const IMPLEMENTATION_MODES: readonly ImplementationMode[] = ['supervised', 'semi', 'autonomous']

/**
 * The SHAPE of `implementation` — a different question from how often it pauses.
 *
 * `per-story` runs spec → implement → mutate → review for each story. `build-first`
 * (2026-10-03) builds every MVP story first, then tests the whole product once, then reviews
 * it once, and pauses once at the end.
 *
 * Why it exists. the field run closed 130 of 138 stories with a sealed receipt each and the product did
 * not work: the report rendered 2 of its 11 modules because no caller ever built the snapshot
 * the modules read, the embeddings write could never succeed, the chat lost its tool calls and
 * made data up. Every one of those defects lived BETWEEN stories, where a per-story review
 * cannot look, and every one was found by running one real case end to end. Meanwhile a story
 * cost ~40 minutes of testing plus ~40 of review.
 *
 * It shipped first as a fourth value of `implementation_mode`, which made that field answer
 * two questions at once ("how often do you stop me?" and "what shape is the build?") — so
 * build-first could not be asked for with a pause per epic. Split 2026-10-04; `readState`
 * migrates the old value.
 */
export type BuildShape = 'per-story' | 'build-first'
export const BUILD_SHAPES: readonly BuildShape[] = ['per-story', 'build-first']

/**
 * A named combination of every axis that answers "how much process" — the one decision a
 * founder actually wants to make. Seven knobs (rigor, gate_mode, build_shape,
 * implementation_mode, testing_mode, story_risk_default, plus core) combined into 216 states,
 * most of them meaningless (build-first with per-story mutation; reduced, which never builds,
 * with three pauses per story) and none of them nameable as "fast" or "careful".
 *
 * The axes stay, as advanced overrides recorded `explicit`; a profile with an override reads
 * as `fast*`. See `PROFILES` and `inertAxes`.
 */
export type Profile = 'explore' | 'fast' | 'balanced' | 'strict'
export const PROFILE_NAMES: readonly Profile[] = ['explore', 'fast', 'balanced', 'strict']
export const DEFAULT_PROFILE: Profile = 'fast'

/**
 * Who signs the Harness 1 gates (phases 0–10).
 *
 * `assisted` and `auto` reduce ceremony, they do not remove the floor: the gates
 * in ALWAYS_HUMAN_GATES below can never be signed by an agent, in any mode. An
 * agent approving its own market research is not a gate, it is a formality.
 *
 * **The floor only binds in `auto`.** Under `human` a human signs
 * *every* gate under it; `assisted` has an agent pre-check and a human still signs.
 * The floor is what survives when somebody moves off the default — reading
 * `ALWAYS_HUMAN_GATES` as "the only gates a human ever sees" is wrong, and wrong in
 * the direction that makes the change below look larger than it is.
 */
/*
 * `human` was called `supervised` until 2026-10-04 — the same word `implementation_mode`
 * uses for "three pauses per story", so `sisaas status` printed two different decisions under
 * one name. `readState` migrates the old value.
 */
export type GateMode =
  | 'human'       // human reads and signs every gate
  | 'supervised'  // legacy name of 'human' — readState migrates it, nothing writes it
  | 'assisted'    // an agent pre-checks against CHECKPOINTS.md and flags gaps; human still signs
  | 'auto'        // agent signs where permitted; the floor still applies

/**
 * Gates no mode may auto-approve. Enforced in `sisaas gate approve`.
 *
 * **Changed 2026-08-10 — a founder decision, recorded with its dissent in CATEDRA §68/§103.**
 * The list was `legal · viability · transition`; it is now `definition · refinement ·
 * transition`.
 *
 * **The decision.** The floor is placed where a mistake cascades furthest, not where it is
 * loudest. `definition` feeds six phases — TAM → pricing → tiers → GTM → viability — so
 * correcting it late is not a diff, it is redoing four phases. `refinement` is where every
 * ruling lands: the cross-alignment pass that decides which of two disagreeing documents is
 * right. Putting the mandatory stops there makes the cascade run manually at the two moments
 * that actually decide the project, and removes forced stops that were not buying attention
 * where it mattered.
 *
 * **The dissent, recorded because it was not answered.** The floor was never about leverage,
 * it was about **irreversibility**. Legal exposure is not reversible with a commit, and it does
 * not scale down with project size — that exact exception was attempted on 2026-08-10 and the
 * argument could not be written (§103). And on `viability`: whoever decides go/stop should not
 * be whoever produced the argument for going, which is precisely what an agent scoring its own
 * research and then signing the score is.
 *
 * **`transition` never left and was never in scope.** It is not a phase — it is the boundary
 * between the two harnesses and the system's only physically-enforced guard
 * (`hooks/check-transition-gate.js`, exit 2 on a Write). "It is impossible to write code before
 * validating" stays literally true because this entry stays here.
 *
 * **Scope.** This list binds in `gate_mode: auto` only. Under `human` a
 * human still signs every gate, including `legal` and `viability`.
 *
 * **Both new entries run at every rigor level, deliberately.** §103's rule is that a floor
 * expressed as "a human always signs this" only holds if the phase that produces it always
 * runs. `definition` and `refinement` are in `reduced`, `light` and `full` alike; a level that
 * dropped either would delete the floor rather than soften it.
 */
export const ALWAYS_HUMAN_GATES: string[] = ['definition', 'refinement', 'transition']

/**
 * How much of Harness 1 to run. Skipping a phase deliberately is an honest
 * decision; approving one without reading it is self-deception. This makes the
 * first option available so nobody is pushed into the second.
 */
/**
 * Three levels, and the third one earned its way back — 2026-08-10.
 *
 * **What was here before.** Two levels, `light` (nine phases) and `normal` (twelve). A third
 * name, `full`, had existed until earlier the same day and was **removed**: its phase list was
 * byte-identical to `normal`'s — twelve phases, same order, same members — and the "extra
 * evidence" it promised existed nowhere. No agent read the field, no grading changed, no
 * additional review ran. A third tier shipping the second tier's product is a false claim, and
 * this harness makes that kind of claim checkable everywhere else.
 *
 * The condition written down at the time (CATEDRA §68) was explicit: **if a stricter level ever
 * returns, it comes back with the mechanism that makes it strict, in the same commit.**
 *
 * **That condition is now satisfied, which is why `full` is back.** The mechanism is the
 * `If rigor is reduced or light` depth sections added to `ss-architecture.md`, `ss-design.md`
 * and `ss-backlog.md` in Sprint 17 (§102): a reduced solution-design walk, one hi-fi prototype
 * instead of three, default epics instead of the archetype templates. Those sections are real,
 * agents read them, and they are what a level can now *decline* to apply. `full` is the level
 * that reduces nothing — a difference that exists in files rather than in a table.
 *
 * The three axes it moves:
 *
 * | Level | Phases | Depth | Derived |
 * |---|---|---|---|
 * | `reduced` | 8 — design-only: no legal, marketing, business or viability | reduced | `testing: batched`, `story_risk: low` |
 * | `light`   | all 12 | reduced | same |
 * | `full`    | all 12 | full — nothing reduced anywhere | none |
 *
 * **`light` changed meaning, and that is the part to read twice.** It used to *drop phases*;
 * it now runs **all twelve** and buys its speed inside them instead. A project carrying
 * `rigor: light` from before this change was running nine phases and will not be re-read as
 * twelve — `rigor` is applied once at `init` (below) and its gates are already on disk.
 *
 * **`reduced` cannot cross into building, and that is enforced rather than documented.** It
 * ships a definition, an architecture, a design system and a backlog, and stops: nobody scored
 * whether the thing is worth building and nobody looked at legal exposure. See
 * `hooks/check-transition-gate.js`.
 *
 * **This field is applied once, at `init`, and never read again — with one exception.**
 * `RIGOR_PHASES` below has exactly one consumer — `init.ts`, which uses it to mark the phases
 * this level does not run as `skipped`. From that moment the *gates* are the state; `rigor` is
 * only the record of what was chosen. Editing it in `state.json` mid-run therefore activates
 * no phase and skips none. The way to change what runs after `init` is to move the gates —
 * `sisaas phase skip <name>` to drop one, `sisaas gate reject --phase <name>` to put a skipped
 * one back in play — because the gates are what every other command reads.
 *
 * The exception is deliberate and is the only one: the transition hook reads `rigor === 'reduced'`
 * to refuse the crossing into code, because "this tier does not build" is a property of the
 * *tier*, not of any one gate, and no gate state expresses it.
 */
export type Rigor =
  | 'reduced' // design-only: 8 phases, reduced depth. Produces a plan, never a build
  | 'light'   // all 12 phases, reduced depth — the speed comes from inside the phases
  | 'full'    // all 12 phases, full depth. Nothing is reduced anywhere (default)

/**
 * Phases Harness 1 runs at each rigor level.
 *
 * **`definition` and `refinement` are in all three lists and may not leave any of them.**
 * They are `ALWAYS_HUMAN_GATES` — the floor saying no agent may sign them in `auto` mode —
 * and §103's rule is that such a floor only holds if the phase producing it always runs. A
 * phase that never runs has no gate to sign, by a human or otherwise; dropping one from a
 * level would delete the floor rather than soften it. `scripts/check-doctrine-sync.js` compares
 * these two lists and exits 1 when a level omits a floor gate, so this cannot rot into a
 * comment the way §103's case did.
 *
 * **What `reduced` drops, and why the four go together.** `legal`, `marketing`, `business` and
 * `viability`. Each of those either prices the venture or exposes it, and the tier exists to
 * answer "what would this thing be?" and stop — so it produces a definition, an architecture,
 * a design system and a backlog, and hands them over. It is the only level whose omissions are
 * load-bearing enough that the harness refuses to build from it at all; the refusal lives in
 * `hooks/check-transition-gate.js`, not in this comment.
 *
 * **`light` and `full` carry the same twelve.** Their difference is depth, and it lives in the
 * phase agents' `If rigor is reduced or light` sections, not here — which is exactly the
 * mechanism whose absence got the earlier `full` deleted.
 */
export const RIGOR_PHASES: Record<Rigor, PhaseId[]> = {
  reduced: ['preflight','intake','market','definition','architecture','design','backlog','refinement'],
  light:   ['preflight','intake','market','definition','architecture','design','legal','backlog','marketing','business','refinement','viability'],
  full:    ['preflight','intake','market','definition','architecture','design','legal','backlog','marketing','business','refinement','viability'],
}

/**
 * Rigor levels whose phase agents apply their `If rigor is reduced or light` sections.
 *
 * One exported constant rather than `rigor !== 'full'` written in four places: the set of
 * depth-reducing levels is a fact about the harness, and the day a fourth level appears the
 * three-way comparison scattered across agents and CLI is where it would go wrong silently.
 */
export const DEPTH_REDUCED: Rigor[] = ['reduced', 'light']

/**
 * The level that cannot cross into Harness 2.
 *
 * Named rather than inlined because `hooks/check-transition-gate.js` — plain JS, no way to
 * import the compiled CLI — restates the same comparison, and a named constant is what makes
 * the duplication findable when the levels move.
 */
export const NON_BUILDING_RIGOR: Rigor = 'reduced'

/**
 * When mutation testing runs in Phase 11. Never affects the eval gate for
 * `ai: true` stories — without evals a prompt is simply unverified, and there is
 * no cheap substitute for that.
 */
export type TestingMode =
  | 'full'       // unit + mutation per story (default)
  | 'batched'    // unit per story, mutation once over the finished batch
  | 'unit-only'  // no mutation — defensible for throwaway prototypes

/**
 * Ceremony per story in Phase 11 — the fourth mechanism that answers "how much process".
 *
 * The values and the rule are `specs/feature_list.json`'s: `low` only when the story touches
 * ≤2 files, has no auth/billing/user-data/migration/new-dependency surface, is reversible with
 * one commit and is `ai: false`. What was missing is the DEFAULT for the ones nobody classified,
 * which lived as the word "normal" in two prose files and knew nothing about `rigor`.
 */
export type StoryRisk = 'low' | 'normal'

/**
 * Cores where `testing_mode` describes something that exists.
 *
 * The line is **does this project ship and maintain code?** — not "is there any code at all",
 * which would be true almost everywhere. `hardware` ships a companion app and `model` ships a
 * serving path, so mutation testing buys the same thing there it buys in `software`. In
 * `business` there is no product code; in `research` the code is analysis instrumentation run
 * once against one dataset; in `concept` the prototype exists to be thrown away. Mutating a
 * throwaway to prove its tests would catch a bug nobody will ever ship is ceremony over an
 * artifact with no future.
 *
 * The field is still RECORDED for those three, never applied — and `init` says which, because
 * the defect being closed is not the wrong default, it is `testing_mode: full` sitting in
 * `state.json` of a `core: business` project looking exactly like a decision someone made.
 */
export const TESTING_MODE_APPLIES: Record<ProjectCore, boolean> = {
  software: true, hardware: true, model: true,
  business: false, research: false, concept: false,
}

/**
 * How an axis came to hold the value it holds.
 *
 * `explicit` — a human typed it. `derived` — another axis implied it, and `from` says which.
 * `default` — nobody chose, and the harness's default stood.
 *
 * **The three are kept apart because collapsing them is the defect.** `axis_reasons` already
 * preserves *why* a departure was made; this preserves *who made it*. A derived default that
 * a reader can no longer tell from a decision is the same failure as `rigor: light` reading
 * like a default nobody thought about — one level up, and now that the harness derives values
 * on its own it is the harness that would be laundering them.
 */
export type AxisOrigin = 'explicit' | 'derived' | 'default'

export interface AxisDecision {
  /** The effective value, as a string, whatever the axis's own type is. */
  value: string
  origin: AxisOrigin
  /** The axis that implied this one. Present only when `origin: 'derived'`. */
  from?: string
  /** One sentence, printed by `init` and readable in `state.json`. */
  why?: string
  /**
   * Recorded, never applied — the value is meaningless for this project.
   *
   * Distinct from a value that simply was not chosen: inert says the QUESTION does not
   * apply here, so no default could have been right.
   */
  inert?: boolean
}

/**
 * The composition rules between the axes that all answer "how much process".
 *
 * **The defect.** Four mechanisms answered that one question — `rigor` (which Harness 1
 * phases run), the `If rigor is reduced or light` sections inside the phase agents (depth
 * within a phase), `testing_mode` (mutation in Harness 2) and `risk` per story (per story) —
 * and none knew the others existed. So `init` demanded four independent decisions, half of
 * them software-shaped, and then applied the software-shaped ones to the five cores that are
 * not software. `testing_mode: full` was the default on `core: business`, where there is no
 * code to test.
 *
 * Composition rather than more validation: a warning tells someone their answers disagree,
 * a derivation means the second answer did not have to be given. The founder can still
 * override every one of them, and an override is recorded as `explicit` so it never looks
 * like this function's work.
 *
 * Pure and total: same inputs, same outputs, no filesystem. `init` is its only caller today;
 * putting it here rather than in `init.ts` is what stops a second copy of the rules from
 * appearing the first time another command needs to know what `light` implies.
 */
export interface AxisInput {
  core: ProjectCore
  rigor: Rigor
  gateMode: GateMode
  /** The value on the command line — meaningful only together with `testingExplicit`. */
  testing: TestingMode
  /** True when the founder actually typed `--testing`, false when commander's default stood. */
  testingExplicit: boolean
}

export interface AxisComposition {
  testing_mode: TestingMode
  story_risk_default: StoryRisk
  origins: Record<string, AxisDecision>
}

export function composeAxes(input: AxisInput): AxisComposition {
  const origins: Record<string, AxisDecision> = {}

  origins.core = {
    value: input.core,
    origin: input.core === 'software' ? 'default' : 'explicit',
  }
  origins.rigor = {
    value: input.rigor,
    origin: input.rigor === 'full' ? 'default' : 'explicit',
  }
  origins.gate_mode = {
    value: input.gateMode,
    origin: input.gateMode === 'human' ? 'default' : 'explicit',
  }

  // ── testing_mode ──────────────────────────────────────────────────────────
  let testing: TestingMode = input.testing
  if (!TESTING_MODE_APPLIES[input.core]) {
    // Inert, and the recorded value is left exactly as given. Rewriting it to something
    // else would invent a decision: the honest record of "this question does not apply"
    // is the flag, not a different value.
    origins.testing_mode = {
      value: testing,
      origin: input.testingExplicit ? 'explicit' : 'default',
      inert: true,
      why: `core: ${input.core} ships no maintained product code — the mutation axis is recorded, never applied`,
    }
  } else if (!input.testingExplicit && DEPTH_REDUCED.includes(input.rigor)) {
    // A depth-reducing rigor is already a decision to spend less, argued with `--reason` at
    // the point it was made. Deferring mutation to the end of the batch is the same decision
    // one harness down; making the founder state it twice is how the two axes ended up
    // able to contradict each other. `full` derives nothing — that is what makes it full.
    testing = 'batched'
    origins.testing_mode = {
      value: testing,
      origin: 'derived',
      from: 'rigor',
      why: `rigor: ${input.rigor} defers mutation to the end of the batch — pass --testing to override`,
    }
  } else {
    origins.testing_mode = {
      value: testing,
      origin: input.testingExplicit ? 'explicit' : 'default',
    }
  }

  // ── story_risk_default ────────────────────────────────────────────────────
  //
  // Not a flag. There is no `--risk` and there should not be: the per-story field is
  // assigned per story by ss-leader against a stated rule. What was missing is the value
  // it falls back to, which was the word "normal" written into two prose files.
  const risk: StoryRisk = DEPTH_REDUCED.includes(input.rigor) ? 'low' : 'normal'
  origins.story_risk_default = risk === 'low'
    ? { value: risk, origin: 'derived', from: 'rigor',
        why: `rigor: ${input.rigor} — the unclassified story gets the cheap cycle, not the ceremonious one` }
    : { value: risk, origin: 'default' }

  return { testing_mode: testing, story_risk_default: risk, origins }
}
/**
 * What KIND of software the project carries — the pre-selection for Phase 4 Step 0b.
 *
 * **The list is the one `agents/ss-architecture.md` actually reasons about**, all twelve of
 * them. Until 2026-08-11 this type carried four (`ecommerce`, `agency`, `iot`, `erp`) — the
 * Sprint 3 additions — while the architecture agent classified against twelve, so
 * `--mode saas`, the most common archetype in the harness, was coerced to `''` at `init`
 * without an error. Naming the harness's own default archetype and being silently ignored is
 * the failure this widening closes; `init` now rejects an unknown value instead of coercing
 * it, the same policy `--core` and `--rigor` already had.
 *
 * `''` stays valid and stays the default: it means "not pre-selected", and Phase 4
 * classifies from scratch. That is a different fact from any named archetype.
 */
export type ArchetypeHint =
  | 'saas'           // SaaS / Web App — subscription product, accounts, billing
  | 'marketing-site' // Marketing Site — content, SEO, lead capture, no app behind login
  | 'mobile'         // Mobile App — Expo + Next.js monorepo, native device features
  | 'api-backend'    // API / Backend — headless, consumed by other systems
  | 'internal-tool'  // Internal Tool — no public GTM
  | 'content'        // Content Platform — publishing, SEO-heavy, crawlability
  | 'ecommerce'      // E-commerce — catalog, cart, checkout, inventory
  | 'agency'         // Agencia / White-label — multi-tenant, built for clients
  | 'iot'            // IoT / Hardware-companion — MQTT, offline-first, sync
  | 'erp'            // ERP / Odoo — Odoo 19 self-hosted as the main stack
  | 'dashboards'     // Dashboards / Data platform — the product IS reporting
  | 'immersive'      // Immersive / AR-XR — spatial or 3D experience
  | ''               // not pre-selected — Phase 4 classifies

/** Every named archetype, in the order `ss-architecture.md` lists them. Excludes `''`. */
export const ARCHETYPE_HINTS: Exclude<ArchetypeHint, ''>[] =
  ['saas', 'marketing-site', 'mobile', 'api-backend', 'internal-tool', 'content',
   'ecommerce', 'agency', 'iot', 'erp', 'dashboards', 'immersive']

export type ProjectSource = 'new' | 'existing'

/**
 * What class of evidence this project can actually produce — the axis that decides
 * how Phase 9 must be read.
 *
 * This is NOT `project_source`. That says whether an artifact exists; this says whether
 * *customers* do. A half-finished abandoned build is `existing` with no traction; a live
 * product with 200 paying users is also `existing`. They can answer completely different
 * questions, and scoring them against one bar makes the number meaningless for both.
 *
 * `pre_revenue` — no paying customers, no funnel data. Market size, willingness to pay and
 *   acquisition cost can only be estimated, however well. Phase 9's honest question here is
 *   "is the next experiment worth running?", not "should the whole thing be built?"
 * `traction`    — real customers and real spend exist, so CAC, conversion and retention are
 *   measurable. Phase 9 can ask the harder question, and should be held to it.
 */
export type EvidenceTier = 'pre_revenue' | 'traction'

/**
 * Where the BUSINESS operates from — not where its customers are.
 *
 * These two get conflated constantly and they are different facts with different
 * epistemics. Customer geography is researchable: Phase 2 derives it from evidence.
 * None of the fields below can be researched — only the founder knows them — which makes
 * them Phase 1's job, and Phase 1 did not ask for any of them until this was added.
 *
 * The cost of the omission is not theoretical. Phase 7 is written against jurisdiction
 * throughout, but runs seventh: in one full run it correctly reported "no prior phase
 * states a country of incorporation" and had to raise it as a blocking open decision
 * *after* six phases had been approved and gate-signed over the gap — Phase 3 having
 * already priced in a currency, Phase 4 having already chosen hosting regions, Phase 6
 * having already estimated compliance cost.
 *
 * `undecided` is a first-class value, not a placeholder. A pre-entity founder genuinely
 * has no country of incorporation, and that is normal. What must never happen is an
 * EMPTY string, because empty is indistinguishable from "nobody asked" — and a later
 * phase facing an unanswered question assumes a default instead of flagging it, which is
 * exactly how an unsourced jurisdiction gets cited as established fact.
 */
export interface OperatingBase {
  /** Founder's country of residence. ISO 3166-1 alpha-2 where known. */
  founder_country: string
  /** Country of incorporation, or 'undecided' when no entity exists yet. */
  incorporation_country: string | 'undecided'
  /** Entity form (e.g. 'Delaware C-Corp'), 'undecided', or 'n/a' when no entity is planned. */
  entity_form: string | 'undecided' | 'n/a'
  /**
   * Whether that entity ACTUALLY EXISTS yet — a different fact from which form was chosen.
   *
   * **The field that was missing, and what it cost.** `entity_form: 'Pty Ltd'` answers *which
   * form*, never *does it exist*, and the schema had nowhere to put the second. So a decision
   * and a completed act were recorded identically. `intake` asked the operating-base question
   * correctly and captured everything the schema had; the gap only surfaced two phases later
   * when `legal` priced formation at A$636 + A$342/yr, and only became decisive in `business`,
   * where it moved day-one capital from +US$400 to **−US$13** — the difference between a model
   * that closes and one that does not.
   *
   * With no way to record it, `business` had to model BOTH worlds and half that work was thrown
   * away when the founder finally answered. That is the real cost of conflating a decision with
   * a state, and the same distinction applies to a registered domain, a Stripe account and an
   * ABN: all four can be *chosen* long before they *exist*.
   */
  incorporation_status: 'formed' | 'intended' | 'undecided'
  /** Hard requirement on where customer data must physically live, or 'none known'. */
  data_residency: string | 'none known'
  /** ISO 4217 code of the currency the founder actually receives. */
  currency: string
}

export const INITIAL_OPERATING_BASE: OperatingBase = {
  founder_country: '',
  incorporation_country: 'undecided',
  entity_form: 'undecided',
  incorporation_status: 'undecided',
  data_residency: 'none known',
  currency: '',
}

/**
 * What the project fundamentally IS — orthogonal to `archetype_hint`, which says
 * what KIND of software it carries.
 *
 * The 18 phases are invariant across every core. What changes is what each phase
 * produces: Phase 4 architects a stack for `software`, a BOM + companion stack for
 * `hardware`, a data architecture + serving path for `model`, an experimental design
 * for `research`. Phase 11 almost never disappears — a hardware project still builds
 * the companion app, a research project still builds its analysis tooling, a physical
 * business still needs its web presence, dashboards and automations.
 *
 * See docs/process/cores.md for the per-phase matrix.
 */
export type ProjectCore =
  | 'software'   // the product IS the software (default — today's behaviour)
  | 'hardware'   // any manufactured physical product — device, food/beverage,
                 // cosmetic, garment, furniture. Software is the companion
  | 'model'      // an ML/DL model is the core; the product wraps it
  | 'research'   // a research question is the core; software is instrumentation
  | 'business'   // a physical/operational business; software supports processes
  | 'concept'    // nothing is decided yet — the core is validating the idea itself

export const PROJECT_CORES: ProjectCore[] =
  ['software', 'hardware', 'model', 'research', 'business', 'concept']

export interface GateApprovalEntry {
  phase: PhaseId | typeof TRANSITION_GATE
  reason?: string
  sha256: Record<string, string>
  approved_at: string
  /** Git identity of whoever ran the command, suffixed ` [agent]` when not a human. */
  approved_by: string
  /**
   * True when the gate was signed with `--by-agent`.
   *
   * Without this the manifest recorded the machine's git user name for agent
   * signatures too — so a run where an agent signed eight gates was indistinguishable
   * from one a human reviewed, in the exact record that exists to tell them apart.
   * Optional because entries written before this field existed do not carry it;
   * treat a missing value as "unknown", not as "human".
   */
  by_agent?: boolean
  /**
   * The harness version that produced this signature.
   *
   * The entry already recorded WHO signed and WHEN; this records **what they signed with** —
   * which phase agents, which checklists, which CLI behaviour. That is the part reproduction
   * needs and the part the per-project agent copy was supposed to supply and did not.
   *
   * Per gate rather than only per project because a run spans versions: a project initialised
   * under 1.0.0 and upgraded mid-run has gates signed under both, and one field at the top of
   * `state.json` would flatten that into whichever version was installed last.
   *
   * Optional: entries written before this field existed do not carry it. A missing value means
   * "not recorded", never "the version installed today".
   */
  harness_version?: string
}

export interface GateSkipEntry {
  phase: PhaseId
  status: 'skipped'
  skipped_at: string
  reason: string
}

export type GateLogEntry = GateApprovalEntry | GateSkipEntry

export function isGateApproval(entry: GateLogEntry): entry is GateApprovalEntry {
  return !('skipped_at' in entry)
}

export interface ImportProvenance {
  at: string
  files: Array<{ from: string; to: string; sha256: string }>
}

/**
 * A story receipt — the witness manifest applied to code instead of documents.
 *
 * `gate_log` seals a phase's output documents at approval time. Phase 11 stories
 * had no equivalent: the reviewer said PASS, ss-leader marked the story done and
 * released the scope guard, and anything written between that moment and the
 * commit was never seen by anyone. The receipt closes that window.
 *
 * `base_sha` is what the diff is measured against, and it matters more than it
 * looks: `session-checkpoint.js` commits work in progress every 15 minutes, so a
 * bare `git diff` at review time compares against a HEAD that already contains
 * the story and comes back empty. Sealing the base explicitly means the
 * verification is against the story's real starting point.
 *
 * `status: inconclusive` exists so "I could not evaluate this" stops being
 * recorded as "this failed". They are different facts, and conflating them
 * inflates `sisaas retro --iterations`, which is the signal ss-learn reads.
 */
/**
 * An open direct lane — see `SiSaaSState.direct_lane` for why it exists.
 *
 * `what` is required and free text, and it is the whole accountability surface while the lane
 * is open: it is what `sisaas status` prints, what the guard quotes when it steps aside, and
 * what a reader compares the closing diff against. A lane opened with a vague `what` is one
 * nobody can audit, which is why `tweak start` refuses an empty one.
 */
export interface DirectLane {
  /** `TWK-0007`. Numbered off `direct_lane_log.length`, so the ids never collide. */
  id: string
  /** What the founder asked for, in his words where possible. */
  what: string
  opened_at: string
  /** `git rev-parse HEAD` when the lane opened — the base the closing diff is taken against. */
  base_sha: string
}

/** A closed lane, with what actually changed under it. */
export interface ClosedDirectLane extends DirectLane {
  closed_at: string
  head_sha: string
  /** Paths that changed between `base_sha` and `head_sha`, as git reported them. */
  files: string[]
  /**
   * Whether the tree was green when the lane closed, as reported by whoever closed it.
   *
   * A self-report, and labelled as one: the CLI does not run the suite, because a lane that
   * ran a two-minute suite on every colour change would reintroduce exactly the cost it was
   * built to remove. It records the claim so a false one is visible next to its diff.
   */
  verified: boolean
}

export type ReceiptStatus = 'approved' | 'failed' | 'inconclusive'

/**
 * A claim the reviewer settled by running something, rather than by reading it.
 *
 * `ss-reviewer` Step 4b tells the reviewer to sample 2–3 claims and check them by
 * execution. It exists because agent reports carry a measured error rate: of ~19 findings
 * reported in one run, two were false, and both were caught only because somebody ran the
 * command instead of believing the sentence.
 *
 * Recording it here is what makes the instruction real. Before this field, nothing could
 * distinguish a reviewer who sampled from one who wrote the heading — the same gap
 * `gate review` already names about checklist ticks: they "record that someone claimed an
 * item, not that it is true". The receipt is already sealed and verified, so the sampling
 * becomes a trace in an artifact something else checks, which is the shape the harness uses
 * everywhere an instruction has to stop being advisory.
 *
 * All three parts are required and none can be inferred from the others: the claim is what
 * was believed, the command is what settles it, the result is what came back. A result with
 * no command is a second opinion, not a verification.
 */
export interface SampledClaim {
  claim: string
  command: string
  result: string
}

/** The latest review witness for each story, including failures and inconclusive reviews. */
export function latestStoryReceipts(receipts: StoryReceipt[] = []): Map<string, StoryReceipt> {
  const latest = new Map<string, StoryReceipt>()
  for (const receipt of [...receipts].sort((a, b) => String(a.sealed_at).localeCompare(String(b.sealed_at)))) {
    latest.set(receipt.story, receipt)
  }
  return latest
}

export interface StoryReceipt {
  story: string
  status: ReceiptStatus
  base_sha: string
  head_sha: string
  files: Record<string, string>   // path → sha256 of the file as reviewed
  /**
   * Declared paths this story DELETED on purpose, named on the seal command line.
   *
   * WHY IT EXISTS, measured 2026-09-16: ownership of a file transfers between receipts by
   * hash match — the bytes on disk are bytes some approved review signed. A deleted file has
   * no bytes, so it can match nothing, so a legitimate reviewed deletion reports "deleted
   * after approval" against every earlier receipt that owned it, permanently, with no
   * incantation that clears it. SEO-01 removed an orphaned `opengraph-image.png` that two
   * earlier receipts still owned and the board could not go green.
   *
   * A path listed here makes THIS story the owner, exactly as a hash match would. It is
   * narrow on purpose: `seal` refuses a path the contract does not declare, and refuses one
   * that is still on disk.
   */
  deleted?: string[]
  sealed_at: string
  sealed_by: string
  reason?: string                 // required for failed / inconclusive
  /**
   * Claims settled by execution during the review. Required for `approved` — see
   * `SampledClaim`. Optional in the type only so a receipt sealed before this field
   * existed still parses; `receipt verify` reports its absence rather than ignoring it.
   */
  sampled?: SampledClaim[]
  /**
   * What the story leaves running that nobody will finish, or the literal `"nothing"`.
   * Required to approve — see `receipt seal`.
   *
   * WHY IT EXISTS, measured: a story deleted `MOCK_CASE` and left `MOCK_USER` alive, the
   * next declaration in the same file. That story SAW it — its own comment reasons about
   * why a written-once value rendered as a live figure is dangerous — and could not touch
   * it, because the file was not in its contract and the scope guard refused, correctly.
   * It had nowhere to write it down, so the fabricated identity shipped to every
   * signed-in screen for weeks.
   *
   * The knowledge existed. The form did not. This is the form.
   *
   * Optional in the type only so a receipt sealed before this field existed still parses.
   */
  leaves_behind?: string
}

/**
 * Review of a CANDIDATE — a range of commits, `base..head` — rather than of a story.
 *
 * Adopted from gentle-ai v4.0.0 (Receipt-Driven Development) and re-implemented natively: the
 * tier comes from WHAT changed, never from how much (`lib/risk.ts`); the candidate is frozen as
 * commits before anyone reviews it; and a review with findings buys exactly ONE bounded
 * correction, after which the slice is either approved or escalated to the founder. Never a
 * second round — the field run's INF stories ran nine, eleven and six review rounds, and the founder
 * lived that as "semanas sin terminar". `receipt seal --status failed` now says the same budget
 * out loud for the per-story mode.
 *
 * `passive` is a tier AND an outcome on purpose: a passive slice is closed by recording that it
 * is passive, which `review record` re-derives from the bytes rather than taking on trust.
 */
export type ReviewTier = 'passive' | 'medium' | 'high'
/**
 * `baseline` (2026-10-05) is not a review: it records, ONCE, where a project with no boundary and
 * no CLI-signed crossing starts measuring — the prose used to say "pass --base once" and nothing
 * remembered it, so every later `assess` refused "No base" again. It carries no tier.
 */
export type ReviewOutcome = 'approved' | 'findings' | 'escalated' | 'declined' | 'passive' | 'baseline'

export interface ReviewRecord {
  base: string
  head: string
  /** Absent only on a `baseline` record, which reviews nothing. */
  tier?: ReviewTier
  outcome: ReviewOutcome
  /** BLOCKING findings: verified candidate-caused (or unverifiable) with severity blocker|major. */
  findings?: number
  /** Pre-existing findings — recorded, never blocking the candidate. */
  followups?: number
  /** Suspect/contradiction findings from dual review — never auto-fixed. */
  for_founder?: number
  /** Severe findings a refuter refuted before the correction — informational, kept with their reproducer. */
  refuted?: number
  /** Causal claims that failed diff verification and were downgraded to `unknown`. */
  unverified?: number
  /** Path of the `sisaas.review-ledger/v1` file this record was made from. */
  ledger?: string
  /**
   * sha256 of the ledger's bytes AS READ (B2, 2026-10-05). `review status` and `sisaas status`
   * re-hash the file and flag it missing or changed after the record. The honest limit stays:
   * a ledger can be forged BEFORE it is recorded — this proves the evidence did not move after.
   */
  ledger_sha256?: string
  /** Corrections consumed on this slice: 0 or 1, never more. */
  corrections: number
  /** The correction budget frozen when the slice opened. */
  budget_lines?: number
  /** escalated: names the asks (`ask:<id>`) that carry the remaining findings. */
  note?: string
  /** declined: why the founder declined a due review. */
  reason?: string
  recorded_at: string
  /** `git config user.name` — a label, not an identity claim (the receipts' trust model). */
  recorded_by: string
}

/** A slice with findings, waiting for its ONE correction. */
export interface OpenReviewSlice {
  base: string
  head: string
  tier: ReviewTier
  findings: number
  corrections: number
  budget_lines: number
  opened_at: string
  /**
   * The blocking finding ids the slice opened with — what makes re-recording the SAME findings
   * idempotent instead of a "second round" (R2-03). Absent on slices opened before 2026-10-05.
   */
  finding_ids?: string[]
}

export interface SiSaaSState {
  project: string
  /**
   * The harness version this project was initialised under — see `harnessVersion()`.
   *
   * The project's record of which roster produced it, now that it no longer carries a copy of
   * that roster. Written once by `init` and never rewritten: it is a fact about the past, and
   * an `upgrade` that moved it would erase the only thing that dates the earlier work. What
   * each gate was signed under lives on the gate's own `gate_log` entry, which is what a run
   * spanning two versions needs.
   *
   * `''` on a project created before the stamp existed. That reads as "not recorded", which is
   * true, and never as a version.
   */
  harness_version: string
  harness?: 'strategy' | 'build'
  current_phase: PhaseId
  start_phase: PhaseId
  core: ProjectCore
  archetype_hint: ArchetypeHint
  project_source: ProjectSource
  evidence_tier: EvidenceTier
  operating_base: OperatingBase
  context_doc: string
  started_at: string
  skipped_tools: string[]
  missing_keys: Record<string, 'missing' | 'available'>
  gates: Record<string, GateStatus>
  viability_score: number | null
  /**
   * Where the MVP backlog is in its life, which a boolean could not say.
   *
   * **`mvp_backlog_frozen: false` meant four different things** and told you which one only by
   * knowing the phase: the backlog does not exist yet · it exists and is *supposed* to keep
   * growing · it has been cross-aligned and should stop growing · it was unfrozen by a
   * correction. Reading `false` told you it was not settled, never how unsettled.
   *
   * That vagueness is what made the freeze land in the wrong place. `refinement` froze at phase
   * 11 and `viability` scored at phase 12 — **so the scope was signed before anything scored
   * whether it was the right scope.** When `viability` found the MVP scoring below the idea and
   * printed the standard reading of that ("a low MVP score usually means the MVP is badly cut"),
   * its own freeze rule forbade acting on it. CATEDRA §122.
   *
   * The states, and who sets each:
   *
   * | State | Set by | Means |
   * |---|---|---|
   * | `absent` | initial | no backlog yet — before phase `backlog` |
   * | `draft` | `backlog` | exists and **should** still grow: `legal` and `marketing` legitimately produce stories after it (an EU/UK withdrawal-right story arrived exactly this way) |
   * | `reconciled` | `refinement` | cross-aligned. **The Change Process binds from here** — no story enters except by it |
   * | `frozen` | the founder, signing `transition` | scored and settled, because this is the moment code starts |
   *
   * **`viability` now scores a `reconciled` backlog** — consistent, but still movable. If it
   * finds the cut wrong, that is an edit, not a reopening with `sisaas correct` and a re-signature.
   */
  backlog_state: 'absent' | 'draft' | 'reconciled' | 'frozen'
  /**
   * Kept, and DERIVED from `backlog_state`, so nothing that reads it breaks.
   *
   * Ten readers depend on it — the transition hook, `status`, `session-start`, `correct`, three
   * agents, two process docs and a skill. Migrating them in one commit is how a guard gets
   * broken quietly, so the boolean stays true to its old meaning (`backlog_state === 'frozen'`)
   * and the new field carries the detail.
   */
  mvp_backlog_frozen: boolean
  mvp_backlog_frozen_at: string | null
  implementation_mode: ImplementationMode
  /** Shape of `implementation`: per story, or build everything then test and review once. */
  build_shape: BuildShape
  /** The profile this project runs under; `null` on a project that predates profiles. */
  profile: Profile | null
  gate_mode: GateMode
  rigor: Rigor
  testing_mode: TestingMode
  /**
   * Why each axis was set the way it was — axis name → the reason given at `init`.
   *
   * Without it, `rigor: light` is indistinguishable from a default nobody thought about,
   * which is precisely the distinction the consideration gate (CATEDRA §91, from §65) exists
   * to preserve: deciding is fine, deciding silently is not. `init` REQUIRES an entry here
   * for any choice that buys speed by removing verification — `rigor: reduced|light`,
   * `testing_mode: batched|unit-only`, `gate_mode: assisted|auto` — and accepts one for
   * anything else. Empty on a project where every axis kept its default: there is nothing to
   * explain about not having departed.
   */
  axis_reasons: Record<string, string>
  /**
   * How each axis came to hold its value — axis name → `AxisDecision`.
   *
   * The companion to `axis_reasons`, and a different fact: that map says WHY a departure was
   * made, this one says WHO made it. Since `init` now derives `testing_mode` and
   * `story_risk_default` from `rigor` and `core` instead of demanding four independent
   * decisions, something has to keep a derived value distinguishable from a chosen one —
   * otherwise the harness itself becomes the thing that launders a default into a decision.
   *
   * Empty on a project created before this existed. That reads as "not recorded", which is
   * true, and never as "nothing was derived".
   */
  axis_origins: Record<string, AxisDecision>
  /**
   * The `risk` a Phase 11 story gets when nobody classified it.
   *
   * `specs/feature_list.json` and `ss-leader.md` both state the per-story rule and both used
   * to state the fallback as the literal word "normal", which knew nothing about `rigor`. One
   * source now, and it is here because it is a project-level decision, not a story-level one.
   */
  story_risk_default: StoryRisk
  correction_log: CorrectionEntry[]
  token_usage: Record<string, number>
  token_usage_by_story?: Record<string, number>
  /**
   * What a phase is EXPECTED to cost, in tokens — the thing `token_usage` had nothing to be
   * compared against.
   *
   * Cost was the one axis with no threshold: viability has ≥75, mutation has 80%, rigor has
   * levels, and cost had a hook that measured, a `status` block that displayed, and no
   * mechanism that decided anything. So a regression was invisible until somebody measured by
   * hand, which is exactly how the last one was found.
   *
   * Seeded from the first measured run (ROADMAP / PENDING item 7, the post-80/20 numbers) so a
   * project has a baseline before it has ever been measured. A baseline of the harness's own
   * numbers is a weak claim about YOUR project — which is why `sisaas cost --set-baseline`
   * exists and why the comparison **warns and never blocks**. A phase legitimately costs more
   * when it is doing more; the number is here so that costing 2.3× is something someone SAW.
   */
  token_baseline: Record<string, number>
  /**
   * When the baselines were last measured under the CURRENT counter.
   *
   * Absent means they predate the 2026-08-13 fix, when the tracker stopped summing
   * `cache_read_input_tokens`. Before that a baseline measured transcript length, not work —
   * so an old baseline and a new reading are different units and their difference means
   * nothing. `sisaas cost` says so rather than printing a delta that looks like a result.
   */
  token_baseline_remeasured_at?: string
  gate_log: GateLogEntry[]
  imported?: ImportProvenance
  receipts: StoryReceipt[]
  perf_baseline: Record<string, number> | null
  /**
   * The open DIRECT LANE, or `null`.
   *
   * **The defect it answers, measured on the field run (2026-09-16).** The founder, using the
   * product, asked for the logo to take the brand colour. Nine screens, one CSS token, thirty
   * seconds of thinking. The harness charged it: register a story, write a requirements.md,
   * enumerate every file the change would touch, flip a status, and only then write. The same
   * toll as rewriting the points engine. His words: *"no puedo hacer ajustes sencillos con
   * libertad sin que cuesten un montón de tiempo"*.
   *
   * That toll is not an accident — the scope guard exists because AGENTS wander, and a
   * declared file contract is what stops an implementer quietly rewriting a sealed module.
   * But the guard cannot tell an agent wandering from a founder pointing at his own screen,
   * so it charged both the same, and the cheaper the change the worse the ratio.
   *
   * **What the lane lifts, and what it emphatically does not.** Open, it suspends ONE gate:
   * the spec contract (`check-spec-freeze.js`). Everything that protects the tree stays on —
   * frozen paths, the shell-write guard, NUL bytes, destructive commands, the test suite.
   * Nothing about correctness is relaxed; only the requirement to have PREDICTED, in writing,
   * which files a change would touch.
   *
   * **Why traceability survives anyway.** The lane records its own base commit, and closing
   * it writes the real diff into `direct_lane_log`. So the question a receipt answers — what
   * changed, and under whose decision — is still answered; it is answered from what HAPPENED
   * rather than from what was declared beforehand. For a two-line change that is the better
   * evidence of the two, because a prediction can be wrong and a diff cannot.
   *
   * It is deliberately a single lane and not a list: two open at once and neither knows which
   * diff is whose.
   */
  direct_lane: DirectLane | null
  /**
   * Every direct lane that has been closed, newest last. The trace `sisaas trace` reads for
   * changes that never had a story, and the reason the lane is not a hole in the record.
   */
  direct_lane_log: ClosedDirectLane[]
  /**
   * Head of the last CLOSED review slice (approved, passive, declined or escalated) — where the
   * next `sisaas review assess` starts measuring. `null` until the first slice closes.
   *
   * It only moves on a close. A slice with findings leaves it where it was, so the correction is
   * always measured against the same base the findings were.
   */
  review_boundary: string | null
  /** A slice with findings awaiting its ONE correction, or `null`. See `OpenReviewSlice`. */
  review_open: OpenReviewSlice | null
  /** Every review record, append-only — the same shape of ledger as `receipts` and `gate_log`. */
  review_log: ReviewRecord[]
  /**
   * HEAD when `sisaas gate approve --phase transition` succeeded, or `null` outside git.
   *
   * Build-first STAGE 3 said "the whole diff since the transition gate commit" and nothing
   * recorded that commit, so the base of the first review had to be reconstructed from the log
   * by whoever ran it. It is the base `review assess` falls back to before the first boundary.
   */
  transition_sha: string | null
  /**
   * Project-relative paths the founder marked "done, do not touch". `hooks/check-freeze.js`
   * refuses every agent write under one. Optional: absent or empty means nothing is frozen.
   * Written by `sisaas freeze add|remove` — the thaw is the founder's, in their own terminal
   * (`hooks/check-destructive-command.js` refuses it through every agent shell tool).
   */
  frozen_paths?: string[]
  /** Every `freeze add|remove`, append-only: who froze or thawed what, when, and why. */
  freeze_log?: FreezeLogEntry[]
  /**
   * `sisaas gate revised` — a gate sent back (`needs_revision` / `revising`) whose revision is
   * done, append-only. Before it existed nothing on disk told a revised gate from an untouched one,
   * so `status` could never report a sent-back gate ready again. Its own record on purpose: every
   * reader of `gate_log` treats an entry as an approval (viability's score age among them), and a
   * revision in `correction_log` would read as a change to the project — the viability score and
   * every registered fact would turn stale on a revision that changed nothing upstream.
   */
  gate_revisions?: GateRevision[]
}

export interface GateRevision {
  gate: string
  /** What the revision changed — the answer to the reason it was sent back. */
  reason: string
  /** The status it left: `needs_revision` or `revising`. */
  from: GateStatus
  at: string
  by: string
}

export interface FreezeLogEntry {
  action: 'add' | 'remove'
  path: string
  at: string
  by: string
  reason?: string
}

/**
 * Tokens a phase cost on the run of 2026-08-10/11, the first under the Sprint 17 instructions.
 *
 * Four phases, because four phases were measured. Inventing a number for the other fourteen
 * would be inventing a decision nobody made — the same reason the third rigor level was
 * removed rather than filled in. A phase with no baseline is reported as "no baseline",
 * never as "within budget", because those are different facts and only one of them is known.
 *
 * Source: docs/PENDING.md item 7 — architecture 473k · legal 269k · marketing 249k ·
 * backlog 266k. `marketing` and `backlog` had no prior baseline at all and were recorded as
 * the baseline for next time; `architecture` and `legal` are post-80/20 measurements.
 */
/**
 * Empty, and that is the fix rather than the absence of one.
 *
 * **These four numbers were measured in a different unit.** Until 2026-08-13 the tracking hook
 * summed `cache_read_input_tokens` — the cached prefix re-read on every turn — so a phase's
 * "cost" grew with the length of the conversation rather than with the work. Measured on one
 * phase: the counter read **3,966,897** while the subagent that did the work reported
 * **45,794**. A ~47x inflation, and the four values below were produced by it.
 *
 * Shipping them as defaults meant every new project inherited a baseline in the old unit and
 * compared it against readings in the new one. **A comparison between two units is not a weak
 * signal, it is a wrong one** — and it is worse than having no baseline, because a delta looks
 * like a result.
 *
 * So the defaults are empty and `sisaas cost` says "no baseline" until a project measures its
 * own with `sisaas cost --from-measured`. Which is also the more honest default: the originals
 * came from one project of one core run by its own author, and were being handed to every
 * project as though they were a norm.
 */
export const DEFAULT_TOKEN_BASELINE: Record<string, number> = {}

/**
 * How far over its baseline a phase has to run before `status` says so.
 *
 * 1.5× rather than 1.1×: a phase that re-runs after a correction legitimately pays twice for
 * the same reading, and a warning that fires on every normal run is a warning nobody reads.
 */
export const COST_WARN_RATIO = 1.5

export const VIABILITY_THRESHOLD = 75

export const INITIAL_STATE: SiSaaSState = {
  project: '',
  // Not `harnessVersion()`: this constant is evaluated at import time and spread by every
  // reader, so a computed default would silently stamp a version onto a project that predates
  // the field the moment `readState` hydrated it. `init` writes the real value.
  harness_version: '',
  current_phase: 'preflight',
  start_phase: 'preflight',
  core: 'software',
  archetype_hint: '',
  project_source: 'new',
  evidence_tier: 'pre_revenue',
  operating_base: { ...INITIAL_OPERATING_BASE },
  context_doc: '',
  started_at: new Date().toISOString(),
  skipped_tools: [],
  missing_keys: {},
  implementation_mode: 'supervised',
  build_shape: 'per-story',
  profile: null,
  gate_mode: 'human',
  rigor: 'full',
  testing_mode: 'full',
  axis_reasons: {},
  axis_origins: {},
  story_risk_default: 'normal',
  correction_log: [],
  token_usage: {},
  token_baseline: { ...DEFAULT_TOKEN_BASELINE },
  gate_log: [],
  receipts: [],
  perf_baseline: null,
  direct_lane: null,
  direct_lane_log: [],
  review_boundary: null,
  review_open: null,
  review_log: [],
  transition_sha: null,
  gates: {
    preflight: 'pending',
    intake: 'pending',
    market: 'pending',
    definition: 'pending',
    architecture: 'pending',
    design: 'pending',
    legal: 'pending',
    backlog: 'pending',
    marketing: 'pending',
    business: 'pending',
    refinement: 'pending',
    viability: 'pending',
    transition: 'pending',
    implementation: 'pending',
    testing: 'pending',
    security: 'pending',
    deploy: 'pending',
    delivery: 'pending',
    growth: 'pending',
  },
  viability_score: null,
  backlog_state: 'absent',
  mvp_backlog_frozen: false,
  mvp_backlog_frozen_at: null,
}

/**
 * A phase's identity. A NAME, never a number.
 *
 * Numbers were the identity until 2026-08-10, and they carried a promise they could not
 * keep: that the identifier told you the position. The moment two phases were reordered
 * (legal before business, refinement before viability) the numbers started lying, and the
 * only ways out were renumbering — which silently repoints every "Phase 7" ever written,
 * including the ones in an approved legal checklist — or living with a sequence that reads
 * 3 → 4 → 4.5 → 7 → 5.
 *
 * Names have neither problem. `legal` is `legal` in any order, and the order lives in
 * PHASE_ORDER where changing it is editing one line.
 *
 * A concrete bug class dies with this: Design was simultaneously `4.5`, `4b` and
 * `phase_04b`, and `parseInt` mapped the first two to `4` — so a correction aimed at the
 * design system silently landed on architecture. `scripts/check-phase-parsing.js` existed
 * solely to guard that, and is deleted along with the numbers: there is no arithmetic to do
 * on a string.
 *
 * `delivery` is Phase 15, historically "Handoff". Renamed to avoid colliding with
 * `HANDOFF.md`, which is the inter-phase findings channel and an entirely different thing.
 */
export type PhaseId =
  | 'preflight' | 'intake' | 'market' | 'definition' | 'architecture' | 'design'
  | 'backlog' | 'business' | 'legal' | 'marketing' | 'viability' | 'refinement'
  | 'implementation' | 'testing' | 'security' | 'deploy' | 'delivery' | 'growth'

export const PHASE_LABELS: Record<PhaseId, string> = {
  preflight: 'Pre-flight',
  intake: 'Intake & Description',
  market: 'Market Intelligence',
  definition: 'Project Definition',
  architecture: 'Architecture',
  design: 'Design System & Brand',
  backlog: 'Backlog',
  business: 'Business Documentation',
  legal: 'Legal & Compliance',
  marketing: 'Marketing & GTM',
  viability: 'Viability Assessment',
  refinement: 'Refinement',
  implementation: 'Implementation (SDD)',
  testing: 'Testing Suite',
  security: 'Security & SEO Audit',
  deploy: 'Production Deploy',
  delivery: 'Handoff & Delivery',
  growth: 'Growth',
}

/** The gate that separates Harness 1 (planning) from Harness 2 (building). Not a phase. */
export const TRANSITION_GATE = 'transition'

/**
 * The numbering that used to be the identity.
 *
 * **Read-only, and never used to resolve a phase.** Its only job is to translate a number
 * a user typed — or read in a document written before the rename — into the name it meant.
 * Accepting numbers as input would keep alive the parsing path the whole rename exists to
 * remove, so `parsePhaseArg` rejects them and the CLI prints the translation instead.
 *
 * Frozen: it maps the numbers that ever existed. New phases get names only, so it never
 * grows, which means it cannot drift.
 */
export const LEGACY_NUMBERS: Readonly<Record<string, PhaseId>> = Object.freeze({
  '0': 'preflight', '1': 'intake', '2': 'market', '3': 'definition',
  '4': 'architecture', '4.5': 'design', '4b': 'design', '04b': 'design',
  '5': 'backlog', '6': 'business', '7': 'legal', '8': 'marketing',
  '9': 'viability', '10': 'refinement', '11': 'implementation', '12': 'testing',
  '13': 'security', '14': 'deploy', '15': 'delivery', '16': 'growth',
})

/**
 * Phase 4.5 (Design) sits between Architecture and Backlog: it needs Phase 4's
 * technical constraints, and Phases 5 and 8 need its output. It is a real phase
 * with its own gate, but it cannot be an integer without renumbering 5–16.
 *
 * It is represented as the number 4.5 in `current_phase` and as the gate key
 * `phase_04b`. Everything that converts between the two goes through the helpers
 * below — never `parseInt`, which silently turns "4.5" and "04b" into 4 and would
 * collide with Phase 4.
 */
export const LAST_PHASE: PhaseId = 'growth'

/**
 * Execution order, as data.
 *
 * Two orderings here are deliberate inversions of the historical numbering:
 *
 * - **legal before business.** Business builds the P&L and compliance cost is one of its
 *   largest lines. Running business first meant the plan was written with no compliance
 *   figure at all — `ss-business.md` had zero references to the legal checklist,
 *   and only appeared to work because a previous run had left that file on disk.
 * - **refinement before viability.** Refinement is the cross-alignment pass that finds
 *   contradictions between documents. Scoring viability first scores a document set already
 *   known to disagree with itself.
 */
export const PHASE_ORDER: PhaseId[] = [
  'preflight', 'intake', 'market', 'definition', 'architecture',
  'design', 'legal', 'backlog', 'marketing', 'business', 'refinement', 'viability',
  'implementation', 'testing', 'security', 'deploy', 'delivery', 'growth',
]

/**
 * Phases that may run at the same time: neither consumes the other's output.
 *
 * Verified against actual inputs — design needs definition and architecture, legal needs
 * the same two, so neither waits on the other.
 *
 * The cost is why this list is short: **parallel phases cannot challenge each other.** Run
 * serially, legal reads architecture's output and can contradict it. A pair here trades
 * that for reconciliation afterwards, which is only safe because refinement now runs before
 * viability — so a conflict surfaces before anything is scored on it.
 */
export const PARALLEL_PAIRS: [PhaseId, PhaseId][] = [
  ['design', 'legal'],
  ['backlog', 'marketing'],
]

export function isPhaseId(s: string): s is PhaseId {
  return s in PHASE_LABELS
}

/**
 * The harness's criteria — what must be TRUE before a gate is signed. A template.
 *
 * Shipped by the harness, refreshed by `sisaas upgrade`, identical in every project until
 * someone edits it.
 */
export const CRITERIA_FILE = 'CHECKPOINTS.md'

/**
 * The project's own record — which criteria were met, with the evidence beside each tick.
 * Hand-written, project-specific, and the most expensive file in the repo to lose.
 *
 * **Why a second file at all (§88 — one file, one responsibility).** `CHECKPOINTS.md` carried
 * both, and refreshing the first destroys the second: measured twice on one project — 264
 * evidence ticks the first time, then the ticks a phase had just written, so a human signed a
 * gate hours later over a section that read as if nobody had looked. `upgrade` was taught to
 * write the new template alongside instead, which stops the destruction and buys a second
 * problem: the criteria on every live project are now frozen forever, and reconciling two
 * 1,200-line files by hand is a task nobody performs. the dogfood project is carrying a
 * `CHECKPOINTS.upgrade.md` it has not merged, which is the evidence.
 *
 * With the record in its own file the template is only a template again, so `upgrade` can
 * refresh it the way it refreshes everything else — that is what the split BUYS, and it is
 * why the honest answer was not "leave the record where it is and ship the template as a
 * sidecar", which is where the mitigation already stands.
 *
 * **Backwards compatibility is a read rule, not a migration.** A project with everything in
 * `CHECKPOINTS.md` and no record file is read exactly as before. A project with both takes
 * marks from the record and falls back, criterion by criterion, to whatever
 * `CHECKPOINTS.md` still holds — so a project can start writing here without moving a single
 * existing tick, and nothing has to happen on any particular day. Nothing in this codebase
 * ever writes a tick into either file; both are written by hand, and a script that merged
 * someone's evidence would be guessing.
 */
export const RECORD_FILE = 'EVIDENCE.md'

/**
 * The record file a new project starts with: the headings, and nothing ticked.
 *
 * Generated rather than shipped as a template file, so the section list is `PHASE_ORDER`
 * itself and cannot drift from it — the failure mode that made `CHECKPOINTS.md` carry a
 * `Gate key: phase_04b` pointing at a gate the CLI rejects.
 *
 * Empty sections are the truthful starting state: on day zero nobody has looked at anything,
 * and `☐` means nobody looked.
 */
export function recordSeed(project: string): string {
  const out: string[] = [
    `# EVIDENCE — ${project}`,
    '',
    `> **This project's record of which criteria were met, and the evidence for each.**`,
    `> The criteria themselves live in \`${CRITERIA_FILE}\`, which is the harness's template and`,
    '> gets refreshed by `sisaas upgrade`. This file is yours: nothing in the harness rewrites it.',
    '>',
    '> As a phase satisfies an item, copy that item verbatim from its section of',
    `> \`${CRITERIA_FILE}\` into the matching section below, tick it, and write the evidence`,
    '> beneath it in parentheses. `[x]` met · `[~]` evaluated and deliberately unmet, reason',
    '> beside it · absent means nobody looked, which is a different thing from failed.',
    '>',
    '> Items are matched back to their criterion by their opening words, so copy the item text',
    '> rather than paraphrasing it. An entry matching no criterion is reported by',
    '> `sisaas gate review` rather than silently dropped — a criterion that was reworded needs',
    '> its evidence read again, not re-pointed.',
    '',
    '---',
    '',
  ]
  for (const phase of PHASE_ORDER) {
    out.push(`## ${phase} — ${PHASE_LABELS[phase]}`, '')
    // Spelled the way `headingGate` recognises it and the way CHECKPOINTS.md already writes
    // it: `transition` is a gate, not a PhaseId, so `## transition — …` would parse as no
    // section at all. It sits after the last Harness 1 phase, which is what it closes.
    if (phase === HARNESS_1[HARNESS_1.length - 1]) {
      out.push('## Transition Gate — Harness 1 → Harness 2', '')
    }
  }
  return out.join('\n')
}

/**
 * Harness 1 — the planning half. Ends at viability; everything after it builds.
 *
 * Replaces the range checks (`phase < 1 || phase > 10`) that were only expressible while
 * phases were numbered, and became wrong the moment the order stopped matching the numbers.
 */
export const HARNESS_1: PhaseId[] = [
  'preflight', 'intake', 'market', 'definition', 'architecture',
  'design', 'legal', 'backlog', 'marketing', 'business', 'refinement', 'viability',
]

export function isHarness1(p: PhaseId): boolean {
  return HARNESS_1.includes(p)
}

/** Phase names in execution order, for error messages and help text. */
export function phaseList(): string {
  return HARNESS_1.join(' · ')
}

/**
 * Translates a pre-rename gates map (`phase_07`, `phase_04b`, `transition_harness_2`)
 * into the named keys, preserving every status.
 *
 * Runs on every read, so a project mid-run keeps working without its state file being
 * rewritten by hand. Idempotent: already-named keys pass through untouched. An
 * unrecognised key is KEPT, not dropped — a stray key is visible, a lost approval is not.
 */
/** Translates a pre-rename phase value (a number, or a numeric string) to a PhaseId. */
export function migratePhase(raw: unknown, fallback: PhaseId): PhaseId {
  if (typeof raw === 'string' && isPhaseId(raw)) return raw
  if (raw === undefined || raw === null) return fallback
  return legacyHint(String(raw)) ?? fallback
}

/**
 * Translates a `rigor` value written before the levels became `reduced | light | full`.
 *
 * **`normal` → `full`.** `normal` ran all twelve phases at full depth, which is exactly what
 * `full` now names. The translation loses nothing that ever existed: it renames the level a
 * project was already running.
 *
 * **Why translating on read matters more than it looks.** `RIGOR_PHASES['normal']` is now
 * `undefined`, and the one consumer *iterates* the value it gets back. An un-migrated value
 * would therefore not error — it would silently mark **every** Harness 1 phase as `skipped`,
 * which is a project that looks finished before it started. That reasoning is unchanged from
 * when this function was written about `full`; only which name is dead has moved.
 *
 * `light` passes through and keeps its recorded value, and this is the one place the rename is
 * lossy: pre-2026-08-10 `light` meant nine phases, and today's means twelve at reduced depth.
 * Nothing is rewritten, because a project's gates are already on disk and they, not this field,
 * are what says which phases ran — see the note on `Rigor` about `rigor` being applied once.
 *
 * An unknown value falls back to **`full`, the strictest of the three**, for the same reason
 * every other field does: a control that fails has to fail in the direction that costs time
 * rather than the one that costs verification.
 */
export function migrateRigor(raw: unknown): Rigor {
  if (raw === 'reduced' || raw === 'light' || raw === 'full') return raw
  return 'full'   // includes the pre-rename `normal`, which full is the new name for
}

export function migrateGateKeys(raw: unknown): Record<string, GateStatus> {
  const src = (raw ?? {}) as Record<string, GateStatus>
  const out: Record<string, GateStatus> = { ...INITIAL_STATE.gates }
  for (const [key, status] of Object.entries(src)) {
    if (isPhaseId(key) || key === TRANSITION_GATE) { out[key] = status; continue }
    if (key === 'transition_harness_2') { out[TRANSITION_GATE] = status; continue }
    const named = legacyHint(key)
    out[named ?? key] = status
  }
  return out
}

/**
 * Parses a user-supplied --phase argument. **Names only.**
 *
 * Returns null for anything else, including numbers. The caller is expected to run the
 * value through `legacyHint` and print the translation, which teaches the name instead of
 * silently accepting the number forever.
 */
/**
 * The phase a `gate_log` entry belongs to, whatever vocabulary it was written in.
 *
 * Entries predating the rename carry `phase_07`, `phase_04b`, `transition_harness_2`.
 * Two commands need to group by real phase — `gate verify` (whose signature drifted?) and
 * `gate approve` (may this be re-sealed?) — and when only the first normalised, they
 * disagreed: verify reported a document as moved and approve answered "already approved,
 * nothing to re-seal" about the same gate. One fact, two readers, one source.
 */
export function gateLogPhase(raw: unknown): string {
  const k = String(raw)
  if (isPhaseId(k) || k === TRANSITION_GATE) return k
  if (k === 'transition_harness_2') return TRANSITION_GATE
  return legacyHint(k) ?? k
}

export function parsePhaseArg(raw: string): PhaseId | null {
  const s = raw.trim().toLowerCase()
  return isPhaseId(s) ? s : null
}

/** What a numeric argument used to mean, for the error message. Never for resolution. */
export function legacyHint(raw: string): PhaseId | null {
  const s = raw.trim().toLowerCase().replace(/^phase[_-]?/, '')
  return LEGACY_NUMBERS[s] ?? LEGACY_NUMBERS[String(Number(s))] ?? null
}

export function nextPhase(phase: PhaseId): PhaseId {
  const i = PHASE_ORDER.indexOf(phase)
  if (i === -1 || i === PHASE_ORDER.length - 1) return phase
  return PHASE_ORDER[i + 1]
}

/** The phase that runs alongside this one, or null when it runs alone. */
export function parallelWith(phase: PhaseId): PhaseId | null {
  for (const [a, b] of PARALLEL_PAIRS) {
    if (a === phase) return b
    if (b === phase) return a
  }
  return null
}

/**
 * The phase before this one, or null at the start of the sequence.
 *
 * Exists because "is the CURRENT phase's gate approved?" is a question with only
 * one possible answer — no. Being in a phase means you have not approved it yet;
 * that is what being in it means. The pre-commit hook asked exactly that and so
 * blocked every commit on a protected branch, forever, including the commit that
 * saves the very document the phase exists to produce.
 *
 * The answerable version is "was the PREVIOUS phase approved?" — which still
 * catches a skipped-over gate (`sisaas phase skip`, a hand-edited state.json)
 * without blocking work in progress.
 */
export function previousPhase(phase: PhaseId): PhaseId | null {
  const i = PHASE_ORDER.indexOf(phase)
  return i <= 0 ? null : PHASE_ORDER[i - 1]
}

function migrateImplementationMode(v: string | undefined): ImplementationMode {
  if (v === 'build-first') return 'autonomous'
  return (IMPLEMENTATION_MODES as readonly string[]).includes(v ?? '') ? v as ImplementationMode : 'supervised'
}

export function migrateGateMode(v: string | undefined): GateMode {
  if (v === undefined || v === 'supervised') return 'human'
  return v as GateMode
}

/** Read project state for a library caller that owns its error handling. */
export function readProjectState(root: string): SiSaaSState {
  const state = parseState(readFileSync(layoutStatePath(root), 'utf-8'))
  state.receipts = readReceipts(root, state.receipts)
  return state
}

export function readState(): SiSaaSState {
  // Layout v2 puts state.json under .sisaas/; the resolver falls back to the
  // v1 root location so pre-v2 projects keep working unmigrated.
  const statePath = layoutStatePath()
  if (!existsSync(statePath)) {
    console.log(chalk.red('❌ state.json not found. Are you in a SiSaaS project directory?'))
    // refusal:by-design operator-knowledge: only the operator knows where their project is; the way out is to run it from there
    process.exit(1)
  }
  // A truncated or hand-mangled state.json used to surface as a raw
  // SyntaxError with a stack trace, in every command at once. The file is the
  // project's gate and correction record —
  // when it is unreadable, the message should say what happened and what to
  // do, not where JSON.parse lives.
  try {
    return readProjectState(process.cwd())
  } catch (err) {
    if (err instanceof ReceiptLedgerError) {
      console.log(chalk.red(`❌ ${err.message}`))
      console.log(chalk.gray(`   Restore it from git (\`git checkout -- ${RECEIPTS_PATH}\`) or repair the JSONL by hand.`))
      process.exit(1)
    }
    // The path named is the one this project keeps. Under layout v2 that is .sisaas/state.json,
    // and `git checkout -- state.json` — what this line named until 2026-10-04 — matches no file
    // there: the way out it printed was a second error (found by check-refusals.js; the journey
    // in check-refusal-journeys.js now runs the command it prints).
    const rel = relative(process.cwd(), statePath).split(sep).join('/')
    console.log(chalk.red(`❌ ${rel} exists but could not be parsed.`))
    console.log(chalk.gray(`   ${err instanceof Error ? err.message : String(err)}`))
    console.log(chalk.gray(`   Restore it from git (\`git checkout -- ${rel}\`) or repair the JSON by hand.`))
    process.exit(1)
  }
}

function parseState(text: string): SiSaaSState {
  // Read the legacy implementation mode, then drop it on the next write.
  const raw = JSON.parse(text) as Partial<SiSaaSState> & { phase_11_mode?: ImplementationMode }

  // The legacy key is destructured OUT of the spread on purpose. Leaving it in would write a
  // state.json carrying both `phase_11_mode` and `implementation_mode`, and the moment one of
  // them is edited by hand they disagree about the same decision — with the agents, which read
  // this file as text rather than through this function, free to pick either one.
  const { phase_11_mode: legacyImplementationMode, ...rest } = raw

  // Migrate older state.json files that lack new fields
  return {
    ...INITIAL_STATE,
    ...rest,
    skipped_tools: raw.skipped_tools ?? [],
    missing_keys: raw.missing_keys ?? {},
    // Never filled in with the installed version. A project that predates the stamp has an
    // unknown provenance, and writing today's number over that gap would manufacture the
    // exact claim the stamp exists to make checkable.
    harness_version: raw.harness_version ?? '',
    // 'build-first' was briefly a value of this field (2026-10-03); it now lives in build_shape.
    implementation_mode: migrateImplementationMode(raw.implementation_mode ?? legacyImplementationMode),
    build_shape: raw.build_shape
      ?? ((raw.implementation_mode as string) === 'build-first' ? 'build-first' : 'per-story'),
    profile: raw.profile ?? null,
    // Projects created before these axes existed keep the strictest behaviour. 'supervised' is
    // the pre-2026-10-04 name of 'human'.
    gate_mode: migrateGateMode(raw.gate_mode),
    // `normal` was the old name for what `full` names now; see migrateRigor.
    rigor: migrateRigor(raw.rigor),
    testing_mode: raw.testing_mode ?? 'full',
    // Projects created before `--reason` existed recorded no why for any axis. An empty map
    // is the honest migration: it says "not recorded", never "there was no reason".
    axis_reasons: raw.axis_reasons ?? {},
    // Deliberately NOT recomputed with `composeAxes` on read. A project that started before
    // the axes composed made its four decisions independently and has been running on them;
    // deriving new ones here would change what a live project does — a `rigor: light` project
    // would silently switch every unclassified story to the cheap cycle mid-run. Composition
    // happens once, at `init`, where the founder sees it in the summary. An empty map says
    // "not recorded", which is exactly what is true of a project that predates it.
    axis_origins: raw.axis_origins ?? {},
    story_risk_default: raw.story_risk_default ?? 'normal',
    correction_log: (raw.correction_log ?? []).map(c => ({
      ...c,
      category: c.category ?? 'other',
      pattern: c.pattern ?? '',
    })),
    project_source: raw.project_source ?? 'new',
    evidence_tier: raw.evidence_tier ?? 'pre_revenue',
    // Projects created before operating_base existed never had the question asked, so
    // every field hydrates to the same value it would have on a fresh project — which is
    // the point: Phase 1 must ask, and an absent block must not read as an answered one.
    operating_base: { ...INITIAL_OPERATING_BASE, ...(raw.operating_base ?? {}) },
    // Pre-rename projects key gates by number. Translate on read; see migrateGateKeys.
    // ── backlog_state, migrated from the boolean it replaces ────────────────────────
    //
    // A project written before the lifecycle existed carries only `mvp_backlog_frozen`. `true`
    // is unambiguous — it was frozen. `false` is the vague one, so it maps to the state that
    // asserts least: `draft`. Calling it `reconciled` would claim a cross-alignment that may
    // never have run, and this file's own rule is that a migration must not invent a fact.
    //
    // The boolean is then re-derived below, so old and new readers cannot disagree.
    backlog_state: raw.backlog_state
      ?? (raw.mvp_backlog_frozen ? 'frozen' : 'draft'),
    // Derived, never read from disk. Written by the same expression every time so the two can
    // never disagree — a boolean and a state that drift apart is two sources of truth about
    // the same fact, which is the shape of defect this repository keeps finding.
    mvp_backlog_frozen:
      (raw.backlog_state ?? (raw.mvp_backlog_frozen ? 'frozen' : 'draft')) === 'frozen',
    gates: migrateGateKeys(raw.gates),
    // …and so are current_phase / start_phase. Missing these was caught the first time a
    // real pre-rename project was read: PHASE_ORDER.indexOf(10) is -1, and the progress bar
    // tried to repeat a character -1 times. Migrating the gates but not the pointer INTO
    // them is a half-migration, which is worse than none — it looks like it worked.
    current_phase: migratePhase(raw.current_phase, 'preflight'),
    start_phase: migratePhase(raw.start_phase, 'preflight'),
    // Projects created before the core axis existed were all software projects
    core: raw.core ?? 'software',
    context_doc: raw.context_doc ?? '',
    token_usage: raw.token_usage ?? {},
    // A project created before baselines existed gets the measured defaults, not an empty map:
    // an empty map means "no phase has a baseline", which reads as "everything is fine" — the
    // direction a missing control must never fail in. An explicitly recorded baseline wins.
    token_baseline: { ...DEFAULT_TOKEN_BASELINE, ...(raw.token_baseline ?? {}) },
    gate_log: raw.gate_log ?? [],
    receipts: raw.receipts ?? [],
    perf_baseline: raw.perf_baseline ?? null,
    direct_lane: raw.direct_lane ?? null,
    direct_lane_log: raw.direct_lane_log ?? [],
    // A project from before `sisaas review` has reviewed nothing through it: no boundary, no
    // open slice, an empty log. `null` for transition_sha says "not recorded", which is true of
    // every crossing signed before this field existed — never a guessed commit.
    review_boundary: raw.review_boundary ?? null,
    review_open: raw.review_open ?? null,
    review_log: raw.review_log ?? [],
    transition_sha: raw.transition_sha ?? null,
  }
}

export function writeState(state: SiSaaSState, root = process.cwd()): void {
  const statePath = layoutStatePath(root)
  const { receipts: _receipts, ...persisted } = state
  const text = JSON.stringify(persisted, null, 2)
  // Migrate from disk under the same lock as a seal. A caller may hold an old
  // snapshot, or its receipts may already include entries from the ledger.
  if (readPersistedState(statePath)?.receipts?.length) {
    withReceiptLock(root, () => {
      publishReceipts(root, readPersistedState(statePath)?.receipts ?? [])
      replaceAtomically(statePath, text)
    })
  } else {
    replaceAtomically(statePath, text)
  }
}

function readPersistedState(statePath: string): Partial<SiSaaSState> | undefined {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

/** Record a seal and return the ordered history, including any concurrent seals. */
export function appendReceipt(receipt: StoryReceipt, root = process.cwd()): StoryReceipt[] {
  return withReceiptLock(root, () => {
    const statePath = layoutStatePath(root)
    const state = readPersistedState(statePath)
    const { receipts: legacy, ...persisted } = state ?? {}
    const receipts = publishReceipts(root, legacy ?? [], [receipt])
    // Keep the original state bytes on ordinary seals. Drop the legacy key only
    // once every receipt it held has been published.
    if (state && Object.hasOwn(state, 'receipts')) replaceAtomically(statePath, JSON.stringify(persisted, null, 2))
    return receipts
  })
}

/**
 * Whether `viability_score` still measures the project that exists.
 *
 * **The defect this answers.** A score of 67.10 was quoted as current by `One Pager.md`,
 * `state.json`, `sisaas status` and the Transition Gate, while the document it came from had
 * not been re-run in two days — across a change of buyer, market, price and margin. **The
 * score was not low, it was stale**, and those lead to opposite actions: one is a decision to
 * make, the other is a number to stop quoting.
 *
 * **Why no existing mechanism caught it.** `gate verify` re-hashes approved outputs and
 * catches a document **edited** after its gate was signed. This is the mirror image — the
 * document was never edited, so it hashes clean and passes while everything it measured
 * changed around it. **A witness manifest detects mutation, not staleness**, and staleness is
 * the one that looks fine.
 *
 * **The signal, using only what state.json already carries.** Every `correction_log` entry is
 * a recorded change to what the project *is*. If one was filed after the `viability` gate was
 * signed, the score predates a change to its own inputs. That is not a proof of wrongness — a
 * correction may not touch anything the score depended on — which is why this reports what it
 * found and never overwrites the number. No new field: inventing `viability_score_at` would
 * add a second thing to keep true, and `gate_log` already records when the gate was signed.
 */
export interface ViabilityScoreAge {
  /** null when the gate was never approved — then the score, if any, has no provenance at all. */
  computedAt: string | null
  /** Corrections filed after the score was signed, newest first. Empty means nothing changed since. */
  correctionsSince: { date: string; phase: string | number; what: string }[]
  /** True when the gate is not currently `approved` — a score behind a reopened gate is not current. */
  gateReopened: boolean
}

/**
 * Recorded changes to what the project IS, filed after `iso`, newest first.
 *
 * Extracted from `viabilityScoreAge` when the same question was asked of a second thing — any
 * figure in `facts.json`, which carries its own `recorded_at` and its own `derived_from`. Two
 * copies of this filter would be two places for the "is it stale?" rule to drift, and the rule
 * is the whole mechanism. One implementation, both callers.
 */
export function correctionsAfter(
  state: SiSaaSState, iso: string | null,
): { date: string; phase: string | number; what: string }[] {
  if (iso === null) return []
  return (state.correction_log ?? [])
    .filter(c => typeof c.date === 'string' && c.date > iso)
    .map(c => ({ date: c.date, phase: c.phase, what: c.what }))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
}

export function viabilityScoreAge(state: SiSaaSState): ViabilityScoreAge {
  // The LAST approval wins: gate_log is append-only, so a re-approved gate appears twice.
  const approvals = (state.gate_log ?? []).filter(isGateApproval).filter(e => {
    const p = String((e as { phase?: unknown }).phase ?? '')
    return p === 'viability' || p === '9'   // pre-rename entries live in the same log
  })
  const last = approvals[approvals.length - 1] as { approved_at?: string } | undefined
  const computedAt = last?.approved_at ?? null

  return {
    computedAt,
    correctionsSince: correctionsAfter(state, computedAt),
    gateReopened: state.gates['viability'] !== 'approved',
  }
}

/**
 * Which harness versions this project's work was produced under, against the installed one.
 *
 * **Derived, never stored.** The same rule `viabilityScoreAge` follows: the inputs already
 * exist — `state.harness_version` from `init`, `harness_version` on each `gate_log` entry, and
 * the plugin manifest on disk — so a `harness_version_drift: true` field would be a second
 * thing somebody has to keep true, wrong in the direction that reads as fine the first time
 * nobody updated it.
 *
 * **It reports and never blocks.** Signing gates under 1.0.0 and continuing under 1.1.0 is
 * ordinary: that is what an upgrade mid-run IS. The fact worth surfacing is only that the two
 * are different, so whoever reproduces the run knows which version to install for which gate.
 *
 * `unstamped` counts approvals written before the stamp existed. Reported separately from a
 * version mismatch because they are different facts: one says the gate was signed under a
 * version we know and it is not this one, the other says nobody recorded it.
 */
export interface HarnessVersions {
  /** What is installed right now. `'unknown'` when the plugin manifest is not reachable. */
  installed: string
  /** Recorded at `init`. `''` on a project created before the stamp existed. */
  atInit: string
  /** Versions gates were signed under, each with its gates, most recently signed first. */
  signedUnder: { version: string; gates: string[] }[]
  /** Approvals in `gate_log` carrying no version at all. */
  unstamped: number
  /** True when anything recorded — at init or on a gate — names a version other than the installed one. */
  differs: boolean
}

export function harnessVersions(state: SiSaaSState, installed = harnessVersion()): HarnessVersions {
  const order: string[] = []
  const byVersion = new Map<string, string[]>()
  let unstamped = 0

  // Newest first, so `signedUnder[0]` is the version the most recent signature was made under.
  for (const e of (state.gate_log ?? []).filter(isGateApproval).reverse()) {
    const v = (e as { harness_version?: unknown }).harness_version
    if (typeof v !== 'string' || !v.trim()) { unstamped++; continue }
    const gate = gateLogPhase(e.phase)
    if (!byVersion.has(v)) { byVersion.set(v, []); order.push(v) }
    const gates = byVersion.get(v) as string[]
    if (!gates.includes(gate)) gates.push(gate)
  }

  const signedUnder = order.map(version => ({ version, gates: byVersion.get(version) as string[] }))
  const recorded = [state.harness_version, ...order].filter(v => v !== '')
  return {
    installed,
    atInit: state.harness_version,
    signedUnder,
    unstamped,
    differs: recorded.some(v => v !== installed),
  }
}

/**
 * Where `gate_log` and `state.gates` disagree about the same gate.
 *
 * **The instance.** One project carries `viability: needs_revision` in `state.gates` and a
 * `viability` APPROVAL in `gate_log`, with no rejection recorded between them. Two records of
 * one fact, contradicting each other, and every consumer picks whichever it happened to read:
 * `status` and the pre-commit hook read the map, `gate verify` and `viabilityScoreAge` read the
 * log. §88 — one fact, one source.
 *
 * **Why the map is not simply derived from the log, which would delete the class outright.**
 * Approvals enter `gate_log` when a phase had documents to hash or at transition. A skip
 * has its own entry and never counts as a signature. `implementation` — whose outputs are
 * per-story — writes nothing to it ever. Deriving `gates` from `gate_log` would silently turn
 * every rejected gate back into a pending one and every skipped phase into an unopened one.
 * The log is not a superset of the map, so the honest mechanism is the other one on offer:
 * report the disagreement loudly, wherever a human is about to act on either record.
 *
 * The ordering uses what each side already carries — `approved_at` on the log entry, and the
 * `gate-rejection` entry `gate reject` files in `correction_log`. An approval NEWER than the
 * last rejection, over a gate the map does not call approved, is not a sequence: it is a
 * contradiction, and one of the two was written by hand.
 */
export interface GateDisagreement {
  gate: string
  /** What `state.gates` says. */
  mapStatus: GateStatus
  /** Newest approval in `gate_log`. */
  approvedAt: string
  /** Newest `gate reject` for this gate, or null when none was ever recorded. */
  rejectedAt: string | null
}

export function gateLedger(state: SiSaaSState): GateDisagreement[] {
  const out: GateDisagreement[] = []

  for (const [gate, status] of Object.entries(state.gates)) {
    if (status === 'approved') continue

    let approvedAt: string | null = null
    for (const e of state.gate_log ?? []) {
      if (!isGateApproval(e) || gateLogPhase(e.phase) !== gate) continue
      if (typeof e.approved_at !== 'string') continue
      if (approvedAt === null || e.approved_at > approvedAt) approvedAt = e.approved_at
    }
    if (approvedAt === null) continue

    let rejectedAt: string | null = null
    for (const c of state.correction_log ?? []) {
      if (c.category !== 'gate-rejection' || String(c.pattern) !== gate) continue
      if (typeof c.date !== 'string') continue
      if (rejectedAt === null || c.date > rejectedAt) rejectedAt = c.date
    }

    // A rejection AFTER the approval is a legitimate sequence: approved, then sent back.
    if (rejectedAt !== null && rejectedAt > approvedAt) continue

    out.push({ gate, mapStatus: status as GateStatus, approvedAt, rejectedAt })
  }

  return out
}

/**
 * The phase a `token_usage` key names.
 *
 * The hook writes `phase_${current_phase}` and `current_phase` became a NAME, so live keys read
 * `phase_architecture` while a project that ran before the rename carries `phase_04`. Both have
 * to resolve to `architecture` or the baseline comparison silently compares nothing. `unknown`
 * is a real key the hook writes when no phase is set, and it resolves to null on purpose.
 */
export function tokenUsagePhase(key: string): PhaseId | null {
  const k = key.trim().toLowerCase()
  if (isPhaseId(k)) return k
  const stripped = k.replace(/^phase[_-]?/, '')
  if (isPhaseId(stripped)) return stripped
  return legacyHint(k)
}

/**
 * How long each open question addressed to the founder has been waiting.
 *
 * **The defect this answers.** Capital available and monthly burn were asked in **eight
 * consecutive runs** of one project. Every run behaved correctly — `Business Plan.md`
 * recorded absorbability as UNDETERMINABLE and refused to assume — and **nothing ever
 * escalated**, because nothing tracked that the same question had been open across runs. In
 * `sisaas status` a question that has blocked a viability score for eight runs and a question
 * asked once looked identical: neither appeared at all.
 *
 * **Why no existing mechanism caught it.** `gate verify` and `viabilityScoreAge` both watch
 * things the harness *wrote*. This one is about something the harness *asked for and did not
 * get* — an absence, which no hash covers and no gate blocks, since refusing to assume is the
 * correct behaviour that keeps the gate legitimately open.
 *
 * **The signal, using only what already exists.** `HANDOFF.md` is the inter-phase findings
 * channel and already carries every question verbatim, with its addressee in the heading and
 * `**Found:** <date>` beneath it. `gate_log` already records every phase approval with a
 * timestamp. Age is therefore counted in **runs**, because "asked eight runs ago" is the fact
 * that escalates where "asked three days ago" is not. No new field: a `questions_open` array
 * in `state.json` would be a second thing to keep true, and the first run somebody forgot to
 * update it the count would be wrong in the direction that reads as fine.
 *
 * **A run is not a gate approval, and the difference is a factor of ten.** One pass over the
 * phase set signs ten or more gates: counting approvals would report a question filed during
 * the last pass as "15 runs old". A run is the harness coming back around, so it is counted as
 * **the most times any single phase's gate was re-approved** since the entry. Ten phases
 * approved once each is one run; `definition` approved three times is three.
 *
 * **The count is a floor, deliberately.** `**Found:**` carries a day and `gate_log` carries a
 * timestamp, so approvals on the filing day itself cannot be ordered against the entry and are
 * **not** counted. An age that overstates is worse than one that understates here: the number
 * exists to be quoted at a founder.
 */
export interface FounderQuestion {
  /** The phase that filed it, verbatim from the heading — who is blocked. */
  askedBy: string
  /** Heading title, after the addressee. */
  title: string
  /** `**Found:** YYYY-MM-DD`, or null when the entry carries no parseable date. */
  found: string | null
  /** Times the harness came back around since the entry — the age in runs. null when undated. */
  runsSince: number | null
  /** Calendar days open. The fallback unit, and null when undated. */
  daysOpen: number | null
}

/**
 * Open `→ Founder` entries in the project's `HANDOFF.md`, oldest first.
 *
 * The convention parsed is the one `HANDOFF.md` documents in its own `## Entry format`:
 * `### [OPEN] <From> → <To> · <title>` with `**Found:** <date>` beneath, status one of
 * `[OPEN]` · `[ANSWERED]` · `[RESOLVED]` · `[WONTFIX]`, and resolved entries **struck
 * through rather than deleted** — so a heading opening with `~~` is closed regardless of the
 * tag it still carries inside the strike.
 *
 * Only the addressee is matched, never the whole heading: `Founder → definition` is a
 * question *from* the founder, and `Market → Refinement · The founder tier…` merely says the
 * word. Both are ignored.
 */
export function founderQuestions(state: SiSaaSState, handoff?: string): FounderQuestion[] {
  // ── The structured registry first, the HANDOFF scrape as the fallback ────────────
  //
  // This function has always existed and `sisaas status` has always displayed it — but it reads
  // the LEGACY root `HANDOFF.md`, and modern projects write `progress/handoff/<phase>.md`
  // instead. So on every project using the current convention it scraped a file that is not
  // there, returned nothing, and `status` showed no open questions while three sat unanswered
  // across five handoff files. A mechanism reading the wrong file reports the same empty result
  // as no mechanism at all, which is why the gap read as "the harness has no registry".
  //
  // `sisaas ask` writes `open-questions.json`, and it is preferred here rather than added as a
  // second display path: two lists of the founder's open questions is the shape of defect this
  // repo keeps finding, and it would have been introduced by the fix for it.
  if (handoff === undefined) {
    try {
      const askPath = openQuestionsPath()
      if (existsSync(askPath)) {
        const file = JSON.parse(readFileSync(askPath, 'utf8')) as
          { questions?: Array<{ question?: string; asked_by?: string; status?: string; recorded_at?: string; closable_by?: string }> }
        // FOUNDER-closable only. `closable_by` says WHO can close an item, and this list is what
        // `status` and the HTML page show as questions the founder owes. Filtering on `open` alone
        // listed `harness` work (a phase owes it, and it blocks that phase's gate) and `post_build`
        // items (unanswerable before something ships; they block nothing) as the founder's —
        // measured 2026-10-04: one of each printed "3 unanswered questions — each blocks the phase
        // that filed it". A missing value reads as `founder`, which is what the registry meant
        // before the field existed (`unpositionedQuestions` in ask.ts reads it the same way).
        // Harness work is shown apart by `status`; post_build is not shown at all.
        const open = (file.questions ?? []).filter(q => q.status === 'open' && (q.closable_by ?? 'founder') === 'founder')
        if (open.length > 0) {
          const today = new Date().toISOString().slice(0, 10)
          return open.map(q => {
            const found = typeof q.recorded_at === 'string' ? q.recorded_at.slice(0, 10) : null
            const daysOpen = found === null ? null
              : Math.max(0, Math.round((Date.parse(today) - Date.parse(found)) / 86_400_000))
            return {
              askedBy: q.asked_by ?? 'unknown',
              title: q.question ?? '',
              found,
              runsSince: null,
              daysOpen,
            }
          })
        }
        // An empty or fully-assumed registry is an ANSWER — every question was closed with a
        // position — so it must not fall through to scraping a stale HANDOFF.md and resurrect
        // questions somebody already settled.
        if ((file.questions ?? []).length > 0) return []
      }
    } catch { /* malformed registry: fall through to the legacy scrape rather than crash status */ }
  }

  let text = handoff
  if (text === undefined) {
    const path = handoffLegacyPath()
    if (!existsSync(path)) return []
    text = readFileSync(path, 'utf8')
  }

  const today = new Date().toISOString().slice(0, 10)
  const approvals = (state.gate_log ?? []).filter(isGateApproval)
    .filter(e => typeof e.approved_at === 'string')
    .map(e => ({ phase: gateLogPhase(e.phase), day: e.approved_at.slice(0, 10) }))

  /** Runs since `date`: the most times any one phase's gate was re-approved after it. */
  const runsSince = (date: string): number => {
    const perPhase = new Map<string, number>()
    for (const a of approvals) {
      if (a.day > date) perPhase.set(a.phase, (perPhase.get(a.phase) ?? 0) + 1)
    }
    return perPhase.size === 0 ? 0 : Math.max(...perPhase.values())
  }

  const lines = text.split(/\r?\n/)   // real project files are CRLF
  const found: FounderQuestion[] = []

  for (let i = 0; i < lines.length; i++) {
    const heading = lines[i].startsWith('### ') ? lines[i].slice(4).trim() : null
    // `^\[OPEN\]` also does the strike-through test: a resolved entry reads `~~[OPEN] …~~`.
    if (heading === null || !heading.startsWith('[OPEN]')) continue

    const body = heading.slice('[OPEN]'.length).trim()
    const arrow = body.indexOf('→')
    if (arrow === -1) continue

    // The addressee ends at the separator that starts the title. Both are in live use:
    // `→ Founder · <title>` and `→ definition — <title>`.
    const rest = body.slice(arrow + 1)
    const cuts = [rest.indexOf(' · '), rest.indexOf(' — ')].filter(n => n !== -1)
    const cut = cuts.length > 0 ? Math.min(...cuts) : -1
    const addressee = (cut === -1 ? rest : rest.slice(0, cut)).trim()
    if (!/founder/i.test(addressee)) continue

    let date: string | null = null
    for (let j = i + 1; j < lines.length && j <= i + 12; j++) {
      if (lines[j].startsWith('### ') || lines[j].startsWith('## ')) break
      const m = /^\*\*Found:\*\*\s*(\d{4}-\d{2}-\d{2})/.exec(lines[j])
      if (m) { date = m[1]; break }
    }

    found.push({
      askedBy: body.slice(0, arrow).trim(),
      title: (cut === -1 ? '' : rest.slice(cut + 3)).trim() || addressee,
      found: date,
      runsSince: date === null ? null : runsSince(date),
      daysOpen: date === null ? null
        : Math.max(0, Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000)),
    })
  }

  // Oldest first — the one that has waited longest is the one that has to be read.
  return found.sort((a, b) =>
    (b.runsSince ?? -1) - (a.runsSince ?? -1) || (b.daysOpen ?? -1) - (a.daysOpen ?? -1))
}
