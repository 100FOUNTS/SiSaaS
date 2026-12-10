'use strict'
/**
 * The checks that run over a PROJECT, not over this repository — and where each one must be
 * installed for that to actually happen.
 *
 * **Why this file exists.** Two checks were wired into the harness's own CI and could not fail
 * there, ever. `check-state-claims.js` opens `state.json`; the harness repo has none, so it
 * printed *"not a SiSaaS project, nothing to check"* and exited 0 on every run since it was
 * written. `check-buyer-not-competitor.js` opens `docs/strategy/Market Intelligence.md`; same
 * shape, same permanent 0 — its own header even says so, as if naming it were the same as
 * solving it. Neither was shipped to projects by `copy-template.js`, and neither is named in
 * `template/.github/workflows/sisaas-gates.yml`, which is the workflow the README calls *the
 * only enforcement layer that outlives the factory*. So both existed, both were green, and both
 * were installed in the one place where the thing they check cannot be present.
 *
 * That is CATEDRA §125 with the direction reversed. §125 is about a mechanism reading the wrong
 * SOURCE. This is a mechanism reading the right source in the wrong PLACE — and it is harder to
 * see, because the check is correct, its scope guard is correct, and the honest "nothing to
 * check" line is what makes the pass look considered rather than empty.
 *
 * **The rule this encodes:** a check whose subject is a project is not installed until it is
 * (1) shipped into the project by the template bundle, and (2) named in the project's own CI.
 * `check-project-checks-ship.js` enforces all of it, and additionally runs each check against a
 * fixture that must make it exit 1 — because "it is wired correctly" is an impossibility claim
 * of exactly the kind §124 says you execute rather than read.
 */

/**
 * @typedef  {object} ProjectCheck
 * @property {string} script    path from the repo root — the same string `copy-template.js` ships
 * @property {string} fixture   a directory under `scripts/fixtures/` this check MUST reject
 * @property {'cwd'|'argv'|'staged'} invocation  how the check is pointed at a project
 * @property {string} why       the defect it exists for, in one line, for the failure output
 */

