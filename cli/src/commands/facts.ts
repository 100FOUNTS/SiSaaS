import { Command } from 'commander'
import chalk from 'chalk'
import { readState, PHASE_ORDER, PhaseId, phaseList } from '../lib/state'
import { Fact, FactsFile, FACT_KINDS, FACTS_AUTHORITY, isFactKind, parseOwner,
         readFacts, writeFacts, factsPath, verifyFacts, isError, factAge,
         missingProvenance } from '../lib/facts'
import { shellArtifact, SHELL_ARTIFACT_ADVICE } from '../lib/shell-artifact'

export const factsCommand = new Command('facts')
  .description(
    'The project fact table — every load-bearing figure with its kind, its unit and what it ' +
    'was derived from, in facts.json.\n' +
    '  DIRECTION: facts.json is AUTHORITATIVE and documents QUOTE it. It never mirrors them.\n' +
    '  A registry kept in parallel with the documents is a second copy somebody has to keep\n' +
    '  true by hand, and the first time somebody forgets it is wrong in the direction that\n' +
    '  reads as fine. So `verify` reports divergence and never resolves it: the fix is to\n' +
    '  correct the document, or to `facts set` a new value because the figure really changed.')

/**
 * The direction, printed where somebody will read it before using the command.
 *
 * A registry that mirrors the documents is a second copy of every number somebody has to keep
 * true by hand, and the first run somebody forgets, it is wrong in the direction that reads as
 * fine. So this one is the source, documents quote it, and `verify` reports divergence rather
 * than resolving it.
 */
const DIRECTION =
  'facts.json is AUTHORITATIVE. Documents quote it; it never mirrors them.\n' +
  '  A phase registers its figures with `facts set` at the moment it rules on them, and writes\n' +
  '  the same values into its documents. When the two disagree, `facts verify` says so — the fix\n' +
  '  is to correct the document, or to `facts set` a new value because the figure really changed.\n' +
  '  Nothing here ever edits a document.'

function emptyFile(): FactsFile {
  return { version: 1, authority: FACTS_AUTHORITY, facts: [] }
}

function kindColor(kind: string): string {
  return kind === 'price' ? chalk.magenta(kind)
       : kind === 'contribution' || kind === 'margin' ? chalk.cyan(kind)
       : kind === 'cost' ? chalk.yellow(kind)
       : chalk.gray(kind)
}

function fmtValue(f: Fact): string {
  const v = typeof f.value === 'number' ? f.value.toLocaleString('en-US') : f.value
  return f.unit ? `${v} ${f.unit}` : String(v)
}

// ── list ─────────────────────────────────────────────────────────────────────

