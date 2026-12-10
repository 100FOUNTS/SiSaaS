#!/usr/bin/env node
/**
 * SiSaaS — the recommended stack exists in the registry, and the registry outranks the doc
 *
 * **The defect.** The architecture phase names versions from two sources, and both lie with a
 * straight face: the model's memory, frozen at its training cutoff, and this harness's own
 * playbook, which carries hardcoded version prose ("Next.js 16+, `cacheComponents`") that was
 * true the day it was written and is re-verified by nothing. A founder inherits the damage in
 * `package.json` and discovers it during implementation, when the dependency is already load-
 * bearing. The comparable tool that hardcoded its stack knowledge into its archetype files
 * watched it rot in four months — same design this harness had until this check.
 *
 * **The rule this encodes:** a version written in a document is a CACHE. The registry is the
 * source of truth. Where they disagree, the registry wins and the document gets corrected —
 * never the other way around.
 *
 * Two modes, one file: `docs/operations/stack-verification.json`.
 *
 *   `--verify` (design time, run by the architecture phase agent, needs network)
 *       The agent seeds the file with the stack it intends to recommend — `entries[]` of
 *       `{name, ecosystem, recommended}` — and this mode asks the registries what is actually
 *       there: npm via `npm view`, PyPI and the Go module proxy via HTTPS. It writes back
 *       `verified`, `deprecated`, `status`, stamps `checked_at`, and exits 1 if anything is
 *       missing, deprecated, or a major behind what the registry publishes. A deliberate older
 *       major survives only as `pinned: true` with a `pin_reason` — an explicit decision, not
 *       a stale memory.
 *
 *   default (CI, offline, deterministic)
 *       Audits the record the verify pass left behind. `gates.architecture === 'approved'`
 *       with no record is a failure: the gate was signed on unverified versions. Any entry
 *       whose status is not `ok` is a failure. A record older than 45 days is a failure while
 *       `gates.transition` is still pending — before transition the stack is a design-time
 *       claim and the cache has expired; after transition it lives in `package.json` and
 *       staleness degrades to a warning.
 *
 * Exit 0 = every recommended version is confirmed by the registry, recently enough to trust.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { requireScope } = require('./lib/scope')

const ROOT = process.cwd()
// Layout v2 (2026-08-26): state.json lives under .sisaas/; the v1 root
// location is the fallback so unmigrated projects (and the fixtures, which
// stay v1 on purpose — they double as the fallback's regression test) work.
const statePath = [path.join(ROOT, '.sisaas', 'state.json'), path.join(ROOT, 'state.json')]
  .find(p => fs.existsSync(p)) || path.join(ROOT, 'state.json')
const RECORD_REL = 'docs/operations/stack-verification.json'
const recordPath = path.join(ROOT, RECORD_REL)
const MAX_AGE_DAYS = 45

// Same legitimate-absence contract as check-state-claims: no `state.json` means this is not a
// project — the harness repo itself, or a bare checkout — and that is a reason to say so and
// exit 0, not an empty scan to report as green.
if (!fs.existsSync(statePath)) {
  console.log('')
  console.log('SiSaaS — stack freshness check')
  console.log('─'.repeat(46))
  console.log('  No state.json here — not a SiSaaS project, nothing to check.')
  console.log('  (This check runs over a project directory. In the harness repo that is expected.)')
  console.log('')
  process.exit(0)
}

const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))
const gates = state.gates || {}
const verifyMode = process.argv.includes('--verify')

/** Only names shaped like real package identifiers reach a shell or a URL. */
const SAFE_NAME = /^[@a-z0-9][a-z0-9._\/-]*$/i

function fail(msg) {
  console.log(`❌ ${msg}`)
  console.log('')
  process.exit(1)
}

function header() {
  console.log('')
  console.log('SiSaaS — stack freshness check')
  console.log('─'.repeat(46))
}

function readRecord() {
  if (!fs.existsSync(recordPath)) return null
  return JSON.parse(fs.readFileSync(recordPath, 'utf-8'))
}

/** First integer in a version-ish string ("16", "16.x", "^16.1", "v0.5.2") — or null. */
function major(v) {
  if (typeof v !== 'string') return null
  const m = v.match(/(\d+)/)
  return m ? parseInt(m[1], 10) : null
}

// ── registry lookups (verify mode only) ─────────────────────────────────────────────────────

