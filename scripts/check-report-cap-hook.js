#!/usr/bin/env node
// Report-cap hook check — runs hooks/check-report-cap.js as Claude Code does, on transcript fixtures.
//
// "Hard cap: 40 lines" is in every ss-* agent as a sentence, and check-shared-blocks.js verifies
// that each agent CONTAINS the sentence. Nothing verified that a report over the cap ever met a
// consequence, so a 300-line subagent report entered the leader's context whole — the cost the rule
// exists to prevent. hooks/check-report-cap.js is a SubagentStop hook: it saves an over-cap final
// report verbatim under .sisaas/progress/reports/ and holds the subagent open ONCE to ask for a
// summary of at most 40 lines. (gentle-shell's agents-report-cap, shaped to what a hook can do: it
// cannot truncate a report in transit, so it asks, once, and keeps the original.)
//
// The shape it can wedge is the same one check-leader-idle-hook guards: a Stop-family hook that
// exits 2 when it should exit 0 holds every subagent in every generated project, and a loop guard
// that does not guard holds them forever. So this EXECUTES the hook, on both sides of every branch.
//
// Exit 0 = over-cap reports are saved and asked about once, everything else passes | Exit 1 = not

'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const HOOK = path.join(ROOT, 'hooks', 'check-report-cap.js')
const CAP = 40