factsCommand
  .command('list')
  .description('Every registered figure, in phase order. This is what documents must quote.')
  .option('--id <id>', 'Show a single fact in full, including what it was derived from')
  .option('--json', 'Machine-readable, for an agent assembling a Brief')
  .action((opts: { id?: string; json?: boolean }) => {
    const file = readFacts()
    if (file === null) {
      console.log('')
      console.log(chalk.yellow(`⚠️  No ${chalk.bold('facts.json')} in this project yet.`))
      console.log(chalk.gray('   Every load-bearing figure still lives only as prose, re-typed by each reader.'))
      console.log(chalk.gray('   Register the first one:'))
      console.log(chalk.gray('     sisaas facts set --id displayed_price --label "Displayed price" \\'))
      console.log(chalk.gray('       --value 614 --kind price --unit AUD --owner refinement --grade ruled'))
      console.log('')
      return
    }

    if (opts.json) {
      const facts = opts.id ? file.facts.filter(f => f.id === opts.id) : file.facts
      console.log(JSON.stringify({ authority: file.authority, facts }, null, 2))
      return
    }

    const state = readState()
    const byId = new Map(file.facts.map(f => [f.id, f]))
    const facts = [...file.facts].sort((a, b) =>
      PHASE_ORDER.indexOf(a.owner_phase) - PHASE_ORDER.indexOf(b.owner_phase) || a.id.localeCompare(b.id))

    if (opts.id) {
      const f = byId.get(opts.id)
      if (!f) {
        console.log(chalk.red(`❌ No fact with id '${opts.id}'`))
        console.log(chalk.gray(`   Known: ${file.facts.map(x => x.id).join(' · ') || '(none)'}`))
        console.log(chalk.cyan('   Every registered figure: sisaas facts list — then re-run with one of those ids.'))
        process.exit(1)
      }
      const age = factAge(state, f, byId)
      console.log('')
      console.log(chalk.bold(`  ${f.id}`) + chalk.gray(`  ${f.label}`))
      console.log(chalk.gray('  ' + '─'.repeat(62)))
      console.log(`  value          ${chalk.bold.white(fmtValue(f))}`)
      console.log(`  kind           ${kindColor(f.kind)}`)
      console.log(`  owner phase    ${f.owner_phase}`)
      console.log(`  evidence       ${f.evidence_grade || chalk.yellow('(none recorded)')}`)
      console.log(`  recorded at    ${f.recorded_at}`)
      console.log(`  derived from   ${f.derived_from.length ? f.derived_from.join(' · ') : chalk.gray('nothing — this is a root figure')}`)
      if (f.aliases?.length) console.log(`  also called    ${f.aliases.join(' · ')}`)
      if (f.note) console.log(`  note           ${f.note}`)
      for (const s of age.staleInputs) {
        console.log(chalk.yellow(`  ⚠ '${s.id}' was recorded ${s.recorded_at.slice(0, 10)}, after this figure — recompute it`))
      }
      console.log('')
      return
    }

    console.log('')
    console.log(chalk.bold(`  Project facts`) + chalk.gray(`  ${facts.length} figure(s) · ${factsPath()}`))
    console.log(chalk.gray('  ' + '─'.repeat(78)))
    let lastPhase: PhaseId | null = null
    for (const f of facts) {
      if (f.owner_phase !== lastPhase) {
        console.log(chalk.gray(`  ${f.owner_phase}`))
        lastPhase = f.owner_phase
      }
      const age = factAge(state, f, byId)
      const flag = age.staleInputs.length > 0 ? chalk.yellow(' ⚠ stale') : ''
      console.log(`    ${chalk.white(f.id.padEnd(24))} ${chalk.bold.white(fmtValue(f).padEnd(22))} ` +
        `${kindColor(f.kind).padEnd(22)} ${chalk.gray(f.evidence_grade)}${flag}`)
      if (f.derived_from.length) console.log(chalk.gray(`      ← ${f.derived_from.join(' · ')}`))
    }
    console.log('')
    console.log(chalk.gray('  ' + DIRECTION.replace(/\n {2}/g, '\n  ')))
    console.log('')
  })

// ── set ──────────────────────────────────────────────────────────────────────

