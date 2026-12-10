import { existsSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import { harnessRoot } from './state'

/**
 * Personas that escaped into the product.
 *
 * **The instance.** Every phase agent opens with a persona line — `**Diego — Arquitecto.**
 * "Traduzco la estrategia en decisiones técnicas…"` — meant for its first chat message. It
 * reached two documents of a real project, one of them `docs/operations/Architecture.md`,
 * which publishes to customers at `/example/architecture`. A reader outside the harness met
 * a Spanish-speaking persona in the middle of a deliverable: the factory showing through the
 * product (CATEDRA §69).
 *
 * **Why this is a mechanism and not the sentence that shipped with it.** The fix that landed
 * first was a line in 22 agent files saying the persona belongs in chat and in no file. That
 * is an instruction, and an instruction is obeyed at the rate agents obey instructions —
 * the same class of control the >10% error rate in agent reports already measured. Nothing
 * could tell a run that kept the persona out of its documents from one that did not.
 *
 * **Why it reads the project's own agents and not the harness's.** Agents are pinned per
 * project (`.claude/agents/`, 24 copies), so a project runs the personas of its own init
 * date. Matching against the harness's current roster would miss a leak from a persona that
 * has since been renamed and invent one for a persona the project never had.
 *
 * **Why the match is not a string compare.** The real leak is not the agent's line verbatim:
 * it was reflowed into `> Diego (Arquitecto): "Traduzco…"`. Bold became a blockquote, the em
 * dash became parentheses, the line wrapped in a different place. Two signatures survive
 * that kind of reformatting, and both are checked:
 *
 *   - **quote** — a prefix of the persona's own sentence, whitespace-normalised. Distinctive
 *     enough that a false positive would have to be a document quoting the agent verbatim.
 *   - **attribution** — the persona's name and its role within a short window of each other.
 *     Catches a persona introduced without its quote. The name alone is never enough: names
 *     are common words in a real project, and a check that cries wolf gets switched off (M8).
 */
export interface Persona {
  /** Agent file the persona was read from, e.g. `ss-architecture.md`. */
  agent: string
  name: string
  role: string
  quote: string
}

export interface PersonaLeak {
  /** Project-relative path of the document carrying the leak. */
  doc: string
  line: number
  persona: Persona
  /** Which signature fired — see the note on `Persona`. */
  how: 'quote' | 'attribution'
  excerpt: string
}

/**
 * Shortest quote prefix treated as a signature.
 *
 * Long enough that no document reaches it by accident, short enough to survive an agent
 * paraphrasing the tail of its own sentence. A persona whose quote is shorter than this
 * contributes only its attribution signature rather than a prefix that could match prose.
 */
const QUOTE_SIGNATURE_CHARS = 48

/** Characters allowed between a name and its role for the pair to read as one attribution. */
const ATTRIBUTION_WINDOW = 40

function normalise(s: string): string {
  return s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim()
}

/**
 * The personas this project actually runs.
 *
 * Three locations, tried in that order, and the order is the point:
 *
 *   1. `<project>/.claude/agents/` — a project created before 2026-08-11 carries 24 pinned
 *      copies. They are read FIRST and nothing deletes them: the personas that project's
 *      documents could have leaked are the ones that were there when it ran.
 *   2. `<repo>/agents/` — the harness repo itself, where the roster IS the source.
 *   3. the installed plugin's `agents/` — which is now the only executable copy, so on a
 *      project created after the roster stopped being copied it is the correct answer and the
 *      only one available.
 *
 * Without (3) this returned `[]` on every new project, and an empty roster produces zero
 * leaks — a check that reports clean because it had nothing to compare against, which is the
 * failure direction a control must never take.
 */
export function personaRoster(root: string): Persona[] {
  const plugin = harnessRoot()
  const dirs = [
    join(root, '.claude', 'agents'),
    join(root, 'agents'),
    ...(plugin === null ? [] : [join(plugin, 'agents')]),
  ]
  const dir = dirs.find(d => existsSync(d))
  if (!dir) return []

  const out: Persona[] = []
  for (const file of readdirSync(dir).filter(f => f.endsWith('.md')).sort()) {
    let text: string
    try { text = readFileSync(join(dir, file), 'utf-8') } catch { continue }

    // The persona lives in its own `## Persona` section. Bounding the search there means a
    // later section that happens to quote a name cannot be mistaken for the declaration.
    const start = text.search(/^##\s+Persona\s*$/m)
    if (start === -1) continue
    const after = text.slice(start)
    const end = after.slice(3).search(/^##\s/m)
    const section = end === -1 ? after : after.slice(0, end + 3)

    // `**Name — Role.** "quote"` — the em dash is the separator in all 22 of them, and a
    // hyphen is accepted too so a hand-edited agent still yields a record instead of
    // silently dropping out of the roster.
    const m = section.match(/\*\*([^*—–-]+?)\s*[—–-]\s*([^*]+?)\.\*\*\s*"([^"]+)"/)
    if (!m) continue
    out.push({
      agent: file,
      name: normalise(m[1]),
      role: normalise(m[2]),
      quote: normalise(m[3]),
    })
  }
  return out
}

/**
 * Where a leak is: normalised text plus a map back to line numbers.
 *
 * The document is flattened to one whitespace-normalised string because the leak crossed a
 * line break — matching line by line would have missed the only real instance there is.
 */
function flatten(text: string): { flat: string; offsets: number[]; lines: string[] } {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const offsets: number[] = []
  let flat = ''
  for (const line of lines) {
    offsets.push(flat.length)
    flat += line.replace(/\s+/g, ' ').trim() + ' '
  }
  return { flat, offsets, lines }
}

function lineAt(offsets: number[], pos: number): number {
  let lo = 0, hi = offsets.length - 1, ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (offsets[mid] <= pos) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans + 1
}

/**
 * Scan documents for persona text.
 *
 * `docs` are absolute paths; `label` turns one into what the report prints. Only one leak is
 * reported per document per persona — a persona pasted three times is one defect with one
 * fix, and three lines of output for it is how a check starts getting skimmed.
 */
export function personaLeaks(
  roster: Persona[],
  docs: string[],
  label: (full: string) => string,
): PersonaLeak[] {
  const out: PersonaLeak[] = []

  for (const full of docs) {
    let text: string
    try { text = readFileSync(full, 'utf-8') } catch { continue }
    const { flat, offsets, lines } = flatten(text)
    const doc = label(full)

    for (const p of roster) {
      let hit: { how: PersonaLeak['how']; pos: number } | null = null

      if (p.quote.length >= QUOTE_SIGNATURE_CHARS) {
        const sig = p.quote.slice(0, QUOTE_SIGNATURE_CHARS)
        const pos = flat.indexOf(sig)
        if (pos !== -1) hit = { how: 'quote', pos }
      }

      if (!hit) {
        // Name and role close together. Anchored on the role, which is the rarer half:
        // `Analista de Viabilidad` appears in a project only because a persona did.
        const nameRe = new RegExp(escape(p.name), 'g')
        let m: RegExpExecArray | null
        while ((m = nameRe.exec(flat)) !== null) {
          const window = flat.slice(m.index, m.index + p.name.length + ATTRIBUTION_WINDOW)
          if (window.includes(p.role)) { hit = { how: 'attribution', pos: m.index }; break }
        }
      }

      if (!hit) continue
      const line = lineAt(offsets, hit.pos)
      const raw = (lines[line - 1] ?? '').trim()
      out.push({
        doc,
        line,
        persona: p,
        how: hit.how,
        excerpt: raw.length > 96 ? raw.slice(0, 96) + '…' : raw,
      })
    }
  }

  return out.sort((a, b) => a.doc.localeCompare(b.doc) || a.line - b.line)
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
