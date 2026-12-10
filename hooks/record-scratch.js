// Agent worktrees and reviewer clones were invisible to cleanup; record literal creation commands.
'use strict'
const { isSkipped } = require('./lib/guard-mode.js');
function run(event) {
  if (isSkipped('record-scratch', process.cwd())) return;
  try { require('./lib/scratch-ledger').record(event) } catch { /* advisory: never block a tool */ }
}
module.exports = { run }
