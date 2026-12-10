'use strict';

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { redact } = require('./secret-shapes.js');

const MODE_FILE = '.sisaas/guard-mode.json';
const MODE_LOG = '.sisaas/logs/guard-mode.jsonl';
const MODE_MAX_BYTES = 64 * 1024;
const MODES = ['normal', 'light', 'off'];
const FLOOR = [
  'check-destructive-command', 'check-secret-read', 'check-freeze', 'check-human-gate',
  'check-transition-gate', 'check-local-browser', 'insaits-security-wrapper',
  'insaits-security-monitor', 'session-start', 'heavy-lock-release', 'check-bash-write',
];
const LIGHT_SKIPS = [
  'check-spec-freeze', 'check-leader-idle', 'check-report-cap', 'check-marker-ids',
  'warn-unguarded-write', 'warn-test-weakening', 'warn-context-occupancy',
];
const OFF_ONLY = [
  'check-heavy-command', 'check-nul-bytes', 'record-delegation', 'record-scratch',
  'post-write-phase11', 'ss-learn-capture', 'session-checkpoint', 'track-token-usage',
  'track-trajectory',
];
const CONFIGURABLE = [...LIGHT_SKIPS, ...OFF_ONLY];

function lastAuditHash(projectRoot) {
  const log = path.join(projectRoot, MODE_LOG);
  let fd;
  try {
    if (!fs.lstatSync(path.dirname(log)).isDirectory()) throw new Error('Invalid audit directory');
    const { O_RDONLY, O_NONBLOCK, O_NOFOLLOW } = fs.constants;
    fd = fs.openSync(log, O_RDONLY | O_NONBLOCK | (O_NOFOLLOW || 0));
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Invalid audit file');
    // The audit grows indefinitely, but one record is bounded by the mode file size.
    const tail = Buffer.alloc(Math.min(stat.size, 2 * MODE_MAX_BYTES));
    if (fs.readSync(fd, tail, 0, tail.length, stat.size - tail.length) !== tail.length) {
      throw new Error('Incomplete audit record');
    }
    const text = tail.toString('utf8').trimEnd();
    const start = text.lastIndexOf('\n') + 1;
    if (stat.size > tail.length && !start) throw new Error('Incomplete audit record');
    return JSON.parse(text.slice(start))?.sha256 ?? '';
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function readGuardMode(projectRoot) {
  const settings = { mode: 'normal', reason: '', set_at: null, disabled: [] };
  if (!projectRoot) return { settings, unreadable: false };
  let fd;
  try {
    const { O_RDONLY, O_NONBLOCK, O_NOFOLLOW } = fs.constants;
    fd = fs.openSync(path.join(projectRoot, MODE_FILE), O_RDONLY | O_NONBLOCK | (O_NOFOLLOW || 0));
    const stat = fs.fstatSync(fd);
    // The control file is small. Reject devices and pipes before they can stall a hook.
    if (!stat.isFile() || stat.size > MODE_MAX_BYTES) return { settings, unreadable: true };
    const bytes = fs.readFileSync(fd);
    const saved = JSON.parse(bytes.toString('utf8'));
    if (!MODES.includes(saved?.mode) || typeof saved.reason !== 'string' ||
        typeof saved.set_at !== 'string' || !Number.isFinite(Date.parse(saved.set_at)) ||
        !Array.isArray(saved.disabled) || saved.disabled.some(name => typeof name !== 'string')) {
      return { settings, unreadable: true };
    }
    const disabled = [...new Set(saved.disabled)].filter(name => CONFIGURABLE.includes(name));
    const hash = lastAuditHash(projectRoot);
    if (hash === null ? saved.mode !== 'normal' || disabled.length > 0
      : hash !== createHash('sha256').update(bytes).digest('hex')) {
      return { settings, unreadable: true };
    }
    const reasons = saved.disabled_reasons;
    if (reasons !== undefined && (!reasons || typeof reasons !== 'object' ||
        Array.isArray(reasons) || Object.values(reasons).some(value => typeof value !== 'string'))) {
      return { settings, unreadable: true };
    }
    return {
      settings: {
        mode: saved.mode,
        reason: redact(saved.reason) ?? '',
        set_at: new Date(saved.set_at).toISOString(),
        disabled,
        ...(reasons && { disabled_reasons: Object.fromEntries(disabled
          .filter(name => Object.hasOwn(reasons, name))
          .map(name => [name, redact(reasons[name]) ?? ''])) }),
      },
      unreadable: false,
    };
  } catch (error) {
    return { settings, unreadable: error?.code !== 'ENOENT' };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* Mode lookup must never interrupt a hook. */ }
    }
  }
}

function isSkipped(hookName, projectRoot) {
  if (!CONFIGURABLE.includes(hookName)) return false;
  const { settings } = readGuardMode(projectRoot);
  return settings.mode === 'off' || settings.disabled.includes(hookName) ||
    (settings.mode === 'light' && LIGHT_SKIPS.includes(hookName));
}

function skipShellSourceRule(projectRoot) {
  return readGuardMode(projectRoot).settings.mode !== 'normal';
}

// Hooks with a target already resolved use its owner directly. Others may need
// to find the nearest project from the event's working directory.
function findGuardProject(start) {
  try {
    for (let dir = path.resolve(start), i = 0; i < 40; i++) {
      const modern = path.join(dir, '.sisaas', 'state.json');
      const state = fs.existsSync(modern) ? modern : path.join(dir, 'state.json');
      if (path.basename(dir).toLowerCase() !== '.sisaas' && fs.existsSync(state)) {
        let fixture = false;
        try { fixture = Object.hasOwn(JSON.parse(fs.readFileSync(state, 'utf8')), '_fixture'); }
        catch { /* The hook decides how to handle invalid project state. */ }
        if (!fixture) return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  } catch { /* No mode override on an unresolvable path. */ }
  return null;
}

function describeGuardMode({ settings, unreadable }) {
  if (unreadable) return `Guards: normal (could not read ${MODE_FILE}).`;
  const since = settings.set_at ? ` since ${settings.set_at.slice(0, 10)}` : '';
  const reason = settings.reason ? ` — ${JSON.stringify(settings.reason)}.` : '';
  const disabled = settings.disabled.length ? ` Disabled: ${settings.disabled.join(', ')}.` : '';
  const floor = settings.mode !== 'normal' || disabled ? ' Floor guards still on.' : '';
  return `Guards: ${settings.mode}${since}${reason}${disabled}${floor}`;
}

module.exports = {
  MODE_FILE, MODE_LOG, MODE_MAX_BYTES, MODES, FLOOR, CONFIGURABLE, readGuardMode, isSkipped, skipShellSourceRule,
  findGuardProject, describeGuardMode,
};