factsCommand
  .command('set')
  .description('Register or update one figure. The registry is the source; documents quote it.')
  .requiredOption('--id <id>', 'Stable slug — what documents and other facts cite')
  .requiredOption('--value <value>', 'The value. A number, or an ISO date for --kind deadline.')
  .requiredOption('--kind <kind>', `What it IS: ${FACT_KINDS.join(' · ')}`)
  .requiredOption('--owner <phase>', `Phase that owns it: ${phaseList()}`)
  .option('--label <text>', 'How it is named in a `## Brief` load-bearing-figures table (defaults to the id)')
  .option('--unit <unit>', 'AUD · USD · hours · stories · percent · … Empty for a bare count.', '')
  .option('--grade <text>', 'Evidence grade, in the phase\'s own vocabulary: T1 · measured · ruled · derived', '')
  .option('--derived-from <ids>', 'Comma-separated fact ids this was computed from', '')
  .option('--alias <text...>', 'Other strings that name this figure in prose')
  .option('--note <text>', 'Anything a reader needs that the fields do not carry')
  .option('--formula <expr>', 'How this is computed, over fact ids: "round(agency_floor * 0.20 * 614, 2)". round/floor/ceil/min/max/abs allowed; round takes optional decimals. Re-executed by `facts verify`')
  .option('--source-url <url>', 'Provenance: where a counted/sampled figure came from')
  .option('--filter <text>', 'Provenance: the category, query or filter applied — what makes the count reproducible')
  .option('--counted-at <date>', 'Provenance: when it was counted')
  .option('--inclusion-criterion <text>', 'Provenance: what counted as a hit, declared before counting')
  .option('--sample <text>', 'Provenance: n and how the draw was made, for a sampled figure')
  .action((opts: {
    id: string; value: string; kind: string; owner: string; label?: string; unit: string
    grade: string; derivedFrom: string; alias?: string[]; note?: string
    formula?: string; sourceUrl?: string; filter?: string; countedAt?: string
    inclusionCriterion?: string; sample?: string
  }) => {
    const state = readState()

    if (!isFactKind(opts.kind)) {
      console.log(chalk.red(`❌ --kind '${opts.kind}' is not one of: ${FACT_KINDS.join(' · ')}`))
      console.log(chalk.gray('   The kind is the whole point: a contribution and a price look identical'))
      console.log(chalk.gray('   without one, which is how US$380.02 of contribution travelled as a price.'))
      console.log(chalk.cyan(`   Re-run with the kind it IS, e.g.: sisaas facts set --id ${opts.id} --value ${opts.value} --kind price …`))
      process.exit(1)
    }
    const artifact = shellArtifact(opts.note, opts.label, opts.formula, opts.filter,
                                   opts.inclusionCriterion, opts.sample, opts.grade)
    if (artifact) {
      console.log(chalk.red(`❌ '${artifact}' in the text you are recording — the shell expanded a variable.`))
      console.log(chalk.gray('   ' + SHELL_ARTIFACT_ADVICE))
      console.log(chalk.cyan(`   Re-run with the text in single quotes, e.g.: sisaas facts set --id ${opts.id} … --note 'A$0.30 per transaction'`))
      process.exit(1)
    }

    const owner = parseOwner(opts.owner)
    if (owner === null) {
      console.log(chalk.red(`❌ --owner '${opts.owner}' — phases are named, not numbered.`))
      console.log(chalk.gray(`   ${phaseList()}`))
      console.log(chalk.cyan(`   Re-run with the owning phase by name: sisaas facts set --id ${opts.id} … --owner <phase>`))
      process.exit(1)
    }

    const raw = opts.value.trim().replace(/,/g, '')
    let value: number | string
    if (opts.kind === 'deadline') {
      if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) {
        console.log(chalk.red(`❌ --kind deadline needs an ISO date (YYYY-MM-DD), got '${opts.value}'`))
        console.log(chalk.cyan(`   Re-run with one, e.g.: sisaas facts set --id ${opts.id} --kind deadline --value 2026-12-31 …`))
        process.exit(1)
      }
      value = raw
    } else {
      const n = Number(raw)
      if (!Number.isFinite(n)) {
        console.log(chalk.red(`❌ --value '${opts.value}' is not a number.`))
        console.log(chalk.gray('   A figure that cannot be compared cannot be verified — put the'))
        console.log(chalk.gray('   qualification in --note and the number in --value.'))
        console.log(chalk.cyan(`   Re-run: sisaas facts set --id ${opts.id} --value <number> --note "<the qualification>" …`))
        process.exit(1)
      }
      value = n
    }

    const file = readFacts() ?? emptyFile()
    const derived = opts.derivedFrom.split(',').map(s => s.trim()).filter(Boolean)
    const known = new Set(file.facts.map(f => f.id))
    const unknown = derived.filter(d => !known.has(d) && d !== opts.id)
    if (unknown.length > 0) {
      console.log(chalk.red(`❌ --derived-from names ${unknown.length} fact(s) that are not registered: ${unknown.join(' · ')}`))
      console.log(chalk.gray('   Register the inputs first. An edge to a figure that does not exist is'))
      console.log(chalk.gray('   the same as no edge at all, and it looks like one that works.'))
      console.log(chalk.cyan(`   Register each input with its own figure first: sisaas facts set --id ${unknown[0]} --value <n> --kind <kind> …`))
      process.exit(1)
    }

    const now = new Date().toISOString()
    const prev = file.facts.find(f => f.id === opts.id) ?? null

    // Provenance is only written when at least one part was given, so an unrelated `facts set`
    // never blanks out a frame someone recorded earlier.
    const provParts = {
      ...(opts.sourceUrl ? { source_url: opts.sourceUrl } : {}),
      ...(opts.filter ? { filter: opts.filter } : {}),
      ...(opts.countedAt ? { counted_at: opts.countedAt } : {}),
      ...(opts.inclusionCriterion ? { inclusion_criterion: opts.inclusionCriterion } : {}),
      ...(opts.sample ? { sample: opts.sample } : {}),
    }
    const prov = Object.keys(provParts).length
      ? { ...(prev?.provenance ?? {}), ...provParts }
      : null
    const fact: Fact = {
      id: opts.id,
      label: opts.label ?? prev?.label ?? opts.id,
      value,
      kind: opts.kind,
      unit: opts.unit || prev?.unit || '',
      owner_phase: owner,
      evidence_grade: opts.grade || prev?.evidence_grade || '',
      derived_from: derived.length ? derived : (opts.derivedFrom === '' ? (prev?.derived_from ?? []) : []),
      recorded_at: now,
      ...(opts.alias?.length ? { aliases: opts.alias } : prev?.aliases ? { aliases: prev.aliases } : {}),
      ...(opts.note ? { note: opts.note } : prev?.note ? { note: prev.note } : {}),
      ...(opts.formula ? { formula: opts.formula } : prev?.formula ? { formula: prev.formula } : {}),
      ...(prov ? { provenance: prov } : prev?.provenance ? { provenance: prev.provenance } : {}),
    }

    file.authority = FACTS_AUTHORITY
    file.facts = [...file.facts.filter(f => f.id !== opts.id), fact]
    writeFacts(file)

    console.log('')
    if (prev) {
      console.log(chalk.green(`✅ ${fact.id} updated`) +
        chalk.gray(`  ${fmtValue(prev)} → `) + chalk.bold.white(fmtValue(fact)))
      if (prev.kind !== fact.kind) {
        console.log(chalk.yellow(`   ⚠ its KIND changed: ${prev.kind} → ${fact.kind}.`))
        console.log(chalk.gray('     A figure that changes category is the failure this table exists to catch —'))
        console.log(chalk.gray('     re-read every document that quotes it before assuming the change is right.'))
      }
    } else {
      console.log(chalk.green(`✅ ${fact.id} registered`) + chalk.gray('  ') + chalk.bold.white(fmtValue(fact)) +
        chalk.gray(` · ${fact.kind} · owned by ${fact.owner_phase}`))
    }

    // Anything derived FROM this fact is now older than one of its inputs. Saying so at the
    // moment of the edit is the cheap half of the staleness edge — `verify` is the backstop.
    const dependents = file.facts.filter(f => f.derived_from.includes(fact.id) && f.id !== fact.id)
    if (dependents.length > 0) {
      console.log('')
      console.log(chalk.yellow(`   ⚠ ${dependents.length} figure(s) were derived from this one and are now stale:`))
      for (const d of dependents) console.log(chalk.gray(`     ${d.id}  (recorded ${d.recorded_at.slice(0, 10)}, owned by ${d.owner_phase})`))
      console.log(chalk.gray('     Recompute them, or `facts verify` will keep reporting it.'))
    }

    // Every provenance field still missing, named here at the write instead of one per
    // `facts verify` round-trip. `verify` remains the backstop and the thing that fails a run.
    const owed = missingProvenance(fact)
    if (owed.length > 0 && !fact.provenance?.unavailable_reason) {
      console.log('')
      console.log(chalk.yellow(`   ⚠ '${fact.evidence_grade || fact.kind}' is a first-hand claim about the world and still owes: ${owed.join(', ')}`))
      console.log(chalk.gray(`     ${owed.map(k => '--' + k.replace(/_/g, '-')).join(' ')}   (or --note the reason it cannot be reconstructed)`))
      console.log(chalk.gray('     `facts verify` fails on this — all of them are listed now so it takes one pass, not one per field.'))
    }

    const reopened = state.gates[owner] !== 'approved'
    if (reopened) {
      console.log(chalk.gray(`   (${owner}'s gate is ${state.gates[owner] ?? 'unknown'} — this figure is not signed by anyone yet)`))
    }
    console.log('')
  })

