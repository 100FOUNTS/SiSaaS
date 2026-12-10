import { Command } from 'commander'
import chalk from 'chalk'
import { readState, writeState, parsePhaseArg, legacyHint, phaseList,
         DEFAULT_TOKEN_BASELINE, COST_WARN_RATIO, PHASE_ORDER, type SiSaaSState } from '../lib/state'
import { costReport, ratioLabel, formatTokens, formatStoryTokens, storyTokens } from '../lib/cost'

function printStoryCosts(state: SiSaaSState) {
  if (PHASE_ORDER.indexOf(state.current_phase) < PHASE_ORDER.indexOf('implementation')) return

  console.log('')
  console.log(chalk.bold('Tokens per story'))
  const rows = Object.entries(state.token_usage_by_story ?? {}).filter(([id]) => id !== '_unattributed')
  for (const [id, tokens] of rows) {
    console.log(`  ${id.padEnd(14)} ${formatStoryTokens(tokens)}`)
  }
  const unattributed = storyTokens(state, '_unattributed') ?? 0
  if (unattributed > 0) {
    console.log(`  ${'Unattributed'.padEnd(14)} ${formatStoryTokens(unattributed)}`)
  } else if (rows.length === 0) {
    console.log(chalk.gray('  No story token usage recorded yet.'))
  }
}

