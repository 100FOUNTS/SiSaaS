#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sisaas-human-gate-'));
const state = path.join(project, '.sisaas', 'state.json');
const manifest = require('../hooks/hooks.json');

function payload(tool_name, tool_input, cwd = project) {
  return { hook_event_name: 'PreToolUse', tool_name, tool_input, cwd };
}

function shell(command, tool = 'Bash', cwd = project) {
  return payload(tool, { command }, cwd);
}

function invoke(file, input) {
  const result = spawnSync(process.execPath, [file], {
    cwd: project, input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8', timeout: 6000,
    env: { ...process.env, SS_ENABLE_INSAITS: '0' },
  });
  assert.ok([0, 2].includes(result.status), `${path.basename(file)} must exit 0 or 2`);
  return result;
}

function registered(tool, groups) {
  return groups.filter(g => new RegExp(`^(?:${g.matcher})$`).test(tool)).flatMap(g => g.hooks)
    .map(h => h.command.match(/\/hooks\/([\w-]+\.js)/)?.[1]).filter(Boolean);
}

const failures = [];
let cases = 0;
function check(label, hook, input, expected, registry = manifest) {
  cases++;
  const files = typeof input === 'string' ? [hook] : registered(input.tool_name, registry.hooks.PreToolUse);
  const candidate = path.join(root, 'hooks', hook);
  const result = files.includes(hook) && fs.existsSync(candidate) ? invoke(candidate, input) : { status: 0 };
  if (result.status !== expected) failures.push(`${label}: expected exit ${expected}, got ${result.status}`);
  if (result.status === 2 && !/own terminal|sign in the panel/i.test(result.stderr)) {
    failures.push(`${label}: refusal must point to a human signing path`);
  }
  if (result.stderr?.includes('fixture-secret')) failures.push(`${label}: refusal echoed input`);
}

