#!/usr/bin/env node
/**
 * MCP contract check — the sibling of check-skill-contract.js.
 *
 * That script exists because three lists drifted apart in silence: what agents
 * declared, what the manifest declared, and what was installed. MCPs had the
 * identical problem and no check at all, so it went unnoticed until an audit:
 *
 *   · `dataforseo` was declared TWICE in ss-preflight and defined nowhere.
 *   · `sequential-thinking` was configured for phases 3, 4 and 9 and referenced
 *     by no agent — the config advertised usage that did not exist.
 *   · `github` pointed at a package archived over a year earlier, and nothing in
 *     the repo could notice.
 *
 * Two directions, because each catches a different failure:
 *
 *   declared but not defined  → an agent depends on a server nobody can start
 *   defined but not declared  → a server occupying a slot nothing ever calls
 *
 * The second is not an error. A tool nobody calls costs tool-selection quality,
 * not correctness, so it warns.
 *
 * Exit 1 only on the first.
 */

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const ROOT = path.resolve(__dirname, '..')

/**
 * Runs in two places with different layouts, so both are tried in order:
 *
 *   the SiSaaS repo      template/mcp-configs/…  ·  agents/
 *   a generated project  mcp-configs/…           ·  .claude/agents/
 *
 * The alternative — two copies of this script — is the duplicated-editable-copy
 * failure this project keeps paying for. One script, two layouts.
 */
function firstExisting(candidates, label) {
  for (const c of candidates) if (fs.existsSync(c)) return c
  console.error(`✗ ${label} not found. Looked in:`)
  for (const c of candidates) console.error(`    ${path.relative(process.cwd(), c)}`)
  process.exit(1)
}

const CONFIG = firstExisting([
  // v2 layout first (template/.sisaas/… in the repo, .sisaas/… in a project),
  // then the v1 locations for unmigrated trees.
  path.join(ROOT, 'template', '.sisaas', 'mcp-configs', 'sisaas-mcps.json'),
  path.join(ROOT, '.sisaas', 'mcp-configs', 'sisaas-mcps.json'),
  path.join(process.cwd(), '.sisaas', 'mcp-configs', 'sisaas-mcps.json'),
  path.join(ROOT, 'template', 'mcp-configs', 'sisaas-mcps.json'),
  path.join(ROOT, 'mcp-configs', 'sisaas-mcps.json'),
  path.join(process.cwd(), 'mcp-configs', 'sisaas-mcps.json'),
], 'sisaas-mcps.json')


// The installed plugin's `agents/` is the third candidate, and after 2026-08-11 it is
// often the only one: a project created since then does not carry a roster at all,
// because copying 24 files reproduced nothing while nobody guaranteed they were the
// copies being executed. A check that cannot find a roster and exits 1 is honest; one
// that finds an empty roster and reports clean is the failure direction a control must
// never take.
function installedPluginAgents() {
  const home = process.env.HOME || process.env.USERPROFILE
  if (!home) return null
  const p = path.join(home, '.claude', 'skills', 'sisaas', 'agents')
  return fs.existsSync(p) ? p : null
}

const AGENTS = firstExisting([
  path.join(ROOT, 'agents'),
  path.join(ROOT, '.claude', 'agents'),
  path.join(process.cwd(), '.claude', 'agents'),
  ...(installedPluginAgents() ? [installedPluginAgents()] : []),
], 'agents directory')

let cfg
try {
  cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf-8'))
} catch (e) {
  console.error('✗ sisaas-mcps.json is not valid JSON:', e.message)
  process.exit(1)
}

const defined    = new Set(Object.keys(cfg.mcpServers || {}))
const conditional = new Set(Object.keys(cfg.conditional || {}).filter(k => k !== '_doc'))
const removed    = new Set(Object.keys(cfg.removed || {}).filter(k => k !== '_doc'))
const considered = new Set(Object.keys(cfg.considered || {}).filter(k => k !== '_doc'))

const SERVERS = collectServers(cfg)

