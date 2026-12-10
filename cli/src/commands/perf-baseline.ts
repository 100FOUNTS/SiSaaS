import { Command } from 'commander'
import chalk from 'chalk'
import { readState, writeState } from '../lib/state'

export const perfBaselineCommand = new Command('perf-baseline')
  .description('Record Core Web Vitals + load time baseline (Phase 12) into state.json.perf_baseline')
  .requiredOption('--lcp <ms>', 'Largest Contentful Paint, in milliseconds')
  .requiredOption('--cls <number>', 'Cumulative Layout Shift score')
  .requiredOption('--inp <ms>', 'Interaction to Next Paint, in milliseconds')
  .requiredOption('--load-time <ms>', 'Page load time, in milliseconds')
  .action((opts: { lcp: string; cls: string; inp: string; loadTime: string }) => {
    // Validate BEFORE readState/writeState. `parseFloat('abc')` is NaN, and
    // JSON.stringify(NaN) is null — so one typo used to overwrite the
    // "never measured" sentinel (`perf_baseline: null`) with an object of
    // nulls that every `!== null` reader counted as a recorded baseline. A
    // control must not fail in the direction that spares verification.
    const parsed = {
      lcp_ms: parseFloat(opts.lcp),
      cls: parseFloat(opts.cls),
      inp_ms: parseFloat(opts.inp),
      load_time_ms: parseFloat(opts.loadTime),
    }
    const bad = Object.entries(parsed).filter(([, v]) => !Number.isFinite(v) || v < 0)
    if (bad.length) {
      console.log(chalk.red(`❌ Not a number: ${bad.map(([k]) => k).join(', ')}`))
      console.log(chalk.gray('   All four metrics must be finite, non-negative numbers. Nothing was written.'))
      console.log(chalk.cyan('   Re-run with the measured values, e.g.: sisaas perf-baseline --lcp 1800 --cls 0.05 --inp 120 --load-time 2100'))
      process.exit(1)
    }

    const state = readState()
    state.perf_baseline = parsed

    writeState(state)

    console.log('')
    console.log(chalk.bold('Performance baseline recorded:'))
    console.log(chalk.gray(`  LCP: ${state.perf_baseline.lcp_ms}ms | CLS: ${state.perf_baseline.cls} | INP: ${state.perf_baseline.inp_ms}ms | Load: ${state.perf_baseline.load_time_ms}ms`))
    console.log('')
  })
