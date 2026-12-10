import { Command } from 'commander'
import chalk from 'chalk'
import { existsSync, readFileSync } from 'fs'
import { readState, writeState } from '../lib/state'
import { statePath } from '../lib/layout'

export const keysCommand = new Command('keys')
  .description('Track API key availability for this project')

keysCommand
  .command('missing')
  .description('Register an API key as not yet available — the project will continue without it')
  .argument('<key>', 'Key name (e.g. STRIPE_SECRET_KEY, ANTHROPIC_API_KEY, RESEND_API_KEY)')
  .action((key: string) => {
    const state = readState()
    state.missing_keys[key] = 'missing'
    writeState(state)
    console.log(chalk.yellow(`⬛ Registered as missing: ${key}`))
    console.log(chalk.gray('   The leader agent will continue and flag this where needed.'))
  })

keysCommand
  .command('available')
  .description('Mark a previously missing API key as now available')
  .argument('<key>', 'Key name')
  .action((key: string) => {
    const state = readState()
    state.missing_keys[key] = 'available'
    writeState(state)
    console.log(chalk.green(`✅ Marked as available: ${key}`))
  })

keysCommand
  .command('list')
  .description('List all tracked API keys and their status')
  .action(() => {
    const state = readState()
    const keys = Object.entries(state.missing_keys)
    if (keys.length === 0) {
      console.log(chalk.gray('No API keys tracked. All keys are assumed available.'))
    } else {
      console.log(chalk.bold('API Keys:'))
      for (const [key, status] of keys) {
        const icon = status === 'available' ? chalk.green('✅') : chalk.yellow('⬛')
        console.log(`  ${icon} ${key}`)
      }
      console.log('')
      const missing = keys.filter(([, s]) => s === 'missing').length
      if (missing > 0) {
        console.log(chalk.yellow(`${missing} key(s) missing — features requiring them will be skipped or deferred.`))
      }
    }
  })

// ── keys check — "is this key configured?" without the value ever leaving the file ────────────
//
// `hooks/check-secret-read.js` refuses `cat .env.local`, a Read of `~/.aws/credentials`, a bare
// `env`, a `grep -r` that sweeps env files — and every refusal names THIS command as the way out.
// gentle-ai's permissions overlay (2026-10-04) denies `Read(.env)` and stops there: the agent that
// needs to know whether STRIPE_SECRET_KEY is configured has no in-band answer, so it reaches for
// `cat`. A guard whose only way out is "ask the founder" gets switched off; one whose way out is a
// command that answers the real question without the value does not need to be.
//
// So the property is not "it works" but "it works AND nothing derived from a value is printed":
// no value, no prefix, no suffix, no length. The only things that leave a file are NAMES and one of
// three words. scripts/check-keys-check.js plants unique strings and asserts every slice of them is
// absent from stdout and stderr.
//
// Deliberately NOT readState(): it exits when there is no state.json, and the question "is this key
// configured?" is asked in repositories that are not SiSaaS projects too.

const DEFAULT_ENV_FILES = ['.env.local', '.env', '.env.development.local', '.env.development',
  '.env.production.local', '.env.production', '.env.test']

type KeyState = 'set' | 'empty' | 'absent'

interface DotenvScan {
  keys: Map<string, 'set' | 'empty'>
  /** the file is a private key, not a dotenv file — nothing in it is a name */
  privateKey: boolean
  /** lines that were neither blank, a comment, a section header nor NAME=value — counted, never shown */
  skipped: number
}

/**
 * A NAME that is safe to print. A line only LOOKS like `NAME=value` when a value spills out of
 * its quotes — a PEM body line ends in `=` padding, a pasted JWT or Stripe key is one long word.
 * Printing the "name" of such a line prints part of a secret, so a long token that mixes upper
 * case, lower case and digits is treated as a value fragment and skipped (env names are
 * SCREAMING_SNAKE or lower_snake; base64 is neither).
 *
 * R4-15 / R1-18 (2026-10-05): the mixed-case rule let an all-lowercase continuation through — a hex
 * digest line or a lowercase key body ending in `=` printed as a "name". So: a name is only
 * `[A-Za-z_][A-Za-z0-9_]*` (no `.`/`-`: a base64 or URL fragment carries those, an env name never
 * does), and a long single word with digits and NO underscore (`f3a9…`, `plantedbody0123…`) is a
 * value fragment too. A real env name of that shape is rare; skipping one costs a "skipped" count,
 * printing a fragment costs a leaked secret.
 */
function printableName(name: string): boolean {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)) return false
  const mixed = /[a-z]/.test(name) && /[A-Z]/.test(name) && /[0-9]/.test(name)
  if (mixed && name.length >= 20) return false
  return !(!name.includes('_') && /[0-9]/.test(name) && name.length >= 16)
}

/** Index of the closing quote in `s`, honouring `\"` inside double quotes; -1 if it is not here. */
function closingQuote(s: string, q: string): number {
  for (let i = 0; i < s.length; i++) {
    if (q === '"' && s[i] === '\\') { i++; continue }
    if (s[i] === q) return i
  }
  return -1
}

