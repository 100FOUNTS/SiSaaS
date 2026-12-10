'use strict';

// The frozen-path guard and CLI document writes share this comparison.
function frozenPathMatch(frozen, relativePath) {
  if (!Array.isArray(frozen)) return undefined;
  return frozen.map(p => String(p).replace(/\\/g, '/').replace(/\/$/, ''))
    .find(p => relativePath === p || relativePath.startsWith(p + '/'));
}

module.exports = { frozenPathMatch };
