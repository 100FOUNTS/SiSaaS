'use strict'
/**
 * The scope guard — CATEDRA §125.
 *
 * **"No findings" and "no subjects" print identically and mean opposite things.** Two verifiers
 * in this repository ran for months over zero subjects and reported success on every run: one
 * parsed zero rows across 28 documents because it expected a table shape the documents did not
 * use, and another found zero open questions because it read a file path the current convention
 * had replaced. Both were telling the truth. Neither was checking anything.
 *
 * A checker that globs a directory inherits this failure for free: rename the directory, move
 * the files, change an extension filter, and the glob returns nothing. Every violation loop then
 * iterates zero times, the failure list stays empty, and the check exits 0 — **greener than it
 * has ever been, at the exact moment it stopped working.** And an area a check paints green is
 * never looked at again, which is why this is worse than a check that was never written.
 *
 * So: every check declares what it expected to find. Finding none of it is a failure to explain,
 * not a pass.
 */

/**
 * Assert a check actually had subjects to examine.
 *
 * @param {string} what     what was being counted, in the check's own words ("agent files")
 * @param {number} count    how many it found
 * @param {number} atLeast  the floor below which the check cannot be doing its job. Default 1.
 */
function requireScope(what, count, atLeast = 1) {
  if (count >= atLeast) return
  console.log('')
  console.log('❌ NOTHING TO CHECK')
  console.log(`   Expected at least ${atLeast} ${what}, found ${count}.`)
  console.log('')
  console.log('   This is not a pass. A checker with no subjects reports success exactly like')
  console.log('   one that passed, and the green is more convincing than it has ever been.')
  console.log('   Usually: a directory moved, a glob filter stopped matching, or the artefacts')
  console.log('   now carry a shape this check does not recognise. See CATEDRA §125.')
  console.log('')
  process.exit(1)
}

module.exports = { requireScope }

/**
 * A note on checks with a fallback source.
 *
 * `check-skill-contract` and `check-mcp-contract` fall back to the installed plugin when the
 * repository has no `agents/` directory. Removing `agents/` and watching them stay green is
 * therefore CORRECT — they found 24 subjects, just not where the test expected. The guard fires
 * on genuine emptiness, not on a source it did not anticipate, which is the distinction that
 * keeps it from becoming noise.
 *
 * What that costs: a check with a fallback cannot be proven empty by removing one directory.
 * Prove it by pointing it at a location where BOTH are absent.
 */
