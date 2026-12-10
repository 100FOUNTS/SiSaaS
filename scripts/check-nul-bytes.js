#!/usr/bin/env node
/**
 * Does the NUL-byte detector detect?
 *
 * A `\u0000` escape in an Edit/Write parameter is JSON-decoded into a real NUL byte on the way
 * to disk. The file compiles, the diff reads normally, and grep silently reclassifies it as
 * binary. On 2026-08-28 it happened twice inside one story (INTAKE-01): the second one shipped
 * in a commit, embedded in the sentence describing the first one, and was found only by a byte
 * scan during review.
 *
 * This runs `hooks/check-nul-bytes.js` the way the PostToolUse dispatcher runs it — an event
 * object in, an optional `{ feedback }` out — over a throwaway directory, and asserts:
 *
 *   1. a clean text file produces no feedback
 *   2. a file carrying a NUL byte produces feedback naming the file and the offset
 *   3. every NUL is found, not only the first, and the offsets are real
 *   4. a binary format (.png) with NUL bytes is left alone
 *   5. a tool that writes nothing (Bash, Read) is ignored
 *   6. a missing or unreadable path never throws
 *   7. the invisible characters (2026-10-04) — U+FEFF past offset 0, zero-width, bidi controls, and
 *      U+00A0 in code — are each reported at file:line:column with the spellings that survive
 *   8. the repository scan finds what is planted in a throwaway tree, then finds nothing here
 *
 * Exit 0 = the detector detects · Exit 1 = a NUL byte or an invisible character could ship unnoticed
 */
'use strict'
const { mkdtempSync, writeFileSync, rmSync } = require('fs')
const { join, resolve } = require('path')
const os = require('os')

const hook = require(resolve(__dirname, '..', 'hooks', 'check-nul-bytes.js'))
const root = resolve(__dirname, '..')

const tmp = mkdtempSync(join(os.tmpdir(), 'sisaas-nul-'))
const failures = []
let n = 0

function expect(name, cond, why) {
  n++
  if (!cond) failures.push(`${name}\n      ${why}`)
}

const NUL = String.fromCharCode(0)   // never a literal escape in this file — that is the bug

// The repository scan's file set, and its declared exceptions (used by scanTree, below the cases).
const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|json|md|yml|yaml|sql|sh|css|html|txt|feature)$/i
const SKIP_DIR = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', 'template'])
const ALLOWED = {}   // `rel/path: reason` — see the repository scan below for why it is empty

const write = (name, content) => {
  const p = join(tmp, name)
  writeFileSync(p, content)
  return p
}
const ev = (tool, file) => ({ tool_name: tool, tool_input: { file_path: file } })

