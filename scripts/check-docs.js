#!/usr/bin/env node
/**
 * Documentation integrity check — CATEDRA.md (and its half CATEDRA-APLICADA.md), and ROADMAP.md
 * and any roadmap parts. All parts get the same size, citation and path checks.
 *
 * The document that teaches deterministic verification had none. Every §NN
 * cross-reference and cited path in it was validated by hand, ad hoc, whenever
 * someone remembered — which is the "follow our standards" side of the very
 * distinction §70 is about.
 *
 * The checks, and their two severities:
 *
 *   §NN pointing at a section that does not exist   → exit 1. A dead cross-reference
 *                                                     sends a reader nowhere, and there
 *                                                     are 40+ of them to get wrong.
 *   a cited file path that does not exist           → exit 1. The `En SiSaaS:` pointers
 *                                                     are what make a section verifiable
 *                                                     instead of merely true.
 *   a section nobody can find from CATEDRA.md       → exit 1. An APLICADA section with no
 *                                                     stub, any section with no index
 *                                                     entry, a link into the other half
 *                                                     that lands nowhere (3b, below).
 *   a roadmap link that lands       → exit 1 (3c, below).
 *   nowhere
 *   a doc past 256,000 bytes (warning at 240,000)    → exit 1. The Read tool refuses a file over
 *                                                     262,144 bytes; past that line, the file
 *                                                     every phase is told to read is unreadable.
 *   a section far longer than the median            → warning. Length is not wrong, but
 *                                                     it is almost always recency bias:
 *                                                     the freshest material reads as the
 *                                                     most important because it was
 *                                                     written last.
 *
 * Usage:  node scripts/check-docs.js
 *         node scripts/check-docs.js --self-test     (CI runs it: the blocking rules can fail)
 *         node scripts/check-docs.js --root <dir>    (check the docs/ tree under <dir>; the self-test's seam)
 *
 * --self-test (B8, 2026-10-05). Wave 5a03833 made 3b blocking after proving it on a hand-made copy
 * with six planted defects — once, in a scratch directory nobody kept. A rule proven once and
 * never again is a rule nobody would notice going blind. So the fixtures are permanent: a minimal
 * two-half tree that must pass, and four copies each carrying ONE defect — an APLICADA section
 * with no stub, a section with no index entry, an anchor into APLICADA that lands nowhere, a half
 * past the size line — each of which must exit 1 naming that defect. Built in a temp dir from the
 * strings below, so no fixture file can drift into being checked as a real doc.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

if (process.argv.includes('--self-test')) selfTest()

const ROOT_ARG = process.argv.indexOf('--root')
const ROOT = ROOT_ARG > 0 && process.argv[ROOT_ARG + 1]
  ? path.resolve(process.argv[ROOT_ARG + 1])
  : path.resolve(__dirname, '..')

function selfTest() {
  const { spawnSync } = require('child_process')
  // Assembled, never written whole: this file is itself scanned by 3b(c) for links into the
  // other half, and a literal fixture link here would be reported as a broken link of the repo.
  const H = 'CATEDRA-' + 'APLICADA.md'
  const CAT = [
    '# Cátedra (fixture)', '',
    '## Índice temático', '',
    '### Grupo',
    `[§1](#1-uno) uno · [§2](${H}#2-dos) dos ·`, '',
    '---', '',
    '## 1. Uno', '', 'Cuerpo del uno; ver §2.', '',
    '## 2. Dos', '', `→ [${H}](${H}#2-dos)`, '',
  ].join('\n')
  const APL = ['# Cátedra aplicada (fixture)', '', '## 2. Dos', '', 'Cuerpo del dos; ver §1.', ''].join('\n')
  const roadmapFile = 'ROADMAP' + '.md'
  const roadmapPart = 'ROADMAP-' + 'APPENDIX.md'
  const roadmap = `# Roadmap\n\n## Changes\n\n[Local](#changes) · [Part](${roadmapPart}#details)\n`
  const appendix = '# Appendix\n\n## Details\n'
  const cases = [
    { name: 'clean', want: 0, says: '3/3 links land', cat: CAT + `\n[Roadmap](${roadmapFile}#changes)\n`, apl: APL, roadmap, appendix },
    { name: 'broken roadmap anchor', want: 1, says: 'links ROADMAP.md#missing, which no heading there produces',
      cat: CAT, apl: APL, roadmap: roadmap.replace('#changes', '#missing'), appendix },
    { name: 'missing roadmap part', want: 1, says: 'points to a missing roadmap',
      cat: CAT, apl: APL, roadmap },
    { name: 'missing stub', want: 1, says: '§2 has no stub in CATEDRA.md',
      cat: CAT.replace(`## 2. Dos\n\n→ [${H}](${H}#2-dos)\n`, ''), apl: APL },
    { name: 'missing index entry', want: 1, says: "§1 has no entry in CATEDRA.md's thematic index",
      cat: CAT.replace('[§1](#1-uno) uno · ', ''), apl: APL },
    { name: 'broken anchor', want: 1, says: `links ${H}#2-doss, which no heading there produces`,
      cat: CAT.replace(`(${H}#2-dos) dos`, `(${H}#2-doss) dos`), apl: APL },
    { name: 'size', want: 1, says: 'docs/CATEDRA-APLICADA.md is 257,',
      cat: CAT, apl: APL + 'x'.repeat(257000 - Buffer.byteLength(APL, 'utf-8') + 1) + '\n' },
    // The third part (2026-10-05): a section that lives only in CATEDRA-CORRIDAS.md must be held to
    // the same rules — the check that knew two halves passed a CORRIDAS section with no stub.
    { name: 'third part, missing stub', want: 1, says: 'CATEDRA-CORRIDAS.md:3 — §3 has no stub in CATEDRA.md',
      cat: CAT.replace('dos ·', 'dos · [§3](CATEDRA-' + 'CORRIDAS.md#3-tres) tres'), apl: APL,
      cor: ['# Corridas (fixture)', '', '## 3. Tres', '', 'Cuerpo del tres.', ''].join('\n') },
  ]
  const bad = []
  for (const c of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-docs-selftest-'))
    try {
      fs.mkdirSync(path.join(dir, 'docs'))
      fs.writeFileSync(path.join(dir, 'docs', 'CATEDRA.md'), c.cat)
      fs.writeFileSync(path.join(dir, 'docs', 'CATEDRA-APLICADA.md'), c.apl)
      if (c.cor) fs.writeFileSync(path.join(dir, 'docs', 'CATEDRA-' + 'CORRIDAS.md'), c.cor)
      if (c.roadmap) fs.writeFileSync(path.join(dir, 'docs', roadmapFile), c.roadmap)
      if (c.appendix) fs.writeFileSync(path.join(dir, 'docs', roadmapPart), c.appendix)
      const r = spawnSync(process.execPath, [__filename, '--root', dir], { encoding: 'utf8' })
      const out = (r.stdout || '') + (r.stderr || '')
      if (r.status !== c.want || !out.includes(c.says)) {
        bad.push(`${c.name}: exit ${r.status} (wanted ${c.want}); output ${out.includes(c.says) ? 'names' : 'does NOT name'} "${c.says}"\n` +
          out.trim().split('\n').slice(0, 14).map(l => `        ${l}`).join('\n'))
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  if (bad.length) {
    console.error('✗ check-docs self-test FAILED — a blocking rule did not fire on the defect planted for it:')
    for (const b of bad) console.error(`    ${b}`)
    process.exit(1)
  }
  console.log(`✓ check-docs self-test: ${cases.length} fixture trees — the clean one passes; missing stub, missing index entry, broken anchors, a missing roadmap, size and a third-part section with no stub each exit 1 naming the defect`)
  process.exit(0)
}
const DOC = path.join(ROOT, 'docs', 'CATEDRA.md')
const ROADMAP = path.join(ROOT, 'docs', 'ROADMAP.md')
const ROADMAP_FILE = /^ROADMAP(?:-[A-Z0-9-]+)?\.md$/
const roadmaps = new Map(fs.existsSync(path.dirname(ROADMAP))
  ? fs.readdirSync(path.dirname(ROADMAP)).filter(name => ROADMAP_FILE.test(name))
    .map(name => [name, fs.readFileSync(path.join(path.dirname(ROADMAP), name), 'utf-8')])
  : [])

if (!fs.existsSync(DOC)) {
  console.error('✗ docs/CATEDRA.md not found')
  process.exit(1)
}

const text = fs.readFileSync(DOC, 'utf-8')
const lines = text.split('\n')

// ── File size: the Read-tool ceiling is 256 KB (262,144 bytes) ─────────────────
// HANDOFF.md grew to 385 KB while every phase was instructed to read it first —
// the tool refused, and the channel had to be redesigned. CATEDRA crossed the
// same threshold in August 2026 with nothing watching, and was split on
// 2026-08-23 (§56+ → CATEDRA-APLICADA.md) with ~3 KB left before the cliff.
// Both halves stay guarded: APLICADA is the growing half — new ss-learn Pass 3
// sections land there — so it is the one that will approach the ceiling next.
//
// Warn early enough to split a growing document before the Read tool refuses it.
const SIZE_WARN = 240000
const SIZE_FAIL = 256000
const READ_CEILING = 262144
const SPLIT_HOW = {
  'CATEDRA.md': 'move the oldest § bodies out to CATEDRA-APLICADA.md (or a third half added to this check), leaving each § its stub and index entry here — 3b enforces both',
  'CATEDRA-APLICADA.md': 'move the oldest § bodies to a new half (CATEDRA-APLICADA-2.md, added to this check and to 3b), keeping every § findable from CATEDRA.md by its stub and index entry',
  'CATEDRA-CORRIDAS.md': 'move the oldest § bodies to a fourth part (added to BODIES in this check), keeping every § findable from CATEDRA.md by its stub and index entry — as §121+ left CATEDRA-APLICADA.md on 2026-10-05',
  'ROADMAP.md': 'move older entries into a roadmap part and link to their headings',
}
const fmt = (n) => n.toLocaleString('en-US')
const sizeBroken = []
const sizeWarn = []
const sizes = []
{
  const aplPath = path.join(ROOT, 'docs', 'CATEDRA-APLICADA.md')
  if (!fs.existsSync(aplPath)) {
    console.error('✗ docs/CATEDRA-APLICADA.md not found — the 2026-08-23 split expects both halves')
    process.exit(1)
  }
  const guarded = [
    ['CATEDRA.md', text],
    ['CATEDRA-APLICADA.md', fs.readFileSync(aplPath, 'utf-8')],
    ['CATEDRA-CORRIDAS.md', fs.existsSync(path.join(ROOT, 'docs', 'CATEDRA-CORRIDAS.md'))
      ? fs.readFileSync(path.join(ROOT, 'docs', 'CATEDRA-CORRIDAS.md'), 'utf-8') : null],
    ...roadmaps,
  ]
  for (const [name, body] of guarded) {
    if (body === null) continue
    const size = Buffer.byteLength(body, 'utf-8')
    sizes.push(`${name} ${fmt(size)}`)
    if (size > SIZE_FAIL) {
      const left = READ_CEILING - size
      const where = left > 0 ? `${Math.ceil(left / 1024)} KB from the ${fmt(READ_CEILING)}-byte read ceiling`
        : `past the ${fmt(READ_CEILING)}-byte read ceiling — the Read tool already refuses it`
      sizeBroken.push(`docs/${name} is ${fmt(size)} bytes — past ${fmt(SIZE_FAIL)}, ${where}. Split it now: ${SPLIT_HOW[name] || SPLIT_HOW['ROADMAP.md']}`)
    } else if (size > SIZE_WARN) {
      sizeWarn.push(`docs/${name} is ${fmt(size)} bytes — past ${fmt(SIZE_WARN)} (the read ceiling is ${fmt(READ_CEILING)}). Plan the split: ${SPLIT_HOW[name] || SPLIT_HOW['ROADMAP.md']}`)
    }
  }
}

/**
 * Does a cited path point at something real?
 *
 * Three ways it can be legitimate, and missing the third produces permanent
 * false positives:
 *
 *   1. a file in this repo
 *   2. a file under template/, written without the prefix
 *   3. an artefact a PROJECT generates — `docs/operations/Architecture.md` does
 *      not exist here and never will; it is produced from
 *      `template/templates/Architecture.md` at Phase 4. Both documents talk
 *      about generated projects constantly, so this is the common case, not the
 *      edge one.
 */