if (!fs.existsSync(HOOK)) {
  console.error('✗ hooks/check-report-cap.js missing — a report over the cap meets no consequence')
  process.exit(1)
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-cap-'))
const failures = []
let n = 0

const expect = (label, cond, why) => {
  n++
  if (!cond) failures.push(`${label}\n      ${why}`)
}

try {
  const project = ({ sisaas = true } = {}) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'p-'))
    if (sisaas) {
      fs.mkdirSync(path.join(dir, '.sisaas'), { recursive: true })
      fs.writeFileSync(path.join(dir, '.sisaas', 'state.json'), '{"phase":"implementation"}')
    }
    return dir
  }
  const reportsOf = (dir) => {
    const d = path.join(dir, '.sisaas', 'progress', 'reports')
    return fs.existsSync(d) ? fs.readdirSync(d) : []
  }

  // A report of `n` content lines, with blank lines between some of them when asked.
  const report = (count, { blank = 0 } = {}) => {
    const out = []
    for (let i = 1; i <= count; i++) {
      out.push(`line ${i}: finding about module ${i}`)
      if (i <= blank) out.push('')
    }
    return out.join('\n') + '\n'
  }

  // The record shapes that decide the verdict: the transcript is the SUBAGENT's, JSONL, the last
  // assistant record carrying the final text.
  const transcript = (finalText) => {
    const f = path.join(tmp, `t-${Math.random().toString(36).slice(2)}.jsonl`)
    const recs = [
      { type: 'user', message: { content: 'do the phase' } },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: {} }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x' }] } },
      { type: 'assistant', message: { content: [{ type: 'text', text: finalText }] } },
    ]
    fs.writeFileSync(f, recs.map(r => JSON.stringify(r)).join('\n') + '\n')
    return f
  }

  // The payload Claude Code 2.1.289 sends on SubagentStop (read from the binary's schema:
  // hook_event_name, stop_hook_active, agent_id, agent_transcript_path, agent_type,
  // last_assistant_message — plus the common session_id / transcript_path / cwd).
  const event = (cwd, text, over = {}) => ({
    hook_event_name: 'SubagentStop', session_id: 's', transcript_path: path.join(tmp, 'parent.jsonl'), cwd,
    stop_hook_active: false, agent_id: 'a1b2c3d4e5f6a7b8', agent_type: 'ss-architecture',
    agent_transcript_path: transcript(text), last_assistant_message: text, ...over,
  })

  const run = (ev, { cwd, env } = {}) => {
    const r = spawnSync('node', [HOOK], {
      input: typeof ev === 'string' ? ev : JSON.stringify(ev), encoding: 'utf-8',
      cwd: cwd || ev.cwd || tmp, env: { ...process.env, ...(env || {}) },
    })
    return { code: r.status, err: (r.stderr || '').trim(), out: (r.stdout || '').trim() }
  }

  // ── over the cap: saved, then asked once ─────────────────────────────────────
  {
    const dir = project()
    const text = report(CAP + 1)
    const r = run(event(dir, text))
    expect(`${CAP + 1} lines is stopped once`, r.code === 2,
      `exit ${r.code} — this is the case the hook exists for; a pass here is decoration`)
    expect('the request names the count and the cap, so the reply is a rewrite and not a guess',
      new RegExp(`${CAP + 1} lines`).test(r.err) && new RegExp(`cap is ${CAP}`).test(r.err), r.err)
    const files = reportsOf(dir)
    expect('the over-cap report is saved under .sisaas/progress/reports/ (one file)', files.length === 1,
      `found ${files.length}: ${files.join(', ')}`)
    const saved = files[0] && fs.readFileSync(path.join(dir, '.sisaas', 'progress', 'reports', files[0]), 'utf-8')
    expect('the saved report is the full text, verbatim — the recoverable copy is the whole one', saved === text,
      'a truncated or reformatted copy is not a recoverable report')
    expect('the request carries the saved path and asks for the summary to end by naming it',
      files[0] && r.err.includes(`.sisaas/progress/reports/${files[0]}`) && /Full report: \.sisaas\/progress\/reports\//.test(r.err), r.err)
    expect('it says it asks once, and what must survive the cut',
      /asks once/.test(r.err) && /could not verify/.test(r.err) && /founder/.test(r.err),
      'a hook that hides that it will not repeat itself teaches subagents to wait it out')

    // The same report again (the plugin and the project copy both run in real sessions) is one file.
    run(event(dir, text))
    expect('the same report seen twice is still one saved file', reportsOf(dir).length === 1, `found ${reportsOf(dir).length}`)
  }

  // ── at the cap, and where the cap is counted ────────────────────────────────
  {
    const dir = project()
    const r = run(event(dir, report(CAP)))
    expect(`exactly ${CAP} lines passes`, r.code === 0, `exit ${r.code} — the cap is "at most ${CAP}"`)
    expect('a report under the cap saves nothing', reportsOf(dir).length === 0, `found ${reportsOf(dir).join(', ')}`)

    const spaced = run(event(project(), report(CAP, { blank: CAP })))
    expect('blank lines between sections do not count — the cap is on content', spaced.code === 0,
      `exit ${spaced.code} — ${CAP} content lines plus ${CAP} blank lines is a readable report, not an over-cap one`)
  }

  // ── the loop guard, and what it still keeps ─────────────────────────────────
  {
    const dir = project()
    const text = report(CAP + 20)
    const r = run(event(dir, text, { stop_hook_active: true }))
    expect('a subagent already continuing because of a stop hook is never blocked again', r.code === 0 && r.err === '',
      `exit ${r.code} ${r.err.slice(0, 120)} — THE LOOP GUARD. Without it a subagent that repeats its report can never finish`)
    expect('a long report let through by the loop guard is still saved — nothing is lost',
      reportsOf(dir).length === 1, `found ${reportsOf(dir).length}`)

    // And a retry that DID comply passes without noise or a second file.
    const ok = run(event(dir, report(12), { stop_hook_active: true }))
    expect('the compliant retry passes', ok.code === 0 && ok.err === '', `exit ${ok.code} ${ok.err}`)
    expect('and saves nothing of its own', reportsOf(dir).length === 1, `found ${reportsOf(dir).length}`)
  }

  // ── where the final text comes from ──────────────────────────────────────────
  {
    const dir = project()
    const text = report(CAP + 5)
    const noMsg = run(event(dir, text, { last_assistant_message: undefined }))
    expect('with no last_assistant_message the hook reads the subagent transcript', noMsg.code === 2,
      `exit ${noMsg.code} — the field is optional in the host's schema; the transcript is the fallback`)

    const dir2 = project()
    const gone = run(event(dir2, text, { last_assistant_message: undefined, agent_transcript_path: path.join(tmp, 'no-such.jsonl') }))
    expect('no message and an unreadable transcript is treated as under the cap', gone.code === 0 && reportsOf(dir2).length === 0,
      `exit ${gone.code} — this direction is deliberate: a Stop-family hook that blocks when it cannot see is one someone disables. Declared, not accidental.`)

    expect('stdin that is not JSON passes', run('not json at all').code === 0, 'a hook that throws on a bad payload blocks every subagent')
  }

  // ── whose rule it is ─────────────────────────────────────────────────────────
  {
    const text = report(CAP + 30)
    const plain = project({ sisaas: false })
    const r1 = run(event(plain, text))
    expect('a project that is not SiSaaS is untouched', r1.code === 0 && reportsOf(plain).length === 0,
      'the plugin is enabled globally; a hook that fires — or writes files — in unrelated projects gets the plugin removed')

    const dir = project()
    const r2 = run(event(dir, text, { agent_type: 'Explore' }))
    expect('a general-purpose subagent is not held to a SiSaaS agent rule', r2.code === 0 && reportsOf(dir).length === 0,
      `exit ${r2.code}`)
    const r3 = run(event(dir, text, { agent_type: undefined }))
    expect('a payload without an agent_type is not held either (the host did not say whose it is)', r3.code === 0, `exit ${r3.code}`)

    const r4 = run(event(dir, text, { agent_type: 'sisaas:ss-leader' }))
    expect('a plugin-namespaced SiSaaS agent (sisaas:ss-leader) is held', r4.code === 2, `exit ${r4.code}`)
  }

  // ── one hook, one run: the project's own copy is authoritative ───────────────
  {
    const dir = project()
    fs.cpSync(path.join(ROOT, 'hooks'), path.join(dir, '.claude', 'hooks'), {
      recursive: true, filter: (p) => !/[\\/]hooks\.json$/.test(p) && !/[\\/]__pycache__([\\/]|$)/.test(p),
    })
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({
      hooks: { SubagentStop: [{ hooks: [{ type: 'command', command: 'node .claude/hooks/check-report-cap.js', timeout: 5000 }] }] },
    }))
    const text = report(CAP + 3)
    const env = { CLAUDE_PROJECT_DIR: dir }
    const plugin = run(event(dir, text), { cwd: dir, env })
    expect('the plugin copy steps aside for an identical project copy registered for SubagentStop',
      plugin.code === 0 && reportsOf(dir).length === 0, `exit ${plugin.code}, ${reportsOf(dir).length} file(s)`)
    const own = spawnSync('node', [path.join(dir, '.claude', 'hooks', 'check-report-cap.js')], {
      input: JSON.stringify(event(dir, text)), encoding: 'utf-8', cwd: dir, env: { ...process.env, ...env },
    })
    expect('and the project copy acts', own.status === 2 && reportsOf(dir).length === 1, `exit ${own.status}`)
  }

  // ── registered the same way in both runtimes, and the prose says it is enforced ──
  {
    const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf-8'))
    const template = JSON.parse(fs.readFileSync(path.join(ROOT, 'template', '.claude', 'settings.json'), 'utf-8'))
    const cmds = (j) => ((j.hooks || {}).SubagentStop || []).flatMap(g => (g.hooks || []).map(h => h.command))
    expect('hooks/hooks.json registers check-report-cap.js under SubagentStop',
      cmds(plugin).some(c => /hooks\/check-report-cap\.js/.test(c)), `SubagentStop commands: ${cmds(plugin).join(' | ') || 'none'}`)
    expect('the project template registers it under SubagentStop too (plugin-driven and project-only sessions enforce the same cap)',
      cmds(template).some(c => c === 'node .claude/hooks/check-report-cap.js'), `SubagentStop commands: ${cmds(template).join(' | ') || 'none'}`)
    const prose = fs.readFileSync(path.join(ROOT, 'agents', 'ss-leader.md'), 'utf-8')
    expect('agents/ss-leader.md says the cap is enforced and where the full reports go',
      /\.sisaas\/progress\/reports\//.test(prose) && /SubagentStop/.test(prose),
      'a rule enforced by a hook but described as a style note teaches nobody where the full report went')
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('')
console.log('SiSaaS — report-cap hook check')
console.log('─'.repeat(46))
console.log(`Cases: ${n} · failed: ${failures.length}`)
console.log('')

if (failures.length) {
  console.log('❌ AN OVER-CAP SUBAGENT REPORT STILL ENTERS THE LEADER WHOLE, OR THE HOOK WEDGES SUBAGENTS')
  for (const f of failures) console.log(`  ✗ ${f}`)
  console.log('')
  process.exit(1)
}
console.log('✅ an over-cap report is saved and asked about once; everything else passes untouched.')
console.log('')
