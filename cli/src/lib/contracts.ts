import { existsSync, readFileSync, readdirSync, statSync } from 'fs'
import { join, sep } from 'path'
import { declaredPaths } from './spec-scope'

export type ContractStory = { id?: string; story_id?: string; status?: string; [k: string]: unknown }

export const idOfStory = (s: ContractStory) => s.id || s.story_id || ''

/** Every file a story's contract declares — read exactly the way the scope guard reads it. */
export function contractOf(cwd: string, id: string): Set<string> {
  const out = new Set<string>()
  for (const f of ['design.md', 'requirements.md']) {
    const p = join(cwd, 'specs', id, f)
    if (!existsSync(p)) continue
    for (const d of declaredPaths(readFileSync(p, 'utf-8'))) out.add(d)
  }
  return out
}

/** The story ledger, in either shape it is written in the wild. Empty when there is none. */
export function loadStories(cwd: string): ContractStory[] {
  const p = join(cwd, 'specs', 'feature_list.json')
  if (!existsSync(p)) return []
  try {
    const raw = JSON.parse(readFileSync(p, 'utf-8'))
    return Array.isArray(raw) ? raw : (raw.stories ?? raw.features ?? [])
  } catch { return [] }
}

/**
 * Files this story declares that an in-flight story ALSO declares.
 *
 * Both stories are admitted to write them — both declared them — so nothing refuses at write
 * time and nothing appears in either report. The collisions land later and quietly.
 */
export function overlapsInFlight(cwd: string, id: string): Array<{ other: string; files: string[] }> {
  const mine = contractOf(cwd, id)
  if (mine.size === 0) return []
  const out: Array<{ other: string; files: string[] }> = []
  for (const s of loadStories(cwd)) {
    const other = idOfStory(s)
    if (other === id || s.status !== 'in_progress') continue
    const shared = [...contractOf(cwd, other)].filter(f => mine.has(f)).sort()
    if (shared.length > 0) out.push({ other, files: shared })
  }
  return out
}

/**
 * Test files a story's design declares as proving a TREE-WIDE INVARIANT — a property of the
 * repository at large rather than of this story's own code.
 *
 * `prove-red` reverts the story's declared implementation files and demands each test go red.
 * That is the right question for almost every test, and it cannot be asked at all about a
 * requirement whose subject is the rest of the codebase. UI-03's R4 — "must not create a second
 * floating pre-payment chat component… exactly one such component exists" — is discharged by
 * scanning `src/` and asserting the count is one. Reverting UI-03's nineteen files cannot make
 * that false, because none of them is or ever was a candidate second widget. The test is real,
 * its assertion is discriminating, and it can never go red on revert.
 *
 * prove-red's own diagnostic already names this shape as the third of three explanations for a
 * green — "the behaviour it covers lives in a file this story does not declare" — but it cannot
 * tell that case from the two bad ones, so it reported all three identically and the story would
 * have closed on a standing red.
 *
 * The exemption is DECLARED IN THE SPEC, with a reason, under its own heading. That placement is
 * the whole safeguard: it is written before the code, read by whoever reviews the spec, and
 * printed on every single run rather than resolving to silence. A story can still lie here — it
 * can lie in any of its documents — but it has to do it in writing, in the file that defines what
 * it is allowed to touch.
 *
 * Returns path → reason. A row with no reason is not returned: an unexplained exemption is the
 * one shape this must not accept.
 */
