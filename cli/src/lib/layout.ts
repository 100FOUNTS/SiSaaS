import { existsSync } from 'fs'
import { join } from 'path'

/**
 * Project layout v2 — machinery under `.sisaas/`, deliverables at eye level.
 *
 * Until 2026-08-26 a generated project put ~85 machinery files at the root and
 * inside docs/ — templates, process docs, CHECKPOINTS, state.json, rules —
 * side by side with the ~30 documents the phases actually produce. The founder
 * opening the project could not tell the deliverables from the engine, which
 * is a real cost: the deliverables are the product of Harness 1, and they were
 * the hardest thing to find. v2 keeps at the root only what CANNOT move
 * (AGENTS.md — Claude Code looks for it there; .github/ — GitHub requires it;
 * init.sh/.env — convention) plus the work products (docs/, specs/, src/),
 * and everything the harness needs to operate lives under `.sisaas/`.
 *
 * Every resolver here falls back to the v1 location, so a pre-v2 project
 * keeps working with no migration — and `sisaas migrate-layout` converts in
 * place when the founder wants the clean root. The layout is DETECTED, never
 * declared: `.sisaas/state.json` existing is what makes a project v2, the
 * same way `state.json` existing is what makes a directory a project.
 */
export const SISAAS_DIR = '.sisaas'

export function isV2Layout(root: string = process.cwd()): boolean {
  return existsSync(join(root, SISAAS_DIR, 'state.json'))
}

/** v2 path if the project is v2 (or nothing exists yet — new projects are born v2); v1 otherwise. */
function resolve(root: string, v2Rel: string, v1Rel: string): string {
  if (isV2Layout(root)) return join(root, v2Rel)
  // Not v2. If the v1 artefact exists, use it; if NEITHER exists (fresh dir,
  // or the file simply is not created yet in a v2 project), prefer v2 so new
  // writes land in the new layout.
  const v1 = join(root, v1Rel)
  if (existsSync(v1)) return v1
  return existsSync(join(root, 'state.json')) ? v1 : join(root, v2Rel)
}

export const statePath         = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'state.json'), 'state.json')
export const checkpointsPath   = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'CHECKPOINTS.md'), 'CHECKPOINTS.md')
export const evidencePath      = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'EVIDENCE.md'), 'EVIDENCE.md')
export const handoffLegacyPath = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'HANDOFF.md'), 'HANDOFF.md')
export const factsPath         = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'facts.json'), 'facts.json')
export const openQuestionsPath = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'open-questions.json'), 'open-questions.json')
export const manifestPath      = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'skills-manifest.json'), 'skills-manifest.json')
export const progressDir       = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'progress'), 'progress')
export const processDir        = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'process'), join('docs', 'process'))
export const templatesDir      = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'templates'), 'templates')
export const rulesDir          = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'rules'), 'rules')
export const mcpConfigsDir     = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'mcp-configs'), 'mcp-configs')
export const projectScriptsDir = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'scripts'), 'scripts')
export const gitHooksDir       = (root = process.cwd()) => resolve(root, join(SISAAS_DIR, 'hooks'), 'hooks')
