#!/usr/bin/env node
/**
 * An actor listed as a competitor that the same document also calls a buyer or a channel.
 *
 * **Why this has a name.** `buyer-in-competitor-table` is a REPEAT finding — it happened, was
 * recorded, and happened again in a later run in a softer form, with the checklist still unable
 * to see it. A recurring defect that no mechanism catches is a defect the harness has decided
 * to keep paying for.
 *
 * **Why it matters commercially.** Counting your distribution channel as a competitor produces
 * two failures at once: you avoid partnering with the party that would carry you to market, and
 * you inflate the competitive threat that feeds positioning and market sizing. In one run
 * Vendasta and GoHighLevel sat in both readings until a later phase ruled them channel — which
 * was right, and which nothing would have forced.
 *
 * **How it decides.** `Market Intelligence.md` already carries both surfaces: a competitor
 * section and a buyer/channel analysis. This joins them on names appearing in both, and only
 * complains when the buyer/channel side says the actor could **buy, resell or embed** — the
 * words that make it a route to market rather than a rival. An actor that is genuinely both is
 * a real thing; the finding is that the document never said so.
 *
 * Runs over a PROJECT, not the harness: `node scripts/check-buyer-not-competitor.js [dir]`.
 * Exits 0 when there is no project to read, so it is safe in the harness's own CI.
 */
'use strict'
const { readFileSync, existsSync } = require('fs')
const { join, resolve } = require('path')

const DIR = resolve(process.argv[2] || process.cwd())
const DOC = join(DIR, 'docs', 'strategy', 'Market Intelligence.md')

if (!existsSync(DOC)) {
  console.log('')
  console.log('SiSaaS — buyer / competitor separation')
  console.log('──────────────────────────────────────────────')
  console.log('  No Market Intelligence.md here — nothing to check.')
  console.log('')
  process.exit(0)
}

const md = readFileSync(DOC, 'utf-8').replace(/\r\n/g, '\n')
const lines = md.split('\n')

/** Section bodies keyed by heading, so an actor's role is read from where it was stated. */
function sections() {
  const out = []
  let cur = null
  for (const l of lines) {
    if (/^#{2,3}\s/.test(l)) {
      if (cur) out.push(cur)
      cur = { heading: l.replace(/^#+\s*/, '').trim(), body: [] }
    } else if (cur) cur.body.push(l)
  }
  if (cur) out.push(cur)
  return out
}

const secs = sections()
const isCompetitor = (h) => /competitor|competencia|landscape|rival/i.test(h) && !/buyer|channel|canal/i.test(h)
const isBuyer      = (h) => /buyer|channel|canal|comprador|alliance|partner/i.test(h)

/** Proper-noun-ish actor names: capitalised words, dotted domains, CamelCase products. */
function actors(text) {
  // Backticked spans are filenames, ids and commands — never company names. Stripping them
  // first removes the whole class: the previous version flagged "Idea Description", lifted out
  // of `Idea Description.md`, and quoted a sentence about documents as evidence about a rival.
  const clean = text.replace(/`[^`]*`/g, ' ').replace(/\b[A-Z][A-Za-z ]+\.md\b/g, ' ')

  const found = new Set()
  const re = /\b([A-Z][A-Za-z0-9]+(?:\.[a-z]{2,4})?(?:\s[A-Z][A-Za-z0-9]+)?)\b/g
  let m
  while ((m = re.exec(clean)) !== null) {
    const name = m[1].trim()
    if (name.length < 4) continue
    // Sentence-initial common words, harness vocabulary and document nouns are not actors.
    if (/^(The|This|That|Their|These|Those|What|When|Where|Which|Market|Phase|Brief|Kind|Value|Grade|Source|Open|Conclusions|Evidence|Direct|Indirect|Switching|Current|Load|Idea|Project|Business|Risk|Legal|Design|Both|Neither|Either|None|Each|Every)\b/.test(name)) continue
    found.add(name)
  }
  return found
}

const compText = secs.filter(s => isCompetitor(s.heading)).map(s => s.body.join('\n')).join('\n')
const buyText  = secs.filter(s => isBuyer(s.heading)).map(s => s.body.join('\n')).join('\n')

if (!compText.trim() || !buyText.trim()) {
  console.log('')
  console.log('SiSaaS — buyer / competitor separation')
  console.log('──────────────────────────────────────────────')
  console.log('  Could not find both a competitor section and a buyer/channel section.')
  console.log('  Nothing to join — not a finding, but this check saw nothing.')
  console.log('')
  process.exit(0)
}

const inComp = actors(compText)
const hits = []

// Per LINE, not per character window. The buyer/channel analysis is a table — one actor per
// row — and a ±260-character window reaches across three neighbouring rows. The first run of
// this check flagged ChatGPT on evidence that belonged to Upwork and ScopeDesk two rows away.
// A finding whose quoted evidence is about a different actor is worse than a missed one.
const buyLines = buyText.split('\n')
for (const name of inComp) {
  for (const line of buyLines) {
    if (!line.includes(name)) continue
    if (!/\b(could buy|would buy|buyer|resell|reseller|embed|channel|distribut|partner)\b/i.test(line)) continue
    // A row that already rules it — "channel, not competitor" — has done the work.
    if (/not a competitor|rather than a competitor|no es competidor|channel, not|not a rival/i.test(line)) break
    // An explicit "No" in a yes/no column is a reasoned exclusion, not an unreconciled overlap.
    if (/\|\s*No\b/.test(line) && !/\|\s*Yes\b/i.test(line)) break
    hits.push({ name, evidence: line.replace(/\s+/g, ' ').trim().slice(0, 150) })
    break
  }
}

console.log('')
console.log('SiSaaS — buyer / competitor separation')
console.log('──────────────────────────────────────────────')
console.log(`Actors in the competitor section:  ${inComp.size}`)
console.log('')

if (hits.length === 0) {
  console.log('✅ No actor is listed as a competitor while also described as a buyer or channel.')
  console.log('')
  process.exit(0)
}

console.log('⚠  ACTOR IN BOTH ROLES, UNRECONCILED')
for (const h of hits) {
  console.log(`  · ${h.name}`)
  console.log(`      …${h.evidence}…`)
}
console.log('')
console.log('  Being both is possible and worth saying out loud. What this flags is that the')
console.log('  document never reconciled it — and counting a channel as a rival loses the route')
console.log('  to market twice: no partnership, and an inflated threat feeding positioning.')
console.log('')
process.exit(1)