/**
 * dotenv, tolerantly: `NAME=value`, `export NAME=value`, single / double / backtick quotes
 * (multi-line when the quote does not close on its line — a PEM key stored in .env does exactly
 * that), `#` comments, blank lines, CRLF, a BOM, and INI section headers with `name = value`
 * (an AWS credentials file answers the same question). Only the STATE of each value is kept.
 */
function scanDotenv(text: string): DotenvScan {
  const keys = new Map<string, 'set' | 'empty'>()
  let skipped = 0
  // A BOM is not part of the first name. Spelled as a char code on purpose: an escape typed through
  // a tool that JSON-decodes its parameters became a literal, invisible U+FEFF on this very line.
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (/^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(t)) return { keys: new Map(), privateKey: true, skipped: 0 }
    if (!t || t.startsWith('#') || /^\[[^\]]*\]$/.test(t)) continue
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(t)
    if (!m) { skipped++; continue }
    const rest = m[2]
    let value: string
    const q = rest[0]
    if (q === '"' || q === "'" || q === '`') {
      let body = rest.slice(1)
      let close = closingQuote(body, q)
      while (close < 0 && i + 1 < lines.length) {
        i++
        body += '\n' + lines[i]
        close = closingQuote(body, q)
      }
      value = close < 0 ? body : body.slice(0, close)
    } else {
      value = rest.replace(/\s+#.*$/, '').trim()
      if (value.startsWith('#')) value = ''          // `NAME= # the founder fills this in`
      // R4-15: an UNQUOTED PEM (`KEY=-----BEGIN …`) continues on the next lines, and those lines end
      // in `=` padding — read them as value up to `-----END`, never as `name=` lines of their own.
      if (/^-----BEGIN /.test(value) && !/-----END /.test(value)) {
        while (i + 1 < lines.length) { i++; if (/-----END /.test(lines[i])) break }
      }
    }
    if (!printableName(m[1])) { skipped++; continue }
    keys.set(m[1], value.length > 0 ? 'set' : 'empty')
  }
  return { keys, privateKey: false, skipped }
}

interface Source {
  label: string
  kind: 'file' | 'env'
  found: boolean
  privateKey?: boolean
  scan?: DotenvScan
}

function readSource(label: string): Source {
  if (!existsSync(label)) return { label, kind: 'file', found: false }
  let text: string
  try { text = readFileSync(label, 'utf-8') } catch { return { label, kind: 'file', found: false } }
  const scan = scanDotenv(text)
  return { label, kind: 'file', found: true, privateKey: scan.privateKey, scan }
}

function stateOf(src: Source, name: string): KeyState {
  if (src.kind === 'env') {
    const v = process.env[name]
    return v === undefined ? 'absent' : v.length > 0 ? 'set' : 'empty'
  }
  if (!src.found || !src.scan) return 'absent'
  return src.scan.keys.get(name) ?? 'absent'
}

/** The project's own record of keys it was told are missing — read raw, never via readState(). */
function recordedMissing(): Record<string, string> {
  try {
    if (!existsSync(statePath())) return {}
    const raw = JSON.parse(readFileSync(statePath(), 'utf-8')) as { missing_keys?: Record<string, string> }
    return raw && typeof raw.missing_keys === 'object' && raw.missing_keys ? raw.missing_keys : {}
  } catch { return {} }
}

const paint = (s: KeyState) => s === 'set' ? chalk.green(s) : s === 'empty' ? chalk.yellow(s) : chalk.gray(s)

