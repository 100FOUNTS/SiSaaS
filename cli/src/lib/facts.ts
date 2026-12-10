import { readFileSync, writeFileSync, existsSync, renameSync, unlinkSync, readdirSync, statSync } from 'fs'
import { factsPath as factsLayoutPath, progressDir, handoffLegacyPath as handoffPathResolved } from './layout'
import { join, relative } from 'path'
import { SiSaaSState, PhaseId, isPhaseId, correctionsAfter, gateLogPhase } from './state'

/**
 * The project fact table — the values that travel BETWEEN documents.
 *
 * **What was missing.** The harness verifies documents (`gate verify` re-hashes them) and
 * verifies code (receipts, mutation), and never verified the numbers that move from one to
 * the other. Every load-bearing figure lived as prose inside a markdown file and every
 * consumer re-typed it by hand. Seven recorded findings are the same absence:
 * a contribution figure landing in a price slot · a viability score with no edge to what it
 * measured · "ten documents" against eleven · a freeze flag nothing could compare against
 * the real backlog · four documents everyone cites and no gate signs · a break-even from a
 * discarded cut · an hours total older than the freeze.
 *
 * **The direction is fixed, and it is the whole design.** The registry is authoritative and
 * documents QUOTE it. The inverse — a registry that mirrors what the documents say — is a
 * second copy of every number that some human has to keep true, and the first time somebody
 * forgets, the registry is wrong in the direction that reads as fine. So `facts verify` never
 * "syncs" anything: it reports where a document's quote diverges from the registry, and the
 * fix is to correct the document, or to `facts set` a new value because the figure genuinely
 * changed. Nothing here ever rewrites a document.
 *
 * **Why `facts.json` and not `state.json.facts`.** `state.json` is read-modify-written by
 * `track-token-usage.js` after every write and bash tool call, by every CLI command that
 * touches a gate, and by phase agents directly. A fact registered while a hook holds the file
 * in memory is a fact that disappears on the hook's next write — the harness's own M4 lesson
 * (*"if two jobs run in parallel over the same thing, separate the workspace physically"*)
 * applied to the one file every process already writes. `facts.json` is also the artefact a
 * phase agent must be able to read and diff on its own, line by line, without loading the
 * gates, the correction log and 50 gate_log entries to see one number. Facts are project
 * content, like a document; `state.json` is harness bookkeeping.
 */
// `score` was added late, and its absence is why the most consequential number in the whole run
// sat outside the registry. `state.json.viability_score` decides whether the founder crosses into
// build; it was re-derived five times in one project, and no `kind` in this list described it, so
// nobody registered it. `facts verify` therefore never looked at a single quote of it — and the
// briefing that every phase agent opens first carried 51.30 while state held 68.45, seventeen
// points stale, through five re-runs. A closed vocabulary decides what can be registered, which
// means a missing entry here is a silent exemption from verification.
export const FACT_KINDS = ['price', 'cost', 'contribution', 'margin', 'count', 'rate', 'deadline', 'score'] as const
export type FactKind = typeof FACT_KINDS[number]

export function isFactKind(s: string): s is FactKind {
  return (FACT_KINDS as readonly string[]).includes(s)
}

export interface Fact {
  /** Stable slug. This is what a document cites and what `derived_from` points at. */
  id: string
  /** How the figure is named in a `## Brief` "Load-bearing figures" table — the join key to documents. */
  label: string
  /** The value itself. A number for everything except `deadline`, which carries an ISO date. */
  value: number | string
  /** What the figure IS. The column whose absence let a contribution be read as a price. */
  kind: FactKind
  /** `AUD` · `USD` · `hours` · `stories` · `percent` · `` for a bare count. Drives quote detection. */
  unit: string
  owner_phase: PhaseId
  /** Free text, deliberately: every phase already grades differently (`T1`, `measured`, `ruled`, `derived`). */
  evidence_grade: string
  /** Fact ids this was computed from. The edge `viability_score` never had. */
  derived_from: string[]
  recorded_at: string
  /** Extra strings that name this figure in prose, when the document does not use `label`. */
  aliases?: string[]
  note?: string

  /**
   * How this fact is computed from `derived_from`, as a JS expression over fact ids.
   *
   * **`derived_from` records WHICH inputs; it never recorded HOW.** So the registry could say
   * a figure came from three others and still have no way to notice the arithmetic was wrong.
   * That is exactly where it goes wrong: in one full run, **every** arithmetic error that
   * reached a deliverable was in a derived figure and **none** was in a cited one — including a
   * factor-2 error in an already-signed document. `facts verify` reported
   * "every quoted figure matches the registry", and it was telling the truth: the wrong number
   * was correctly transported everywhere. The registry covered transport and not derivation.
   *
   * Ids are referenced bare: `anz_agency_count_floor * 0.20 * 614 * 10`. Evaluated with a
   * whitelist of arithmetic only — see `checkFormulas`.
   */
  formula?: string

  /**
   * The fact this one replaces, when a figure is superseded rather than corrected in place.
   *
   * **The case this exists for:** a conservative reading is adopted, the old figure stays valid
   * arithmetic under a premise no longer taken, and both survive — in the same document. A real
   * `Business Plan.md` said *"the model closes, tightly"* with US$400 left, **eight lines above**
   * a Funding Requirements section already reconciled to a US$362–3,362 shortfall. Both numbers
   * were right; only one answered the question, and the document asserted the flattering one.
   * It survived four `viability` re-runs, because nothing compares two sections of one document
   * to each other: `gate verify` seals bytes, and `facts verify` compares each quote to the
   * registry independently — a superseded figure quoted accurately passes both.
   *
   * Declaring the relation makes it mechanical: quoting the superseded figure outside an
   * explicitly historical block is then a finding, not a matter of someone noticing.
   */
  supersedes?: string

  /**
   * Where a counted or sampled figure actually came from, at a detail that permits re-counting.
   *
   * **A prose source is not provenance.** One registry entry read *"GoodFirms 553 + DesignRush
   * 363 + NZ 81, counted directly in prior run"* — no URL, no category filter, no count date, no
   * inclusion criterion. Five documents cited it as `T1, counted`. When someone finally tried to
   * reconcile it (the components sum to 997, the figure said 631–781) **it could not be done at
   * all**: with the filter unrecorded, opening the same directory today proves nothing. A figure
   * like that is not "unverified" — it is *unverifiable, permanently*.
   */
  provenance?: {
    source_url?: string
    /** The category, query or filter applied — the part that makes a directory count reproducible. */
    filter?: string
    counted_at?: string
    /** What counted as a hit. Declared BEFORE counting, or the count is not repeatable. */
    inclusion_criterion?: string
    /** For sampled figures: n, and how the draw was made. */
    sample?: string
    /**
     * Why the frame cannot be reconstructed — the escape, and the only one.
     *
     * Set this and the fact is kept at `warn` instead of failing the run. It exists because
     * refusing the figure outright would push people to delete numbers that are probably right,
     * and because "nobody recorded the filter and the directory has since changed" is a true
     * statement about the world that deserves to be written down rather than left blank. A blank
     * and a known-unrecoverable provenance render identically and mean opposite things; only one
     * of them is a decision somebody made, and only one can later be shown to have been wrong.
     */
    unavailable_reason?: string
  }
}