export const costCommand = new Command('cost')
  .description(
    'Compare measured token cost per phase against its baseline. ' +
    'The baseline is what the phase cost on the run it was measured on — a phase running well ' +
    'over it is a cost regression somebody should have seen. Warns, never blocks.')
  .option('--set-baseline <phase>', 'Record a new baseline for one phase (requires --tokens)')
  .option('--tokens <n>', 'Tokens, for --set-baseline. Accepts 473000 or 473k.')
  .option('--from-measured', 'Adopt this project\'s measured usage as the baseline for every phase that ran')
  .action((opts: { setBaseline?: string; tokens?: string; fromMeasured?: boolean }) => {
    const state = readState()

    // ── Writing a baseline ────────────────────────────────────────────────────
    if (opts.fromMeasured) {
      const { rows } = costReport(state)
      if (rows.length === 0) {
        console.log('')
        console.log(chalk.yellow('⚠️  No measured usage yet — there is nothing to adopt as a baseline.'))
        console.log('')
        return
      }
      state.token_baseline = { ...state.token_baseline }
      for (const r of rows) state.token_baseline[r.phase] = r.used
      // Stamped so the "these predate the counter fix" warning stops firing. Adopting measured
      // usage IS the re-measurement, so the stamp belongs here and only here.
      state.token_baseline_remeasured_at = new Date().toISOString()
      writeState(state)
      console.log('')
      console.log(chalk.green(`✅ Baseline set from this project's measured usage — ${rows.length} phase(s)`))
      for (const r of rows) console.log(chalk.gray(`   ${r.phase.padEnd(14)} ${formatTokens(r.used)} tokens`))
      console.log(chalk.gray('   The harness defaults it replaced came from one project; this one is yours.'))
      console.log('')
      return
    }

    if (opts.setBaseline) {
      const phase = parsePhaseArg(opts.setBaseline)
      if (phase === null) {
        console.log(chalk.red(`❌ '--set-baseline ${opts.setBaseline}' — phases are named, not numbered.`))
        const hint = legacyHint(opts.setBaseline)
        if (hint) console.log(chalk.yellow(`   Did you mean: ${hint}`))
        else console.log(chalk.gray(`   ${phaseList()}`))
        console.log(chalk.cyan(`   Re-run with the phase by name: sisaas cost --set-baseline ${hint ?? '<phase>'} --tokens ${opts.tokens ?? '<n>'}`))
        process.exit(1)
      }
      if (!opts.tokens) {
        console.log(chalk.red('❌ --set-baseline needs --tokens <n>'))
        console.log(chalk.cyan(`   Re-run with it: sisaas cost --set-baseline ${phase} --tokens <n>   (473000 or 473k)`))
        process.exit(1)
      }
      const raw = opts.tokens.trim().toLowerCase()
      const n = /k$/.test(raw) ? Number(raw.slice(0, -1)) * 1000 : Number(raw)
      if (!Number.isFinite(n) || n <= 0) {
        console.log(chalk.red(`❌ --tokens '${opts.tokens}' is not a positive number`))
        console.log(chalk.cyan(`   Re-run with one, e.g.: sisaas cost --set-baseline ${phase} --tokens 473k`))
        process.exit(1)
      }
      const before = state.token_baseline[phase as string] ?? null
      state.token_baseline = { ...state.token_baseline, [phase as string]: n }
      writeState(state)
      console.log('')
      console.log(chalk.green(`✅ Baseline for ${phase}: ${formatTokens(n)} tokens`) +
        (before !== null ? chalk.gray(`  (was ${formatTokens(before)})`) : ''))
      console.log('')
      return
    }

    // ── Reading ───────────────────────────────────────────────────────────────
    const rep = costReport(state)

    console.log('')
    console.log(chalk.bold('SiSaaS — Cost against baseline'))
    console.log(chalk.gray('─'.repeat(64)))

    // Any baseline recorded before 2026-08-13 was measured by a counter that summed
    // `cache_read_input_tokens` — the cached prefix re-read every turn. Those numbers grew with
    // conversation length, not with work: one phase read 3,966,897 against a subagent that
    // spent 45,794. The counter is fixed; the OLD BASELINES ARE NOT COMPARABLE TO IT, and a
    // comparison that silently mixes the two units is worse than no comparison at all.
    const stale = Object.entries(state.token_baseline ?? {})
      .filter(([, n]) => typeof n === 'number' && n > 0).length > 0
    if (stale && !state.token_baseline_remeasured_at) {
      console.log('')
      console.log(chalk.yellow('  ⚠  Baselines predate the 2026-08-13 counter fix and are NOT comparable.'))
      console.log(chalk.gray('     They were measured while cache reads were summed, so they carry a different'))
      console.log(chalk.gray('     unit: transcript length rather than work done. Re-measure before trusting a'))
      console.log(chalk.gray('     delta — `sisaas cost --from-measured` once a phase has run under the new counter.'))
    }

    if (rep.rows.length === 0 && rep.unattributed.length === 0) {
      console.log('')
      console.log(chalk.gray('  No token usage recorded yet.'))
      console.log(chalk.gray('  `.claude/hooks/track-token-usage.js` writes it after each write/bash tool call.'))
      console.log('')
      console.log(chalk.gray('  Baselines currently in effect:'))
      for (const [p, n] of Object.entries(state.token_baseline ?? {})) {
        const seeded = DEFAULT_TOKEN_BASELINE[p] === n
        console.log(chalk.gray(`    ${p.padEnd(14)} ${formatTokens(n).padStart(9)}`) +
          (seeded ? chalk.gray('  (harness default — measured on another project)') : ''))
      }
      printStoryCosts(state)
      console.log('')
      return
    }

    console.log('')
    console.log(chalk.gray(`  ${'phase'.padEnd(14)} ${'used'.padStart(10)} ${'baseline'.padStart(10)}   ratio`))
    for (const r of rep.rows) {
      const ratio = r.ratio === null
        ? chalk.gray('no baseline')
        : r.over ? chalk.yellow(ratioLabel(r.ratio)) : chalk.green(ratioLabel(r.ratio))
      console.log(`  ${chalk.cyan(r.phase.padEnd(14))} ${formatTokens(r.used).padStart(10)} ` +
        `${(r.baseline === null ? '—' : formatTokens(r.baseline)).padStart(10)}   ${ratio}`)
    }

    if (rep.unattributed.length > 0) {
      console.log('')
      for (const u of rep.unattributed) {
        console.log(chalk.gray(`  ${u.key.padEnd(14)} ${formatTokens(u.used).padStart(10)}`) +
          chalk.yellow('   ← not attributable to a phase'))
      }
    }

    console.log('')
    const totalBaselineLabel = rep.totalBaseline > 0 ? formatTokens(rep.totalBaseline) : '—'
    console.log(`  ${chalk.bold('total'.padEnd(14))} ${chalk.bold(formatTokens(rep.totalUsed).padStart(10))} ` +
      `${totalBaselineLabel.padStart(10)}`)

    const over = rep.rows.filter(r => r.over)
    console.log('')
    if (over.length === 0) {
      console.log(chalk.green(`  ✓ No phase is at or over ${COST_WARN_RATIO}× its baseline`))
    } else {
      for (const r of over) {
        console.log(chalk.yellow(`  ⚠ ${r.phase} cost ${ratioLabel(r.ratio as number)} its baseline`) +
          chalk.gray(` — ${formatTokens(r.used)} against ${formatTokens(r.baseline as number)}`))
      }
      console.log('')
      console.log(chalk.gray('  Over baseline is not automatically wrong: a phase that re-ran after a'))
      console.log(chalk.gray('  correction pays twice for the same reading. What it must not be is'))
      console.log(chalk.gray('  unnoticed. If the new cost is the real one, adopt it:'))
      console.log(chalk.gray(`    sisaas cost --set-baseline ${over[0].phase} --tokens ${over[0].used}`))
    }
    printStoryCosts(state)
    console.log('')
  })