// ── verify ───────────────────────────────────────────────────────────────────

factsCommand
  .command('verify')
  .description(
    'Check the registry against itself and against every document that quotes it: stale ' +
    'derivations, values quoted differently, and figures whose declared kind is not the one ' +
    'the registry gives them.')
  .option('--json', 'Machine-readable findings')
  .action((opts: { json?: boolean }) => {
    const state = readState()
    const file = readFacts()

    if (file === null) {
      if (opts.json) { console.log(JSON.stringify({ registry: null, findings: [] }, null, 2)); return }
      console.log('')
      console.log(chalk.yellow('⚠️  No facts.json — there is no registry to verify against.'))
      console.log(chalk.gray('   This is not a pass. It means every figure in this project is still'))
      console.log(chalk.gray('   prose that each consumer re-types, which is the state the table exists'))
      console.log(chalk.gray('   to leave. Start with `sisaas facts set`.'))
      console.log('')
      return
    }

    const res = verifyFacts(state)
    const errors = res.findings.filter(isError)
    const warns = res.findings.filter(f => !isError(f))

    if (opts.json) {
      console.log(JSON.stringify({ ...res, errors: errors.length, warnings: warns.length }, null, 2))
      // stderr, so the JSON on stdout stays one parseable document.
      if (errors.length > 0) console.error(`facts verify: ${errors.length} error(s) — correct the document that quotes the figure, or register the new value: sisaas facts set --id <id> --value <n> …`)
      process.exit(errors.length > 0 ? 1 : 0)
    }

    console.log('')
    console.log(chalk.bold('SiSaaS — Fact table verification'))
    console.log(chalk.gray('─'.repeat(70)))
    console.log(chalk.gray(`${file.facts.length} fact(s) · ${res.docsScanned} document(s) scanned · ` +
      `${res.quotesChecked} quote(s) checked`))

    // ── Scope, treated as a result and not as trivia (CATEDRA §125) ─────────────────
    //
    // "No findings" and "no subjects" print identically and mean opposite things. This check
    // ran for months over a project where `briefRows` parsed zero rows — the Brief tables used
    // a column layout it skipped — so the structured value check and the KIND check verified
    // nothing while the command reported "✅ every quoted figure matches the registry", which
    // was true and empty. The symptom was on screen the whole time: 9 quotes checked across 28
    // documents. Nobody reads a number that is not accused of anything.
    //
    // So a suspicious scope is now stated in the verdict's own voice, before the verdict.
    const expectedQuotes = file.facts.length > 0 && res.docsScanned > 0
    if (expectedQuotes && res.quotesChecked === 0) {
      console.log('')
      console.log(chalk.red('  ⛔ ZERO quotes checked, with facts registered and documents present.'))
      console.log(chalk.gray('     Nothing below was verified. A registry nothing quotes, a naming mismatch'))
      console.log(chalk.gray('     between labels and prose, or a parser reading a shape the documents do not'))
      console.log(chalk.gray('     use — the last one is what happened before, and it reported success.'))
    } else if (expectedQuotes && res.quotesChecked < res.docsScanned / 2) {
      console.log('')
      console.log(chalk.yellow(`  ⚠  Thin coverage: ${res.quotesChecked} quote(s) over ${res.docsScanned} documents.`))
      console.log(chalk.gray('     Fewer checked quotes than half the documents usually means figures are'))
      console.log(chalk.gray('     named differently in prose than in the registry — add aliases, or check'))
      console.log(chalk.gray('     that Brief tables carry a `Figure` column.'))
    }

    if (errors.length > 0) {
      console.log('')
      for (const f of errors) {
        console.log(chalk.red(`  ✗ ${f.factId}`) + chalk.gray(`  ${f.where}`))
        console.log(`      ${f.message}`)
      }
    }

    if (warns.length > 0) {
      console.log('')
      console.log(chalk.gray('  Warnings (not failures — they need a reader, not a fix):'))
      for (const f of warns) {
        console.log(chalk.yellow(`  ⚠ ${f.factId}`) + chalk.gray(`  ${f.where}`))
        console.log(chalk.gray(`      ${f.message}`))
      }
    }

    console.log('')
    console.log(chalk.gray('─'.repeat(70)))
    if (errors.length === 0) {
      console.log(chalk.green(`✅ Every quoted figure matches the registry` +
        (warns.length ? chalk.gray(`  (${warns.length} warning(s) above)`) : '')))
    } else {
      console.log(chalk.yellow(`⚠️  ${errors.length} contradiction(s) between the registry and the documents`))
      console.log('')
      console.log(chalk.gray('The registry is the source. A mismatch is a document to correct, or a'))
      console.log(chalk.gray('`sisaas facts set` to run because the figure genuinely changed. It is never'))
      console.log(chalk.gray('resolved by editing the registry to match whatever a document happens to say.'))
    }
    console.log('')
    console.log(chalk.gray('What this cannot see: a number in a sentence carries no type, so the kind'))
    console.log(chalk.gray('check only reaches figures quoted in a `## Brief` load-bearing-figures table,'))
    console.log(chalk.gray('where a consumer declares what it thinks the number is. Prose is checked for'))
    console.log(chalk.gray('its value only — which is exactly how a contribution once travelled as a price.'))
    console.log('')
    process.exit(errors.length > 0 ? 1 : 0)
  })