/** Grades that describe a figure somebody counted or sampled, and therefore owe provenance. */
export const COUNTED_GRADE = /\b(counted|sampled|census|survey)\b/i

export interface FactsFile {
  version: 1
  /** Written into the file so whoever opens it knows which side is authoritative. */
  authority: string
  facts: Fact[]
}

export const FACTS_AUTHORITY =
  'This registry is authoritative. Documents quote it; it never mirrors them. ' +
  'A divergence is a document to correct or a `sisaas facts set` to run — never a silent sync.'

export function factsPath(cwd: string = process.cwd()): string {
  // v2 layout keeps the registry under .sisaas/ — resolver falls back to root.
  return factsLayoutPath(cwd)
}

export function readFacts(cwd: string = process.cwd()): FactsFile | null {
  const p = factsPath(cwd)
  if (!existsSync(p)) return null
  const raw = JSON.parse(readFileSync(p, 'utf-8')) as Partial<FactsFile>
  return { version: 1, authority: raw.authority ?? FACTS_AUTHORITY, facts: raw.facts ?? [] }
}

/**
 * Temp-then-move.
 *
 * Opening a file for writing truncates it before the content is validated, and that has
 * destroyed two files in this project. The registry is the one artefact whose loss cannot be
 * reconstructed from the documents — that is what "authoritative" means — so it is written to
 * a sibling temp file and renamed over the original, which is atomic on the same volume.
 */
export function writeFacts(file: FactsFile, cwd: string = process.cwd()): void {
  const p = factsPath(cwd)
  const tmp = p + '.tmp'
  writeFileSync(tmp, JSON.stringify(file, null, 2) + '\n', 'utf-8')
  try {
    renameSync(tmp, p)
  } catch (e) {
    try { if (existsSync(tmp)) unlinkSync(tmp) } catch { /* nothing left to do */ }
    throw e
  }
}

// ── Quote detection ──────────────────────────────────────────────────────────

const NUM = String.raw`\d[\d,]*(?:\.\d+)?`

/**
 * How a unit is written in prose, as regex fragments.
 *
 * `pre` are prefixes (`A$614`), `post` are suffixes (`684h`). The bare `$` for USD carries a
 * lookbehind so it never fires inside `A$` — otherwise every Australian price in the project
 * would be read as a US dollar figure, which is the exact class of confusion the registry
 * exists to end.
 */