/**
 * The server list is DERIVED from the config, never restated here.
 *
 * A hardcoded list would mean adding a server requires editing two files, and
 * the one that gets forgotten is the checker — which then reports a clean
 * contract it never verified. That is the duplicated-editable-copy failure this
 * project has paid for four times (CATEDRA §69), and putting it inside the tool
 * built to catch that failure would be the funniest place to leave it.
 *
 * Matching: some names are unambiguous anywhere ("tavily", "dataforseo"), but
 * generic ones are not — "github" also matches github.com and the gh CLI,
 * "supabase" matches the database rather than its MCP. Those carry
 * `"_match": "strict"` in the config and must appear in one of three shapes:
 *
 *   | Name |     a row in the MCP table
 *   Name MCP     named as a server in prose
 *   `name`       a code span
 */
function collectServers(cfg) {
  const out = {}
  const add = (key, entry) => {
    if (key.startsWith('_')) return
    out[key] = {
      display: (entry && entry._display) || key,
      strict: !!(entry && entry._match === 'strict'),
    }
  }
  for (const [k, v] of Object.entries(cfg.mcpServers || {})) add(k, v)
  for (const [k, v] of Object.entries(cfg.conditional || {})) add(k, v)
  // Servers that are out still need matching — naming one IS the failure to
  // catch. Leaving `considered` out of this list was a real hole: a server moved
  // there stayed referenced by two agents and the check reported clean, because
  // a name it does not know about is a name it cannot flag.
  // Strict for both: these names are out of the set, so the bar for flagging one
  // is that it LOOKS LIKE A DECLARATION, not that the word appears. "Notion" is a
  // place a founder keeps documents and where a handoff gets pasted — Phase 1 and
  // Phase 15 mention it for exactly that, and neither is claiming a server.
  for (const k of Object.keys(cfg.removed || {})) add(k, { _match: 'strict' })
  for (const k of Object.keys(cfg.considered || {})) add(k, { _match: 'strict' })
  return out
}

function mentions(body, key, spec) {
  const n = String(spec.display).toLowerCase()
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (!spec.strict) return body.includes(n) || body.includes(key)
  return new RegExp(`\\|\\s*${esc(n)}\\s*\\||${esc(n)}\\s+mcp|\`${esc(n)}\``, 'i').test(body)
}

// Where each server is named, so a failure points at a file instead of a concept.
const declaredIn = new Map()

// Agents AND skills. A skill can declare a server dependency in its frontmatter
// ("Requires X MCP server") and that side was invisible: one shipped skill named
// a server that had been dropped from the config, and nothing noticed.
const fuentes = []
// CATEDRA §125: a glob that stops matching turns this check green while it stops working.
const mcpAgentFiles = fs.readdirSync(AGENTS).filter(f => f.endsWith('.md'))
requireScope('agent files to scan for MCP declarations', mcpAgentFiles.length, 10)