keysCommand
  .command('check')
  .description('Is a key configured? set / empty / absent per source — never the value (names only without arguments)')
  .argument('[names...]', 'variable names to check, e.g. STRIPE_SECRET_KEY')
  .option('--file <path>', 'dotenv file to read (repeatable); default: .env.local, .env, .env.development[.local], .env.production[.local], .env.test in this directory', (v: string, prev: string[]) => prev.concat([v]), [] as string[])
  .option('--env', 'also check the process environment (requires names)')
  .option('--json', 'machine-readable output')
  .action((names: string[], opts: { file: string[]; env?: boolean; json?: boolean }) => {
    // Listing the whole environment would print every variable NAME on the machine, and "which
    // secrets does this shell carry" is not a question any agent needs answered.
    if (opts.env && names.length === 0) {
      const msg = 'name the variables to check; listing the whole environment is not offered'
      if (opts.json) console.log(JSON.stringify({ contract: 'sisaas.keys-check/v1', error: msg }))
      else {
        console.log(chalk.red(`❌ ${msg}.`))
        console.log(chalk.gray('   sisaas keys check STRIPE_SECRET_KEY OPENAI_API_KEY --env'))
      }
      process.exitCode = 1
      return
    }

    const labels = opts.file.length > 0 ? opts.file : DEFAULT_ENV_FILES.filter(f => existsSync(f))
    const sources: Source[] = labels.map(readSource)
    if (opts.env) sources.push({ label: 'environment', kind: 'env', found: true })
    const width = Math.max(12, ...sources.map(s => s.label.length)) + 2

    // ── Names only ──────────────────────────────────────────────────────────────────────────
    if (names.length === 0) {
      const files = sources.filter(s => s.found && !s.privateKey)
      if (opts.json) {
        const listing: Record<string, Record<string, string>> = {}
        for (const s of files) listing[s.label] = Object.fromEntries(s.scan!.keys)
        console.log(JSON.stringify({
          contract: 'sisaas.keys-check/v1',
          sources: sources.map(s => ({ source: s.label, kind: s.kind, found: s.found, private_key: !!s.privateKey })),
          listing,
        }, null, 2))
        // stderr: stdout stays one JSON document.
        if (files.length === 0) console.error('keys check: no readable dotenv file — point at one: sisaas keys check --file <path> --json')
        process.exitCode = files.length > 0 ? 0 : 1
        return
      }
      if (sources.length === 0) {
        console.log(chalk.yellow(`No env file here (${DEFAULT_ENV_FILES.join(', ')}).`))
        console.log(chalk.gray('   Point at one:  sisaas keys check --file <path>'))
        process.exitCode = 1
        return
      }
      console.log(chalk.bold('Variable names per file — values are never read into this output'))
      for (const s of sources) {
        console.log('')
        if (!s.found) { console.log(`${s.label}  ${chalk.gray('(file not found)')}`); continue }
        if (s.privateKey) { console.log(`${s.label}  ${chalk.yellow('— a private key, not a dotenv file: nothing listed')}`); continue }
        console.log(chalk.bold(s.label))
        const keys = [...s.scan!.keys.entries()]
        if (keys.length === 0) console.log(chalk.gray('  (no NAME=value lines)'))
        const w = Math.max(...keys.map(([k]) => k.length), 8) + 2
        for (const [k, st] of keys) console.log(`  ${k.padEnd(w)}${paint(st)}`)
        if (s.scan!.skipped > 0) console.log(chalk.gray(`  ${s.scan!.skipped} line(s) not shown — not NAME=value, or shaped like a value rather than a name`))
      }
      console.log('')
      if (files.length === 0) console.log(chalk.gray('   No readable dotenv file among these. Point at one:  sisaas keys check --file <path>'))
      process.exitCode = files.length > 0 ? 0 : 1
      return
    }

    // ── Named keys ──────────────────────────────────────────────────────────────────────────
    const missing = recordedMissing()
    const results = names.map(name => {
      const status: Record<string, KeyState> = {}
      for (const s of sources) status[s.label] = stateOf(s, name)
      const set = Object.values(status).includes('set')
      return { name, status, set }
    })
    const hints = results.filter(r => r.set && missing[r.name] === 'missing').map(r => `sisaas keys available ${r.name}`)
    const ok = results.every(r => r.set)

    if (opts.json) {
      console.log(JSON.stringify({
        contract: 'sisaas.keys-check/v1',
        sources: sources.map(s => ({ source: s.label, kind: s.kind, found: s.found, private_key: !!s.privateKey })),
        keys: results,
        ok,
        hints,
      }, null, 2))
      // stderr: stdout stays one JSON document.
      if (!ok) console.error(`keys check: not set — ${results.filter(r => !r.set).map(r => r.name).join(', ')}. The value is the operator's to add; or record that the project continues without it: sisaas keys missing <NAME>`)
      process.exitCode = ok ? 0 : 1
      return
    }

    console.log(chalk.bold('set / empty / absent per source — values are never read into this output'))
    if (sources.length === 0) {
      console.log('')
      console.log(chalk.yellow(`No source to check: no env file here (${DEFAULT_ENV_FILES.join(', ')}).`))
      console.log(chalk.gray('   Point at one with --file <path>, or add --env to check the process environment.'))
    }
    for (const r of results) {
      console.log('')
      console.log(chalk.bold(r.name))
      for (const s of sources) {
        const note = !s.found ? chalk.gray('  (file not found)') : s.privateKey ? chalk.gray('  (a private key, not a dotenv file)') : ''
        console.log(`  ${s.label.padEnd(width)}${paint(r.status[s.label])}${note}`)
      }
    }
    console.log('')
    for (const r of results) {
      console.log(r.set ? chalk.green(`✅ ${r.name} is set`) : chalk.red(`❌ ${r.name} is not set in any source checked`))
    }
    // The project still says the key is missing while a source says it is set. The record is
    // what the leader reads to decide what to skip; the file is what the code reads at runtime.
    for (const h of hints) {
      console.log('')
      console.log(chalk.cyan(`ℹ  ${h.split(' ').pop()} is set, but this project still records it as missing. Update the record:`))
      console.log(chalk.cyan(`     ${h}`))
    }
    const unset = results.filter(r => !r.set).map(r => r.name)
    if (unset.length) {
      console.log('')
      console.log(chalk.gray('   The value is the operator\'s to put in the env file — never an agent\'s. Or record that the'))
      console.log(chalk.gray(`   project continues without it (the leader then skips what needs it): sisaas keys missing ${unset[0]}`))
    }
    console.log('')
    process.exitCode = ok ? 0 : 1
  })