function lookupNpm(name) {
  // npm ships with the Node this harness already requires. `shell: true` for the Windows
  // npm.cmd shim; SAFE_NAME has already vetted what goes into the command line.
  const r = spawnSync(`npm view ${name} version deprecated --json`, {
    shell: true, encoding: 'utf-8', timeout: 30000,
  })
  if (r.status !== 0) return { status: 'missing', verified: null, deprecated: null }
  let out
  try { out = JSON.parse(r.stdout || 'null') } catch { out = null }
  if (out == null) return { status: 'error', verified: null, deprecated: null }
  // One field requested alone comes back bare; two come back as an object.
  const version = typeof out === 'string' ? out : out.version
  const deprecated = typeof out === 'object' && out !== null ? (out.deprecated || null) : null
  if (!version) return { status: 'error', verified: null, deprecated }
  return { status: deprecated ? 'deprecated' : 'ok', verified: version, deprecated }
}

async function lookupPypi(name) {
  const res = await fetch(`https://pypi.org/pypi/${name}/json`)
  if (res.status === 404) return { status: 'missing', verified: null, deprecated: null }
  if (!res.ok) return { status: 'error', verified: null, deprecated: null }
  const data = await res.json()
  const version = data?.info?.version || null
  const inactive = (data?.info?.classifiers || []).includes('Development Status :: 7 - Inactive')
  if (!version) return { status: 'error', verified: null, deprecated: null }
  return {
    status: inactive ? 'deprecated' : 'ok',
    verified: version,
    deprecated: inactive ? 'classifier: Development Status :: 7 - Inactive' : null,
  }
}

async function lookupGo(name) {
  // Go module escaping: an uppercase letter X becomes !x in the proxy path.
  const escaped = name.replace(/[A-Z]/g, c => '!' + c.toLowerCase())
  const res = await fetch(`https://proxy.golang.org/${escaped}/@latest`)
  if (res.status === 404 || res.status === 410) return { status: 'missing', verified: null, deprecated: null }
  if (!res.ok) return { status: 'error', verified: null, deprecated: null }
  const data = await res.json()
  const version = data?.Version || null
  if (!version) return { status: 'error', verified: null, deprecated: null }
  return { status: 'ok', verified: version, deprecated: null }
}

// ── verify mode: ask the registries, write the record ───────────────────────────────────────

async function runVerify() {
  header()
  const record = readRecord()
  if (!record || !Array.isArray(record.entries)) {
    fail(`--verify needs ${RECORD_REL} seeded with the stack to check.\n` +
      '   The architecture phase writes it before running this:\n' +
      '   { "entries": [ { "name": "next", "ecosystem": "npm", "recommended": "16.x" } ] }')
  }
  requireScope('declared stack entries', record.entries.length)

  const failures = []
  for (const e of record.entries) {
    if (!e.name || !SAFE_NAME.test(e.name)) {
      e.status = 'error'
      failures.push(`${e.name || '(unnamed)'} — not a package identifier this check will query`)
      continue
    }
    const eco = e.ecosystem || 'npm'
    let r
    try {
      if (eco === 'npm') r = lookupNpm(e.name)
      else if (eco === 'pypi') r = await lookupPypi(e.name)
      else if (eco === 'go') r = await lookupGo(e.name)
      else r = { status: 'error', verified: null, deprecated: `unknown ecosystem "${eco}"` }
    } catch (err) {
      r = { status: 'error', verified: null, deprecated: String(err && err.message || err) }
    }

    e.verified = r.verified
    e.deprecated = r.deprecated
    e.status = r.status

    // The defect this check exists for: a recommendation the registry has moved past, or one
    // the registry has never published. Both come from memory, not from reality.
    if (r.status === 'ok' && e.recommended) {
      const recMajor = major(e.recommended)
      const verMajor = major(r.verified)
      if (recMajor != null && verMajor != null) {
        if (recMajor > verMajor) e.status = 'unpublished'
        else if (recMajor < verMajor) {
          if (e.pinned === true && e.pin_reason) e.status = 'ok' // an explicit decision, kept
          else e.status = 'behind'
        }
      }
    }

    if (e.status !== 'ok') {
      failures.push(`${e.name} (${eco}) — ${e.status}` +
        (e.recommended ? ` · recommended ${e.recommended}` : '') +
        (e.verified ? ` · registry has ${e.verified}` : '') +
        (e.deprecated ? ` · ${e.deprecated}` : ''))
    }
  }

  record.checked_at = new Date().toISOString()
  fs.mkdirSync(path.dirname(recordPath), { recursive: true })
  fs.writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n')

  console.log(`Entries verified:  ${record.entries.length}`)
  for (const e of record.entries) {
    const mark = e.status === 'ok' ? '✓' : '✗'
    console.log(`  ${mark} ${e.name.padEnd(28)} recommended ${String(e.recommended || '—').padEnd(10)} registry ${String(e.verified || '—').padEnd(12)} ${e.status}`)
  }
  console.log('')

  if (failures.length) {
    console.log('❌ THE REGISTRY DISAGREES WITH THE RECOMMENDATION')
    for (const f of failures) console.log(`  ✗ ${f}`)
    console.log('')
    console.log('  The document is a cache; the registry is the source of truth. Fix the stack')
    console.log('  table to match reality — or, for a deliberate older major, set')
    console.log('  "pinned": true with a "pin_reason" and re-run. Never edit the registry')
    console.log('  columns of the record by hand: this check is the only writer.')
    console.log('')
    process.exit(1)
  }
  console.log(`✅ Every recommendation confirmed by its registry. Record stamped ${record.checked_at.slice(0, 10)}.`)
  console.log('')
}