function pathResolves(rel) {
  if (fs.existsSync(path.join(ROOT, rel))) return true
  if (fs.existsSync(path.join(ROOT, 'template', rel))) return true
  // Layout v2 (2026-08-26): the template's machinery moved under .sisaas/, and
  // docs/process became .sisaas/process. Historical prose in CATEDRA/ROADMAP
  // cites the v1 paths, which were TRUE when written — map, don't rewrite
  // 400 KB of history.
  if (fs.existsSync(path.join(ROOT, 'template', '.sisaas', rel))) return true
  const v2rel = rel
    .replace(/^template\//, '')
    .replace(/^docs\/process\//, 'process/')
  if (fs.existsSync(path.join(ROOT, 'template', '.sisaas', v2rel))) return true
  if (fs.existsSync(path.join(ROOT, 'template', '.sisaas', 'process', v2rel))) return true
  const base = rel.split('/').pop()
  if (fs.existsSync(path.join(ROOT, 'template', 'templates', base))) return true
  if (fs.existsSync(path.join(ROOT, 'template', '.sisaas', 'templates', base))) return true
  // Scripts a phase writes into the project (scripts/canary.sh at Phase 14).
  if (/^scripts\/.+\.sh$/.test(rel)) return true
  // Generated artefacts: cli/dist/ (tsup) and cli/template/ (copy-template.js)
  // are gitignored, so on a fresh checkout — which is what CI is — they do not
  // exist yet. Asserting them against disk made this check pass on the dev
  // machine and fail in CI on the same commit. Validate the generator's INPUT
  // instead: a citation of cli/template/X is true iff X reaches the bundle,
  // and everything under it comes from the repo root or template/.
  if (/^cli\/dist\//.test(rel)) return fs.existsSync(path.join(ROOT, 'cli', 'src'))
  const bundled = rel.match(/^cli\/template\/(.+)$/)
  if (bundled) {
    const b2 = bundled[1].replace(/^docs\/process\//, 'process/')
    return fs.existsSync(path.join(ROOT, bundled[1])) ||
           fs.existsSync(path.join(ROOT, 'template', bundled[1])) ||
           fs.existsSync(path.join(ROOT, 'template', '.sisaas', b2))
  }
  return false
}

// ── Sections ────────────────────────────────────────────────────────────────
// A section ends at the NEXT `## ` heading of any kind, numbered or not. Ending
// it at the next NUMBERED heading instead made the last section absorb everything
// after it — the unnumbered "Mapa de dependencias conceptuales" — and report §79
// as 246 lines when it is 139. A length check that inflates the last section
// flags the wrong one every time something is appended.
const sections = []
lines.forEach((l, i) => {
  if (!/^## /.test(l)) return
  if (sections.length && sections[sections.length - 1].end === undefined) {
    sections[sections.length - 1].end = i
  }
  const m = l.match(/^## (\d+[a-z]?)\.\s*(.+)/)
  if (m) sections.push({ id: m[1], title: m[2].trim(), start: i, line: i + 1 })
})
if (sections.length && sections[sections.length - 1].end === undefined) {
  sections[sections.length - 1].end = lines.length
}

const ids = new Set(sections.map(s => s.id))
// The 2026-08-23 split moved §56+ into CATEDRA-APLICADA.md, and this check kept resolving
// citations against CATEDRA.md alone — so every section that lives ONLY in the growing half
// was uncitable: naming it from an agent or a script failed as 'no such section exists'.
// Found on 2026-09-07 citing §135 from check-gate-outputs.js.
// The body files: every part of the doctrine whose sections live outside CATEDRA.md — §56–§120 in
// CATEDRA-APLICADA.md (2026-08-23), §121+ in CATEDRA-CORRIDAS.md (2026-10-05, when APLICADA passed
// the 240,000-byte warning). A part added later is added HERE, and every rule below covers it.
const BODIES = ['CATEDRA-APLICADA.md', 'CATEDRA-CORRIDAS.md']
  .filter(n => fs.existsSync(path.join(ROOT, 'docs', n)))
  .map(n => ({ name: n, text: fs.readFileSync(path.join(ROOT, 'docs', n), 'utf-8') }))
const APLICADA_IDS = BODIES.flatMap(b => [...b.text.matchAll(/^## (\d+[a-z]?)\./gm)].map(m => m[1]))
APLICADA_IDS.forEach(id => ids.add(id))
const sized = sections.map(s => ({ ...s, len: s.end - s.start }))
const median = [...sized].sort((a, b) => a.len - b.len)[Math.floor(sized.length / 2)].len

console.log('')
console.log('SiSaaS — docs check  (CATEDRA + ROADMAP)')
console.log('─'.repeat(58))
console.log(`Sections:  ${sections.length}   ·   lines: ${lines.length}   ·   median section: ${median} lines`)
console.log(`Sizes:     ${sizes.join('   ·   ')} bytes   (warn ${fmt(SIZE_WARN)} · fail ${fmt(SIZE_FAIL)})`)
for (const w of sizeWarn) console.log(`⚠ ${w}`)

const broken = [...sizeBroken]
const warnings = []

// ── 1. Cross-references, everywhere ─────────────────────────────────────────
//
// Not only inside CATEDRA. Agents, skills and process docs cite § too, and a
// skill that ships to projects is the worst place for a dead reference: the
// reader cannot open CATEDRA to check.
//
// This matters most for ss-harness-scope, which INLINES five failures from
// CATEDRA on purpose — the file travels, CATEDRA does not. The copy is
// deliberate; what stops it drifting is that its attribution is verified here.
function scanCitations(body, label) {
  const out = []
  for (const m of body.matchAll(/§(\d+[a-z]?)/g)) {
    if (ids.has(m[1])) continue
    out.push({ id: m[1], line: body.slice(0, m.index).split('\n').length, label })
  }
  return out
}

const citantes = [['CATEDRA.md', text]]
for (const dir of ['agents', 'skills', 'template', 'scripts']) {
  const base = path.join(ROOT, dir)
  if (!fs.existsSync(base)) continue
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const q = path.join(d, e.name)
      if (e.isDirectory()) { walk(q); continue }
      if (!/\.(md|js|ts)$/.test(e.name)) continue
      citantes.push([path.relative(ROOT, q).replace(/\\/g, '/'), fs.readFileSync(q, 'utf-8')])
    }
  }
  walk(base)
}
citantes.push(...roadmaps)

const vistos = new Set()
let citas = 0
for (const [label, body] of citantes) {
  citas += (body.match(/§\d/g) || []).length
  for (const c of scanCitations(body, label)) {
    const k = `${c.label}:${c.id}`
    if (vistos.has(k)) continue
    vistos.add(k)
    broken.push(`${c.label}:${c.line} — cites §${c.id}, but no such section exists`)
  }
}

// ── 2. Cited paths ──────────────────────────────────────────────────────────
// Only repo-shaped paths. Prose like `state.json` or `backlog.md` is a concept,
// not a location, and lives in many places.
const PATH_RE = /`((?:agents|hooks|cli|scripts|template|docs|specs)\/[A-Za-z0-9_. /-]+\.(?:md|js|ts|json|yml|yaml|sh))`/g

// Both documents, because they drift the same way and for the same reason: a
// file moves and nothing re-reads the prose that named it. ROADMAP had 20 dead
// paths from the Sprint 13 reorganisation, undetected for months.
const docs = [['CATEDRA.md', text], ...roadmaps]

let citedCount = 0
for (const [name, body] of docs) {
  const cited = new Set()
  for (const m of body.matchAll(PATH_RE)) cited.add(m[1])
  citedCount += cited.size
  for (const rel of cited) {
    if (pathResolves(rel)) continue
    const line = body.slice(0, body.indexOf('`' + rel + '`')).split('\n').length
    broken.push(`${name}:${line} — cited \`${rel}\`, which exists nowhere`)
  }
}

// ── 3. Index anchors ────────────────────────────────────────────────────────
// A link that lands nowhere is worse than plain text: it looks navigable and is
// not, and nobody re-checks a link that renders fine.
// GitHub's rule: lowercase, drop punctuation, spaces become hyphens. The classes
// must be Unicode-aware — `\w` is ASCII-only, so "filosofía" would slug to
// "filosofa" and every accented heading would report as broken. The first version
// of this function did exactly that and produced 63 false positives.
function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')   // keep letters (any script), digits, space, _ and -
    .trim()
    .replace(/\s/g, '-')                  // every space becomes a hyphen, runs included
}

/**
 * Every anchor GitHub renders for a markdown file: headings of any level, outside fenced code,
 * with `-1`, `-2` … on a repeated heading. Used for the links INTO another file (3b, 3c) — a link
 * may target a `###` subsection, so numbered sections alone would not be the whole set.
 */
function headingAnchors(body) {
  const out = new Set()
  const repeats = new Map()
  let fence = ''
  for (const l of body.split('\n')) {
    const f = l.match(/^\s{0,3}(```|~~~)/)
    if (f) { fence = !fence ? f[1] : fence === f[1] ? '' : fence; continue }
    if (fence) continue
    const h = l.match(/^#{1,6}\s+(.+?)(?:\s+#+)?\s*$/)
    if (!h) continue
    const s = slug(h[1])
    const n = repeats.get(s) ?? 0
    repeats.set(s, n + 1)
    out.add(n === 0 ? s : `${s}-${n}`)
  }
  return out
}
const anchors = new Set(sections.map(s => slug(`${s.id}. ${s.title}`)))

for (const m of text.matchAll(/\[§(\d+[a-z]?)\]\(#([^)]+)\)/g)) {
  if (anchors.has(m[2])) continue
  broken.push(`index link §${m[1]} points at #${m[2]}, which no heading produces`)
}

// ── 3b. Every section findable from CATEDRA.md ──────────────────────────────
// CATEDRA.md's header promises that every § is found through it: its index, or the stub that
// points into CATEDRA-APLICADA.md. Nothing above checked that promise. The loop just above
// validates links that EXIST — a section with no stub and no entry produces no link to break —
// and a link into the other half was never resolved at all. So the promise failed twice with
// this check green: §121–§130 spent three weeks outside the index (CATEDRA.md sections then,
// before the 2026-08-23 split), and §132–§136 lived in CATEDRA-APLICADA.md from 2026-08-29 to
// 2026-10-04 with no stub and no entry. All three are blocking: a section nobody can find is a
// section nobody applies.
//
//   (a) every `## N.` section of CATEDRA-APLICADA.md has a stub in CATEDRA.md, same heading
//   (b) every numbered section of EITHER half has an entry in the thematic index — both halves,
//       because the first time it happened the missing sections lived in CATEDRA.md
//   (c) every link into CATEDRA-APLICADA.md#<anchor>, in every file scanned in 1., lands on a
//       heading GitHub renders (any level, outside code fences, -1/-2 on a repeated heading)
{
  // Every body file's numbered sections, each remembering the file it lives in (BODIES, above).
  const apl = BODIES.flatMap(b => b.text.split('\n').flatMap((l, i) => {
    const m = l.match(/^## (\d+[a-z]?)\.\s*(.+)/)
    return m ? [{ id: m[1], title: m[2].trim(), line: i + 1, file: b.name }] : []
  }))
  // A parser that finds nothing would pass all three on nothing — the shape §130 is about.
  for (const b of BODIES) {
    if (apl.some(a => a.file === b.name)) continue
    broken.push(`${b.name} — no \`## N.\` section parsed, so stubs, index entries and anchors were ` +
      'checked against nothing. Fix: the heading form is `## N. Título` — repair the file or this parser')
  }

  // (a) a stub per body section, carrying the heading verbatim
  const stubOf = new Map(sections.map(s => [s.id, s]))
  let stubbed = 0
  for (const a of apl) {
    const s = stubOf.get(a.id)
    if (!s) {
      broken.push(`${a.file}:${a.line} — §${a.id} has no stub in CATEDRA.md. Fix: add "## ${a.id}. ${a.title}" ` +
        `and under it "→ [${a.file}](${a.file})" among the stubs, in number order`)
    } else if (s.title !== a.title) {
      broken.push(`CATEDRA.md:${s.line} — the stub of §${a.id} reads "${s.title}", but ${a.file}:${a.line} ` +
        `heads it "${a.title}". Fix: copy the ${a.file} heading into the stub verbatim`)
    } else stubbed++
  }

  // (b) an index entry per section of every part — reported where the section's BODY lives
  const home = new Map(sections.map(s => [s.id, { file: 'CATEDRA.md', line: s.line, title: s.title, here: true }]))
  for (const a of apl) home.set(a.id, { file: a.file, line: a.line, title: a.title, here: false })
  const idxStart = lines.findIndex(l => /^## Índice/.test(l))
  let indexed = 0
  if (idxStart === -1) {
    broken.push('CATEDRA.md — no `## Índice temático` heading, so no section could be checked for an index entry. ' +
      'Fix: restore the thematic index heading')
  } else {
    let idxEnd = lines.findIndex((l, i) => i > idxStart && (/^## /.test(l) || /^---\s*$/.test(l)))
    if (idxEnd === -1) idxEnd = lines.length
    const entries = new Set()
    for (const l of lines.slice(idxStart + 1, idxEnd)) for (const m of l.matchAll(/\[§(\d+[a-z]?)\]\(/g)) entries.add(m[1])
    for (const [id, h] of home) {
      if (entries.has(id)) { indexed++; continue }
      const target = `${h.here ? '' : h.file}#${slug(`${id}. ${h.title}`)}`
      broken.push(`${h.file}:${h.line} — §${id} has no entry in CATEDRA.md's thematic index (CATEDRA.md:${idxStart + 1}). ` +
        `Fix: add "[§${id}](${target}) <short label> ·" to the ### group of its theme`)
    }
  }

  // (c) links into CATEDRA-APLICADA.md land on a heading, by GitHub's anchor rule
  let linked = 0
  let landed = 0
  for (const b of BODIES) {
    const anchors = headingAnchors(b.text)
    const linkRe = new RegExp(String.raw`\]\(\s*<?([^()\s<>]*` + b.name.replace(/[.-]/g, '\\$&') + String.raw`)#([^()\s<>]+)>?\s*\)`, 'g')
    for (const [label, body] of citantes) {
      for (const m of body.matchAll(linkRe)) {
        linked++
        let anchor = m[2]
        try { anchor = decodeURIComponent(anchor) } catch { /* not percent-encoded: compare as written */ }
        if (anchors.has(anchor)) { landed++; continue }
        const line = body.slice(0, m.index).split('\n').length
        const num = anchor.match(/^(\d+[a-z]?)-/)
        const sec = num && apl.find(a => a.id === num[1])
        broken.push(`${label}:${line} — links ${b.name}#${anchor}, which no heading there produces. Fix: ` +
          (sec ? `§${sec.id}'s heading (${sec.file}) slugs to ${sec.file}#${slug(`${sec.id}. ${sec.title}`)}`
               : 'copy the anchor from the heading as written (lowercase, punctuation dropped, each space → -)'))
      }
    }
  }

  // Printed every run, so a green run shows what it looked at — not only that nothing complained.
  console.log(`Parts:     ${stubbed}/${apl.length} sections of ${BODIES.map(b => b.name).join(' + ')} stubbed   ·   ` +
    `${indexed}/${home.size} sections indexed   ·   ${landed}/${linked} links into them land`)
}

// ── 3c. Roadmap links land ─────────────────────────────────────────────────
{
  const headings = new Map([...roadmaps].map(([name, body]) => [name, headingAnchors(body)]))
  let linked = 0
  let landed = 0
  for (const [label, body] of citantes) {
    for (const m of body.matchAll(/\]\(\s*<?([^()\s<>#]*?)(?:#([^()\s<>]+))?>?\s*\)/g)) {
      if (/^(?:[a-z][a-z+.-]*:|\/\/)/i.test(m[1])) continue
      const name = m[1] ? path.basename(m[1]) : label
      if (!ROADMAP_FILE.test(name)) continue
      linked++
      let anchor = m[2]
      try { if (anchor) anchor = decodeURIComponent(anchor) } catch { /* compare as written */ }
      const target = headings.get(name)
      if (target && (!anchor || target.has(anchor))) { landed++; continue }
      const line = body.slice(0, m.index).split('\n').length
      broken.push(`${label}:${line} — links ${name}${anchor ? '#' + anchor : ''}, which ` +
        (target ? 'no heading there produces. Fix: copy the anchor from the heading'
                : 'points to a missing roadmap. Fix: restore it or update the link'))
    }
  }
  if (linked) console.log(`Roadmap:   ${landed}/${linked} links land`)
}

// ── 4. Section length ───────────────────────────────────────────────────────
// 4x the median is the point where a section stops being a concept and starts
// being a changelog. The threshold is a smell, not a rule.
const LIMIT = median * 4
for (const s of sized.filter(s => s.len > LIMIT).sort((a, b) => b.len - a.len)) {
  warnings.push(
    `§${s.id} is ${s.len} lines (${(s.len / median).toFixed(1)}× the median) — "${s.title.slice(0, 44)}"`)
}


// ── 5. Coverage — mechanisms with no concept ────────────────────────────────
//
// The other four checks verify that what CATEDRA says points somewhere real.
// This one asks the inverse: does everything real have a concept? Nothing
// guaranteed that, and the gap was measurable — nine mechanisms existed with no
// section, six of them genuine concepts.
//
// Warning, never error: a mechanism can be too small to deserve a section. The
// point is that the decision be explicit rather than an omission.
const mecanismos = []
const addAll = (dir, re, label) => {
  const base = path.join(ROOT, dir)
  if (!fs.existsSync(base)) return
  for (const f of fs.readdirSync(base)) {
    const m = f.match(re)
    if (m) mecanismos.push({ nombre: m[1], label, archivo: dir + '/' + f })
  }
}
addAll('scripts', /^(check-[a-z-]+).js$/, 'checker')
addAll('hooks', /^([a-z][a-z-]+).js$/, 'hook')
addAll('cli/src/commands', /^([a-z-]+).ts$/, 'CLI command')

const cuerpo = text.toLowerCase()
const sinDocumentar = mecanismos.filter(m => !cuerpo.includes(m.nombre.toLowerCase()))
if (sinDocumentar.length > 0) {
  warnings.push(
    `${sinDocumentar.length} mechanism(s) exist with no § that names them:
      ` +
    sinDocumentar.map(m => `${m.nombre} (${m.label})`).join(' · '))
}

// ── Report ──────────────────────────────────────────────────────────────────
if (broken.length > 0) {
  console.log('')
  console.log('BROKEN')
  for (const b of broken) console.log(`  ✗ ${b}`)
}

if (warnings.length > 0) {
  console.log('')
  console.log('LONG SECTIONS (non-blocking)')
  for (const w of warnings) console.log(`  ⚠ ${w}`)
  console.log('')
  console.log('  Length is not wrong. Two things usually cause it, and they have')
  console.log('  different fixes:')
  console.log('')
  console.log('    History — what broke, when, in which sprint. That belongs in')
  console.log('    ROADMAP.md. CATEDRA holds the transferable concept and its reason.')
  console.log('')
  console.log('    One number holding several concepts. This happens when an id is')
  console.log('    assigned per sprint instead of per idea: everything learned in one')
  console.log('    week lands under one heading. The fix is to split it into separate')
  console.log('    numbered sections — ids are append-only, so a split costs nothing')
  console.log('    and makes each concept findable from the index on its own.')
}

// The clean-run branch referenced two variables that do not exist in this scope
// (`seen`, and `cited` which is block-scoped inside the loop above). It threw a
// ReferenceError the first time the document was actually clean — so the check
// exited non-zero precisely when nothing was wrong, and the only way to make it
// pass was to leave a warning standing. A success path that never ran until
// success is the same class as "a check that cannot fail" (§66): it was never
// executed, so nothing disproved it. The counters it wanted are `citas` and
// `citedCount`, both already computed above.
if (broken.length === 0 && warnings.length === 0) {
  console.log('')
  console.log(`✅ ${citas} cross-references resolve · ${citedCount} cited paths exist · no section runs long`)
}

console.log('')
process.exit(broken.length > 0 ? 1 : 0)