const UNIT_PATTERNS: Record<string, { pre: string[]; post: string[] }> = {
  AUD:     { pre: ['A\\$', 'AU\\$', 'AUD\\s*'],            post: ['\\s*AUD\\b'] },
  USD:     { pre: ['US\\$', 'USD\\s*', '(?<![A-Za-z])\\$'], post: ['\\s*USD\\b'] },
  NZD:     { pre: ['NZ\\$', 'NZD\\s*'],                     post: ['\\s*NZD\\b'] },
  EUR:     { pre: ['€', 'EUR\\s*'],                         post: ['\\s*EUR\\b'] },
  GBP:     { pre: ['£', 'GBP\\s*'],                         post: ['\\s*GBP\\b'] },
  hours:   { pre: [],                                       post: ['\\s*(?:h|hr|hrs|hours|hour)\\b'] },
  stories: { pre: [],                                       post: ['\\s*(?:stories|story)\\b'] },
  percent: { pre: [],                                       post: ['\\s*(?:%|pct|percent)'] },
  days:    { pre: [],                                       post: ['\\s*(?:days|day)\\b'] },
  months:  { pre: [],                                       post: ['\\s*(?:months|month)\\b'] },
  runs:    { pre: [],                                       post: ['\\s*(?:runs|run)\\b'] },
  documents: { pre: [],                                     post: ['\\s*(?:documents|document|docs)\\b'] },
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** True when the unit carries no written token, so any bare number in scope is a candidate. */
export function isBareUnit(unit: string): boolean {
  const u = unit.trim().toLowerCase()
  return u === '' || u === 'count' || u === 'none' || u === 'units'
}

/**
 * Every number in `text` written with this unit.
 *
 * A unit with no known rendering falls back to "the number followed by the unit word", which
 * covers `12 modules` and `5 epics` without inventing a vocabulary.
 */
export function valuesIn(text: string, unit: string): number[] {
  const out: number[] = []
  const push = (raw: string) => {
    const n = Number(raw.replace(/,/g, ''))
    if (Number.isFinite(n)) out.push(n)
  }

  if (isBareUnit(unit)) {
    for (const m of text.matchAll(new RegExp(`(${NUM})`, 'g'))) push(m[1])
    return out
  }

  const known = UNIT_PATTERNS[unit] ?? UNIT_PATTERNS[unit.toUpperCase()] ?? UNIT_PATTERNS[unit.toLowerCase()]
  const spec = known ?? { pre: [], post: [`\\s*${escapeRe(unit.trim())}s?\\b`] }

  for (const p of spec.pre) {
    for (const m of text.matchAll(new RegExp(`${p}(${NUM})`, 'gi'))) push(m[1])
  }
  for (const s of spec.post) {
    for (const m of text.matchAll(new RegExp(`(${NUM})${s}`, 'gi'))) push(m[1])
  }
  return out
}

/** ISO dates in `text`. Used for `deadline` facts, whose value is a date, not a number. */
export function datesIn(text: string): string[] {
  return [...text.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].map(m => m[1])
}

function norm(s: string): string {
  return s
    .replace(/[*`_~]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase()
}

/** Every string that names this fact in a document: its id, its label, its aliases. */
export function factNames(f: Fact): string[] {
  return [f.id, f.label, ...(f.aliases ?? [])].map(norm).filter(Boolean)
}

/**
 * Does normalised text NAME one of these (normalised) names — as whole tokens, not as a
 * substring? `norm` turns `runway_months_solo` into "runway months solo", which is a substring
 * of "runway months solo post legal"; with a plain `includes` the shorter fact claimed every
 * line that quoted the longer one, and `facts verify` reported 57 ≠ 42 against the wrong id
 * until the agent renamed the longer fact (the field run, legal, 2026-08-28). `norm` collapses every
 * non-alphanumeric run to one space, so padding both sides with a space is an exact
 * token-boundary test — no regex, no escaping.
 */
export function namesIn(normText: string, names: string[]): boolean {
  const padded = ' ' + normText + ' '
  return names.some(nm => nm.length >= 4 && padded.includes(' ' + nm + ' '))
}

// ── The `## Brief` load-bearing figures table ────────────────────────────────

export interface BriefRow {
  figure: string
  /** The `Kind` cell, verbatim. Empty when the table has no Kind column — itself a finding. */
  kind: string
  value: string
  line: number
}

/**
 * Rows of every "Load-bearing figures" table in a markdown document.
 *
 * This is the ONE structured place a figure already declares its own type: the `Kind` column
 * added to the `## Brief` convention across eleven agents. Parsing it is what makes the
 * kind check cheap — a consumer that names what it expects can be contradicted; a number
 * sitting in a paragraph cannot.
 *
 * Column order is read from the header row rather than assumed, because it already varies in
 * real projects: `backlog.md` ships `| Figure | Value | Grade | Source |` with no Kind column
 * at all, while `One Pager.md` ships five columns with Kind second.
 */
export function briefRows(md: string): BriefRow[] {
  // A leading BOM, compared by code point: the escape once typed in this regex was decoded into the invisible character itself.
  const lines = (md.charCodeAt(0) === 0xFEFF ? md.slice(1) : md).replace(/\r\n/g, '\n').split('\n')
  const rows: BriefRow[] = []

  for (let i = 0; i < lines.length; i++) {
    if (!/load-bearing figures/i.test(lines[i])) continue

    // Walk to the header row, then consume the table.
    let j = i + 1
    while (j < lines.length && !lines[j].trim().startsWith('|')) {
      if (lines[j].trim() !== '' && !/^\s*[|>-]/.test(lines[j])) break
      j++
    }
    if (j >= lines.length || !lines[j].trim().startsWith('|')) continue

    const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
    const header = cells(lines[j]).map(norm)
    const iFigRaw = header.findIndex(h => /figure|item|number|cifra/.test(h))
    const iKind = header.findIndex(h => /^kind$/.test(h) || /\bkind\b/.test(h))
    const iVal = header.findIndex(h => /^value$/.test(h) || /\bvalue\b/.test(h))
    if (iVal === -1) continue

    // ── No `Figure` column? Use `Value`, do not skip the table ────────────────────
    //
    // Requiring a Figure column silently disabled this entire parser on real projects. The
    // shape the phase agents actually emit is `| Kind | Value | Grade | Source |` — the figure's
    // NAME lives inside the Value cell ("Mo12 cumulative A$7,368"), and there is no separate
    // name column at all. `iFig === -1` then hit `continue` and the table was never read.
    //
    // The cost was invisible and large: on a 28-document project, EVERY Brief table parsed to
    // zero rows, so the structured half of verification — the value check and, worse, the KIND
    // check that exists because a contribution once travelled as a price — never ran once. Only
    // the prose fallback did, and it cannot see types. A check silently scoped to nothing
    // reports success exactly like a check that passed.
    //
    // Falling back to the Value cell is enough, because matching is by name-inside-text: the
    // cell that states the figure also names it.
    const iFig = iFigRaw === -1 ? iVal : iFigRaw

    for (let k = j + 1; k < lines.length; k++) {
      const raw = lines[k].trim()
      if (!raw.startsWith('|')) break
      if (/^\|[\s:|-]+\|?$/.test(raw)) continue   // the |---|---| separator
      const c = cells(lines[k])
      if (c.length <= Math.max(iFig, iVal)) continue
      rows.push({
        figure: c[iFig],
        kind: iKind === -1 ? '' : (c[iKind] ?? ''),
        value: c[iVal],
        line: k + 1,
      })
    }
    i = j
  }
  return rows
}

/**
 * The kind a document declares, reduced to one word.
 *
 * Real cells are annotated — `**contribution, never a price**`, `**price — the only one**` —
 * so the first recognised token wins rather than the whole cell being compared as a string.
 */
export function declaredKind(cell: string): string {
  const words = norm(cell).split(' ').filter(Boolean)
  for (const w of words) if (isFactKind(w)) return w
  return words[0] ?? ''
}

// ── Walking the documents ────────────────────────────────────────────────────

/**
 * Every LIVE markdown surface of a project: `docs/` (minus `docs/process/`), the working
 * briefing under `progress/`, and `HANDOFF.md`.
 *
 * `docs/process/` is the harness methodology copied into every project. It is reference
 * material about how the harness works, not a claim about this project's numbers, and
 * scanning it would report the harness's own examples as contradictions of the registry.
 *
 * **Why this stopped being `docs/` alone.** `progress/current.md` is the FIRST file every phase
 * agent is instructed to open — "read progress/current.md to avoid repeating completed work" —
 * and `HANDOFF.md` is the channel whose entries each agent is told are *inputs, not
 * suggestions*. Both carry the figures a phase starts from, and both were outside the scope of
 * every verifier the harness owns: `facts verify` walked `docs/`, `check-state-claims` walked
 * `docs/`, and `gate verify` seals only the documents a phase declares as outputs. Measured, in
 * one run: `progress/current.md` briefed the next phase with a viability score of **51.30**
 * while `state.json` held **68.45** and the assessment had been re-run five times — seventeen
 * points of drift, in the one file guaranteed to be read, invisible to three verifiers at once.
 * A surface an agent must read and no mechanism may check is the cheapest place in the harness
 * to be wrong.
 *
 * **What stays out, and why it is not the same thing.** `progress/history.md` and
 * `progress/sessions/` are append-only archives: a superseded figure recorded there is the
 * record working correctly, and failing them would teach everyone to stop writing history.
 * The line is live-vs-archive, not `docs`-vs-`progress`.
 */
export function projectDocs(cwd: string = process.cwd()): string[] {
  const out: string[] = []

  const root = join(cwd, 'docs')
  if (existsSync(root)) {
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name)
        if (e.isDirectory()) {
          if (relative(root, p).replace(/\\/g, '/').startsWith('process')) continue
          walk(p)
          continue
        }
        if (e.name.toLowerCase().endsWith('.md')) out.push(p)
      }
    }
    walk(root)
  }

  for (const live of liveSurfacePaths(cwd)) {
    if (existsSync(live.path)) out.push(live.path)
  }

  return out.sort()
}

/**
 * Live, non-archival markdown outside `docs/` that a phase agent reads as input.
 *
 * Deliberately a short explicit list rather than a walk of `progress/`: everything else under
 * that directory is an archive, and the distinction is the whole point — see `projectDocs`.
 */
export const LIVE_SURFACES = ['progress/current.md', 'HANDOFF.md'] as const
/** The same two surfaces, resolved for the project's layout (v2: under .sisaas/). */
export function liveSurfacePaths(cwd: string): { label: string; path: string }[] {
  return [
    { label: 'progress/current.md', path: join(progressDir(cwd), 'current.md') },
    { label: 'HANDOFF.md', path: handoffPathResolved(cwd) },
  ]
}

export function relPath(full: string, cwd: string = process.cwd()): string {
  return relative(cwd, full).replace(/\\/g, '/')
}

// ── Staleness — the shape `viabilityScoreAge()` already has ──────────────────

/**
 * Whether a fact still measures what it was computed from.
 *
 * **This is `viabilityScoreAge()` generalised, deliberately and not re-invented.** That
 * function answers one question about one field — *is `viability_score` older than a change to
 * its own inputs?* — from `gate_log` + `correction_log`. Its three parts survive here
 * unchanged in meaning:
 *
 *   `computedAt`        → `recordedAt`, except a fact carries its own timestamp instead of
 *                         borrowing its phase's gate approval, so the answer no longer depends
 *                         on a gate having been signed at all.
 *   `correctionsSince`  → the same list, from the same shared `correctionsAfter()` helper the
 *                         original now calls too. One implementation, two callers.
 *   `gateReopened`      → `ownerGateReopened`, asked about the fact's owning phase.
 *
 * And it gains the edge the original could not have, because `viability_score` had no
 * `derived_from`: **an input recorded AFTER this fact was recorded**. That one is not a
 * heuristic — it is an ordering, provable from the registry alone, which is why `verify`
 * treats it as an error while corrections stay a warning.
 */
export interface FactAge {
  recordedAt: string
  /** Inputs whose own `recorded_at` is newer than this fact's. Non-empty means recompute. */
  staleInputs: { id: string; recorded_at: string }[]
  /** `derived_from` ids that are not in the registry at all. */
  unknownInputs: string[]
  correctionsSince: { date: string; phase: string | number; what: string }[]
  ownerGateReopened: boolean
}

export function factAge(state: SiSaaSState, fact: Fact, byId: Map<string, Fact>): FactAge {
  const staleInputs: { id: string; recorded_at: string }[] = []
  const unknownInputs: string[] = []
  for (const id of fact.derived_from ?? []) {
    const src = byId.get(id)
    if (!src) { unknownInputs.push(id); continue }
    if (src.recorded_at > fact.recorded_at) staleInputs.push({ id: src.id, recorded_at: src.recorded_at })
  }

  return {
    recordedAt: fact.recorded_at,
    staleInputs,
    unknownInputs,
    correctionsSince: correctionsAfter(state, fact.recorded_at).filter(c => c.phase === fact.owner_phase),
    ownerGateReopened: state.gates[fact.owner_phase] !== 'approved',
  }
}

// ── Verify ───────────────────────────────────────────────────────────────────

export type FindingCode =
  | 'stale-input' | 'unknown-input' | 'value-mismatch' | 'kind-mismatch'
  | 'kind-outside-vocabulary' | 'no-kind-column' | 'corrections-since' | 'owner-gate-reopened'
  /** A `formula` that does not evaluate to the recorded `value`. The arithmetic is wrong. */
  | 'formula-mismatch'
  /** Derived from other facts with no `formula`, so nothing can ever recompute it. */
  | 'derived-without-formula'
  /** A document asserting a figure that a later, adopted figure replaced — in the present tense. */
  | 'superseded-quote'
  /** `supersedes` naming a fact id the registry does not hold. */
  | 'unknown-superseded'
  /** Counted or sampled with no `provenance`, so nobody can ever re-count it. */
  | 'counted-without-provenance'
  /** The same absence, declared and accepted via `provenance.unavailable_reason`. Reported, never fatal. */
  | 'provenance-declared-unrecoverable'
  /** A note stating components that add up to something other than the recorded value. */
  | 'components-do-not-sum'
  /** A confidence interval quoted with no stated level or method. */
  | 'interval-without-level'

export interface Finding {
  severity: 'error' | 'warn'
  code: FindingCode
  factId: string
  /** `docs/strategy/One Pager.md:23`, or `facts.json` when the registry contradicts itself. */
  where: string
  message: string
}

// `severity` on a Finding is decorative; THIS list decides what fails the run. A check whose
// code is missing here prints in red-adjacent yellow, exits 0, and is read as advisory — which
// is how a newly-built check can look installed and gate nothing.
const ERROR_CODES: FindingCode[] = ['stale-input', 'unknown-input', 'value-mismatch', 'kind-mismatch',
                                    'formula-mismatch', 'superseded-quote', 'unknown-superseded',
                                    // Promoted from advisory. The accepted case does not appear
                                    // here as a softer severity — it gets its OWN code,
                                    // `provenance-declared-unrecoverable`, because this list is
                                    // the single decider and a code whose verdict depends on a
                                    // field it does not read is the ambiguity this list exists
                                    // to remove.
                                    'counted-without-provenance']

/**
 * Re-execute every `formula` and compare against the recorded `value`.
 *
 * **This is the check whose absence let a factor-2 error travel through five phases into a
 * signed document.** `facts verify` could only ask "does every document quote the registry
 * correctly?" — and the answer was yes, because a wrongly-computed number is transported just
 * as faithfully as a right one. Nothing asked "is the registry's own arithmetic right?".
 *
 * Evaluation is deliberately tiny: fact ids resolve to their numeric values, and the only
 * things allowed besides them are digits, `. + - * / ( )` and whitespace. No identifiers
 * survive that are not fact ids, so there is nothing to call and nothing to reach. A formula
 * that fails to parse is reported, never silently skipped — a check that quietly passes on
 * input it did not understand is worse than no check.
 *
 * Tolerance is relative (1e-9) with an absolute floor, because these are money and rates that
 * were rounded on the way in: A$773,640 recorded against 631 × 0.20 × 6,140 must pass, while
 * A$773,880 — the value that was actually there — must not.
 */
export function checkFormulas(file: FactsFile): Finding[] {
  const findings: Finding[] = []
  const byId = new Map(file.facts.map(f => [f.id, f]))

  for (const f of file.facts) {
    if (!f.formula) {
      // `derived_from` carries TWO relations and only one of them is a computation:
      //
      //   · **staleness** — "a change to this invalidates me". True of a sourced contribution
      //     against the price it was quoted at, of a measured infra cost against the ceiling it
      //     is compared to, of a founder's budget decision against the CAC target that would
      //     revisit it. None of those is an expression, and demanding one would invite invented
      //     arithmetic to silence a warning.
      //   · **derivation** — "and here is exactly how", which is what `formula` adds.
      //
      // So this stays a `warn`, and it accepts an explanation instead. A note saying WHY there
      // is no closed form is a real answer; silence is not. Real cases: a breakeven month that
      // comes from a month-by-month trajectory rather than a formula over the registry, and a
      // figure whose only derivation path runs through a rate derived from itself.
      if (f.derived_from.length > 0 && !/NO (FORMULA|CLOSED FORM)/i.test(f.note ?? '')) {
        findings.push({
          severity: 'warn', code: 'derived-without-formula', factId: f.id, where: 'facts.json',
          message: `derived from ${f.derived_from.join(' · ')} but carries no formula — ` +
                   `add one, or say "NO FORMULA:"/"NO CLOSED FORM:" in the note with the reason. ` +
                   `An unexplained derivation is where arithmetic errors survive`,
        })
      }
      continue
    }

    // Substitute ids → values, longest first so no id is a prefix of another.
    let expr = f.formula
    const ids = [...byId.keys()].sort((a, b) => b.length - a.length)
    for (const id of ids) {
      const v = byId.get(id)!.value
      if (typeof v !== 'number') continue
      expr = expr.split(id).join(`(${v})`)
    }

    // Rounding has to be expressible or the field goes unused. A SAM is `round(firms) * price`,
    // not `firms * price` — the first is what the author actually computed, and a checker that
    // cannot represent it just gets a blank `formula` and catches nothing. These six are pure,
    // total, take numbers to numbers, and nothing here can reach outside the expression.
    // `round` takes an optional decimals argument — `round(x, 2)` is how every currency figure
    // is recorded, and `Math.round` silently ignored the 2, so a correct A$37.30 failed against
    // its own formula three times before the agent worked around it with `round(x*100)/100`.
    const stripped = expr.replace(/\b(round|floor|ceil|min|max|abs)\b/g, '')
    if (!/^[\d\s.+\-*/(),]*$/.test(stripped)) {
      const leftover = stripped.replace(/[\d\s.+\-*/(),]/g, '').slice(0, 40)
      findings.push({
        severity: 'warn', code: 'formula-mismatch', factId: f.id, where: 'facts.json',
        message: `formula did not fully resolve — unknown symbols remain: ${leftover}`,
      })
      continue
    }

    let got: number
    try {
      got = Function('round', 'floor', 'ceil', 'min', 'max', 'abs',
                     `"use strict";return (${expr})`)(
        (x: number, d = 0) => { const m = 10 ** d; return Math.round(x * m) / m },
        Math.floor, Math.ceil, Math.min, Math.max, Math.abs) as number
    }
    catch {
      findings.push({
        severity: 'warn', code: 'formula-mismatch', factId: f.id, where: 'facts.json',
        message: `formula could not be evaluated: ${f.formula}`,
      })
      continue
    }

    const want = f.value
    if (typeof want !== 'number' || !Number.isFinite(got)) continue

    const tol = Math.max(Math.abs(want) * 1e-9, 0.005)
    if (Math.abs(got - want) > tol) {
      findings.push({
        severity: 'error', code: 'formula-mismatch', factId: f.id, where: 'facts.json',
        message: `recorded ${want} but ${f.formula} evaluates to ${Number(got.toFixed(6))}`,
      })
    }
  }
  return findings
}

/**
 * A figure whose note states its own components, where those components do not add up.
 *
 * **This is the check that would have caught the 997.** `anz_agency_count` travelled nine
 * phases as `T1, counted`, cited by five documents under an explicit instruction not to
 * re-derive it — and its own note read *"GoodFirms 553 + DesignRush 363 + NZ 81"*, which sums
 * to **997**, against a recorded 631–781. Nobody added the three numbers. It was not caught by
 * reading, by any gate, or by `facts verify`; it surfaced in the second-to-last phase because
 * one agent happened to sum them.
 *
 * "Cited, not re-derived" is the right instruction — re-deriving a hard-won count produces
 * worse answers — but it silently also meant *never sanity-checked*. Those are different
 * things, and this closes the gap without re-doing the research: it only reads what the note
 * already claims.
 *
 * Deliberately narrow. It fires only on a note stating three or more additive components, and
 * a dedup/overlap mention silences it — a real dedup is a legitimate reason for the sum to
 * exceed the total, and the point is to force that reason to be *written*, not to ban the shape.
 */
/**
 * A document quoting a figure that a later, adopted figure replaced.
 *
 * Not a transport error — the superseded number is quoted *accurately*, which is why every other
 * check passes it. The failure is that the document now asserts two answers to one question and
 * the reader cannot tell which is live. Measured: a `Business Plan.md` claimed *"the model
 * closes, tightly"* eight lines above its own reconciled shortfall, and the flattering half is
 * the one a skimmer keeps. It survived four re-runs of the phase that scores exactly that.
 *
 * Historical quoting is legitimate and common — "retired, not operative", struck-through lines,
 * a superseded-run banner — so a nearby marker clears it. What is never legitimate is the
 * superseded figure standing plainly, in the present tense, beside its replacement.
 */
export function checkSupersededQuotes(file: FactsFile, cwd = process.cwd()): Finding[] {
  const findings: Finding[] = []
  const superseded = new Map<string, Fact>()
  for (const f of file.facts) {
    if (!f.supersedes) continue
    const old = file.facts.find(x => x.id === f.supersedes)
    if (!old) {
      findings.push({
        severity: 'error', code: 'unknown-superseded', factId: f.id, where: 'facts.json',
        message: `supersedes '${f.supersedes}', which is not in the registry.`,
      })
      continue
    }
    superseded.set(old.id, f)
  }
  if (superseded.size === 0) return findings

  const HISTORICAL = /\b(retired|superseded|not operative|no longer|struck|prior run|previous run|was\s|used to|kept as history|historical)\b|~~/i

  for (const full of projectDocs(cwd)) {
    let md: string
    try { md = readFileSync(full, 'utf-8') } catch { continue }
    const rel = relPath(full, cwd)
    const lines = md.split('\n')

    for (const [oldId, replacement] of superseded) {
      const old = file.facts.find(x => x.id === oldId)!
      if (typeof old.value !== 'number') continue
      const rendered = old.value.toLocaleString('en-US')
      const bare = String(old.value)
      // Substring matching finds 140 inside 3,140 and reports the wrong fact against the right
      // line - the same defect class this whole check exists to catch, inside the check.
      // A word boundary is not enough either: it treats the comma in 3,140 as a boundary
      // and matches the tail. Anchor on characters that cannot be part of a number.
      // No escaping needed: a rendered number is digits and commas, never a metacharacter.
      //
      // The number alone is not the figure. A real project priced its buyers at A$6,140/yr and
      // carried a US$6,140 Year-1 cost, and matching on digits flagged the price as a stale cost
      // — twice, in two documents, both correct as written. So a currency-denominated fact must
      // see its own currency marker immediately before the number.
      const CUR: Record<string, string> = { USD: '(?:US\\$|USD\\s*)', AUD: '(?:A\\$|AUD\\s*)', NZD: '(?:NZ\\$|NZD\\s*)' }
      const prefix = CUR[old.unit?.toUpperCase()] ?? ''
      const numRe = (t: string, withCurrency = true) =>
        new RegExp((withCurrency ? prefix : '') + '(?<![\\d.,])' + t + '(?![\\d.,])')
      const hitsOld = (t: string) => numRe(rendered).test(t) || numRe(bare).test(t)
      // The replacement is looked for WITHOUT the currency prefix: a range renders as
      // `US$3,362–6,362`, where only the first number carries the marker.
      const hitsNew = (t: string) => typeof replacement.value === 'number' &&
        (numRe(replacement.value.toLocaleString('en-US'), false).test(t) ||
         numRe(String(replacement.value), false).test(t))
      lines.forEach((line, i) => {
        if (!hitsOld(line)) return
        // The replacement standing NEARBY is a comparison or a correction being narrated, not a
        // lone assertion — the reader sees both answers and which one won. The defect is the
        // superseded figure standing by itself; in the case that motivated this check the two
        // sat eight lines apart, well outside this window.
        if (hitsNew(lines.slice(Math.max(0, i - 2), i + 3).join('\n'))) return
        const window = lines.slice(Math.max(0, i - 3), i + 4).join('\n')
        if (HISTORICAL.test(window)) return
        findings.push({
          severity: 'error', code: 'superseded-quote', factId: oldId, where: `${rel}:${i + 1}`,
          message: `quotes ${rendered}, which '${replacement.id}' superseded — in the present tense, ` +
                   `with no marker saying it is history. The document now gives two answers to one question.`,
        })
      })
    }
  }
  return findings
}

export function checkComponentSums(file: FactsFile): Finding[] {
  const findings: Finding[] = []
  const DEDUP = /\b(dedup|de-dup|overlap|overlapping|net of|minus|excluding|unique)\b/i

  for (const f of file.facts) {
    if (typeof f.value !== 'number' || !f.note) continue
    if (DEDUP.test(f.note)) continue

    // Real notes label their components: "GoodFirms 553 + DesignRush 363 + NZ 81". A pattern
    // requiring digits either side of the `+` matches none of them — which is how the first
    // version of this check passed cleanly over the exact note it was written for. Split on
    // `+` and take the last number in each segment instead.
    const segments = f.note.split('+')
    if (segments.length < 3) continue

    const parts: number[] = []
    for (const seg of segments) {
      // Short segments only: a list item, not a sentence that happens to contain a plus.
      if (seg.trim().length > 48) { parts.length = 0; break }
      const nums = seg.match(/\d[\d,]*(?:\.\d+)?/g)
      if (!nums) { parts.length = 0; break }
      const n = Number(nums[nums.length - 1].replace(/,/g, ''))
      if (Number.isNaN(n)) { parts.length = 0; break }
      parts.push(n)
    }
    if (parts.length < 3) continue
    const sum = parts.reduce((a, b) => a + b, 0)

    // Only complain when the stated components exceed the recorded value. A sum BELOW it is a
    // partial enumeration ("includes X + Y + Z among others"), which is a different sentence.
    if (sum > f.value * 1.02) {
      findings.push({
        severity: 'warn', code: 'components-do-not-sum', factId: f.id, where: 'facts.json',
        message: `note states ${parts.join(' + ')} = ${sum.toLocaleString('en-US')} but the ` +
                 `recorded value is ${f.value.toLocaleString('en-US')} — a gap of ` +
                 `${(sum - f.value).toLocaleString('en-US')} with no dedup or overlap documented`,
      })
    }
  }
  return findings
}

/**
 * A confidence interval that never says what confidence it is.
 *
 * A range quoted without its level reads as more precise than the sample supports. One project
 * carried "CI ~10–35%" on a proportion of 4/20 through six documents; the actual Wilson 95%
 * interval is **8.1%–41.6%**, almost twice as wide. Nothing was lying — the recorded interval
 * corresponds to no stated level at all, so every reader supplied their own.
 */
export function checkIntervalLevels(file: FactsFile): Finding[] {
  const findings: Finding[] = []
  const INTERVAL = /\b(CI|confidence interval|interval)\b/i
  const LEVEL    = /\b(9[0-9](\.\d+)?\s*%|68\s*%|Wilson|Clopper|Jeffreys|Agresti|credible)\b/i

  for (const f of file.facts) {
    if (!f.note || !INTERVAL.test(f.note)) continue
    if (LEVEL.test(f.note)) continue
    findings.push({
      severity: 'warn', code: 'interval-without-level', factId: f.id, where: 'facts.json',
      message: `the note quotes a confidence interval but never states its LEVEL or method — ` +
               `a bare range reads as more precise than the sample supports`,
    })
  }
  return findings
}

/**
 * Flag counted or sampled figures with no reproducible frame.
 *
 * **This check existed and did not fire on the entry it was written for.** The trigger was
 * `COUNTED_GRADE` against `evidence_grade`, and `evidence_grade` is free text by design — every
 * phase grades in its own vocabulary. The registry entry that motivated the whole mechanism was
 * graded **`T1`**, which contains none of the words `counted|sampled|census|survey`, so the
 * check skipped it in silence: `kind: "count"`, no `source_url`, no filter, no count date, no
 * inclusion criterion, cited as tier-1 evidence by five documents and by the market sizing
 * underneath the whole business case. A check keyed on prose the author chooses is a check the
 * author opts into.
 *
 * So the trigger is now `kind`, which is a CLOSED vocabulary the registry validates — a fact
 * that says it is a `count` owes provenance whatever it calls its grade — with the grade regex
 * kept as a second door for sampled rates (`T1-sampled`, `survey`), whose `kind` is `rate`.
 *
 * **And it is an `error` now.** It was `warn` on the reasoning that the figure may well be right
 * and calling it invalid would push people to delete good numbers. That reasoning survives the
 * promotion, because the escape is not deletion: `provenance.unavailable_reason` records WHY the
 * frame cannot be reconstructed and keeps the fact, at `warn`. The difference matters — a blank
 * and a known-unrecoverable provenance read identically today, and only one of them is a
 * decision anybody made. This is the `ask assume` shape: you may proceed without the evidence,
 * you may not proceed without SAYING you are.
 */
/**
 * Which provenance fields this fact still owes, all of them, in one list.
 *
 * Split out of `checkProvenance` so `facts set` can say it at the moment of the write instead of
 * leaving it for the next `facts verify`: an agent registering a figure fixed `source_url`, re-ran
 * verify, and was only then told about `counted_at` — two round-trips for one command (the field run,
 * business, 2026-08-28). Same rule, said earlier.
 */
export function missingProvenance(f: Fact): string[] {
  if (!owesProvenance(f)) return []
  const p = f.provenance
  const enumerated = COUNTED_GRADE.test(f.evidence_grade) || !!p?.filter || !!p?.sample
  const required: [string, string | undefined][] = [
    ['source_url', p?.source_url],
    ['counted_at', p?.counted_at],
    ...(enumerated
      ? ([['filter', p?.filter], ['inclusion_criterion', p?.inclusion_criterion]] as [string, string | undefined][])
      : []),
  ]
  return required.filter(([, v]) => !isProvenanceValue(v)).map(([k]) => k)
}

export function checkProvenance(file: FactsFile): Finding[] {
  const findings: Finding[] = []
  for (const f of file.facts) {
    if (!owesProvenance(f)) continue

    const p = f.provenance
    // An enumeration or a sample is reproducible only if you know what was counted and what
    // counted as a hit. A statutory threshold or a published price owes a source and a date and
    // nothing else — demanding a `filter` for a GST threshold teaches people to type "n/a" into
    // required fields, which is how these fields stopped meaning anything in the first place.
    //
    // Enumeration is read from the grade or from the author already having reached for one of
    // the enumeration fields, NOT from `kind === 'count'`: `count` is used across the registry
    // for any bare number, statutory thresholds included, so it does not separate "I counted a
    // population" from "the law says 60,000".
    const enumerated = COUNTED_GRADE.test(f.evidence_grade) || !!p?.filter || !!p?.sample
    const required: [string, string | undefined][] = [
      ['source_url', p?.source_url],
      ['counted_at', p?.counted_at],
      ...(enumerated
        ? ([['filter', p?.filter], ['inclusion_criterion', p?.inclusion_criterion]] as [string, string | undefined][])
        : []),
    ]

    const missing = missingProvenance(f)
    if (missing.length === 0) continue

    // Declared unrecoverable: still reported, never silenced, but it no longer fails the run.
    // The claim is now on the record and can be shown to have been wrong.
    if (p?.unavailable_reason) {
      findings.push({
        severity: 'warn', code: 'provenance-declared-unrecoverable', factId: f.id, where: 'facts.json',
        message: `${f.kind}/"${f.evidence_grade}" has no reproducible frame (${missing.join(', ')}), ` +
                 `declared unrecoverable: "${p.unavailable_reason}" — accepted, and recorded as accepted`,
      })
      continue
    }

    const blanked = missing.filter(k => (p as Record<string, string | undefined> | undefined)?.[k])
    findings.push({
      severity: 'error', code: 'counted-without-provenance', factId: f.id, where: 'facts.json',
      message: `${f.kind}/"${f.evidence_grade}" is a first-hand claim about the world with no ` +
               `reproducible frame: ${missing.join(', ')}` +
               (blanked.length
                 ? ` (${blanked.join(', ')} present but filled with a placeholder, which states the absence in the field that should end it)`
                 : '') +
               `. Record it, or declare provenance.unavailable_reason to accept it on the record`,
    })
  }
  return findings
}

/**
 * Which facts owe a reproducible frame: the ones asserting something about the world that the
 * project did not compute and the founder did not simply state.
 *
 * **Why not `kind`, and why not the grade alone.** The trigger was `COUNTED_GRADE` over
 * `evidence_grade`, which is free text by design — every phase grades in its own vocabulary. The
 * entry the whole mechanism was written for was graded **`T1`**, matching none of
 * `counted|sampled|census|survey`, so the check skipped it in silence while five documents and
 * the entire market sizing rested on it. Keying on prose the author chooses is a check the
 * author opts into.
 *
 * Keying on `kind === 'count'` instead — the first fix — was worse in the other direction: it
 * demanded a source URL and an inclusion criterion from break-even months computed out of three
 * other facts, and from a capital figure whose source is the founder saying it. Both are `count`
 * and neither has an outside to point at.
 *
 * So the rule is about the fact's ORIGIN, which both other readings were proxies for:
 *
 *   · `derived_from` non-empty → its frame is its derivation, and `checkFormulas` already owns
 *     whether that derivation is right. Requiring provenance here would ask for a URL for
 *     arithmetic.
 *   · graded `founder-stated` → the source is a person inside the project, on the record in the
 *     intake. There is nothing to link and nothing to re-count.
 *   · everything else — `T1`, `sourced`, `counted`, `sampled`, `measured` — is a claim that
 *     something outside this project is the case, and owes whatever it takes to check that.
 */
export function owesProvenance(f: Fact): boolean {
  if (f.derived_from && f.derived_from.length > 0) return false
  // A grade of `derived` with an EMPTY `derived_from` is a real defect and belongs to
  // `derived-without-formula`, not here. Claiming it twice would report one gap as two, and the
  // second report would be wrong about what is missing — it wants a source URL for arithmetic.
  if (/\bderived\b|\bcomputed\b|\bfounder[- ]stated\b|\bruled\b|\bdecided\b/i.test(f.evidence_grade)) return false
  return true
}

/**
 * A provenance field that actually locates something.
 *
 * **`UNRECORDED`, `UNKNOWN — unrecoverable`, `NOT RECORDED`, `prior run, date not recorded`.**
 * All four were found in one registry entry, in all four provenance fields, on the figure the
 * provenance mechanism was built for — and the check passed it, because they are non-empty
 * strings. The author was being honest; the field was the wrong place to be honest in, because
 * it is the field whose presence tells every later reader the frame was recorded.
 *
 * A stated absence belongs in `unavailable_reason`, which is designed to hold exactly that and
 * is reported as a finding rather than counted as a source.
 */
function isProvenanceValue(v: string | undefined): boolean {
  if (!v || !v.trim()) return false
  return !/^\W*(unrecorded|unknown|not\s+recorded|none|n\/?a|tbd|unavailable|missing|pending|\?+)\b/i.test(v.trim())
    && !/\bnot\s+recorded\b|\bunrecoverable\b|\bdate\s+not\s+recorded\b/i.test(v)
}

export interface VerifyResult {
  findings: Finding[]
  /** Documents read. Reported so an empty result is distinguishable from an empty scan. */
  docsScanned: number
  quotesChecked: number
}

/**
 * Compare the registry against every document that quotes it.
 *
 * Three checks, and the third is the one the harness never had:
 *
 *   1. **staleness** — a fact whose `derived_from` moved after it was recorded (see `factAge`)
 *   2. **quote drift** — a document stating a different value for a fact it names
 *   3. **kind** — a document declaring a type for a figure that is not the type the registry
 *      gives it. This is expressible exactly where a document declares one: the `Kind` column
 *      of a `## Brief` load-bearing-figures table. **It is not expressible in free prose**, and
 *      that limit is stated rather than papered over — a number in a sentence carries no type,
 *      which is precisely how US$380.02 of contribution travelled as a price.
 *
 * A quote is only compared when the surrounding row or line NAMES the fact (its id, label or an
 * alias). Comparing every number in the project against every fact would produce a wall of
 * coincidences, and a control that cries wolf is a control that gets switched off.
 */
export function verifyFacts(state: SiSaaSState, cwd: string = process.cwd()): VerifyResult {
  const file = readFacts(cwd)
  const findings: Finding[] = []
  if (file === null) return { findings, docsScanned: 0, quotesChecked: 0 }

  const byId = new Map(file.facts.map(f => [f.id, f]))
  let quotesChecked = 0

  // ── 1. The registry against itself ──────────────────────────────────────────
  for (const f of file.facts) {
    const age = factAge(state, f, byId)
    for (const s of age.staleInputs) {
      findings.push({
        severity: 'error', code: 'stale-input', factId: f.id, where: 'facts.json',
        // Full timestamps, not dates: an input re-recorded the same afternoon is the common
        // case, and two identical dates make a true finding read like a bug in the finder.
        message: `derived from '${s.id}', recorded ${s.recorded_at.slice(0, 19).replace('T', ' ')} — ` +
                 `AFTER this fact (${f.recorded_at.slice(0, 19).replace('T', ' ')}). ` +
                 `It measures an input that has since moved.`,
      })
    }
    for (const u of age.unknownInputs) {
      findings.push({
        severity: 'error', code: 'unknown-input', factId: f.id, where: 'facts.json',
        message: `derived_from names '${u}', which is not in the registry.`,
      })
    }
    if (age.correctionsSince.length > 0) {
      const n = age.correctionsSince.length
      findings.push({
        severity: 'warn', code: 'corrections-since', factId: f.id, where: 'facts.json',
        message: `${n} correction${n > 1 ? 's' : ''} filed against ${f.owner_phase} since this was recorded — ` +
                 `latest: ${age.correctionsSince[0].what.slice(0, 70)}`,
      })
    }
    if (age.ownerGateReopened) {
      findings.push({
        severity: 'warn', code: 'owner-gate-reopened', factId: f.id, where: 'facts.json',
        message: `owner phase '${f.owner_phase}' is ${state.gates[f.owner_phase] ?? 'unknown'}, not approved — ` +
                 `nobody has signed the document this figure came from.`,
      })
    }
  }

  // ── 2 & 3. The documents against the registry ───────────────────────────────
  const docs = projectDocs(cwd)
  for (const full of docs) {
    let md: string
    try { md = readFileSync(full, 'utf-8') } catch { continue }
    const rel = relPath(full, cwd)
    const rows = briefRows(md)

    // A check for "declared load-bearing in a Brief but absent from the registry" was built
    // here and REMOVED after measuring it: on a real 28-document project it produced 52
    // warnings, almost all of them rows that are composite ("Market Size 46 · User Pain 62 ·
    // …"), descriptive, or a figure whose name simply does not appear in its own Value cell.
    //
    // The reason it cannot be built at this seam is structural: the table the agents emit is
    // `| Kind | Value | Grade | Source |` and carries **no name column**, so there is no join
    // key between a row and a fact — the same absence that disabled `briefRows` above. Until a
    // Figure column exists in the template, any such check is guessing, and this file's own
    // rule applies: a control that cries wolf is a control that gets switched off.
    //
    // Recorded as a gap rather than shipped as noise.

    // A leading BOM, compared by code point: the escape once typed in this regex was decoded into the invisible character itself.
    const lines = (md.charCodeAt(0) === 0xFEFF ? md.slice(1) : md).replace(/\r\n/g, '\n').split('\n')
    // Normalised once per document, not once per line per fact: the legal checklist alone is
    // 452 KB, and a document that never names a fact must cost one pass, not thirty thousand.
    const normDoc = norm(md)

    for (const f of file.facts) {
      const names = factNames(f)
      if (!namesIn(normDoc, names)) continue
      const matches = (text: string) => namesIn(norm(text), names)

      // Structured: the Brief table row. Value AND kind are both checkable here.
      for (const row of rows) {
        if (!matches(row.figure)) continue
        quotesChecked++
        checkQuote(findings, f, row.value, `${rel}:${row.line}`, 'the Brief table')

        if (row.kind === '') {
          findings.push({
            severity: 'warn', code: 'no-kind-column', factId: f.id, where: `${rel}:${row.line}`,
            message: `quoted in a load-bearing-figures table that has no Kind column — ` +
                     `the value can be checked, its type cannot.`,
          })
          continue
        }
        const declared = declaredKind(row.kind)
        if (declared === f.kind) continue
        if (isFactKind(declared)) {
          findings.push({
            severity: 'error', code: 'kind-mismatch', factId: f.id, where: `${rel}:${row.line}`,
            message: `declared as '${declared}', registry says '${f.kind}'. ` +
                     `A figure that changes category in transit is how a contribution is spent as a price.`,
          })
        } else {
          findings.push({
            severity: 'warn', code: 'kind-outside-vocabulary', factId: f.id, where: `${rel}:${row.line}`,
            message: `declared as '${declared || '(blank)'}', which is not one of the seven kinds ` +
                     `the registry uses (${FACT_KINDS.join(' · ')}). Registry says '${f.kind}'.`,
          })
        }
      }

      // Prose: a line that names the fact and states a number in its unit. No type is
      // available here — only the value can be contradicted.
      if (isBareUnit(f.unit)) continue    // bare numbers in prose are all coincidences
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (line.trim().startsWith('|')) continue     // already handled as a table row
        if (!matches(line)) continue
        quotesChecked++
        checkQuote(findings, f, line, `${rel}:${i + 1}`, 'prose')
      }
    }
  }

  // The registry checked against itself, not only against the documents. Both of these look
  // inward: one re-does the arithmetic, the other asks whether a counted figure could ever be
  // re-counted. Everything above this line compares documents to the registry and would pass
  // happily while the registry held a number nobody could reproduce.
  findings.push(...checkFormulas(file))
  findings.push(...checkProvenance(file))
  findings.push(...checkComponentSums(file))
  findings.push(...checkIntervalLevels(file))
  findings.push(...checkSupersededQuotes(file, cwd))

  return { findings, docsScanned: docs.length, quotesChecked }
}

