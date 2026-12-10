'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { redact } = require('./secret-shapes.js');

const MAX_BYTES = 1024 * 1024;

function logDirectory(start) {
  let dir = path.resolve(start);
  for (let i = 0; i < 40; i++) {
    const marker = path.join(dir, '.sisaas');
    const entry = fs.lstatSync(marker, { throwIfNoEntry: false });
    if (entry) return entry.isDirectory() ? marker : null;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function logText(value) {
  return typeof value === 'string' ? redact(value) ?? '' : '';
}

// Both guard copies may append at once. Serialize appends with the occasional
// rename so a successful append cannot disappear with the old file.
function lockLog(file) {
  const lock = file + '.lock';
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.mkdirSync(lock, { mode: 0o700 });
      return lock;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const stat = fs.lstatSync(lock, { throwIfNoEntry: false });
      // Recover an abandoned lock if a hook was killed during the write.
      if (stat?.isDirectory() && Date.now() - stat.mtimeMs > 60000) {
        try { fs.rmdirSync(lock); } catch { /* another writer may have removed it */ }
      } else {
        const wait = new Int32Array(new SharedArrayBuffer(4));
        Atomics.wait(wait, 0, 0, 5);
      }
    }
  }
  return null;
}

function newestHalf(fd, size) {
  // A normal rotation keeps the newest half. Limit the allocation if an
  // external writer left an unexpectedly large file behind.
  const bytes = Buffer.alloc(Math.min(Math.ceil(size / 2), MAX_BYTES / 2 + 1024));
  const read = fs.readSync(fd, bytes, 0, bytes.length, size - bytes.length);
  if (read !== bytes.length) return null;
  const newline = bytes.indexOf(10);
  return newline === -1 ? null : bytes.subarray(newline + 1);
}

function replaceLog(file, kept) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, kept, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

/** Best-effort synchronous append. The guard's owner, when known, takes precedence. */
function appendProjectLog(name, fields, { projectRoot, cwd, targetDir } = {}) {
  try {
    const start = process.env.CLAUDE_PROJECT_DIR || cwd || process.cwd();
    const marker = projectRoot
      ? path.join(projectRoot, '.sisaas')
      : (targetDir && logDirectory(targetDir)) || logDirectory(start);
    if (!marker || !fs.lstatSync(marker, { throwIfNoEntry: false })?.isDirectory()) return;
    const dir = path.join(marker, 'logs');
    try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    if (!fs.lstatSync(dir).isDirectory()) return;

    const file = path.join(dir, name);
    const lock = lockLog(file);
    if (!lock) return;
    try {
      const entry = fs.lstatSync(file, { throwIfNoEntry: false });
      if (entry && !entry.isFile()) return;
      const { O_APPEND, O_CREAT, O_RDWR, O_NONBLOCK, O_NOFOLLOW } = fs.constants;
      const fd = fs.openSync(file, O_APPEND | O_CREAT | O_RDWR | O_NONBLOCK | (O_NOFOLLOW || 0), 0o600);
      let kept;
      try {
        if (!fs.fstatSync(fd).isFile()) return;
        fs.writeFileSync(fd, JSON.stringify({ ts: new Date().toISOString(), ...fields }) + '\n');
        const size = fs.fstatSync(fd).size;
        if (size > MAX_BYTES) kept = newestHalf(fd, size);
      } finally {
        fs.closeSync(fd);
      }
      if (kept) replaceLog(file, kept);
    } finally {
      fs.rmdirSync(lock);
    }
  } catch { /* Logging must never change the hook's outcome. */ }
}

module.exports = { appendProjectLog, logDirectory, logText };
