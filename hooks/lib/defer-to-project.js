'use strict';
// One hook, one run (A1, 2026-10-05) — required by every hook Claude Code launches directly.
//
// A project made by `sisaas init` registers its OWN copies of the hooks in `.claude/settings.json`
// (`node .claude/hooks/<hook>.js`), and the installed plugin registers the same files from
// `hooks/hooks.json`. Claude Code runs both. Measured by scripts/check-e2e-claude.js against the
// real Claude Code 2.1.289: in 7 of 7 hooked sessions every hook ran twice, both copies refused,
// and the model saw whichever finished first.
//
// DECISION: the PROJECT copy is authoritative when — and only when — it IS the plugin's guard.
// The plugin copy exits 0 without a word only if ALL of these hold:
//   · it is not itself the copy the project registers;
//   · the project's `.claude/settings.json` (or `.local.json`) registers, for the SAME hook event
//     and under a matcher that covers THIS call's tool, the command spelled EXACTLY
//     `node .claude/hooks/<same file>` — the form `sisaas init` writes. Anything else (`echo node
//     .claude/hooks/x.js`, a wrapper, another path) is a command this cannot vouch for;
//   · the registered copy, and every file it loads (this lib, a dispatcher's sub-hooks, the
//     monitor a wrapper spawns), is BYTE-IDENTICAL (sha256) to the plugin's own.
//
// R4-01/R4-02 (2026-10-05, an adversarial review) are why the last two exist. The first version
// deferred to any existing file of the right name: a project copy reduced to `process.exit(0)`, a
// settings line rewritten to `echo …`, or a STALE copy from before this sprint's fixes each left
// no guard at all — and the stale case is every project created before an upgrade. Now a copy
// that differs in one byte is not the plugin's guard, so the plugin guards: a double fire is a
// cost, a hole is not. session-start says so once per session, naming `sisaas upgrade`.
//
// What it cannot see, stated: whether Claude Code actually LOADED the project settings. A session
// launched with `--setting-sources user`, or a workspace whose trust prompt was declined, skips
// the project's hooks — and the plugin copy, finding an identical copy registered, defers to a
// copy that never runs. Identity closes tampering and staleness; it cannot prove execution.
//
// A3 (founder ruling, 2026-10-05) is what that blind spot costs, and who may pay it: a BLOCKING
// guard never defers (NEVER_DEFER below). It runs from both copies; inside a project whose
// settings did load, the same refusal arrives twice — the same verdict, from the same bytes. That
// is a cost. A guard deferring to a copy that never ran is a hole, and the one thing a guard may
// not have. Only advisory and recording hooks keep deferring: when they lose the bet the price is
// a missed nudge or a missed log line, and when they win it is every recorder writing once.
// scripts/check-hooks-wiring.js refuses a hook that can exit 2 and is in neither list below.
//
// Standalone on purpose, like every hook: no dependency, fail open (`null` = act) on any error.
// A hook requires this inside a try/catch, so a project copy whose `lib/` is missing acts too.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const WIN = process.platform === 'win32';
const same = (a, b) => (WIN ? a.toLowerCase() === b.toLowerCase() : a === b);

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function sha(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch { return null; }
}

/**
 * Claude Code's matcher: empty / `*` / absent matches everything; a plain `A|B` list matches those
 * names exactly; anything else is a regular expression. Anchored here on purpose — an unanchored
 * reading could only ever match MORE, and matching more is how a deferral would open a hole.
 */
function covers(matcher, subject) {
  if (matcher === undefined || matcher === null || matcher === '' || matcher === '*') return true;
  if (typeof matcher !== 'string' || typeof subject !== 'string' || !subject) return false;
  if (/^[A-Za-z0-9_|]+$/.test(matcher)) return matcher.split('|').includes(subject);
  try { return new RegExp('^(?:' + matcher + ')$').test(subject); } catch { return false; }
}

/** The command `sisaas init` writes for a hook — the only spelling a plugin copy defers to. */
const canonical = (name) => `node .claude/hooks/${name}`;

/**
 * Files a hook loads besides itself, by hook name, relative to its directory. A deferral vouches
 * for what will RUN, so a dispatcher's sub-hooks and a wrapper's monitor are part of the copy.
 */
const GUARD_MODE_DEPS = ['lib/guard-mode.js', 'lib/secret-shapes.js'];
const DEPENDS = {
  'session-start.js': GUARD_MODE_DEPS,
  'record-delegation.js': ['lib/project-log.js', ...GUARD_MODE_DEPS],
  'check-leader-idle.js': GUARD_MODE_DEPS,
  'check-report-cap.js': GUARD_MODE_DEPS,
  'warn-context-occupancy.js': GUARD_MODE_DEPS,
  'post-write-dispatch.js': ['record-scratch.js', 'lib/scratch-ledger.js', 'heavy-lock-release.js', 'check-nul-bytes.js', 'warn-unguarded-write.js', 'warn-test-weakening.js',
    'check-marker-ids.js', 'post-write-phase11.js', 'ss-learn-capture.js', 'session-checkpoint.js', 'track-token-usage.js', 'track-trajectory.js',
    ...GUARD_MODE_DEPS],
  'insaits-security-wrapper.js': ['insaits-security-monitor.py'],
};

/**
 * The blocking guards (A3): every launched hook whose exit 2 refuses a tool call. They do not call
 * this helper at all, and `deferredToProject` answers "act" for them anyway — a stale project or
 * plugin copy that still asks gets the same answer.
 */
