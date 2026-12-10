'use strict';
// What a credential LOOKS like — the one list, and the redaction built on it.
//
// Two consumers, one list (doctrine §69 — one source, generated destinations):
//   · hooks/ss-learn-capture.js  — redacts text before it is appended to the GLOBAL
//     ~/.claude/ss-learning/observations.jsonl (engram v3.7.1 #2361: redact BEFORE persisting).
//   · scripts/check-mcp-secrets.js — refuses a literal credential in an MCP config. It held this
//     list first; it now reads it from here, and copy-template.js ships this file beside it
//     (.sisaas/scripts/lib/secret-shapes.js) so a project's copy of that check still loads.
//
// Why redact at all. The observation store is the only cross-project memory, it is never pruned by
// project, and every line of it is copied out of a project file: a correction's text, the lines
// around a BLOCKER, a security audit's findings — which by nature QUOTE the secret they found —
// a deploy incident. Before this, none of it was sanitized, so one audit line "AWS key AKIA… is
// committed in config.ts" became a credential sitting in a home-directory file that outlives the
// project, is read by every later /ss-learn, and is one `cat` away from any transcript.
//
// What it does to a match: the value becomes `[REDACTED:<kind>]`; the sentence around it stays, so
// the lesson ("key committed in config.ts") is still readable. `<private>…</private>` is the
// author's own mark for "never store this" and is dropped whole.
//
// NEVER throws: every entry point is wrapped, because the caller is a recording hook that must not
// take a session down. On failure `redact` returns `null`, and the caller drops the field —
// writing the raw text on failure would make "the redactor broke" the same as "no redactor".
//
// What it does NOT catch, stated: a secret with no recognizable shape (a human password in prose, a
// short random token with no prefix and no secret-named key beside it). A pattern list is a floor.

/** A known key prefix and the kind it is reported as. No `g` flag — callers build their own. */
const KEY_SHAPES = [
  { kind: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]{16,}/ },
  { kind: 'api-key', re: /sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/ },
  { kind: 'stripe-key', re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{12,}/ },
  { kind: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}/ },
  { kind: 'github-token', re: /\bgithub_pat_[A-Za-z0-9_]{20,}/ },
  { kind: 'gitlab-token', re: /\bglpat-[A-Za-z0-9_-]{16,}/ },
  { kind: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { kind: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: 'google-key', re: /\bAIza[0-9A-Za-z_-]{30,}/ },
  { kind: 'api-key', re: /\btvly-[A-Za-z0-9_-]{16,}/ },
  { kind: 'api-key', re: /\bctx7sk-[A-Za-z0-9_-]{16,}/ },
  { kind: 'api-key', re: /\bfc-[a-f0-9]{24,}/ },
  { kind: 'api-key', re: /\bsbp_[a-f0-9]{30,}/ },
  { kind: 'api-key', re: /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/ },
  { kind: 'api-key', re: /\bphx_[A-Za-z0-9]{20,}/ },
  { kind: 'api-key', re: /\bsntry[su]_[A-Za-z0-9_=]{20,}/ },
  { kind: 'npm-token', re: /\bnpm_[A-Za-z0-9]{30,}/ },
  { kind: 'api-key', re: /\bhf_[A-Za-z0-9]{30,}/ },
  { kind: 'api-key', re: /\bpplx-[A-Za-z0-9]{30,}/ },
  { kind: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}/ },
  { kind: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

/** Just the patterns — what check-mcp-secrets.js scans MCP configs with. */
const PREFIXES = KEY_SHAPES.map((s) => s.re);

// A whole PEM block, BEGIN to END. An observation is cut to a few lines, so the END marker may be
// missing: then the block runs to the end of the text — a truncated key is still a key.
const PEM_BLOCK = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const PRIVATE_TAG = /<private>[\s\S]*?(?:<\/private>|$)/gi;
// `api_key = X`, `"password": "X"`, `aws_secret_access_key=X`: a secret-NAMED field, then a long
// mixed token. The value alone has no prefix to match, the name beside it is what gives it away.
const SECRET_NAME = '(?:api[-_]?key|secret(?:[-_]?access)?[-_]?key|secret|token|passw(?:or)?d|passwd|credential|private[-_]?key|auth(?:orization)?)';
const NAMED_VALUE = new RegExp('(\\b[A-Za-z0-9_.-]*' + SECRET_NAME + '[A-Za-z0-9_.-]*["\']?\\s*[=:]\\s*["\']?)([A-Za-z0-9+/_=.-]{16,})', 'gi');
const BEARER = /(\bBearer\s+)([A-Za-z0-9+/_=.-]{20,})/g;

function mixed(t) { return /[A-Za-z]/.test(t) && /[0-9]/.test(t); }

/**
 * `text` with every credential-shaped value replaced by `[REDACTED:<kind>]` and every
 * `<private>` block by `[REDACTED:private]`. Returns `null` — never throws — if it cannot do the
 * job, and the caller must then drop the text, not keep it.
 */
function redact(text) {
  try {
    if (typeof text !== 'string') return text;
    let s = text.replace(PRIVATE_TAG, '[REDACTED:private]');
    s = s.replace(PEM_BLOCK, '[REDACTED:private-key]');
    for (const { kind, re } of KEY_SHAPES) {
      s = s.replace(new RegExp(re.source, 'g'), '[REDACTED:' + kind + ']');
    }
    // `${VAR}` references and already-redacted values are not secrets.
    s = s.replace(NAMED_VALUE, (m, head, val) => (mixed(val) ? head + '[REDACTED:secret]' : m));
    s = s.replace(BEARER, (m, head, val) => (mixed(val) ? head + '[REDACTED:token]' : m));
    return s;
  } catch {
    return null;
  }
}

module.exports = { KEY_SHAPES, PREFIXES, redact };
