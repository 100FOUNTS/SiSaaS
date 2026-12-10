#!/usr/bin/env node
/**
 * SiSaaS — a doctrine section number is claimed once
 *
 * **The instance.** Two sessions writing to `docs/CATEDRA-APLICADA.md` on consecutive days
 * both appended a `## 132.` — one on 2026-09-03 ("el doble no tiene la fisica del original"),
 * one on 2026-09-04 ("la arquitectura tiene que decir que rechazo"). Both committed. Neither
 * author was careless in the usual sense: each read the file, saw the last section, and took
 * the next number — the other section did not exist yet when they looked.
 *
 * **Why this is the same defect as an ADR id collision, not a typo.** A run had already hit
 * this shape once: a walk roster wrote "ADR-013 — ya cubierto por ADR-004" as a note, and the
 * real ADR-013, written days later, collided with it (finding #35). The rule that came out of
 * it — ids belong to decisions, a cross-reference cites rather than mints — fixed the roster
 * but not the general case: **any sequentially-numbered doctrine is a shared resource, and a
 * number read is not a number reserved.** Concurrent sessions make the race routine.
 *
 * Cross-references are the reason this matters more than tidiness. Doctrine sections are cited
 * by number from agents, checklists and project documents; two sections wearing the same number
 * make every citation of it ambiguous, and the ambiguity is silent — a reader follows the
 * link and lands on a passage that argues something else entirely.
 *
 * Numbers must be unique. They need not be contiguous: a retired section leaves a gap, and
 * closing gaps would renumber live cross-references, which is the worse failure. So this
 * checks uniqueness and monotonic order — never density.
 *
 * Exit 0 = every doctrine number is claimed once, in order · Exit 1 = a number is duplicated
 * or a section is out of order
 */
'use strict'

const { readFileSync, existsSync } = require('fs')
const { join, resolve } = require('path')

const ROOT = resolve(__dirname, '..')
const FILES = ['docs/CATEDRA.md', 'docs/CATEDRA-APLICADA.md']

console.log('')
console.log('SiSaaS — doctrine numbering check')
console.log('─'.repeat(46))

let scanned = 0
const failures = []
const across = new Map() // number -> the half that took it first

for (const rel of FILES) {
  const full = join(ROOT, rel)
  if (!existsSync(full)) continue
  scanned++

  const seen = new Map() // number -> first line it appeared on
  let previous = 0
  let previousLine = 0

  readFileSync(full, 'utf-8').split('\n').forEach((line, i) => {
    const m = /^##\s+(\d+)\.\s+(.*)$/.exec(line)
    if (!m) return
    const n = Number(m[1])
    const title = m[2].trim().slice(0, 60)
    const lineNo = i + 1

    if (seen.has(n)) {
      failures.push(
        `${rel}:${lineNo} — §${n} is already taken by ${rel}:${seen.get(n).line}\n` +
        `      here:  ${title}\n` +
        `      there: ${seen.get(n).title}`
      )
      return
    }
    seen.set(n, { line: lineNo, title })

    // Cross-file: the two halves MIRROR §56-130 — same number, same title, on purpose.
    // What is not allowed is the same number carrying DIFFERENT doctrine in each half, which
    // is what happened at §131: CATEDRA.md took it on 2026-08-26 for layout v2 and
    // CATEDRA-APLICADA.md took it again on 2026-08-29 for the buyer's-questions section,
    // because this check only ever looked inside one file at a time. A citation to §131 from
    // an agent then resolved to whichever half the reader opened.
    const other = across.get(n)
    if (other && other.title !== title) {
      failures.push(
        `${rel}:${lineNo} — §${n} carries different doctrine in each half\n` +
        `      here:  ${title}  (${rel})\n` +
        `      there: ${other.title}  (${other.rel}:${other.line})`
      )
    } else if (!other) {
      across.set(n, { rel, line: lineNo, title })
    }


    if (n < previous) {
      failures.push(
        `${rel}:${lineNo} — §${n} appears after §${previous} (${rel}:${previousLine})\n` +
        `      ${title}`
      )
    }
    previous = n
    previousLine = lineNo
  })

  console.log(`${rel.padEnd(28)} ${seen.size} section(s)`)
}

if (scanned === 0) {
  console.log('  No doctrine file found — nothing to check.')
  console.log('')
  process.exit(0)
}

console.log('')

if (failures.length) {
  console.log('❌ A DOCTRINE SECTION NUMBER IS CLAIMED TWICE, OR OUT OF ORDER')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  console.log('  Two sections wearing one number make every §N citation ambiguous, and the')
  console.log('  ambiguity is silent: a reader follows it and lands on a different argument.')
  console.log('  Renumber the LATER section to the next free number and update its citations')
  console.log('  — never renumber the earlier one, whose number is already cited elsewhere.')
  console.log('')
  process.exit(1)
}

console.log('✅ Every doctrine number is claimed once, in order.')
console.log('')
