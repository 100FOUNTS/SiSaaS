#!/usr/bin/env node
// Leader-idle hook check — runs hooks/check-leader-idle.js as Claude Code does.
//
// The hook it exercises is the only guard in this harness whose subject is the LEADER. Every other
// one hangs off a tool call: the scope contract, the heavy-command ceiling, the write path. The
// leader's failure mode is the ABSENCE of a tool call — ending the turn with a report while stories
// sit in_progress and the machine runs nothing — so no PreToolUse matcher could ever see it, and
// the rule stayed prose while every rule around it got a gate.
//
// 2026-09-15: the founder measured the machine empty twice in one session and asked what was
// structurally wrong with the harness. That is the answer, and this is the gate for it.
//
// Reading the hook is not enough. A Stop hook that exits 2 when it should exit 0 wedges every
// session in every generated project, and a loop guard that does not guard loops wedges them
// forever — so this EXECUTES it, on both sides of every branch, exactly the way check-cli-smoke
// exists because a file-reading check cannot catch a wrong default.
//
// Exit 0 = the hook blocks when it should and stays quiet when it should | Exit 1 = it does not

'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const HOOK = path.join(ROOT, 'hooks', 'check-leader-idle.js')

if (!fs.existsSync(HOOK)) {
  console.error('✗ hooks/check-leader-idle.js missing — the Stop registration in hooks.json points at nothing')
  process.exit(1)
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-idle-'))
const failures = []
let n = 0

try {
  const project = ({ stories, sisaas = true, list = true }) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'p-'))
    if (sisaas) {
      fs.mkdirSync(path.join(dir, '.sisaas'), { recursive: true })
      fs.writeFileSync(path.join(dir, '.sisaas', 'state.json'), '{"phase":"implementation"}')
    }
    if (list) {
      fs.mkdirSync(path.join(dir, 'specs'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'specs', 'feature_list.json'), JSON.stringify(stories))
    }
    return dir
  }

  const transcript = (records) => {
    const f = path.join(tmp, `t-${records.length}-${Math.random().toString(36).slice(2)}.jsonl`)
    fs.writeFileSync(f, records.map(r => JSON.stringify(r)).join('\n') + '\n')
    return f
  }

  // The four record shapes that decide the verdict. `toolResult` is the load-bearing one: the
  // harness hands results back as `user` records, so counting them as human turns would make every
  // dispatch invisible — the call always precedes its own result.
  const human = { type: 'user', message: { content: 'seguí' } }
  const toolResult = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x' }] } }
  const dispatched = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Task', input: {} }] } }
  const readFile = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: {} }] } }
  const wroteText = { type: 'assistant', message: { content: [{ type: 'text', text: 'here is the report' }] } }

  const run = (cwd, transcriptPath, extra = {}) => {
    const r = spawnSync('node', [HOOK], {
      input: JSON.stringify({ cwd, transcript_path: transcriptPath, ...extra }),
      encoding: 'utf-8',
    })
    return { code: r.status, err: (r.stderr || '').trim() }
  }

  const IN_FLIGHT = [{ id: 'INF-31', status: 'in_progress' }, { id: 'PDF-16', status: 'in_progress' }]
  const DONE = [{ id: 'INF-31', status: 'done' }]

  const expect = (label, cond, why) => {
    n++
    if (!cond) failures.push(`${label}\n      ${why}`)
  }

  // ── it blocks exactly when the machine is empty ──────────────────────────────
  {
    const r = run(project({ stories: IN_FLIGHT }), transcript([human, wroteText]))
    expect('two stories in flight and a turn that only wrote text is stopped', r.code === 2,
      `exit ${r.code} — this is the case the hook exists for; if it passes here it is decoration`)
    expect('the refusal NAMES the stories, so the answer is one line and not an investigation',
      /INF-31, PDF-16/.test(r.err),
      'a refusal that does not say which stories sends the reader to `story list` before they can reply')
    expect('the refusal says what to do, and admits what it cannot see',
      /ONE move/.test(r.err) && /cannot see running subagents/.test(r.err),
      'a guard that hides its own blind spot teaches people to distrust it the first time it is wrong')
  }

  // ── and stays quiet in every direction where it would be wrong ───────────────
  for (const [label, dir, t, extra, why] of [
    ['a turn that dispatched', project({ stories: IN_FLIGHT }), [human, dispatched, toolResult, wroteText], {},
      'the correct behaviour — reporting AFTER dispatching — must never be interrupted'],
    ['a dispatch whose result came back', project({ stories: IN_FLIGHT }), [human, dispatched, toolResult], {},
      'a tool_result is the harness answering, not a person typing; reading it as a human turn hides every dispatch'],
    ['nothing in flight', project({ stories: DONE }), [human, wroteText], {},
      'with no story in_progress there is nothing to dispatch and the hook has no subject'],
    ['a project that is not SiSaaS', project({ stories: IN_FLIGHT, sisaas: false }), [human, wroteText], {},
      'the plugin is enabled globally; a hook that fires in unrelated projects gets the plugin removed'],
    ['a session already continuing because of a stop hook', project({ stories: IN_FLIGHT }), [human, wroteText], { stop_hook_active: true },
      'THE LOOP GUARD. Without it the session can never end, which is worse than the defect it fixes'],
    ['a project with no feature_list', project({ stories: IN_FLIGHT, list: false }), [human, wroteText], {},
      'nothing to read means nothing to claim'],
  ]) {
    const r = run(dir, transcript(t), extra)
    expect(`stays quiet: ${label}`, r.code === 0, `exit ${r.code} — ${why}`)
  }

  // ── the two cases that separate "this turn" from "some turn" ─────────────────
  {
    const stale = run(project({ stories: IN_FLIGHT }), transcript([human, dispatched, toolResult, human, wroteText]))
    expect('a dispatch in a PREVIOUS turn does not pay for this one', stale.code === 2,
      `exit ${stale.code} — the walk must stop at the last human turn, or one dispatch buys silence forever`)

    const other = run(project({ stories: IN_FLIGHT }), transcript([human, readFile, toolResult, wroteText]))
    expect('a Read is not a dispatch', other.code === 2,
      `exit ${other.code} — any tool call counting as work would make the hook pass on a turn spent reading`)
  }

  // ── fail OPEN, on purpose, and asserted so nobody "fixes" it ─────────────────
  {
    const r = run(project({ stories: IN_FLIGHT }), path.join(tmp, 'no-such-transcript.jsonl'))
    expect('an unreadable transcript is treated as dispatched', r.code === 0,
      `exit ${r.code} — this direction is deliberate: a Stop hook that blocks when it cannot see is a ` +
      'Stop hook someone disables, and then the rule has no gate again. Declared, not accidental.')
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — leader-idle hook check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')

if (failures.length) {
  console.log('❌ THE ONLY GUARD WHOSE SUBJECT IS THE LEADER DOES NOT GUARD')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ it stops an empty machine, and stays out of the way everywhere else.')
console.log('')
