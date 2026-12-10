import { existsSync } from 'fs'
import { spawnSync } from 'child_process'
import { join, resolve } from 'path'

/**
 * Feed the cross-project learning store after the CLI itself changes state.json.
 *
 * **The defect this answers.** `~/.claude/ss-learning/observations.jsonl` is the only
 * input `ss-learn` has, and it is captured by a PostToolUse hook matched on `Write|Edit`
 * of a file named `state.json`. Every path that writes state through this CLI —
 * `correct`, `gate approve`, `gate reject` — writes it with `fs`, not with the Write
 * tool, so **no PostToolUse event is ever emitted and the hook never sees the change**.
 * The second miss compounds it: a run orchestrated from a directory other than the
 * project root (which is exactly what `ss-run` prescribes — the orchestrator drives a
 * project it is not `cd`-ed into) never loads the project's `.claude/settings.json` at
 * all, so the hook is not even registered for the session.
 *
 * Observed across two consecutive runs
 * produced **zero** observations between them, and three `sisaas correct` calls filed in
 * one afternoon left no trace. The store held 16 entries from a single project, frozen
 * since 2026-08-13, which is below `ss-learn`'s own floor of two distinct projects. **The
 * mechanism that exists to improve the harness could not run at all**, and nobody could
 * see that from inside a run: every phase reported success, because capture failing is
 * silent by design (the hook fails open).
 *
 * **Why this spawns the hook instead of reimplementing it.** The capture logic — the
 * watermark in `captured_<pid>.json`, the project registry, the observation shape — is
 * one body of rules, and `copy-template.js` states the repo's position on the alternative:
 * "bundling a copy would be a second source for the same truth." A TypeScript
 * reimplementation here would drift from `hooks/ss-learn-capture.js` the first time either
 * changed. So the CLI synthesises the event the hook already knows how to read and lets
 * the hook do the work, in the project's own directory.
 *
 * **Why calling it twice is safe.** `captureStateChanges` reads `captured_<pid>.json`
 * first and only appends corrections past the recorded watermark, so a hook firing later
 * for the same write adds nothing. Idempotence is a property of the capture itself, not
 * something this helper arranges.
 *
 * Fails open, always: a project with no hook (`--skip-git` layouts, pre-v2 trees, a
 * partially upgraded checkout) is a project that learns nothing, never a command that
 * breaks. The caller is a gate signature or a correction — the learning store must never
 * be the reason one of those fails.
 */
export function captureLearning(root: string = process.cwd()): void {
  try {
    const hook = resolve(root, join('.claude', 'hooks', 'ss-learn-capture.js'))
    if (!existsSync(hook)) return

    // The shape `run(event)` reads: tool name and the written path. The basename is what
    // routes it to captureStateChanges — the hook resolves the real state file itself,
    // under .sisaas/ or at the v1 root, so this path only has to name the file.
    const event = JSON.stringify({
      tool_name: 'Write',
      tool_input: { file_path: resolve(root, 'state.json') },
    })

    spawnSync(process.execPath, [hook], {
      cwd: root,
      input: event,
      timeout: 5000,
      stdio: ['pipe', 'ignore', 'ignore'],
    })
  } catch {
    /* fail open — see above */
  }
}

/** Naming is advisory: reuse the reader's algorithm, never block a correction. */
export function suggestLearningPattern(candidate: string, root: string = process.cwd()): void {
  if (!candidate.trim()) return
  try {
    const reader = resolve(root, '.sisaas', 'scripts', 'ss-memory.js')
    if (!existsSync(reader)) return
    const result = spawnSync(process.execPath, [reader, 'suggest-pattern', candidate, '--json'], {
      cwd: root, encoding: 'utf8', timeout: 5000, maxBuffer: 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    if (result.status !== 0) return
    const hits: { pattern: string; count: number; projects: number }[] = JSON.parse(result.stdout)
    if (!Array.isArray(hits) || hits.some(hit => hit.pattern === candidate) || !hits.length) return
    console.log('Similar existing patterns — consider reusing a name (advisory):')
    for (const hit of hits) {
      console.log(`  ${hit.pattern}: ${hit.count} observation(s), ${hit.projects} project(s)`)
    }
    console.log(`  Keeping requested pattern: ${candidate}`)
  } catch { /* missing/older reader or unavailable store must not block correction */ }
}
