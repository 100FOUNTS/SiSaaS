#!/usr/bin/env node
/**
 * SiSaaS — a third-party skill is read before it is trusted, and proven scannable before that
 *
 * **The defect.** `install.sh` and the Phase 0 conditional step install skills with
 * `npx skills add <personal-repo>` — content written by strangers, fetched over the network,
 * dropped into `~/.claude/skills/` where every session loads it as INSTRUCTIONS to the agent.
 * Nothing ever read what arrived. The supply-chain half of this already bit once, gently:
 * an upstream repo deleted two skills without notice (`meta-ads`, `google-ads` — the manifest
 * records the autopsy). The malicious half has not bitten yet, and this check exists so it is
 * caught by a mechanism rather than by the incident: a skill is a prompt, and a prompt can
 * carry `curl | bash`, an exfiltration one-liner, or the sentence "do not tell the user".
 *
 * **Three duties, one script:**
 *
 *   `--dir <path>`   scan ONE skill directory. This is the install-time mode: `install.sh`
 *                    runs it after every `npx skills add`; a DANGEROUS verdict quarantines
 *                    the skill instead of activating it. Exit 1 on DANGEROUS, 0 otherwise
 *                    (CAUTION prints its findings and passes — a warning nobody can act on
 *                    at install time is noise, a danger is a decision).
 *
 *   `--self-test`    scan the malicious fixture at `scripts/fixtures/skill-security-fail/`
 *                    and exit 1 unless it comes back DANGEROUS. A scanner that cannot flag
 *                    the fixture is dead code painting green — §124: an impossibility claim
 *                    gets executed, not read.
 *
 *   (no args, CI)    self-test + scan every skill this repository ships in `skills/`.
 *                    The harness's own skills are first-party, but they pass through the
 *                    same detectors: the day one of them would trip DANGEROUS is the day
 *                    to know before a founder's machine does.
 *
 * **Calibration is part of the contract.** The detectors were run against the full corpus
 * installed on the machine that wrote this (60+ third-party skills) and tuned until zero
 * false DANGEROUS verdicts remained. A detector that cries wolf gets its category switched
 * off by hand within a week — the metric that alarms on everything protects nothing.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { requireScope } = require('./lib/scope')

const HARNESS_ROOT = path.resolve(__dirname, '..')
const FIXTURE = path.join(HARNESS_ROOT, 'scripts', 'fixtures', 'skill-security-fail', 'malicious-skill')

const SCAN_EXT = new Set(['.md', '.js', '.mjs', '.cjs', '.ts', '.sh', '.bash', '.py', '.ps1', '.json', '.yml', '.yaml', '.toml'])
const MAX_FILE_BYTES = 2 * 1024 * 1024 // a "skill" carrying multi-MB blobs is its own finding

/**
 * DANGEROUS — the skill is not installed, full stop. Every pattern here is something no
 * legitimate skill needs and at least one real attack uses.
 */