/** @type {ProjectCheck[]} */
const PROJECT_CHECKS = [
  {
    script: 'scripts/check-conflict-markers.js',
    fixture: 'conflict-markers-fail',
    invocation: 'staged',
    why: 'a complete unresolved conflict set in added lines could be committed without any guard',
  },
  {
    script: 'scripts/check-ceilings.js',
    fixture: 'ceilings-fail',
    invocation: 'argv',
    why: 'a declared "ceiling" that is not a limit — the easiest place in the whole method to hide ' +
         'work, because the word makes an unfixed finding read as a considered decision. the field run, ' +
         '2026-09-15: six ceilings were reviewed one by one after the founder asked whether they ' +
         'were really unfixable, and five were not. Their stated reasons were "would need a type ' +
         'pass", "would cost a re-review", "the window is 200 characters" — costs, every one, and ' +
         'a cost is not an impediment. One was hiding a hole through which the shell\'s own no-op ' +
         'walked past the guard that keeps the secret scanner blocking. A sixth had EXPIRED: it ' +
         'read "blocked because the file belongs to INF-31, which is in flight", INF-31 sealed ' +
         'hours earlier, and nothing noticed until the founder asked a second time. So the check ' +
         'is two rules: a ceiling names one of three categories and nothing else, and a ' +
         '`blocked-by:` ceiling dies when its blocker does',
  },
  {
    script: 'scripts/check-backlog-completeness.js',
    fixture: 'backlog-completeness-fail',
    invocation: 'argv',
    why: 'a story in specs/feature_list.json that docs/operations/backlog.md never names — `sisaas trace` ' +
         'checks every backlog criterion reaches a requirements.md and nothing checked the reverse, so ' +
         'the field run specced, built, reviewed and SEALED thirteen stories (66h, four of them done) that the ' +
         'document a human reads does not mention',
  },
  {
    script: 'scripts/check-scaffolding-expiry.js',
    fixture: 'scaffolding-expiry-fail',
    invocation: 'argv',
    why: 'scaffolding wired to a user surface with nobody on the hook for removing it. The SDD flow ' +
         'builds UI before the data exists, so a mock is the bridge and that is correct — what was ' +
         'missing is the half that takes the bridge down. the field run, 2026-09-16, and the FOUNDER found it ' +
         'by opening the product: their own profile showed someone else\'s ' +
         'name and email, and the same fabricated person sat in the sidebar of every private screen. ' +
         'The public landing carried three invented customers with five gold stars and a badge ' +
         'claiming a VERIFIED OUTCOME, for a business that declares in eight places that it ' +
         'is not a registered migration agent and cannot give migration advice. None of it was a bug: ' +
         'all of it was scaffolding that did its job. One story had even deleted a NEIGHBOURING mock ' +
         'for exactly this reason — its comment reasons about why a written-once value rendered as a ' +
         'live figure is dangerous — and left this one alive, because the file was not in its contract ' +
         'and the scope guard refused, correctly. The knowledge existed and had nowhere to live. Three ' +
         'rules: the import names a story, the story exists, and the story is NOT done — and the third ' +
         'is the one that catches the silence, because a retiring story that closed with the mock still ' +
         'wired means somebody promised and did not',
  },
  {
    script: 'scripts/check-story-counts.js',
    fixture: 'story-counts-fail',
    invocation: 'argv',
    why: 'a progress document stating a story count as a bare present fact that the ledger denies — ' +
         'the field run\'s current.md did it twice, and the second time it did it directly underneath its own ' +
         'warning paragraph about having done it the first time',
  },
  {
    script: 'scripts/check-state-claims.js',
    fixture: 'state-claims-fail',
    invocation: 'cwd',
    why: 'a document asserting a state.json value that state.json denies — invisible to `gate verify`, ' +
         'which seals bytes, and to `facts verify`, for which a state flag is not a fact',
  },
  {
    script: 'scripts/check-open-findings.js',
    fixture: 'open-findings-fail',
    invocation: 'cwd',
    why: 'an open finding pointing at a story that is already done — which means either it was ' +
         'closed and nobody removed the entry, or the story meant to close it shipped without it. ' +
         'Before this existed a finding had no lifecycle at all: a reviewer named a surviving ' +
         'mutant, the coordinator wrote it into a closed story\'s record, and nothing ever asked ' +
         'again. Five measured defects sat as prose for a day on 2026-09-11 until the founder ' +
         'asked twice — the same "a record nobody re-reads" failure this run kept finding in the ' +
         'product, sitting in the harness\'s own record',
  },
  {
    script: 'scripts/check-buyer-not-competitor.js',
    fixture: 'buyer-not-competitor-fail',
    invocation: 'argv',
    why: 'an actor listed as a competitor that the same document also calls a buyer or channel — ' +
         'a REPEAT finding, which is why it owes a mechanism rather than another checklist line',
  },
  {
    script: 'scripts/check-stack-freshness.js',
    fixture: 'stack-freshness-fail',
    invocation: 'cwd',
    why: 'a stack version recommended from memory that the registry denies — missing, deprecated, ' +
         'or a major behind — signed into Architecture.md where nothing re-reads it',
  },
  {
    script: 'scripts/check-open-markers.js',
    fixture: 'open-markers-fail',
    invocation: 'cwd',
    why: 'a [NEEDS CLARIFICATION] marker inside a document a signed gate sealed — the CLI refuses to ' +
         'sign over one, so it was added after the signature or signed without the CLI; either way a ' +
         'downstream reader takes the filled-in guess for a decision',
  },
  {
    script: 'scripts/check-opportunity-way-in.js',
    fixture: 'opportunity-way-in-fail',
    invocation: 'argv',
    why: 'an Opportunity Map gap with neither a way in nor a declared dead end — a REPEAT finding: ' +
         'ss-market.md already carries the instruction AND the note recording the first failure, and a ' +
         'later run still shipped five gaps with an entry direction on none of them',
  },
  {
    script: 'scripts/check-arch-boundaries.js',
    fixture: 'arch-boundaries-fail',
    invocation: 'cwd',
    why: 'an import crossing a boundary the architecture declared — Supabase inside a component, ' +
         'application importing infrastructure — the ss-clean-arch violations that happen whenever ' +
         'the dependency table stays prose',
  },
  {
    script: 'scripts/check-ingestion-floors.js',
    fixture: 'ingestion-floors-fail',
    invocation: 'cwd',
    why: 'an ingestion route that reports a row count with nothing to compare it against — three ' +
         'routes on one project returned 0, 10-of-916 and 7-states-of-8, all reporting success, ' +
         'all with green tests asserting `count > 0`, which ten rows out of nine hundred satisfies',
  },
  {
    script: 'scripts/check-migration-numbers.js',
    fixture: 'migration-numbers-fail',
    invocation: 'cwd',
    why: 'two migrations sharing a number — concurrent stories each ran `ls` and each took the ' +
         'same next free one, which is a read-modify-write nobody wrote as a race; runners order ' +
         'by filename, so the schema then applies differently by machine and the failure surfaces ' +
         'in whatever later migration assumed one of them ran first',
  },
  {
    script: 'scripts/check-archive-index.js',
    fixture: 'archive-index-fail',
    invocation: 'cwd',
    why: 'an archive nobody can search — the report is written by a mechanism and the index row ' +
         'by remembering, so one project reached 32 archived stories with 4 rows; ss-spec-author ' +
         'greps that index during EXPLORE, so seven closures out of eight answered "nothing here", ' +
         'which is indistinguishable from "nobody has been here" and far more expensive',
  },
  {
    script: 'scripts/check-spec-complete.js',
    fixture: 'spec-complete-fail',
    invocation: 'cwd',
    why: 'a story at in_progress or spec_ready over a spec that declares no file contract — the ' +
         'implementer is blocked on its first write after being dispatched, and until then the ' +
         'story reads as work in flight in every status report',
  },
  {
    script: 'scripts/check-mcp-secrets.js',
    fixture: 'mcp-secrets-fail',
    invocation: 'cwd',
    why: 'an API key written into an MCP config. `init` used to gitignore `/.mcp.json` for exactly ' +
         'that reason, and the price was that no commit range ever held an MCP server change — the ' +
         'servers the agent launches on every session, which `review assess` grades as high review ' +
         'policy, never reached a diff (founder ruling 2026-10-05). The file is committed now, with ' +
         '${VAR} references, so the key has to stay out of it by mechanism, not by an ignore line',
  },
  {
    script: 'scripts/check-db-write-errors.js',
    fixture: 'db-write-errors-fail',
    invocation: 'cwd',
    // The other half of the proof: the fixture must fail on the two real violations AND stay
    // silent about this compliant file. Added 2026-09-10 after the check named
    // `a data-store module` on a real project — a write through a parenthesised
    // type assertion that destructures its error and throws four lines later. CI stayed red on a
    // compliant line, which is worse than a miss: it teaches readers that the output needs
    // triage, and the next real finding gets triaged away with it.
    mustNotName: 'src/lib/compliant.ts',
    why: 'a database write whose error is never read — supabase-js RESOLVES with `{ data: null, ' +
         'error }` instead of rejecting, so the route runs on and reports a healthy row count over ' +
         'a table that received nothing; measured ten times across six routes in one project, with ' +
         'every unit test green in both directions (finding #65)',
  },
]

module.exports = { PROJECT_CHECKS }
