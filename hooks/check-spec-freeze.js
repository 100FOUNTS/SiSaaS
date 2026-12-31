#!/usr/bin/env node
// PreToolUse hook — SPEC Freeze + Scope Guard (implementation phase only)
//
// Two deterministic gates on code writes during the implementation phase:
//
//   1. SPEC FREEZE — blocks when no story is "in_progress"/"spec_ready".
//      The SDD cycle (spec approved → implement) can never be bypassed.
//
//   2. SCOPE GUARD — blocks writes to files the active story's design.md did not
//      declare. ss-reviewer already checks scope with `git diff` AFTER the
//      fact, but that is an agent comparing text: a distracted reviewer misses it
//      and nobody finds out. This makes the same check deterministic and moves it
//      to write time, so an out-of-scope edit never lands at all.
//
// Exit 0 = allow  |  Exit 2 = block (stderr shown to user as reason)

'use strict';
const fs   = require('fs');
const path = require('path');

let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

const CODE_EXT = /\.(ts|tsx|js|jsx|mts|mjs|cjs|py|go|rs|java|cs|swift|kt|rb|php|vue|svelte|astro|dart|c|cpp|h|hpp)$/i;

function isCodeFile(filePath) {
  if (!filePath) return false;
  if (/[/\\]specs[/\\]/.test(filePath) && filePath.endsWith('.md')) return false;
  if (/[/\\](docs|templates|progress|\.claude|\.skills|\.sisaas|hooks)[/\\]/.test(filePath)) return false;
  return CODE_EXT.test(filePath);
}

/**
 * Pulls the file lists out of a story's design.md.
 *
 * Returns null when no usable contract is found — a design.md without these
 * sections means the spec author did not declare a scope, and inventing one here
 * would block legitimate work. In that case the post-hoc reviewer check remains
 * the only scope gate, which is the behaviour that existed before this guard.
 */