for (const f of mcpAgentFiles) {
  fuentes.push([f, path.join(AGENTS, f)])
}
const BASES = [
  [path.join(ROOT, 'skills'), true],
  [path.join(process.env.HOME || process.env.USERPROFILE || '', '.claude', 'skills'), false],
]
for (const [base, propia] of BASES) {
  if (!fs.existsSync(base)) continue
  for (const d of fs.readdirSync(base, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    const s = path.join(base, d.name, 'SKILL.md')
    if (fs.existsSync(s)) fuentes.push([(propia ? 'skill:' : 'installed:') + d.name, s])
  }
}

for (const [file, ruta] of fuentes) {
  const text = fs.readFileSync(ruta, 'utf-8')
  // Blockquote lines are prose commentary — the skill checker learned this the
  // hard way, counting skills named in explanatory notes as declarations.
  const body = text.split('\n').filter(l => !/^\s*>/.test(l)).join('\n').toLowerCase()

  for (const [key, spec] of Object.entries(SERVERS)) {
    if (!mentions(body, key, spec)) continue
    if (!declaredIn.has(key)) declaredIn.set(key, [])
    if (!declaredIn.get(key).includes(file)) declaredIn.get(key).push(file)
  }
}

console.log('')
console.log('SiSaaS — MCP contract check')
console.log('─'.repeat(52))
console.log(`Sources scanned:   ${fuentes.length} (agents + skills)`)
console.log(`Servers defined:   ${defined.size} (+${conditional.size} conditional)`)
console.log(`Servers declared:  ${declaredIn.size}`)

const broken = []
const warnings = []

// ── Declared but not defined anywhere ────────────────────────────────────────
//
// A THIRD-PARTY skill naming a dropped server is not our bug — we do not own
// those files. But it is worth knowing: that skill cannot work, and it must not
// be declared by an agent. So it warns instead of failing.
for (const [key, files] of declaredIn) {
  if (defined.has(key) || conditional.has(key)) continue
  const soloTerceros = files.every(f => f.startsWith('installed:'))
  if (soloTerceros) {
    warnings.push(`${key} — named only by installed third-party skills (${files.join(', ')}).
` +
      `      Those skills cannot work without it. Do not declare them in any agent.`)
    continue
  }
  if (removed.has(key)) {
    broken.push(`${key} — REMOVED from the config but still named in ${files.join(', ')}\n` +
      `      Reason it was removed: ${cfg.removed[key]}`)
  } else if (considered.has(key)) {
    broken.push(`${key} — evaluated and NOT adopted, but still named in ${files.join(', ')}\n` +
      `      Why it was declined: ${cfg.considered[key]}`)
  } else {
    broken.push(`${key} — declared in ${files.join(', ')} but defined nowhere in sisaas-mcps.json`)
  }
}

// ── Defined but nothing calls it ─────────────────────────────────────────────
for (const key of defined) {
  if (declaredIn.has(key)) continue
  const phases = cfg.mcpServers[key]._phases || '?'
  warnings.push(`${key} — defined for phase(s) ${phases}, but no agent mentions it`)
}

// ── The `_phases` field against reality ──────────────────────────────────────
// It claims which phases use a server. When it names a phase whose agent never
// mentions it, the field is documenting an intention, not a fact.
//
// This used to recover the phase by pulling a NUMBER out of the filename —
// `f.match(/ss-(\d+b?)/)` — and comparing it against a zero-padded `_phases` value.
// Agent files are being renamed from `ss-legal.md` to their phase names, and that
// expression matches nothing on the renamed form. Not "matches wrongly": matches
// NOTHING, for every file, forever. `actual` comes back empty, `missing` comes back
// empty with it, and the section reports clean having verified precisely zero claims.
// The check does not fail. It exits 0 having quietly lost its subject, which is the
// worst outcome available to a check and the one nobody investigates.
//
// So identity is resolved from the filename in EITHER form, and the answer is the
// same under both — which is what makes the rename safe to run against this file.

/**
 * The numbering that used to be the phase identity. Mirrors `LEGACY_NUMBERS` in
 * `cli/src/lib/state.ts`, which is `Object.freeze`d and documented as never growing:
 * it maps the numbers that ever existed, and new phases get names only. A frozen
 * table is the one kind that is safe to restate here — it has nothing to drift into.
 * Its VALUES are also the complete set of phase names, so there is no second list.
 */
const LEGACY_NUMBERS = {
  '0': 'preflight', '1': 'intake', '2': 'market', '3': 'definition',
  '4': 'architecture', '4.5': 'design', '4b': 'design', '04b': 'design',
  '5': 'backlog', '6': 'business', '7': 'legal', '8': 'marketing',
  '9': 'viability', '10': 'refinement', '11': 'implementation', '12': 'testing',
  '13': 'security', '14': 'deploy', '15': 'delivery', '16': 'growth',
}
const PHASE_NAMES = new Set(Object.values(LEGACY_NUMBERS))

/**
 * Agent files whose slug is NOT its phase name. Each is a decision, not an oversight:
 *
 *   business-docs → business    the agent writes several documents; the phase is one thing
 *   handoff       → delivery    PhaseId is `delivery`, renamed away from "Handoff"
 *                               precisely to stop colliding with HANDOFF.md
 *   seo           → marketing   NOT A PHASE. Its own description says it runs inside
 *                               Marketing & GTM, so the `13` it carries was always wrong
 *                               and belonged to Security, which is a different agent
 *   spec-author, implementer, reviewer, mutation → implementation
 *                               four agents, one phase, by design
 *
 * Consulted BEFORE the number, so these resolve identically whether the file is called
 * `ss-seo.md` or `ss-seo.md`. That is the property the rename depends on.
 */
const SLUG_ALIASES = {
  'business-docs': 'business',
  'handoff': 'delivery',
  'seo': 'marketing',
  'spec-author': 'implementation',
  'implementer': 'implementation',
  'reviewer': 'implementation',
  'mutation': 'implementation',
}

/** The phase an agent file belongs to, or null when it is not a phase agent. */
function phaseOf(file) {
  const m = /^ss-(?:(\d+(?:\.\d+)?b?)-)?(.+?)\.md$/.exec(file)
  if (!m) return null
  const [, num, slug] = m
  if (slug in SLUG_ALIASES) return SLUG_ALIASES[slug]
  if (PHASE_NAMES.has(slug)) return slug
  return (num && LEGACY_NUMBERS[num]) || null   // ss-leader / ss-grants own no phase
}

/** A `_phases` entry, as a phase name. Accepts a number or a name. */
function claimAsPhase(raw) {
  const s = String(raw).trim().toLowerCase()
  return LEGACY_NUMBERS[s] ?? (PHASE_NAMES.has(s) ? s : null)
}

// If NOTHING resolves, the resolver is broken and every claim below would pass
// vacuously. That is the failure this section was rewritten for, so it is the one
// thing here that exits 1 rather than warning.
const resolvedAgents = fuentes.filter(([f]) => !f.includes(':') && phaseOf(f) !== null)
if (resolvedAgents.length === 0) {
  broken.push('_phases cannot be verified — not one agent filename resolved to a phase.\n' +
    '      Every claim below would pass without being checked. Fix phaseOf() before trusting this run.')
}

for (const [key, files] of declaredIn) {
  const entry = cfg.mcpServers[key]
  if (!entry || !entry._phases) continue
  const claimed = String(entry._phases).split(',').map(s => s.trim()).filter(Boolean)

  // A server named by the orchestrator or by pre-flight is reachable from anywhere:
  // ss-leader dispatches every phase and ss-preflight verifies the whole toolchain.
  const universal = files.some(f => phaseOf(f) === 'preflight' || /^ss-leader\.md$/.test(f))

  const actual = new Set(files.map(f => phaseOf(f)).filter(Boolean))
  const unknown = claimed.filter(c => claimAsPhase(c) === null)
  const missing = universal ? [] : claimed.filter(c => {
    const p = claimAsPhase(c)
    return p !== null && !actual.has(p)
  })

  if (unknown.length > 0) {
    warnings.push(`${key} — _phases names ${unknown.join(', ')}, which is not a phase`)
  }
  if (missing.length > 0) {
    warnings.push(`${key} — _phases claims ${missing.map(c => `${c} (${claimAsPhase(c)})`).join(', ')}, ` +
      `but no agent for those phases mentions it`)
  }
}

if (broken.length > 0) {
  console.log('')
  console.log('BROKEN CONTRACT')
  for (const b of broken) console.log(`  ✗ ${b}`)
}

if (warnings.length > 0) {
  console.log('')
  console.log('WARNINGS (non-blocking)')
  for (const w of warnings) console.log(`  ⚠ ${w}`)
  console.log('')
  console.log('  A server nothing calls is not incorrect — it costs tool-selection')
  console.log('  quality, not correctness. Either wire it into the phase that needs')
  console.log('  it, or move it to "removed" with the reason.')
}

if (broken.length === 0 && warnings.length === 0) {
  console.log('')
  console.log('✅ Every declared server is defined, and every defined server is used')
}

console.log('')
process.exit(broken.length > 0 ? 1 : 0)