try {
  fs.mkdirSync(path.dirname(state));
  fs.mkdirSync(path.join(project, 'src'));
  fs.writeFileSync(state, JSON.stringify({ current_phase: 'definition', gate_mode: 'auto' }));
  const direct = shell('sisaas gate approve --phase definition');

  // The baseline probe invokes every existing registered Bash hook, never the command under test.
  if (process.argv.includes('--baseline')) {
    const files = registered('Bash', manifest.hooks.PreToolUse);
    const refused = files.filter(file => invoke(path.join(root, 'hooks', file), direct).status === 2);
    assert.ok(refused.length, `All ${files.length} registered Bash hooks permitted plain approval of definition`);
    console.log(`Existing refusers: ${refused.join(', ')}`);
  } else {
    const human = 'check-human-gate.js';
    const browser = 'check-local-browser.js';
    const shellCases = [
      ['direct approval', direct, 2],
      ['npx rejection', shell('npx sisaas gate reject --phase refinement --reason fixture-secret'), 2],
      ['npx options and inline phase', shell('npx --yes sisaas gate approve --phase=transition'), 2],
      ['node bundle path and quoted phase', shell('node "/opt/Si SaaS/dist/index.js" gate approve --phase " definition "'), 2],
      ['node relative bundle path', shell('node dist/index.js gate approve --phase definition'), 2],
      ['environment prefixes and chain', shell('echo done && MODE=1 env SET=1 sisaas gate approve --phase definition; echo done'), 2],
      ['semicolon and pipeline', shell('true; true | sisaas gate approve --phase definition'), 2],
      ['bash -c', shell("bash -lc 'sisaas gate approve --phase=\"definition\"'"), 2],
      ['sh -c', shell("sh -c 'sisaas gate reject --phase refinement'"), 2],
      ['env and nested eval', shell("env MODE=1 sh -c 'eval sisaas gate approve --phase definition'"), 2],
      ['quoted eval', shell('eval "sisaas gate approve --phase definition"'), 2],
      ['omitted phase', shell('sisaas gate approve'), 2],
      ['omitted phase from a subdirectory', shell('cd src && sisaas gate reject'), 2],
      ['PowerShell executable and call operator', shell("& 'C:\\bin\\sisaas.cmd' gate approve --phase 'definition'", 'PowerShell'), 2],
      ['Monitor', shell('sisaas gate approve --phase definition', 'Monitor'), 2],
      ['GNU script', shell("script -q -c 'sisaas panel' /dev/null"), 2],
      ['GNU script with an attached command', shell("script -qc'sisaas panel' /dev/null"), 2],
      ['BSD script', shell('script -q /dev/null npx sisaas panel'), 2],
      ['unbuffer', shell('unbuffer bash -c "sisaas panel"'), 2],
      ['expect', shell("expect -c 'spawn sisaas panel; interact'"), 2],
      ['socat', shell("socat STDIO 'EXEC:sisaas panel,pty,stderr'"), 2],
      ['Python pty', shell("python3 -c 'import pty; pty.spawn([\"sisaas\", \"panel\"])'"), 2],
      ['Python pty with the Node bundle', shell("python3 -c 'import pty; pty.spawn([\"node\", \"/opt/sisaas/dist/index.js\", \"panel\"])'"), 2],
      ['Python pty passing data to echo', shell("python3 -c 'import pty; pty.spawn([\"echo\", \"sisaas\", \"panel\"])'"), 0],
      ['plain panel', shell('sisaas panel'), 0],
      ['ordinary non-PTY shell wrapper', shell("bash -c 'sisaas panel'"), 0],
      ['socat without a PTY', shell("socat STDIO 'EXEC:sisaas panel'"), 0],
      ['unrelated PTY', shell('unbuffer npm test; sisaas panel'), 0],
      ['PTY printing data', shell('unbuffer echo "sisaas panel"'), 0],
      ['Python printing data', shell("python -c 'print(\"pty sisaas panel\")'"), 0],
      ['review', shell('sisaas gate review --phase definition'), 0],
      ['agent-signable approval', shell('sisaas gate approve --phase market'), 0],
      ['agent-signable rejection', shell('sisaas gate reject --phase=market'), 0],
      ['duplicate CLI phase uses the last value', shell('sisaas gate approve --phase definition --phase=market'), 0],
      ['phase-like reason value', shell('sisaas gate approve --reason="--phase=definition" --phase market'), 0],
      ['echo of command', shell('echo "sisaas gate approve --phase definition"'), 0],
      ['commit message heredoc is data', shell("git commit -F - <<'EOF'\necho \"sisaas gate approve --phase definition\"\nsisaas gate approve --phase definition\nEOF"), 0],
      ['shell heredoc executes', shell("sh <<'EOF'\nsisaas gate approve --phase definition\nEOF"), 2],
      ['different executable', shell('other-sisaas gate approve --phase definition'), 0],
    ];
    for (const wrapper of [
      'timeout 5', 'timeout --signal TERM -k 2 5', 'time -p', 'sudo -u founder',
      'nice -n 5', 'nohup', 'stdbuf -o L', 'env -u MODE MODE=1', 'command --', 'exec -a signing',
      'xargs -n 1', 'npm exec --', 'npx --yes', 'pnpm', 'pnpm dlx', 'pnpm exec', 'bunx', 'yarn',
      'yarn dlx', 'yarn exec', 'timeout 5 env MODE=1 pnpm exec',
    ]) {
      for (const subcommand of ['gate approve --phase definition', 'gate reject --phase transition',
        'guards mode normal', 'guards enable check-spec-freeze', 'guards disable check-spec-freeze --reason fixture']) {
        shellCases.push([`${wrapper}: ${subcommand}`, shell(`${wrapper} sisaas ${subcommand}`), 2])
      }
      shellCases.push([`${wrapper}: panel test environment`,
        shell(`NODE_ENV=test SISAAS_PANEL_TEST_CODE=fixture ${wrapper} sisaas panel`), 2])
      shellCases.push([`${wrapper}: read-only mode`, shell(`${wrapper} sisaas guards mode`), 0])
    }
    shellCases.push(['panel test variable set inside a wrapper',
      shell('timeout 5 env NODE_ENV=test SISAAS_PANEL_TEST_CODE=fixture sisaas panel'), 2])
    shellCases.push(['quoted panel test variable as data',
      shell('echo "SISAAS_PANEL_TEST_CODE=fixture"'), 0])
    for (const [label, input, want] of shellCases) check(label, human, input, want);
    fs.writeFileSync(state, JSON.stringify({ current_phase: 'market', gate_mode: 'auto' }));
    check('omitted agent-signable phase', human, shell('sisaas gate reject'), 0);
    fs.writeFileSync(state, '{}');
    check('missing current phase', human, shell('sisaas gate approve'), 2);
    fs.writeFileSync(state, '{oops');
    check('invalid state JSON', human, shell('sisaas gate approve'), 2);
    check('explicit phase with invalid state', human, shell('sisaas gate approve --phase market'), 0);
    fs.unlinkSync(state);
    check('missing state file', human, shell('sisaas gate reject'), 2);
    check('malformed shell event', human, '{', 0);

    const browserCases = [
      ['Chrome navigation', 'mcp__claude-in-chrome__navigate', { url: 'http://localhost:3000/?token=fixture-secret' }, 2],
      ['browser form input', 'mcp__Claude_Browser__computer', { actions: [{ text: 'https://panel.LOCALHOST.:8080/sign' }] }, 2],
      ['Playwright JavaScript', 'mcp__plugin_tools_playwright__evaluate', { fn: '() => fetch("http://127.255.0.13:3000/")' }, 2],
      ['IPv6 loopback', 'mcp__tool_browser__navigate', { url: 'http://[::1]:3000/' }, 2],
      ['unspecified IPv4', 'mcp__tool_browser__navigate', { url: '//0.0.0.0:3000/' }, 2],
      ['bare hostname typed into a browser', 'mcp__tool_browser__type', { text: 'Go to panel.localhost:3740/sign' }, 2],
      ['public URL', 'mcp__tool_browser__navigate', { url: 'https://example.org/sign' }, 0],
      ['hostname look-alikes', 'mcp__tool_browser__evaluate', { code: 'fetch("https://localhost.example.org"); fetch("https://notlocalhost"); fetch("http://127.0.0.1.example.org")' }, 0],
      ['public URL with local-looking path', 'mcp__tool_browser__navigate', { url: 'https://example.org/localhost/127.0.0.1/[::1]' }, 0],
      ['nonlocal IPs', 'mcp__tool_browser__type', { text: 'http://128.0.0.1/ http://127.0.0.256/' }, 0],
      ['unrelated MCP tool', 'mcp__filesystem__read_file', { path: 'localhost' }, 0],
      ['browser input without strings', 'mcp__claude-in-chrome__computer', { x: 42, y: 17 }, 0],
    ];
    for (const [label, tool, input, want] of browserCases) check(label, browser, payload(tool, input), want);
    check('malformed browser event', browser, '{', 0);

    const template = require('../template/.claude/settings.json');
    for (const [label, input, hook] of [
      ['template Bash matcher', direct, human],
      ['template PowerShell matcher', shell('sisaas gate reject --phase definition', 'PowerShell'), human],
      ['template Monitor matcher', shell('sisaas gate reject --phase definition', 'Monitor'), human],
      ...browserCases.slice(0, 4).map(([label, tool, input]) => [`template ${label}`, payload(tool, input), browser]),
    ]) check(label, hook, input, 2, template);

    for (const failure of failures) console.error(failure);
    console.log(`Human gate and local browser guards: ${cases} cases, ${failures.length} failed`);
    process.exitCode = failures.length ? 1 : 0;
  }
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}
