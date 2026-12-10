#!/usr/bin/env node
'use strict';

// PreToolUse sees both the current Agent tool and the legacy Task spelling.
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('error', () => process.exit(0));
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const event = JSON.parse(raw);
    const tool = event.tool_name || event.tool;
    if (tool !== 'Task' && tool !== 'Agent') process.exit(0);
    const { appendProjectLog, logDirectory, logText } = require('./lib/project-log.js');
    const marker = logDirectory(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
    if (!marker) process.exit(0);
    const projectRoot = require('node:path').dirname(marker);
    try {
      if (require('./lib/guard-mode.js').isSkipped('record-delegation', projectRoot)) process.exit(0);
    } catch { /* A stale copy keeps recording. */ }
    if (require('./lib/defer-to-project.js').deferredToProject(__filename, event, 'PreToolUse')) process.exit(0);

    const input = event.tool_input || {};
    const fields = {
      subagent_type: logText(input.subagent_type),
      description: logText(input.description).slice(0, 200),
    };
    if (typeof input.model === 'string') fields.model = logText(input.model);
    appendProjectLog('delegations.jsonl', fields, { projectRoot });
  } catch { /* Recording is advisory and silent. */ }
  process.exit(0);
});