const NEVER_DEFER = new Set([
  'check-secret-read.js', 'check-transition-gate.js', 'check-freeze.js', 'check-spec-freeze.js',
  'check-destructive-command.js', 'check-bash-write.js', 'check-heavy-command.js',
  'check-human-gate.js', 'check-local-browser.js',
  // Opt-in (SS_ENABLE_INSAITS) and fail-open, but it forwards the monitor's exit 2 as a refusal of
  // the call: when it blocks, it blocks a tool, so it is a guard. Running twice costs a second
  // Python scan per call while enabled — paid only by sessions that turned it on.
  'insaits-security-wrapper.js',
]);

/**
 * Hooks that can exit 2 and still defer, each with the reason its exit 2 is not a guard's.
 * Read by scripts/check-hooks-wiring.js; a new entry needs a reason as concrete as this one.
 */
const ADVISORY_EXIT2 = {
  // A Stop hook: exit 2 holds the session open ONCE (`stop_hook_active`) with one sentence asking
  // the leader to dispatch or say why not. It refuses no tool call and protects nothing; it states
  // itself that it "costs one sentence and not a refusal". Twice would nag twice in the same turn,
  // and losing the deferral bet loses one nudge.
  'check-leader-idle.js': 'a once-per-session nudge on Stop; refuses no tool call',
  // A SubagentStop hook: exit 2 keeps ONE subagent open once (`stop_hook_active`) to shorten a report
  // that is over 40 lines, after saving the full text. It refuses no tool call and protects nothing;
  // twice would save the same file once (content-addressed) and ask the same thing twice, and losing
  // the deferral bet loses one request to shorten.
  'check-report-cap.js': 'a once-per-subagent request on SubagentStop to shorten a report; refuses no tool call',
};

/** Is the copy in `projHooks` byte-identical to the plugin's `pluginHooks` for `name` and what it loads? */
function identicalCopy(pluginHooks, projHooks, name) {
  for (const rel of [name, 'lib/defer-to-project.js', ...(DEPENDS[name] || [])]) {
    const a = sha(path.join(pluginHooks, rel));
    const b = sha(path.join(projHooks, rel));
    if (!a || !b || a !== b) return false;
  }
  return true;
}

/**
 * The project copy this plugin-invoked hook defers to, or null when it must act itself.
 * `hookFile` is the caller's `__filename`; `eventName` is the hook event the caller is registered
 * for, used when the payload does not carry `hook_event_name`.
 */
function deferredToProject(hookFile, event, eventName) {
  try {
    if (!event || typeof event !== 'object') return null;
    const own = path.resolve(hookFile);
    const name = path.basename(own);
    if (NEVER_DEFER.has(name)) return null;                    // A3: a guard always acts
    const projectDir = process.env.CLAUDE_PROJECT_DIR
      || (typeof event.cwd === 'string' && event.cwd) || process.cwd();
    const hookEvent = (typeof event.hook_event_name === 'string' && event.hook_event_name) || eventName;
    if (!hookEvent) return null;
    // SessionStart's matcher is matched against the session source, a tool event's against the tool.
    const subject = typeof event.tool_name === 'string' ? event.tool_name
      : (hookEvent === 'SessionStart' && typeof event.source === 'string' ? event.source : undefined);
    // The canonical command is relative: Claude Code resolves it against the cwd hooks are spawned
    // in, which is this process's cwd.
    const projHooks = path.resolve(process.cwd(), '.claude', 'hooks');
    const target = path.join(projHooks, name);
    if (same(target, own)) return null;                        // this IS the project's copy

    let registered = false;
    for (const file of ['settings.json', 'settings.local.json']) {
      const s = readJson(path.join(projectDir, '.claude', file));
      const groups = s && s.hooks && Array.isArray(s.hooks[hookEvent]) ? s.hooks[hookEvent] : [];
      for (const g of groups) {
        if (!g || !Array.isArray(g.hooks) || !covers(g.matcher, subject)) continue;
        if (g.hooks.some(h => h && h.type === 'command' && typeof h.command === 'string' && h.command.trim() === canonical(name))) registered = true;
      }
    }
    if (!registered) return null;
    if (!identicalCopy(path.dirname(own), projHooks, name)) return null;
    globalThis.__sisaasDeferredTo = target;                    // read by scripts/check-e2e-claude.js's tracer
    return target;
  } catch {
    return null;
  }
}

/**
 * The hook files a project registers (`node .claude/hooks/<f>`) whose copy differs from the
 * plugin's — what session-start warns about. [] when the project registers none, or all match.
 */
function projectCopyDrift(pluginHooks, projectDir) {
  const out = [];
  try {
    const projHooks = path.join(projectDir, '.claude', 'hooks');
    const names = new Set();
    for (const file of ['settings.json', 'settings.local.json']) {
      const s = readJson(path.join(projectDir, '.claude', file));
      for (const groups of Object.values((s && s.hooks) || {})) {
        for (const g of Array.isArray(groups) ? groups : []) {
          for (const h of (g && Array.isArray(g.hooks) ? g.hooks : [])) {
            const m = h && typeof h.command === 'string' && /\.claude[\\/]+hooks[\\/]+([\w.-]+\.js)/.exec(h.command);
            if (m) names.add(m[1]);
          }
        }
      }
    }
    for (const n of names) {
      if (!fs.existsSync(path.join(pluginHooks, n))) continue;   // a project guard of its own
      if (!identicalCopy(pluginHooks, projHooks, n)) out.push(n);
    }
  } catch { /* nothing to report */ }
  return out;
}

module.exports = { deferredToProject, projectCopyDrift, covers, identicalCopy, canonical, NEVER_DEFER, ADVISORY_EXIT2 };
