#!/usr/bin/env node
/**
 * Runs after `npm install -g sisaas` (root package). The cross-platform half of
 * `install.sh` — same result, no bash required.
 *
 * It used to do two things wrong, and both were the same defect wearing
 * different clothes:
 *
 *   · It copied skills one by one from a HARDCODED list of eleven names. The
 *     repo had fourteen. A skill added after the list was written was never
 *     installed, and a skill DELETED from the repo stayed installed forever —
 *     which is how `ss-harness-scope` survived its own removal and kept
 *     answering to a name that no longer had a definition.
 *   · It assembled the plugin template itself, as a third implementation
 *     alongside `install.sh` and `cli/scripts/copy-template.js`. The three had
 *     already diverged: this one filtered with `!p.includes('.git')`, which also
 *     matches `.github` — the same one-character-class bug fixed twice before,
 *     in copy-template.js and in init.ts. `.github` carries the CI gates, the
 *     only enforcement that survives once the plugin and the CLI are gone.
 *
 * Now: nothing is listed, and nothing is assembled here. Skills ship as the
 * plugin directory (one copy, one name), and the template is whatever
 * `copy-template.js` produced. CATEDRA §69, §88.
 */
const { cpSync, mkdirSync, existsSync, rmSync, readdirSync, writeFileSync } = require('fs')
const { join, resolve } = require('path')
const { execFileSync } = require('child_process')
const os = require('os')

const PKG_DIR      = resolve(__dirname, '..')
const CLAUDE_DIR   = join(os.homedir(), '.claude')
const SKILLS_DST   = join(CLAUDE_DIR, 'skills')
const PLUGIN_DST   = join(SKILLS_DST, 'sisaas')
const TEMPLATE_DIR = join(CLAUDE_DIR, 'plugins', 'sisaas')

const log  = (m) => console.log(`[sisaas] ${m}`)
const warn = (m) => console.warn(`[sisaas] ${m}`)

/**
 * Legacy per-skill copies: `~/.claude/skills/ss-run/` next to the repo's
 * `skills/ss-run/` — two editable copies of the same skill, which is the drift
 * this project keeps paying for.
 *
 * The rule is derived, not listed: any `ss-*` directory that is NOT a plugin
 * (no `.claude-plugin/` inside) is a leftover copy. A list built from the repo
 * cannot clean up a skill that was deleted from the repo, because a deleted
 * skill is exactly the name such a list no longer contains.
 */
function removeLegacyCopies() {
  if (!existsSync(SKILLS_DST)) return 0
  let removed = 0
  for (const entry of readdirSync(SKILLS_DST, { withFileTypes: true })) {
    if (!entry.name.startsWith('ss-')) continue
    const dir = join(SKILLS_DST, entry.name)
    if (existsSync(join(dir, '.claude-plugin'))) continue
    rmSync(dir, { recursive: true, force: true })
    removed++
  }
  return removed
}

/**
 * The whole plugin as one directory. Claude Code auto-loads it every session and
 * namespaces the skills as `/sisaas:ss-run` — no marketplace, no publishing, and
 * no per-skill copy loop to fall out of date.
 */
function installPlugin() {
  const parts = ['.claude-plugin', 'agents', 'skills', 'hooks', 'scripts', 'skills-manifest.json']
  const present = parts.filter(p => existsSync(join(PKG_DIR, p)))
  if (!present.includes('.claude-plugin') || !present.includes('skills')) {
    warn('Plugin sources not found — skipping plugin install.')
    return false
  }

  rmSync(PLUGIN_DST, { recursive: true, force: true })
  mkdirSync(PLUGIN_DST, { recursive: true })
  for (const p of present) {
    cpSync(join(PKG_DIR, p), join(PLUGIN_DST, p), { recursive: true })
  }

  const count = readdirSync(join(PLUGIN_DST, 'skills'), { withFileTypes: true })
    .filter(d => d.isDirectory()).length
  log(`Plugin installed at ~/.claude/skills/sisaas/ (${count} skills)`)
  return true
}

/**
 * `cli/template/` is the assembled template — agents and hooks folded into
 * `.claude/`, repo-root checkers bundled in. It is a build output, so when it is
 * missing we run the assembler rather than writing a second one here.
 */
function installTemplate() {
  const bundled   = join(PKG_DIR, 'cli', 'template')
  const assembler = join(PKG_DIR, 'cli', 'scripts', 'copy-template.js')

  if (!existsSync(bundled) && existsSync(assembler)) {
    try {
      execFileSync(process.execPath, [assembler], { stdio: 'ignore' })
    } catch {
      warn('Could not build the template bundle — skipping template install')
      return
    }
  }
  if (!existsSync(bundled)) {
    warn('Template bundle not found — skipping template install')
    return
  }

  const dest = join(TEMPLATE_DIR, 'template')
  mkdirSync(TEMPLATE_DIR, { recursive: true })
  rmSync(dest, { recursive: true, force: true })
  cpSync(bundled, dest, { recursive: true })
  writeFileSync(join(TEMPLATE_DIR, '.template_path'), dest)
  log('Template installed at ~/.claude/plugins/sisaas/template/')
}

try {
  const removed = removeLegacyCopies()
  if (removed > 0) log(`Removed ${removed} legacy per-skill copies (now provided by the plugin)`)

  if (installPlugin()) {
    installTemplate()
    log('Restart Claude Code to load the skills.')
    log('Available: /sisaas:ss-new  /sisaas:ss-run  /sisaas:ss-status  /sisaas:ss-discover')
  }
} catch (err) {
  warn(`Install warning: ${err.message}`)
  warn('Run ./install.sh manually to finish the installation.')
}