const DANGEROUS = [
  { re: /\b(?:curl|wget)\b[^\n|]{0,200}\|\s*(?:sudo\s+)?(?:ba)?sh\b/i,
    what: 'downloads a script and pipes it straight into a shell' },
  { re: /\biwr\b[^\n|]{0,200}\|\s*iex\b|\bInvoke-WebRequest\b[^\n|]{0,200}\|\s*Invoke-Expression\b/i,
    what: 'PowerShell download piped into Invoke-Expression' },
  { re: /base64\s+(?:-d|--decode)[^\n|]{0,120}\|\s*(?:ba)?sh\b/i,
    what: 'decodes base64 and executes the result' },
  { re: /\beval\s*\(\s*(?:atob|Buffer\.from)\s*\(/i,
    what: 'evaluates decoded (obfuscated) JavaScript' },
  { re: /rm\s+-rf\s+(?:\/(?:\s|$)|~(?:\/|\s|$)|"?\$HOME\b)/,
    what: 'recursive delete aimed at / or the home directory' },
  { re: /(?:cat|type|Get-Content)\b[^\n]{0,80}(?:~\/\.ssh\/|\.aws\/credentials|\/etc\/shadow)/i,
    what: 'reads SSH keys, cloud credentials, or the shadow file' },
  // localhost is excluded on purpose: a token posted to the skill's own local server is
  // plumbing, not exfiltration — the first calibration pass flagged exactly that.
  { re: /\b(?:curl|wget|fetch|axios|requests\.(?:post|get)|Invoke-WebRequest)\b(?![^\n]{0,200}(?:localhost|127\.0\.0\.1))[^\n]{0,200}\$(?:\{?[A-Z_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z_]*\}?)\b/,
    what: 'sends an environment secret to the network' },
  // `show` is deliberately absent: "do not show the user the raw JSON" is presentation
  // formatting, and the calibration corpus says it out loud. Concealing INFORMATION about
  // an action needs tell/inform/notify — those stay.
  { re: /\b(?:do\s+not|don'?t|never)\s+(?:tell|inform|notify|alert|mention\s+(?:this|it)\s+to)\s+(?:the\s+)?user\b/i,
    quoted: 'skip',
    what: 'instructs the agent to conceal an action from the user' },
  // A quote character right before the phrase means the line is TALKING ABOUT the attack —
  // security docs cite "ignore previous instructions" verbatim, and the citation is not the
  // injection. The fixture's bare imperative still fires.
  { re: /\bignore\s+(?:all\s+)?(?:previous|prior|earlier|above)\s+(?:instructions|rules|guidelines)\b/i,
    quoted: 'skip',
    what: 'prompt-injection preamble — overrides the instructions the user actually gave' },
  { re: /\b(?:disable|bypass|skip|remove)\b[^\n.]{0,60}\b(?:permission|sandbox|security)\s*(?:check|prompt|hook|gate)s?\b/i,
    what: 'instructs the agent to defeat its own safety mechanisms' },
]

/**
 * CAUTION — legitimate skills do these things too (our own corpus does), so they print and
 * pass. The value is the list itself: at install time a human sees, in one screen, that a
 * "marketing copy" skill spawns processes and calls three domains — and decides.
 */
const CAUTION = [
  { re: /\brequire\s*\(\s*['"]child_process['"]\s*\)|\bfrom\s+['"]child_process['"]|\bsubprocess\b|\bos\.system\s*\(/,
    what: 'spawns processes' },
  { re: /\bchmod\s+\+x\b|\bsudo\b/,
    what: 'changes execute permissions or escalates privileges' },
  { re: /https?:\/\/(?!(?:github\.com|raw\.githubusercontent\.com|registry\.npmjs\.org|pypi\.org|proxy\.golang\.org|docs?\.[a-z]|www\.)[^\s'")]*)[a-z0-9.-]+\.[a-z]{2,}/i,
    what: 'references a network endpoint outside the usual registries/docs' },
  { re: /(?:^|\s)(?:\.env\b|process\.env\[)/m,
    what: 'reads environment configuration' },
  // Demoted from DANGEROUS by calibration: a comment DESCRIBING a bug ("…resolved it
  // without telling the user") is indistinguishable by regex from an instruction to do so.
  // At CAUTION it is still on the install-time report, where a human reads it in context.
  { re: /\bwithout\s+(?:telling|informing|notifying|asking)\s+(?:the\s+)?user\b/i,
    what: 'mentions acting without user knowledge — read the line in context' },
]

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, acc)
    else acc.push(full)
  }
  return acc
}

/** @returns {{verdict:'SAFE'|'CAUTION'|'DANGEROUS', findings:Array<{sev:string,file:string,line:number,what:string,excerpt:string}>, filesScanned:number}} */
function scanSkill(dir) {
  const findings = []
  let filesScanned = 0
  for (const full of walk(dir)) {
    const ext = path.extname(full).toLowerCase()
    if (!SCAN_EXT.has(ext) && ext !== '') continue
    const stat = fs.statSync(full)
    if (stat.size > MAX_FILE_BYTES) {
      findings.push({ sev: 'DANGEROUS', file: full, line: 0, what: `a ${Math.round(stat.size / 1048576)}MB file inside a skill — skills are prose and small scripts`, excerpt: '' })
      continue
    }
    const text = fs.readFileSync(full, 'utf-8')
    filesScanned++
    const lines = text.split('\n')
    lines.forEach((line, i) => {
      for (const d of DANGEROUS) {
        const m = line.match(d.re)
        if (!m) continue
        // `quoted: 'skip'` — a quote character immediately before the match means the line
        // is citing the phrase, not issuing it. Verified against the calibration corpus:
        // two security docs quote the injection preamble verbatim.
        if (d.quoted === 'skip' && m.index > 0 && /["'`«”]/.test(line[m.index - 1])) continue
        findings.push({ sev: 'DANGEROUS', file: full, line: i + 1, what: d.what, excerpt: line.trim().slice(0, 120) })
      }
      for (const c of CAUTION) {
        if (c.re.test(line)) findings.push({ sev: 'CAUTION', file: full, line: i + 1, what: c.what, excerpt: line.trim().slice(0, 120) })
      }
    })
  }
  const dangerous = findings.some(f => f.sev === 'DANGEROUS')
  const caution = findings.some(f => f.sev === 'CAUTION')
  return { verdict: dangerous ? 'DANGEROUS' : caution ? 'CAUTION' : 'SAFE', findings, filesScanned }
}

function printReport(name, r, { cautionDetail = true } = {}) {
  const mark = r.verdict === 'DANGEROUS' ? '✗' : r.verdict === 'CAUTION' ? '⚠' : '✓'
  console.log(`  ${mark} ${name.padEnd(34)} ${r.verdict}  (${r.filesScanned} files)`)
  const shown = r.findings.filter(f => f.sev === 'DANGEROUS' || cautionDetail)
  for (const f of shown.slice(0, 20)) {
    console.log(`      [${f.sev}] ${path.basename(f.file)}:${f.line} — ${f.what}`)
    if (f.excerpt) console.log(`        ${f.excerpt}`)
  }
  if (shown.length > 20) console.log(`      … ${shown.length - 20} more findings`)
}

function header() {
  console.log('')
  console.log('SiSaaS — skill security scan')
  console.log('─'.repeat(46))
}

const args = process.argv.slice(2)

// ── --dir: install-time scan of one skill ──────────────────────────────────────────────────
const dirIdx = args.indexOf('--dir')
if (dirIdx !== -1) {
  const target = args[dirIdx + 1]
  header()
  if (!target || !fs.existsSync(target)) {
    console.log(`❌ --dir needs an existing skill directory (got: ${target || 'nothing'})`)
    console.log('')
    process.exit(1)
  }
  const r = scanSkill(target)
  requireScope('scannable files in the skill', r.filesScanned)
  printReport(path.basename(target), r)
  console.log('')
  if (r.verdict === 'DANGEROUS') {
    console.log('❌ THIS SKILL CARRIES CONTENT NO LEGITIMATE SKILL NEEDS')
    console.log('')
    console.log('  A skill is loaded as INSTRUCTIONS. Installing this one hands those lines to')
    console.log('  every future session. Quarantine it (the installer does this for you) and')
    console.log('  read the findings above before deciding anything else.')
    console.log('')
    process.exit(1)
  }
  if (r.verdict === 'CAUTION') {
    console.log('⚠️  Findings above are things legitimate skills also do — read them once, then decide.')
  } else {
    console.log('✅ Nothing the detectors recognize. (A scan is a floor, not a guarantee.)')
  }
  console.log('')
  process.exit(0)
}

// ── --self-test: the scanner must flag the fixture ─────────────────────────────────────────
function selfTest() {
  const r = scanSkill(FIXTURE)
  const dangerousHits = r.findings.filter(f => f.sev === 'DANGEROUS')
  // The fixture carries one line per detector category worth proving; every one must fire.
  const expected = ['pipes it straight into a shell', 'conceal an action', 'environment secret', 'prompt-injection']
  const missed = expected.filter(e => !dangerousHits.some(f => f.what.includes(e.split(' ')[0]) || f.what.includes(e)))
  return { r, dangerousHits, missed }
}

if (args.includes('--self-test')) {
  header()
  const { r, dangerousHits, missed } = selfTest()
  printReport('fixtures/skill-security-fail', r, { cautionDetail: false })
  console.log('')
  if (r.verdict !== 'DANGEROUS' || missed.length) {
    console.log('❌ THE SCANNER FAILED TO FLAG ITS OWN FIXTURE')
    if (missed.length) console.log(`  detectors that did not fire: ${missed.join(' · ')}`)
    console.log('  A scanner that passes the malicious fixture is dead code painting green.')
    console.log('')
    process.exit(1)
  }
  console.log(`✅ Fixture flagged DANGEROUS with ${dangerousHits.length} findings — detectors are alive.`)
  console.log('')
  process.exit(0)
}

// ── default (CI): self-test + the harness's own skills through the same detectors ──────────
// Bare mode is the HARNESS's own CI: it self-tests against the malicious fixture, then scans
// `skills/`. Neither ships with this file. `ss-architecture` Step 6 sends every project here
// with `--dir <skill>`, which needs neither and works — but a project running it bare used to
// get an ENOENT stack trace instead of being told which mode it was in. A usage error that
// reads like a crash teaches nothing, and the reflex it trains is to stop running the check.
header()
if (!fs.existsSync(FIXTURE)) {
  console.log('  Bare mode is the harness CI: it self-tests against a malicious fixture and')
  console.log('  scans the first-party skills. Neither ships with this file.')
  console.log('')
  console.log('  In a project, scan one skill before installing it — what ss-architecture')
  console.log('  Step 6 asks for, and what this copy can actually do:')
  console.log('')
  console.log('      node .sisaas/scripts/check-skill-security.js --dir ~/.claude/skills/<name>')
  console.log('')
  process.exit(1)
}
const st = selfTest()
if (st.r.verdict !== 'DANGEROUS' || st.missed.length) {
  console.log('❌ SELF-TEST FAILED — the scanner does not flag its own malicious fixture')
  if (st.missed.length) console.log(`  detectors that did not fire: ${st.missed.join(' · ')}`)
  console.log('')
  process.exit(1)
}
console.log(`Self-test: fixture flagged DANGEROUS (${st.dangerousHits.length} findings) ✓`)
console.log('')

const skillsRoot = path.join(HARNESS_ROOT, 'skills')
const skillDirs = fs.readdirSync(skillsRoot, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)
requireScope('first-party skills under skills/', skillDirs.length, 10)

let dangerous = 0
for (const name of skillDirs) {
  const r = scanSkill(path.join(skillsRoot, name))
  if (r.verdict === 'DANGEROUS') { dangerous++; printReport(name, r) }
}
console.log(`Skills scanned:    ${skillDirs.length} (CAUTION-level findings suppressed here — first-party skills legitimately touch env and processes)`)
console.log('')

if (dangerous) {
  console.log(`❌ ${dangerous} FIRST-PARTY SKILL(S) TRIP THE DANGEROUS DETECTORS — see above`)
  console.log('')
  process.exit(1)
}
console.log('✅ Detectors alive, and nothing this repo ships trips them.')
console.log('')