/**
 * One quoted occurrence, compared.
 *
 * Reports only when the text states at least one value in the fact's unit and NONE of them is
 * the registry's. A cell reading `US$364.86 (91.4%)` or `Cut B · 103 stories · 684h` carries
 * several numbers on purpose; demanding that every one match would flag every correct document
 * in the project.
 */
function checkQuote(findings: Finding[], f: Fact, text: string, where: string, how: string): void {
  if (typeof f.value === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}/.test(f.value)) return   // non-date strings are not comparable
    const seen = datesIn(text)
    if (seen.length === 0 || seen.includes(f.value.slice(0, 10))) return
    findings.push({
      severity: 'error', code: 'value-mismatch', factId: f.id, where,
      message: `${how} states ${seen.join(' · ')}; the registry says ${f.value}.`,
    })
    return
  }

  const seen = valuesIn(text, f.unit)
  if (seen.length === 0 || seen.some(v => v === f.value)) return
  findings.push({
    severity: 'error', code: 'value-mismatch', factId: f.id, where,
    message: `${how} states ${seen.map(v => v.toLocaleString('en-US')).join(' · ')} ${f.unit}; ` +
             `the registry says ${f.value.toLocaleString('en-US')} ${f.unit}.`,
  })
}

export function isError(f: Finding): boolean {
  return ERROR_CODES.includes(f.code)
}

/** Parse `--owner` into a PhaseId, or null. Kept here so the command file stays about output. */
export function parseOwner(raw: string): PhaseId | null {
  const s = raw.trim().toLowerCase()
  return isPhaseId(s) ? s : null
}

/** Mtime of the registry, for `list` — a registry nobody has touched in a month says something. */
export function factsMtime(cwd: string = process.cwd()): string | null {
  const p = factsPath(cwd)
  if (!existsSync(p)) return null
  return statSync(p).mtime.toISOString()
}

/** Re-exported so callers building a report do not have to import state.ts as well. */
export { gateLogPhase }
