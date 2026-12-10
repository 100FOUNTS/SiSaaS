'use strict';

const { appendProjectLog, logText } = require('./project-log.js');

/** Record the headline of a refusal and its target without changing the verdict. */
function recordBlock(entry) {
  try {
    const { hook, tool, reason, target, projectRoot, cwd, targetDir } = entry;
    appendProjectLog('guard-blocks.jsonl', {
      hook,
      tool: logText(tool),
      reason: logText(reason).trimStart().split(/\r\n|[\n\r]/, 1)[0].slice(0, 200),
      target: logText(target).slice(0, 200),
    }, { projectRoot, cwd, targetDir });
  } catch { /* Logging must never change the hook's outcome. */ }
}

module.exports = { recordBlock };
