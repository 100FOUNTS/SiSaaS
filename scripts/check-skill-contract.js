#!/usr/bin/env node
/**
 * SiSaaS — Skill contract check
 *
 * Cross-checks three lists that used to drift apart silently:
 *   1. What each phase agent declares in its "## Skills to activate" section
 *   2. What skills-manifest.json says exists (required / base / conditional / builtin)
 *   3. What is actually installed in ~/.claude/skills/
 *
 * Exit 0 = contract holds. Exit 1 = a declared skill is unresolvable.
 * Run from a SiSaaS project root or from the SiSaaS repo root.
 */
'use strict';

const fs   = require('fs');
const path = require('path');
const os   = require('os');
const { requireScope } = require('./lib/scope');

const ROOT       = process.cwd();
const SKILLS_DIR = path.join(os.homedir(), '.claude', 'skills');

function findFile(name, dirs) {
  for (const d of dirs) {
    const p = path.join(ROOT, d, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// Layout v2 first: a project's manifest lives in .sisaas/ (same order as cli/src/lib/layout.ts
// manifestPath). Without it, running from a v2 project root — exactly where ss-preflight says to
// run this — printed "not found" and the agent worked around it by cd-ing into .sisaas/.
const manifestPath = findFile('skills-manifest.json', ['.sisaas', '.', 'template']);

// The installed plugin's `agents/` is the third candidate, and after 2026-08-11 it is
// often the only one: a project created since then does not carry a roster at all,
// because copying 24 files reproduced nothing while nobody guaranteed they were the
// copies being executed. A check that cannot find a roster and exits 1 is honest; one
// that finds an empty roster and reports clean is the failure direction a control must
// never take.
function installedPluginAgents() {
  const home = process.env.HOME || process.env.USERPROFILE
  if (!home) return null
  const p = path.join(home, '.claude', 'skills', 'sisaas', 'agents')
  return fs.existsSync(p) ? p : null
}

// 'agents/' is the plugin-root location (SiSaaS repo); '.claude/agents' is a project
// created before the roster stopped being copied.
const agentsDir    = ['agents', '.claude/agents']
  .map(d => path.join(ROOT, d)).find(d => fs.existsSync(d)) || installedPluginAgents();

if (!manifestPath) {
  console.error('✗ skills-manifest.json not found — run from a SiSaaS project or repo root');
  process.exit(1);
}
if (!agentsDir) {
  console.error('✗ No agents directory found (.claude/agents)');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

// Everything the manifest considers a legitimate name
const known = new Map(); // name -> category
for (const cat of ['required', 'base', 'conditional']) {
  for (const k of Object.keys(manifest[cat] || {})) {
    if (!k.startsWith('_')) known.set(k, cat);
  }
}
for (const k of (manifest.builtin?.skills || [])) known.set(k, 'builtin');
const removed = new Set(Object.keys(manifest.removed || {}).filter(k => !k.startsWith('_')));

// SiSaaS's own skills are always valid — DERIVED from skills/, never listed here.
//
// This was a hardcoded array, which is the drift this script exists to catch,
// sitting inside the script itself: adding a skill under skills/ and declaring it
// in an agent produced a BROKEN CONTRACT for a skill that was right there on
// disk. Whoever hit it would either edit the array or, worse, conclude the check
// was wrong and stop trusting it.
//
// Two layouts have to resolve, because this script runs from two places. In the
// repo (and in the installed plugin) skills/ is a sibling of scripts/. In a
// generated project it is not: `sisaas init` copies scripts/ and agents/ but not
// skills/ — so there the installed plugin is the source of truth. Resolving only
// the sibling made every generated project report its own phase-agent skills as
// BROKEN CONTRACT, which is the Phase 0 gate failing on a dependency that was
// installed the whole time.
const REPO_SKILLS = [
  path.join(__dirname, '..', 'skills'),
  path.join(SKILLS_DIR, 'sisaas', 'skills'),
].find(d => fs.existsSync(d))
if (REPO_SKILLS) {
  for (const d of fs.readdirSync(REPO_SKILLS, { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    if (!fs.existsSync(path.join(REPO_SKILLS, d.name, 'SKILL.md'))) continue
    known.set(d.name, 'sisaas')
  }
}

// Two places an agent can bind itself to a skill, both of which must resolve:
//   1. the "## Skills to activate" block
//   2. inline "Activate: `a`, `b`" lines (Phase 4 archetypes)
const declared = new Map(); // skill -> [agents]

function record(name, file) {
  if (!declared.has(name)) declared.set(name, []);
  const agent = file.replace(/\.md$/, '');
  if (!declared.get(name).includes(agent)) declared.get(name).push(agent);
}

// CATEDRA §125: a glob that stops matching turns this check green while it stops working.
const agentFiles = fs.readdirSync(agentsDir).filter(f => f.endsWith('.md'));
requireScope('agent files to scan for skill declarations', agentFiles.length, 10);

for (const file of agentFiles) {
  const text = fs.readFileSync(path.join(agentsDir, file), 'utf-8');

  const block = text.match(/##\s+Skills to activate\s*\n([\s\S]*?)(?=\n##\s|\n---|\s*$)/);
  if (block) {
    // Blockquote lines are prose, not declarations. Agents use "> …" to explain
    // why a capability has no skill, and those notes name skills by way of
    // saying they are NOT used — counting them would flag the explanation itself.
    const declarations = block[1]
      .split('\n')
      .filter(line => !/^\s*>/.test(line))
      .join('\n');
    for (const m of declarations.matchAll(/`([a-z][a-z0-9-]{2,})`/g)) record(m[1], file);
  }

  for (const line of text.matchAll(/^.*\bActivate:\s*(.+)$/gm)) {
    for (const m of line[1].matchAll(/`([a-z][a-z0-9-]{2,})`/g)) record(m[1], file);
  }
}

// The phase PROCESS docs also bind skills — `Primary:`/`Secondary:` lines in
// template/docs/process/phases/*.md. They were invisible to this check, which
// produced the audit's strangest number: the manifest said obsidian-markdown
// was declared by 16 agents, agents/ declared it ZERO times, and the 14 real
// declarations lived here, unscanned. What a process doc names must resolve
// exactly like what an agent names.
const phasesDir = ['template/docs/process/phases', 'docs/process/phases']
  .map(d => path.join(ROOT, d)).find(d => fs.existsSync(d))
if (phasesDir) {
  const phaseFiles = fs.readdirSync(phasesDir).filter(f => f.endsWith('.md'))
  requireScope('phase process docs to scan for skill bindings', phaseFiles.length, 10)
  for (const file of phaseFiles) {
    const text = fs.readFileSync(path.join(phasesDir, file), 'utf-8')
    for (const line of text.matchAll(/^\s*(?:Primary|Secondary):\s*(.+)$/gm)) {
      for (const m of line[1].matchAll(/`([a-z][a-z0-9-]{2,})`/g)) record(m[1], `process:${file}`)
    }
  }
}

const installed = name =>
  fs.existsSync(path.join(SKILLS_DIR, name)) ||
  (() => { try { return !!fs.lstatSync(path.join(SKILLS_DIR, name)); } catch { return false; } })();

// The contract has two halves with different subjects. "Declared → resolvable
// in the manifest" is a property of the REPO and holds anywhere. "Required →
// installed in ~/.claude/skills" is a property of the MACHINE — on a CI runner
// that directory cannot exist, and asserting it kept this check red on every
// remote run since the workflow existed, while the repo half was green the
// whole time. A check that can only pass on one machine is not in CI, it is in
// that machine. Under CI (or --no-install-check) the machine half reports as
// warnings; the repo half still blocks.
const SKIP_INSTALL = process.env.CI === 'true' || process.argv.includes('--no-install-check');

const errors = [], warnings = [];

for (const [skill, agents] of [...declared].sort((a, b) => b[1].length - a[1].length)) {
  const cat = known.get(skill);
  const who = `${agents.length} agent(s): ${agents.join(', ')}`;

  if (removed.has(skill)) {
    errors.push(`${skill} — declared by ${who}, but skills-manifest.json lists it as REMOVED\n      reason: ${manifest.removed[skill]}`);
  } else if (!cat) {
    errors.push(`${skill} — declared by ${who}, but absent from skills-manifest.json entirely`);
  } else if (cat === 'required' && !installed(skill)) {
    (SKIP_INSTALL ? warnings : errors)
      .push(`${skill} — REQUIRED by ${who}, not installed${SKIP_INSTALL ? ' on this machine (install check skipped: CI)' : ''}\n      fix: ${manifest.required[skill].install}`);
  } else if ((cat === 'base') && !installed(skill)) {
    warnings.push(`${skill} — base skill declared by ${who}, not installed (run install.sh)`);
  } else if (cat === 'conditional' && !installed(skill)) {
    warnings.push(`${skill} — conditional, not installed. Install when: ${manifest.conditional[skill].when}`);
  }
}

console.log('');
console.log('SiSaaS — Skill contract check');
console.log('─'.repeat(46));
console.log(`Agents scanned:    ${fs.readdirSync(agentsDir).filter(f => f.endsWith('.md')).length}`);
console.log(`Skills declared:   ${declared.size}`);
console.log('');

if (errors.length) {
  console.log('BROKEN CONTRACT');
  for (const e of errors) console.log(`  ✗ ${e}`);
  console.log('');
}
if (warnings.length) {
  console.log('WARNINGS (non-blocking)');
  for (const w of warnings) console.log(`  ⚠ ${w}`);
  console.log('');
}
if (!errors.length && !warnings.length) {
  console.log('✅ Every declared skill resolves against skills-manifest.json and is installed.');
  console.log('');
}

process.exit(errors.length ? 1 : 0);