function parseDesignScope(designPath) {
  if (!fs.existsSync(designPath)) return null;
  const text = fs.readFileSync(designPath, 'utf-8');

  const section = (heading) => {
    // The `(?:^|\n)` prefix is load-bearing (2026-09-03, PIPE-04). Without it `##+`
    // matched the heading wherever it appeared — including inside a design's own prose,
    // backtick-quoted: "declared as rows under `## Files to MODIFY` (the scope guard
    // reads that heading and nothing else)". That sentence sat ABOVE the real heading,
    // so the capture ran from the prose to the next line-start `##` and the guard read
    // ZERO declared MODIFY files, blocking every one of them. A sentence explaining how
    // the guard works is what broke the guard.
    //
    // Do NOT "simplify" this to `^…` plus the `m` flag: `m` also redefines `$` as
    // end-of-LINE, the lazy capture then stops at the first blank line, and the scope
    // comes back empty — which the hook reads as "no declared contract" and ALLOWS
    // everything. That fix was written, and its own negative test caught it failing
    // open before it shipped. `[ \t]*` rather than `\s*` for the same reason: `\s`
    // eats newlines.
    // The terminator has to know about NESTING. `(?=\n##|$)` stopped at the next
    // line-start `##` — and `###` starts with `##`, so a design that organised its file
    // list under subheadings ended the capture at the first one and declared ZERO files.
    // the field run DATA-01 (2026-09-07) wrote exactly that: `## Files to CREATE` followed two
    // lines later by `### Supabase project scaffold`. The guard blocked every .ts file in
    // the story, and the implementer routed around it with shell writes — a broken guard
    // does not merely fail, it teaches agents to bypass guards.
    //
    // So: find the heading, remember its DEPTH, and run to the next heading at the same
    // depth or shallower. Deeper headings are part of the section, not the end of it.
    // This is a line scan rather than one regex because the terminator depends on a value
    // only known after the heading matches — and because the last three bugs in this
    // function were all somebody being clever with a single pattern.
    const lines = text.split('\n');
    const head = new RegExp(`^(#+)[ \\t]*${heading}\\b`, 'i');
    let start = -1, depth = 0;
    for (let i = 0; i < lines.length; i++) {
      const h = head.exec(lines[i]);
      if (h) { start = i + 1; depth = h[1].length; break; }
    }
    if (start < 0) return [];
    let end = lines.length;
    for (let i = start; i < lines.length; i++) {
      const h = /^(#+)[ \t]/.exec(lines[i]);
      if (h && h[1].length <= depth) { end = i; break; }
    }
    const body = lines.slice(start, end);
    // Bullet lines with a backticked path: "- `src/foo.ts` — reason"
    // …and table rows whose first cell is the path: "| `src/foo.ts` | reason |".
    // 2026-08-27: a spec author wrote the file lists as tables and the guard
    // read an empty scope, blocking every write of that story.
    // Every backticked token on a declaring line that looks like a path (has a
    // slash or an extension) counts — one row can carry several files
    // ("`Button.tsx` · `Input.tsx` · `Label.tsx`"), and reading only the first
    // blocked the other three (2026-08-27, AUTH-01).
    const looksLikePath = (t) => /[\/\\]/.test(t) || /\.[a-z0-9]+$/i.test(t);
    const out = [];
    for (const line of body) {
      // The optional emphasis group is load-bearing (2026-09-03, PIPE-05). This test only
      // decides whether a line DECLARES a file; the extraction below reads every backticked
      // token on it. Requiring a backtick immediately after the bullet meant that a row
      // written as "- **`src/lib/gates/gate.ts`** — …" did not qualify, so a design whose
      // author bolded its paths declared, as far as the guard could see, only the rows they
      // happened not to bold. PIPE-05's scope parsed down to ONE file out of seven, and the
      // one it kept was not the file the story exists to change.
      // Numbered lists are accepted for the same reason: the formatting a spec author
      // reaches for must not silently change the contract.
      // A bullet that WRAPS declares on its continuation lines too. Markdown line length is a
      // typographic choice, and it was silently deciding the contract: a design that listed
      // eleven files under one bullet had the first two enforced and the other nine invisible,
      // because only the line carrying the `- ` qualified (the field run I18N-01, 2026-09-07 — the
      // implementer was blocked from writing `Sidebar.test.tsx`, which its own design.md
      // declared on line 115).
      //
      // The continuation rule is deliberately narrow, and "begins with a backtick" was NOT
      // narrow enough — the first attempt at this fix let through a sentence that merely
      // happened to start with a cited path, and its own negative test caught it. A wrapped
      // DECLARATION has one of two shapes: the path is the whole line, or the path is followed
      // by the em-dash that every row in these designs uses to introduce its reason. A citation
      // continues a sentence instead ("`src/lib/reference.ts` mentions elsewhere:").
      //
      // Erring narrow is deliberate. Blocking a declared file is a bug and someone notices
      // within minutes; admitting a merely mentioned one is a hole nobody notices at all, and
      // a guard with a hole is worse than a guard that is occasionally too strict.
      // Two continuation shapes, both unmistakable, both drawn from real designs:
      //   1. a comma-separated LIST of backticked paths and nothing else — how a long file
      //      list actually wraps: "`a/page.test.tsx`, `b/page.test.tsx`,"
      //   2. a single backticked path followed by the em-dash that introduces its reason:
      //      "`src/components/layout/Sidebar.tsx` — every literal replaced with …"
      // A citation matches neither, because it goes on being a sentence.
      const declares  = /^\s*(?:[-*+]\s*|\d+[.)]\s*|\|\s*)(?:\*\*|__|\*|_)?\s*`/.test(line);
      const contList  = /^\s+(?:`[^`]+`\s*,\s*)*`[^`]+`\s*,?\s*$/.test(line);
      // `(?:\s|$)` after the dash, not `\s`: a wrapped list often ends its LAST entry with the
      // dash sitting at end-of-line and the reason continuing on the next one —
      //     `src/app/api/cron/visa-eligibility/route.integration.test.ts` —
      //     Track B, real: each calls its real route against its real source
      // Requiring whitespace after the dash silently dropped that final entry, so a
      // three-file list declared two (the field run DATA-03, 2026-09-07).
      const contDash  = /^\s+(?:\*\*|__|\*|_)?`[^`]+`(?:\*\*|__|\*|_)?\s*[—–-](?:\s|$)/.test(line);
      if (!declares && !contList && !contDash) continue;
      for (const t of line.matchAll(/`([^`]+)`/g)) {
        const p = t[1].trim().replace(/\\/g, '/').replace(/^\.\//, '');
        if (p && looksLikePath(p)) out.push(p);
      }
    }
    return out;
  };

  const create = section('Files to CREATE');
  const modify = section('Files to MODIFY');
  const forbid = section('Files that MUST NOT be modified');

  if (create.length === 0 && modify.length === 0 && forbid.length === 0) return null;
  return { allowed: [...create, ...modify], forbidden: forbid };
}

/**
 * Harness surfaces the implementer legitimately writes regardless of story scope.
 *
 * **`scripts/` was on this list and should never have been.** In a GENERATED PROJECT that
 * directory is not the harness — it is the project's own executable guard suite. the field run keeps
 * twenty-five files there: `check-db-write-errors.test.ts`, `check-single-countdown-derivation
 * .test.ts`, `check-i18n-key-parity.test.ts` and the rest, every one a tree-wide invariant other
 * stories depend on and several of them sealed by a receipt. The harness's OWN copies live under
 * `.sisaas/scripts/`, which is still exempt through the `.sisaas/` entry.
 *
 * What the exemption bought, measured 2026-09-10: INF-10 declared
 * `scripts/check-db-write-errors.test.ts` in its contract, and its first edit to that file was
 * allowed **before `sisaas story start` had even succeeded** — the story was not in progress and
 * the guard did not care. UI-14's own deliverable, `scripts/check-consent-type-restatement
 * .test.ts`, sat outside scope protection for the same reason. Both implementers reported it
 * rather than enjoying it. Any agent could have rewritten another story's guard, under any story,
 * and nothing would have refused.
 *
 * The other entries are genuinely harness: `specs/` and `progress/` and `docs/` are the working
 * documents a story is expected to append to, and `templates/`, `rules/`, `mcp-configs/`,
 * `.claude/` and `state.json` are the harness's own installation. A project guard is none of
 * those — it is source, it is tested, and it belongs to whoever declared it.
 */
function isHarnessPath(rel) {
  return /^(specs|progress|docs|templates|rules|mcp-configs|\.sisaas)\//.test(rel)
      || /^\.claude\//.test(rel)
      || rel === 'state.json';
}

/**
 * Path match that tolerates a declared directory covering files beneath it — but only when the
 * design SAID directory.
 *
 * A bare token expanded to its whole subtree, and that turns one stray citation into a blanket
 * write permit. Found 2026-09-10 by a spec author running this parser against its own draft
 * before submitting it: 15 allowed paths for 14 real files, and the extra was `src/`, harvested
 * from a prose reason that ended "no consumer under `src/`". That single row would have
 * authorised every write anywhere in the source tree — switching the scope guard off for the
 * whole story while `sisaas trace` and every other reader still reported a tidy 14-file contract.
 *
 * So the subtree expansion now needs explicit intent: a trailing slash, or a glob. `src/lib/x/**`
 * and `src/lib/x/` cover what is beneath them; `src` and `src/lib/x` do not.
 *
 * Checked before tightening: across every spec in the field run, exactly one declared token was a
 * bare directory, and it was a code snippet a different parser defect had harvested from prose in
 * a closed story — inert, matching nothing on disk. No story relied on the old behaviour, which
 * is the only reason this is a fix rather than a breaking change.
 */
function matches(rel, declared) {
  const isGlob = declared.includes('*');
  const isExplicitDir = declared.endsWith('/');
  const d = declared.replace(/\/$/, '');
  if (rel === d || rel.endsWith('/' + d) || path.basename(rel) === d) return true;
  if ((isExplicitDir || isGlob) && rel.startsWith(d.replace(/\/?\*+$/, '') + '/')) return true;
  return false;
}

// A3 (2026-10-05): a blocking guard never defers to the project's copy — it runs from the plugin AND
// from the project, and a refusal may arrive twice with the same verdict. Deferring could not see
// whether Claude Code loaded the project settings at all (untrusted workspace, --setting-sources):
// a guard that stepped aside for a copy that never ran guarded nothing. See hooks/lib/defer-to-project.js.

let raw = '';
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const event   = JSON.parse(raw);
    const tool    = event.tool_name || event.tool || '';
    const input   = event.tool_input || event.input || {};
    const filePath = input.file_path || input.path || '';

    if (!['Write', 'Edit', 'MultiEdit'].includes(tool)) process.exit(0);
    if (!isCodeFile(filePath)) process.exit(0);

    // ── Resolve the project from the FILE, not from the shell ────────────────────
    //
    // Duplicated verbatim in check-transition-gate.js and check-freeze.js, deliberately:
    // these hooks are standalone scripts with no build step and nothing to import from.
    // The bug it fixes was identical in all three — `path.join(process.cwd(), 'state.json')`
    // ties a guard about a FILE to wherever the shell happens to stand. That blocked edits to
    // unrelated repositories, and, far worse, ALLOWED the guarded writes whenever the shell was
    // parked outside the project. Verified on the transition gate: `cd ..` walked straight
    // through it, exit 0.
    function findProjectRoot(target) {
      let dir;
      try { dir = path.dirname(path.resolve(target)); }
      catch { return null; }
      for (let i = 0; i < 40 && dir; i++) {
        // A state.json carrying `_fixture` is a test asset (scripts/fixtures/),
        // not a project — skip it and keep walking up.
        // v2 layout first (.sisaas/state.json), then the v1 root location.
        const v2 = path.join(dir, '.sisaas', 'state.json');
        const candidate = fs.existsSync(v2) ? v2 : path.join(dir, 'state.json');
        if (fs.existsSync(candidate) && !isFixtureState(candidate)) return dir;
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
      return null;
    }

    function isFixtureState(statePath) {
      try {
        return Object.prototype.hasOwnProperty.call(
          JSON.parse(fs.readFileSync(statePath, 'utf-8')), '_fixture');
      } catch { return false; }
    }

    const projectRoot = findProjectRoot(filePath);
    if (!projectRoot) process.exit(0);
    try {
      if (require('./lib/guard-mode.js').isSkipped('check-spec-freeze', projectRoot)) process.exit(0);
    } catch { /* A stale copy keeps the guard on. */ }

    const v2State = path.join(projectRoot, '.sisaas', 'state.json');
    const statePath = fs.existsSync(v2State) ? v2State : path.join(projectRoot, 'state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    // Phases are identified by NAME ('implementation'); legacy projects may
    // still carry the old numeric value (11) — accept both when reading.
    const phase = state.current_phase;
    if (phase !== 'implementation' && phase !== 11) process.exit(0);

    // ── DIRECT LANE (`sisaas tweak start`) ───────────────────────────────────────
    //
    // The one case this guard was charging too much for: the founder looking at his own
    // product and asking for something small. Measured on the field run, 2026-09-16 — nine of
    // his ten requests that day were one-screen fixes (a logo colour, a duplicated notice, a
    // dead toggle), and every one of them paid the full toll: register a story, write a
    // requirements.md, enumerate the files IN ADVANCE, flip a status. The same price as
    // rewriting the points engine. The guard is not wrong; it simply cannot tell an agent
    // wandering out of its contract from a founder pointing at his screen.
    //
    // So the distinction is made explicit and recorded, rather than inferred. `sisaas tweak
    // start "<what>"` writes an open lane into state.json with its base commit, and this hook
    // steps aside for the duration. `sisaas tweak done` writes the real changed-file list into
    // `direct_lane_log`, so the trace survives — taken from what HAPPENED instead of from what
    // was declared beforehand, which for a change this size is the better evidence of the two.
    //
    // ONLY this gate lifts. `check-freeze.js` (frozen paths), `check-bash-write.js`,
    // `check-nul-bytes.js` and `check-destructive-command.js` are separate hooks and all still
    // run. Nothing about whether the change is CORRECT is relaxed — only the requirement to
    // have predicted which files it would touch.
    const lane = state.direct_lane;
    if (lane && lane.id) process.exit(0);

    // ── BUILD-FIRST MODE (`sisaas profile set fast`, or `sisaas axis set build_shape build-first`) ─────────────────────────
    //
    // In this mode there ARE no per-story specs to freeze or scope against: every MVP story is
    // built first, from the backlog, and the whole product is tested and reviewed afterwards.
    // A guard that demands a design.md which the mode never writes would block every write of
    // the phase. Same lifting as the direct lane, and the same hooks keep running (frozen
    // paths, bash-write, destructive commands, transition gate).
    if (state.build_shape === 'build-first' || state.implementation_mode === 'build-first') process.exit(0);

    // Read feature list
    const listPath = path.join(projectRoot, 'specs', 'feature_list.json');
    if (!fs.existsSync(listPath)) process.exit(0);

    // An imported backlog keeps its original bytes. Match the CLI reader's UTF-8 BOM handling.
    const list    = JSON.parse(fs.readFileSync(listPath, 'utf-8').replace(/^\uFEFF/, ''));
    // Both shapes `sisaas story start` reads — a bare array, and `{ stories: [...] }` — as
    // check-leader-idle.js already did. This read `list.stories` alone, so with an array every
    // write met SPEC FREEZE naming `sisaas story start <id>`; the command succeeded and the next
    // write was refused again — a way out that led back in (check-refusal-journeys.js, 2026-10-04).
    const stories = Array.isArray(list) ? list : (list.stories || list.features || []);

    const active = stories.filter(s =>
      s.status === 'in_progress' || s.status === 'spec_ready'
    );

    if (active.length > 0) {
      // ── Gate 2 — SCOPE GUARD ────────────────────────────────────────────
      // Only enforce against stories actually being implemented. A story at
      // "spec_ready" has not been handed to the implementer yet.
      //
      // Several stories may be in_progress at once — semi/autonomous mode runs
      // independent stories concurrently. The story that owns a write is the
      // one whose design.md declares the path, NOT the first one in the array.
      // 2026-08-27: with three stories in_progress this guard resolved every
      // write to the first one and blocked INFRA-06 citing INFRA-02's scope.
      const impls = active.filter(s => s.status === 'in_progress');
      if (impls.length === 0) process.exit(0);

      const rel = path.relative(projectRoot, path.resolve(filePath))
        .replace(/\\/g, '/');

      if (isHarnessPath(rel)) process.exit(0);

      const scopes = impls
        .map(s => {
          const id = s.id || s.story_id || '';
          if (!id) return null;
          // design.md first, then requirements.md (2026-09-03, §X). The light-rigor protocol
          // tells a `risk: low` spec author to merge the design INTO requirements.md — and §R
          // made this guard fail closed when design.md carries no rows. So a story specced
          // exactly as the protocol orders blocked its own implementer on every write: two
          // correct rules that cancel each other. The fallback is additive on purpose — it can
          // only admit stories that are failing closed today, and cannot loosen a story that
          // does have a design.md, because that branch is tried first and wins.
          const dir = path.join(projectRoot, 'specs', id);
          const scope = parseDesignScope(path.join(dir, 'design.md'))
                     || parseDesignScope(path.join(dir, 'requirements.md'));
          return scope ? { id, scope } : null;
        })
        .filter(Boolean);
      // FAIL CLOSED (2026-09-03, §R). This used to `exit(0)`: a story whose design.md was
      // missing — or whose file lists could not be parsed — declared no contract, and the guard
      // read that as "nothing to enforce" and allowed every write. VIEW-03 nearly shipped that
      // way: its spec author merged design into requirements.md under the light-rigor allowance,
      // which is legitimate, and the scope guard silently switched itself off. Two correct
      // decisions combined to disable a mechanism, and nothing said so.
      //
      // A guard that fails open is worse than no guard, because it reports success. The story
      // that genuinely has no file lists is the story that has not been specced yet — and code
      // must not be written for it either way.
      if (scopes.length === 0) {
        const ids = impls.map(s => s.id || s.story_id || '(unnamed)').join(', ');
        const reason =
          '\n⛔  NO DECLARED SCOPE — writing blocked\n\n' +
          `In-progress: ${ids}\n` +
          `"${rel}" cannot be checked, because no in_progress story declares a file contract.\n\n` +
          'The guard reads the file lists from `specs/<STORY>/design.md`, falling back to\n' +
          '`requirements.md` when there is no design.md (a merged light-rigor spec), under the\n' +
          'headings "Files to CREATE", "Files to MODIFY" and "Files that MUST NOT be modified" —\n' +
          'one path per row, in backticks. It reads nothing else: not tasks.md, not prose.\n\n' +
          'Likely causes:\n' +
          '  · neither file carries those three headings;\n' +
          '  · the headings are worded differently, or the rows carry no backticked paths.\n\n' +
          'This is a spec gap, not a code problem: stop, report to ss-leader, and get the rows\n' +
          'added. Do NOT work around it by editing design.md yourself mid-implementation.\n';
        process.stderr.write(reason);
        recordBlock({ hook: 'check-spec-freeze', tool, reason, target: filePath, projectRoot });
        // refusal:by-design human-authority: a story's file contract is its spec, and a spec changes only by human re-approval
        process.exit(2);
      }

      // The OWNER is the active story whose CREATE/MODIFY declares the path.
      // A MUST-NOT entry binds only the story whose design.md it appears in:
      // it says "this story does not touch that file", and in concurrent
      // runs it is routinely deferential — "vitest.config.ts belongs to
      // INFRA-06, in flight". Treating it as a global veto blocked INFRA-06
      // from its own declared files (2026-08-27, second attempt at this fix).
      const owner = scopes.find(({ scope }) => scope.allowed.some(f => matches(rel, f)));

      if (!owner) {
        // Nobody declares it. If some active story explicitly forbids it, say
        // so — the message is more useful than a generic out-of-scope.
        for (const { id, scope } of scopes) {
          const forbidden = scope.forbidden.find(f => matches(rel, f));
          if (forbidden) {
            const reason =
              '\n⛔  SCOPE VIOLATION — writing blocked\n\n' +
              `"${rel}" is listed under "Files that MUST NOT be modified" in\n` +
              `specs/${id}/design.md (matched: "${forbidden}") and no in_progress\n` +
              'story declares it under Files to CREATE / MODIFY.\n\n' +
              'This is a deterministic guard — agent instructions cannot override it.\n' +
              'If this file genuinely must change, that is a spec change: stop, report\n' +
              'to ss-leader, and get design.md revised and re-approved by the human.\n';
            process.stderr.write(reason);
            recordBlock({ hook: 'check-spec-freeze', tool, reason, target: filePath, projectRoot });
            // refusal:by-design human-authority: lifting a MUST-NOT row is a spec change, and a spec changes only by human re-approval
            process.exit(2);
          }
        }
      }

      // Before calling this scope creep, rule out the far more common cause: the story IS
      // specced and DOES declare this file, and nobody moved it to `in_progress`.
      //
      // The message below assumes an implementer reaching outside its contract. Twice on
      // 2026-09-09 the truth was the opposite — a leader dispatched an implementer against a
      // `spec_ready` story and forgot the status flip, and the guard reported "not declared in
      // the design.md of any in_progress story" about a file that was, in fact, declared. That
      // sentence is true and useless: it points at scope creep that did not happen, names only
      // the OTHER stories' contracts, and leaves the reader to guess. The second time it cost
      // 214k tokens and a full agent round-trip that produced no code.
      //
      // A guard's job is not only to stop the wrong write. When it stops the right write for a
      // procedural reason, it has to say which procedure, because it is the only thing in the
      // system that knows.
      if (!owner) {
        const waiting = active
          .filter(s => s.status === 'spec_ready')
          .map(s => {
            const id = s.id || s.story_id || '';
            if (!id) return null;
            const dir = path.join(projectRoot, 'specs', id);
            const scope = parseDesignScope(path.join(dir, 'design.md'))
                       || parseDesignScope(path.join(dir, 'requirements.md'));
            return scope && scope.allowed.some(f => matches(rel, f)) ? id : null;
          })
          .filter(Boolean);

        if (waiting.length > 0) {
          const reason =
            '\n⛔  STORY NOT STARTED — writing blocked\n\n' +
            `"${rel}" IS declared in specs/${waiting[0]}/design.md.\n` +
            `But ${waiting.length > 1 ? `${waiting.join(', ')} are` : `${waiting[0]} is`} ` +
            `"spec_ready", not "in_progress",\n` +
            'and the scope guard only admits writes for a story that has been started.\n\n' +
            'This is NOT scope creep, and it is not yours to fix. A spec_ready story has\n' +
            'been written but not handed to an implementer, and dispatching one without\n' +
            'starting it is a leader error — the commonest one there is.\n\n' +
            'ss-leader: start it with the CLI, then re-dispatch or resume the implementer:\n\n' +
            `    sisaas story start ${waiting[0]}\n\n` +
            // This line used to print `specs/feature_list.json → <id>: "spec_ready" → "in_progress"`
            // — a hand edit. A hand-flipped status skips every check `story start` makes (spec
            // complete, rigor tier, open dependencies, an overlapping contract, a drifted install)
            // and records no base_sha, the commit the reviewer's diff is measured from. The guard
            // was naming the one way out that disarms the others (2026-10-04).
            'Not a hand edit of specs/feature_list.json: `story start` checks the spec, the\n' +
            'dependencies and overlapping contracts first, and records base_sha — the commit\n' +
            "the reviewer's diff is measured from. A hand-flipped status skips all of it.\n\n" +
            'Implementer: STOP here and report this. Do NOT start the story yourself — no\n' +
            '`story start`, no edit to feature_list.json. A story that starts itself is a\n' +
            'story nobody decided to start.\n';
          process.stderr.write(reason);
          recordBlock({ hook: 'check-spec-freeze', tool, reason, target: filePath, projectRoot });
          process.exit(2);
        }

        const reason =
          '\n⛔  OUT OF SCOPE — writing blocked\n\n' +
          `"${rel}" is not declared in the design.md of any in_progress story\n` +
          `(${scopes.map(x => x.id).join(', ')}).\n\n` +
          scopes.map(({ id, scope }) =>
            `Declared for ${id}:\n` + scope.allowed.map(f => `  · ${f}`).join('\n')
          ).join('\n\n') + '\n\n' +
          'Scope creep is the most common way an SDD cycle silently stops being\n' +
          'spec-driven. If this file is genuinely needed, it is a spec change:\n' +
          'stop, report to ss-leader, and get design.md revised and re-approved.\n\n' +
          'Do NOT work around this by editing design.md yourself mid-implementation.\n\n' +
          'LEADER, if this is a small change the founder asked for while looking at\n' +
          'the product — a colour, a label, a notice, a dead control — it does not\n' +
          'need a spec and should not pay for one:\n\n' +
          '    sisaas tweak start "<what he asked for>"\n' +
          '    …make the change, keep the suite green…\n' +
          '    sisaas tweak done\n\n' +
          'That lifts THIS gate only. Frozen paths, the shell-write guard and the\n' +
          'suite all stay on, and the closing diff is written into the record — so\n' +
          'the trace comes from what changed instead of from what was predicted.\n';
        process.stderr.write(reason);
        recordBlock({ hook: 'check-spec-freeze', tool, reason, target: filePath, projectRoot });
        process.exit(2);
      }

      process.exit(0);
    }

    // No active story — block
    const pending = stories.filter(s => s.status === 'pending');
    const done    = stories.filter(s => s.status === 'done');

    const reason =
      '\n⛔  SPEC FREEZE — writing blocked\n\n' +
      'No story is in "in_progress" or "spec_ready" state.\n' +
      'Code cannot be written without an approved spec.\n\n' +
      'SDD cycle:\n' +
      '  1. ss-leader selects the next pending story\n' +
      '  2. ss-spec-author generates requirements.md + design.md + tasks.md + [story-id].feature\n' +
      '  3. Human approves the 4 spec files  ← mandatory freeze point\n' +
      '  4. ss-leader runs `sisaas story start <id>`  (never a hand edit of the status)\n' +
      '  5. ss-implementer writes code   ← this hook allows writing here\n\n' +
      `Story counts: ${pending.length} pending · ${active.length} active · ${done.length} done\n\n` +
      'A small change the founder asked for while looking at the product does not\n' +
      'need any of this. `sisaas tweak start "<what>"` opens the direct lane, which\n' +
      'lifts THIS gate and nothing else; `sisaas tweak done` writes the diff into\n' +
      'the record. Use it for a colour, a label, a notice, a dead control — not for\n' +
      'work that has a story waiting to be specced.\n\n' +
      'Reference: .sisaas/CHECKPOINTS.md → implementation section\n';
    process.stderr.write(reason);
    recordBlock({ hook: 'check-spec-freeze', tool, reason, target: filePath, projectRoot });
    process.exit(2);

  } catch {
    process.exit(0); // Fail open on any error
  }
});