export function invariantTests(cwd: string, id: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const f of ['design.md', 'requirements.md']) {
    const p = join(cwd, 'specs', id, f)
    if (!existsSync(p)) continue
    const lines = readFileSync(p, 'utf-8').split('\n')
    const head = /^(#+)[ \t]*Tests that prove a tree-wide invariant\b/i
    let start = -1, depth = 0
    for (let i = 0; i < lines.length; i++) {
      const h = head.exec(lines[i])
      if (h) { start = i + 1; depth = h[1].length; break }
    }
    if (start < 0) continue
    for (let i = start; i < lines.length; i++) {
      const h = /^(#+)[ \t]/.exec(lines[i])
      if (h && h[1].length <= depth) break
      // `- \`path\` — reason`. The em-dash is required, and so is prose after it: the reason is
      // the only thing standing between this heading and a blanket opt-out.
      const m = /^\s*[-*+]\s*`([^`]+)`\s*[—–-]\s*(\S.*)$/.exec(lines[i])
      if (!m) continue
      const reason = m[2].trim()
      if (reason.length < 20) continue
      out.set(m[1].trim().split(sep).join('/'), reason)
    }
  }
  return out
}

/**
 * Tests that are NOT in a story's contract but that its declared files can break — either by
 * sitting beside one, or by importing one.
 *
 * Both relations matter and only the second scales. Colocation was the first approximation and it
 * missed the case it was built for: PDF-04 registers an eleventh report module, and
 * `src/lib/case/modules.test.ts` cross-checks that registry against the case page's copy of the
 * list, so it goes red the moment the registry grows. That test sits beside no file PDF-04
 * declares. It surfaced only because someone read what an eleventh module breaks.
 *
 * Import matching is on the SUFFIX, not a resolved path: `@/lib/report/buildReport`,
 * `../../report/buildReport` and `./buildReport` all end with a suffix of the declared path minus
 * its extension. Cheaper than a resolver that must understand every tsconfig alias this harness
 * will meet, and a false positive is affordable in an advisory. Two segments minimum, matched on a
 * segment boundary — a bare `./route` is true of every route.ts in the project, and the first run
 * of this reported every route test in the field run against one story.
 *
 * Returns declared file → the undeclared tests that depend on it. Grouped on purpose: a shared
 * helper produces one row per dependant, and DATA-07 modifies `supabase/tests/helpers/sql.ts`
 * which twenty-two tests import. Twenty-two lines is a wall; one line and a count is a decision.
 *
 * A path NAMED ANYWHERE in the spec is treated as answered and never reported. The question is
 * whether the author thought about the file; grading the decision is not this function's job.
 *
 * **What it cannot see, stated because it was measured.** PDF-04, 2026-09-10: this function
 * flagged three of PDF-03's render tests, and all three PASSED — they use hand-built fixtures with
 * known module ids, so they never meet the eleventh module. What actually broke was
 * `render/blocks.tsx`, a SOURCE file holding a third hand-written map keyed by module id whose
 * lookup throws, and `generateReport.test.ts`, which is red because it runs the real registry
 * through the real renderer. Neither imports a file PDF-04 declares. The implementer's own words:
 * "the import-following heuristic pointed one hop short."
 *
 * That limit is kept rather than fixed. Following imports transitively would reach most of a real
 * repository from any one file, and an advisory that lists half the tree is one nobody reads —
 * the same reason a bare `./route` had to be excluded. The defect it missed is a different class
 * anyway: a second hand-maintained list keyed by the same ids, which no import graph can find.
 * The answer to that is a cross-check test binding the copies together, which is what UI-03's R7
 * finding produced and what PDF-04 was asked to add for the third copy.
 *
 * **`.json` is a source file here, and leaving it out cost a story.** UI-12, 2026-09-10: the
 * advisory ran, named `assertConsent.ts`'s dependants correctly, and stayed silent about the two
 * message catalogues — which is where it actually bit. The implementer added one key to
 * `src/i18n/messages/{es,en}.json` and `src/components/chat/ChatConversation.test.tsx` went red
 * against a set-equality assertion pinned at exactly eleven keys. That file was in neither of
 * UI-12's lists, so the scope guard refused the write and the story stopped on a leader ruling.
 * The advisory existed precisely to have said this before a line was written.
 *
 * The cause was one character class: declared paths were filtered to `ts|tsx|js|jsx|mts|mjs`
 * before anything was matched, so a declared `.json` never reached the import walk at all. A
 * catalogue, a fixture, a schema and a config are all files a test imports and asserts over, and
 * a story that edits one can break a test it never named — which is the whole subject of this
 * function. The extension list was describing what an implementer WRITES rather than what a test
 * READS.
 *
 * Nothing else had to change: the walker already strips any extension off an import specifier, so
 * `@/i18n/messages/es.json` was always reduced to the suffix that matches. And the two-segment
 * minimum keeps `package.json` and `tsconfig.json` quiet on their own — their stem is one
 * segment, and no slashed tail can end with it.
 */
export function undeclaredDependants(cwd: string, id: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const designPath = join(cwd, 'specs', id, 'design.md')
  const reqPath = join(cwd, 'specs', id, 'requirements.md')
  const specText =
    (existsSync(designPath) ? readFileSync(designPath, 'utf-8') : '') +
    (existsSync(reqPath) ? readFileSync(reqPath, 'utf-8') : '')
  if (specText === '') return out
  const declared = contractOf(cwd, id)
  if (declared.size === 0) return out

  const tests = testFileImports(cwd)
  for (const d of declared) {
    if (IS_TEST.test(d)) continue
    // `json` is here because a test imports a catalogue, a fixture or a schema and asserts over
    // it exactly the way it asserts over a module — see the UI-12 paragraph above.
    const m = d.match(/^(.*)\.(ts|tsx|js|jsx|mts|mjs|json)$/)
    if (!m) continue
    const hits: string[] = []
    for (const ext of ['test', 'spec']) {
      const colocated = `${m[1]}.${ext}.${m[2]}`
      if (!existsSync(join(cwd, colocated))) continue
      if (declared.has(colocated) || specText.includes(colocated)) continue
      hits.push(colocated)
    }
    for (const [testRel, specs] of tests) {
      if (declared.has(testRel) || specText.includes(testRel)) continue
      for (const spec of specs) {
        const tail = spec.replace(/^[./@]+/, '')
        if (!tail.includes('/')) continue
        if (m[1] === tail || m[1].endsWith('/' + tail)) { hits.push(testRel); break }
      }
    }
    const uniq = [...new Set(hits)].sort()
    if (uniq.length > 0) out.set(d, uniq)
  }
  return out
}

const IS_TEST = /\.(test|spec)\.(ts|tsx|js|jsx|mts|mjs|cjs|cts)$/i

/** Every test file in the repo → the module suffixes it imports. Walked once per process. */
let testImportCache: { cwd: string; map: Map<string, Set<string>> } | null = null
function testFileImports(cwd: string): Map<string, Set<string>> {
  if (testImportCache && testImportCache.cwd === cwd) return testImportCache.map
  const map = new Map<string, Set<string>>()
  const skip = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', '.sisaas'])
  const walk = (dir: string) => {
    let entries: string[]
    try { entries = readdirSync(dir) } catch { return }
    for (const e of entries) {
      if (skip.has(e)) continue
      const full = join(dir, e)
      let st
      try { st = statSync(full) } catch { continue }
      if (st.isDirectory()) { walk(full); continue }
      if (!IS_TEST.test(e)) continue
      let text: string
      try { text = readFileSync(full, 'utf-8') } catch { continue }
      const specs = new Set<string>()
      for (const m of text.matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        specs.add(m[1].replace(/\.[a-z]+$/i, ''))
      }
      map.set(full.slice(cwd.length + 1).split(sep).join('/'), specs)
    }
  }
  walk(cwd)
  testImportCache = { cwd, map }
  return map
}