// ── default mode: offline audit of the record the verify pass left ──────────────────────────

function runAudit() {
  header()
  const record = readRecord()

  if (!record) {
    if (gates.architecture === 'approved') {
      fail(`gates.architecture is approved but ${RECORD_REL} does not exist.\n` +
        '   The gate was signed on versions nothing ever confirmed. Run the architecture\n' +
        '   phase’s verification step: seed the record, then\n' +
        '   `node scripts/check-stack-freshness.js --verify`.')
    }
    console.log(`  ${RECORD_REL} not written yet, and gates.architecture is`)
    console.log(`  '${gates.architecture || 'absent'}' — nothing to audit before the phase produces it.`)
    console.log('')
    process.exit(0)
  }

  const entries = Array.isArray(record.entries) ? record.entries : []
  requireScope('verified stack entries in the record', entries.length)

  const failures = []
  for (const e of entries) {
    if (e.status !== 'ok') {
      failures.push(`${e.name || '(unnamed)'} — status "${e.status || 'absent'}"` +
        (e.verified ? ` · registry had ${e.verified}` : '') +
        (e.deprecated ? ` · ${e.deprecated}` : ''))
    }
  }

  let staleWarning = null
  const checked = Date.parse(record.checked_at || '')
  if (Number.isNaN(checked)) {
    failures.push(`checked_at is "${record.checked_at}" — a record with no readable date proves nothing`)
  } else {
    const ageDays = Math.floor((Date.now() - checked) / 86400000)
    if (ageDays > MAX_AGE_DAYS) {
      if (gates.transition === 'approved') {
        staleWarning = `record is ${ageDays} days old — past transition the stack lives in the` +
          ' lockfile, so this is a warning, not a failure. Re-verify before the next major decision.'
      } else {
        failures.push(`record is ${ageDays} days old (limit ${MAX_AGE_DAYS}) and gates.transition is ` +
          `'${gates.transition || 'absent'}' — pre-transition the stack is still a design-time claim, ` +
          'and this cache has expired. Re-run --verify.')
      }
    }
  }

  console.log(`Entries audited:   ${entries.length}`)
  console.log(`Record stamped:    ${record.checked_at || '(missing)'}`)
  console.log('')

  if (failures.length) {
    console.log('❌ THE STACK RECORD DOES NOT SUPPORT THE RECOMMENDATION')
    for (const f of failures) console.log(`  ✗ ${f}`)
    console.log('')
    console.log('  A version in a document is a cache of the registry, and this one is either')
    console.log('  contradicted or expired. The fix is never to edit the record by hand —')
    console.log('  re-run `node scripts/check-stack-freshness.js --verify` and correct the')
    console.log('  stack table from what comes back.')
    console.log('')
    process.exit(1)
  }

  if (staleWarning) console.log(`⚠️  ${staleWarning}\n`)
  console.log('✅ Every stack entry is registry-confirmed and the record is fresh enough to trust.')
  console.log('')
}

if (verifyMode) runVerify()
else runAudit()