try {
  // 1
  let r = hook.run(ev('Write', write('clean.ts', 'export const a = 1\n')))
  expect('clean text file passes', !r, `got feedback: ${r && r.feedback}`)

  // 2
  const dirty = write('dirty.md', `narrating a ${NUL} escape\n`)
  r = hook.run(ev('Write', dirty))
  expect('NUL byte is reported', !!(r && r.feedback), 'a NUL byte produced no feedback — it would ship')
  expect('feedback names the file', !!(r && /dirty\.md/.test(r.feedback)), r ? r.feedback.slice(0, 120) : 'no feedback')
  // "narrating a " is 12 characters, so the byte lands at index 12 — asserted exactly, because
  // an offset that is merely "some number" would not have located the real one at 88288.
  expect('feedback carries the offset', !!(r && /offset 12\b/.test(r.feedback)),
    r ? r.feedback.split('\n')[0] : 'no feedback')

  // 3
  r = hook.run(ev('Edit', write('many.txt', `a${NUL}b${NUL}c${NUL}`)))
  expect('every NUL is found, not just the first', !!(r && /offset 1, 3, 5/.test(r.feedback)),
    r ? r.feedback.split('\n')[0] : 'no feedback')

  // 4
  r = hook.run(ev('Write', write('icon.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00]))))
  expect('binary formats are left alone', !r, 'a PNG full of NUL bytes is not a defect')

  // 5
  r = hook.run({ tool_name: 'Bash', tool_input: { command: 'ls' } })
  expect('non-writing tools are ignored', !r, 'Bash has no file_path to scan')
  r = hook.run(ev('Read', dirty))
  expect('Read is ignored', !r, 'reading a file with a NUL is not writing one')

  // 6
  r = hook.run(ev('Write', join(tmp, 'does-not-exist.ts')))
  expect('a missing path never throws', !r, 'the hook must fail open')
  r = hook.run(ev('Write', tmp))
  expect('a directory never throws', !r, 'the hook must fail open')

  // 7 · The same class, one character wider (2026-10-04). Twice in one sprint an agent typed a BOM
  //     escape into a regex and the Edit/Write tool JSON-decoded it into a LITERAL, invisible U+FEFF
  //     in the source (wave 1, and `cli/src/commands/keys.ts` in wave 2a); both were noticed by luck,
  //     and the first repo scan found three more already committed. Measured the same day: only
  //     the four-hex-digit escape is decoded — the braced form, `String.fromCharCode` and a doubled
  //     backslash survive. Every character below is planted from its code point: an escape typed
  //     into THIS file would be the bug it tests.
  const ch = (cp) => String.fromCharCode(cp)
  r = hook.run(ev('Write', write('bom-start.ts', ch(0xFEFF) + 'export const a = 1\n')))
  expect('a BOM at offset 0 is a BOM, not a defect', !r, `got feedback: ${r && r.feedback}`)
  for (const [cp, name] of [
    [0xFEFF, 'a BOM mid-file'], [0x200B, 'ZERO WIDTH SPACE'], [0x200C, 'ZERO WIDTH NON-JOINER'],
    [0x200D, 'ZERO WIDTH JOINER'], [0x2060, 'WORD JOINER'],
    [0x202A, 'LRE'], [0x202B, 'RLE'], [0x202C, 'PDF'], [0x202D, 'LRO'], [0x202E, 'RLO (trojan source)'],
    [0x2066, 'LRI'], [0x2067, 'RLI'], [0x2068, 'FSI'], [0x2069, 'PDI'],
  ]) {
    const hex = cp.toString(16).toUpperCase().padStart(4, '0')
    r = hook.run(ev('Edit', write(`plant-${hex}.ts`, `const ok = 1\nconst re = /^${ch(cp)}x/\n`)))
    expect(`U+${hex} (${name}) is reported with its line and column`,
      !!(r && r.feedback.includes(`plant-${hex}.ts:2:14`) && r.feedback.includes(`U+${hex}`)),
      r ? r.feedback.split('\n').slice(0, 2).join(' | ') : 'no feedback — the character would ship unseen')
  }
  r = hook.run(ev('Write', write('nbsp.ts', `const price = '10${ch(0xA0)}EUR'\n`)))
  expect('a no-break space in a code file is reported', !!(r && /U\+00A0/.test(r.feedback)), r ? r.feedback.slice(0, 120) : 'no feedback')
  r = hook.run(ev('Write', write('nbsp.md', `Precio: 10${ch(0xA0)}EUR\n`)))
  expect('a no-break space in markdown is prose, not a defect', !r, `got feedback: ${r && r.feedback}`)
  r = hook.run(ev('Write', write('safe.ts', `const re = new RegExp(String.fromCharCode(0xFEFF))\n`)))
  expect('the safe spelling is clean', !r, `got feedback: ${r && r.feedback}`)
  r = hook.run(ev('Write', write('how.ts', `const z = '${ch(0x200B)}'\n`)))
  expect('the feedback says how to write it safely — and that a braced escape in a regex needs the u flag',
    !!(r && r.feedback.includes('String.fromCharCode(0x200B)') && /`u` flag/.test(r.feedback)),
    r ? r.feedback.slice(0, 300) : 'no feedback')
  r = hook.run(ev('Write', write('both.md', `a${NUL}b ${ch(0x202E)}c\n`)))
  expect('NUL and invisible characters are reported together, NUL offsets unchanged',
    !!(r && /offset 1\b/.test(r.feedback) && /U\+202E/.test(r.feedback)), r ? r.feedback.slice(0, 200) : 'no feedback')
  r = hook.run(ev('Write', write('pic.png', Buffer.from([0x89, 0x50, 0xe2, 0x80, 0x8b]))))
  expect('binary formats are left alone for invisible characters too', !r, 'a PNG is not text')

  // 8 · The repository scan below has to be able to FAIL: run it over a planted tree first.
  const planted = join(tmp, 'tree')
  require('fs').mkdirSync(join(planted, 'src'), { recursive: true })
  writeFileSync(join(planted, 'src', 'a.ts'), `const x = 1${ch(0x200B)}\n`)
  writeFileSync(join(planted, 'src', 'b.md'), `ok${ch(0xA0)}prose\n`)
  writeFileSync(join(planted, 'src', 'c.js'), `a${NUL}b\n`)
  const found = scanTree(planted)
  expect('the repo scan finds a planted zero-width space', found.invisible.some(h => /src\/a\.ts:1:12 U\+200B/.test(h)), JSON.stringify(found))
  expect('the repo scan finds a planted NUL', found.nul.some(h => /src\/c\.js/.test(h)), JSON.stringify(found))
  expect('the repo scan leaves a no-break space in markdown alone', !found.invisible.some(h => /b\.md/.test(h)), JSON.stringify(found))
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

// ── And the repository itself ────────────────────────────────────────────────────────────────
//
// Everything above proves the HOOK detects. It says nothing about whether a NUL is in the tree
// right now, and the hook only guards writes made through Write/Edit inside a SiSaaS project.
//
// 2026-09-10, in this repository: two NUL bytes reached cli/src/commands/trace.ts, written by a
// python heredoc through the shell — outside every path the hook watches. This check passed,
// ten cases, zero failures, while the file it lives beside was binary. `git grep` had already
// stopped searching it, which is the whole danger: the byte hides the code from the tools you
// would use to find it.
//
// So the detector now also looks.
//
// And since 2026-10-04 it looks for the invisible characters too, with the hook's own rule
// (`hook.invisibleIn`), so the write-time feedback and this scan cannot drift apart. The first scan
// found three literal U+FEFF already committed — `md.replace(/^<BOM>/, '')` in cli/src/lib/facts.ts
// (twice) and scripts/check-checklist-coverage.js, each an escape the tool had decoded. They were
// fixed, not allowed: there is no legitimate reason for one inside a regex. ALLOWED (top of file)
// is where a deliberate one would be declared — `path: reason` — and it is empty.

/** NUL bytes and invisible characters under `base`, as `rel:line:col U+XXXX name` lines. */
function scanTree(base) {
  const fs = require('fs')
  const out = { nul: [], invisible: [] }
  // A hook without the rule finds nothing — and the planted-tree cases above say so, instead of a crash.
  const invisibleIn = typeof hook.invisibleIn === 'function' ? hook.invisibleIn : () => []
  ;(function scan(dir) {
    let entries
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (SKIP_DIR.has(e.name)) continue
      const full = join(dir, e.name)
      if (e.isDirectory()) { scan(full); continue }
      if (!CODE_EXT.test(e.name)) continue
      let buf
      try { buf = fs.readFileSync(full) } catch { continue }
      const rel = full.slice(base.length + 1).split('\\').join('/')
      const at = buf.indexOf(0)
      if (at !== -1) {
        const line = buf.subarray(0, at).toString('utf8').split('\n').length
        out.nul.push(`${rel} — first NUL at byte ${at}, line ${line}`)
      }
      if (ALLOWED[rel]) continue
      for (const h of invisibleIn(buf.toString('utf8'), e.name)) out.invisible.push(`${rel}:${h.line}:${h.col} ${h.code} ${h.name}`)
    }
  })(base)
  return out
}

const repo = scanTree(root)
n += 2
if (repo.nul.length > 0) {
  failures.push('the repository contains NUL bytes:\n      ' + repo.nul.join('\n      '))
}
if (repo.invisible.length > 0) {
  failures.push('the repository contains invisible characters (fix them, or declare one in ALLOWED with its reason):\n      ' +
    repo.invisible.join('\n      '))
}

console.log('')
console.log('SiSaaS — NUL byte detector check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')
if (failures.length) {
  console.log('❌ A NUL BYTE OR AN INVISIBLE CHARACTER COULD SHIP UNNOTICED')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ NUL bytes and invisible characters are caught on write, located, binaries left alone —')
console.log('   and no file in this repository carries one.')
console.log('')
