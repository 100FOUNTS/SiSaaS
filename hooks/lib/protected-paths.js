'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { findGuardProject, MODE_FILE, MODE_LOG } = require('./guard-mode');

const OWNERS = {
  '.claude/settings.json': 'upgrade',
  '.claude/settings.local.json': 'founder',
  [MODE_FILE]: 'guards',
  [MODE_LOG]: 'guards',
  [MODE_FILE + '.lock']: 'guards',
  '.sisaas/receipts.jsonl': 'receipts',
  '.sisaas/receipts.jsonl.lock': 'receipts',
  '.sisaas/upgrade-journal.json': 'upgrade',
  '.sisaas/upgrade-journal.json.tmp': 'upgrade',
  '.sisaas/backups': 'upgrade',
};

function within(relative, prefix) {
  return relative === prefix || relative.startsWith(prefix + '/');
}

function controlOwner(relative) {
  // macOS and Windows commonly use case-insensitive project volumes.
  const rel = process.platform === 'linux' ? relative : relative.toLowerCase();
  if (rel.toLowerCase() === MODE_FILE || within(rel.toLowerCase(), MODE_FILE + '.lock')) return 'guards';
  if (within(rel, '.claude/hooks') || within(rel, '.sisaas/backups')) return 'upgrade';
  if (within(rel, '.sisaas/receipts.jsonl.lock')) return 'receipts';
  return Object.hasOwn(OWNERS, rel) ? OWNERS[rel] : null;
}

// Preserve components until their parent is resolved. Normalizing a path
// containing symlink/.. before realpath can send it to a different directory.
function resolveTarget(base, target, links = 0) {
  const absolute = path.isAbsolute(target) ? target : base + path.sep + target;
  const missing = [];
  for (let candidate = absolute; ; candidate = path.dirname(candidate)) {
    try {
      return path.join(fs.realpathSync.native(candidate), ...missing);
    } catch {
      // A dangling symlink can still name a protected path that does not exist yet.
      if (links < 40) {
        let link;
        try { link = fs.readlinkSync(candidate); } catch { /* Not a symlink. */ }
        if (link !== undefined) {
          return path.join(resolveTarget(path.dirname(candidate), link, links + 1), ...missing);
        }
      }
      const parent = path.dirname(candidate);
      if (candidate === parent) return path.resolve(absolute);
      missing.unshift(path.basename(candidate));
    }
  }
}

function relativeTo(root, absolute) {
  return path.relative(root, absolute).split(path.sep).join('/');
}

function stateFile(root) {
  const modern = path.join(root, '.sisaas', 'state.json');
  return fs.existsSync(modern) ? modern : path.join(root, 'state.json');
}

function sameInode(target, name) {
  try {
    const stat = fs.statSync(name, { bigint: true });
    return stat.ino === target.ino && stat.dev === target.dev;
  } catch { return false; }
}

function matchHookInode(target, dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  return entries.some(entry => {
    const name = path.join(dir, entry.name);
    return entry.isDirectory() ? matchHookInode(target, name) : sameInode(target, name);
  });
}

function hardlinkOwner(targets, cwd) {
  let target;
  try { target = fs.statSync(targets[0].abs, { bigint: true }); } catch { return null; }
  if (!target.isFile() || target.nlink < 2n) return null;
  // An inode doesn't identify its other directory entries. Check the projects
  // visible from the written and resolved names and the session directory.
  const roots = targets.map(entry => entry.root);
  roots.push(findGuardProject(resolveTarget(process.cwd(), cwd)));
  for (const root of new Set(roots.filter(Boolean))) {
    if (sameInode(target, stateFile(root))) return { root, owner: 'state' };
    for (const [name, owner] of Object.entries(OWNERS)) {
      if (sameInode(target, path.join(root, name))) return { root, owner };
    }
    if (matchHookInode(target, path.join(root, '.claude', 'hooks'))) return { root, owner: 'upgrade' };
  }
  return null;
}

const GUIDANCE = {
  upgrade: 'The harness owns it. To restore or update it:  sisaas upgrade',
  founder: 'The founder edits their own settings in their own editor.',
  guards: 'The founder runs this in their own terminal:  sisaas guards mode <normal|light|off> --reason "<why>"',
  receipts: 'Use the owning command:  sisaas receipt seal (for a direct lane: sisaas tweak done)',
  state: 'Record facts with Edit on the project state or use the owning command: sisaas status shows the project state.',
};

// Check both names: replacing a symlink in a control directory also changes
// the harness, even when the symlink points outside the project.
function findProjectRootsForTarget(base, target) {
  const absolute = resolveTarget(base, target);
  const written = path.resolve(base, target);
  return [...new Set([absolute, written])].map(abs => ({
    abs, root: findGuardProject(path.dirname(abs)),
  }));
}

module.exports = { controlOwner, GUIDANCE, hardlinkOwner, relativeTo, resolveTarget, stateFile, findProjectRootsForTarget, within };
