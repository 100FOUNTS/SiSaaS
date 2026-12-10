#!/usr/bin/env node
'use strict';

// PreToolUse guard for agent shell commands. Inspect literal shell syntax without
// executing it. The literal gate matcher is a speed bump: the CLI's floor is
// that --by-agent cannot approve ALWAYS_HUMAN_GATES in any gate mode. Invocations
// without that flag are treated as founder commands, not authenticated by this hook.
// Guard-mode mutations also require a terminal in the CLI itself.
const fs = require('node:fs');
const path = require('node:path');
const { executableText, shellWords } = require('./lib/shell-inspection');
const { commandWords, program, stripOptions } = require('./lib/shell-wrapper');
let recordBlock = () => {};
try { ({ recordBlock } = require('./lib/record-block.js')); } catch { /* Logging is optional. */ }

// Installed hooks can run without the CLI sources. check-parallel-lists.js
// compares this copy with ALWAYS_HUMAN_GATES in cli/src/lib/state.ts.
const ALWAYS_HUMAN_GATES = ['definition', 'refinement', 'transition'];
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Monitor']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash']);
const SIGNING_COMMANDS = new Set(['approve', 'reject']);
const PANEL_TTY = 'The panel signing code requires a human terminal.';
const HUMAN_GATE = 'This gate requires a human decision.';
const UNKNOWN_PHASE = 'The current gate could not be read.';

function currentPhase(cwd) {
  try {
    for (let dir = cwd; ; dir = path.dirname(dir)) {
      const file = path.join(dir, '.sisaas', 'state.json');
      // O_NONBLOCK and fstat avoid waiting for stdin from a non-regular file.
      let fd;
      try {
        fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
      } catch (error) {
        if (error.code !== 'ENOENT' || dir === path.dirname(dir)) return null;
        continue;
      }
      try {
        if (!fs.fstatSync(fd).isFile()) return null;
        const phase = JSON.parse(fs.readFileSync(fd, 'utf8')).current_phase;
        return typeof phase === 'string' && phase.trim() ? phase : null;
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch {
    return null;
  }
}

function cliArgs(verb, args) {
  if (verb === 'sisaas') return args;
  if (['npm', 'npx', 'pnpm', 'bunx', 'yarn'].includes(verb)) {
    let next = stripOptions(args, ['-p', '--package', '--cache', '--cwd', '--dir', '--prefix']);
    if (['npm', 'pnpm', 'yarn'].includes(verb)) {
      if (['exec', 'dlx'].includes(next[0])) next = next.slice(1);
      else if (verb === 'npm') return null;
    }
    const [bin, ...rest] = stripOptions(next, ['-p', '--package', '--cache']);
    if (/^sisaas(?:@[^\s]+)?$/.test(program(bin))) return rest;
  }
  if (verb === 'node' || verb === 'nodejs') {
    const [file, ...rest] = stripOptions(args, ['-r', '--require', '--import']);
    if (/(?:^|\/)dist\/index\.js$/.test(file?.replace(/\\/g, '/') || '')) return rest;
  }
  return null;
}

function signingPhase(args) {
  let phase;
  for (let i = 0; i < args.length && args[i] !== '--'; i++) {
    if (args[i] === '--reason') i++;
    else if (args[i] === '--phase') phase = args[++i];
    else if (args[i].startsWith('--phase=')) phase = args[i].slice('--phase='.length);
  }
  return phase;
}

function inspectText(text, context) {
  if (context.depth > 8) return null;
  const { ps } = context;
  let cwd = context.cwd;
  for (const words of shellWords(executableText(text, ps), ps)) {
    const argv = commandWords(words);
    const [bin, ...args] = argv;
    const verb = program(bin);
    if (['cd', 'chdir', 'set-location', 'sl'].includes(verb)) {
      const [directory] = stripOptions(args);
      if (directory && directory !== '-') cwd = path.resolve(cwd, directory);
      continue;
    }
    const refusal = inspectWords(words, { ...context, cwd });
    if (refusal) return refusal;
  }
  return null;
}

function inspectPythonPty(code, context) {
  // openpty/fork can wire a subprocess to a PTY. spawn allocates its own.
  const allocated = /\b(?:pty\s*\.\s*(?:openpty|fork)|os\s*\.\s*openpty)\s*\(/.test(code);
  const launches = /\b(pty\s*\.\s*spawn|subprocess\s*\.\s*(?:run|Popen|call)|os\s*\.\s*system)\s*\(\s*/g;
  const literal = /^(?:"([^"\n]*)"|'([^'\n]*)')/;
  for (const match of code.matchAll(launches)) {
    if (match[1].startsWith('pty') || allocated) {
      const args = code.slice(match.index + match[0].length);
      const string = literal.exec(args);
      if (string) {
        const reason = inspectText(string[1] ?? string[2], context);
        if (reason) return reason;
      }
      const list = /^\[([^\]\n]*)\]/.exec(args);
      if (list) {
        const argv = list[1].split(',').map(value => literal.exec(value.trim()));
        if (argv.every(Boolean)) {
          const reason = inspectWords(argv.map(value => value[1] ?? value[2]), context);
          if (reason) return reason;
        }
      }
    }
  }
  return null;
}

function guardModeMutation(args) {
  // The parent guards command permits --json and --limit on either side of
  // its subcommand. Ignore reason values when looking for a mode operand.
  const operands = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') return null;
    if (arg === '--limit' || arg === '--reason') { i++; continue; }
    const redirect = /^(?:\d+|\*)?(?:>>?|<<<|<<|<>|<)/.exec(arg);
    if (redirect) {
      if (redirect[0] === arg) i++;
      continue;
    }
    if (!arg.startsWith('-')) operands.push(arg);
  }
  const [command, subcommand, operand] = operands;
  if (command !== 'guards' || operand === undefined) return null;
  if (subcommand === 'mode') return 'sisaas guards mode <normal|light|off> --reason "<why>"';
  if (subcommand === 'disable') return 'sisaas guards disable <hook> --reason "<why>"';
  if (subcommand === 'enable') return 'sisaas guards enable <hook>';
  return null;
}

function inspectWords(words, context) {
  const testAssignment = /^SISAAS_PANEL_TEST_CODE=/i;
  let testCode = false;
  const [bin, ...args] = commandWords(words, word => { testCode ||= testAssignment.test(word); });
  if (testCode || (program(bin) === 'export' && args.some(arg => testAssignment.test(arg))) ||
      /^\$env:SISAAS_PANEL_TEST_CODE(?:=|$)/i.test(bin || '')) {
    return 'The panel uses a signing code issued in a founder terminal. Run sisaas panel in your own terminal.';
  }
  const verb = program(bin);
  const cli = cliArgs(verb, args);
  if (cli) {
    const mutation = cli.includes('guards') && guardModeMutation(cli);
    if (mutation) return `Changing guard settings requires the founder. Run ${mutation} in your own terminal.`;
    if (cli[0] === 'panel' && context.tty) return PANEL_TTY;
    if (cli[0] !== 'gate' || !SIGNING_COMMANDS.has(cli[1])) return null;
    const phase = signingPhase(cli.slice(2)) ?? currentPhase(context.cwd);
    if (phase === null) return UNKNOWN_PHASE;
    return ALWAYS_HUMAN_GATES.includes(phase.trim().toLowerCase()) ? HUMAN_GATE : null;
  }

  const nested = { ...context, depth: context.depth + 1 };
  const pty = { ...nested, tty: true, ps: false };
  const shellCommand = args.findIndex(arg => /^-[a-z]*c[a-z]*$/.test(arg));
  if (SHELLS.has(verb) && shellCommand >= 0) {
    return inspectText(args[shellCommand + 1] || '', { ...nested, ps: false });
  }
  if (verb === 'eval' || (context.ps && ['invoke-expression', 'iex'].includes(verb))) {
    return inspectText(args.join(' '), nested);
  }
  if (nested.depth > 8) return null;
  if (verb === 'unbuffer') return inspectWords(stripOptions(args), pty);
  if (verb === 'script') {
    // GNU script takes a command string; BSD script takes a log path and argv.
    for (let i = 0; args[i]?.startsWith('-') && args[i] !== '--'; i++) {
      const command = /^(?:-[aqef]*c|--command=)(.*)$/s.exec(args[i]);
      if (command || args[i] === '--command') {
        return inspectText(command?.[1] || args[i + 1] || '', pty);
      }
      if (args[i] === '-t') i++;
    }
    return inspectWords(stripOptions(args, ['-t']).slice(1), pty);
  }
  if (verb === 'expect' && args.includes('-c')) {
    const code = args[args.indexOf('-c') + 1] || '';
    for (const entry of shellWords(code, false)) {
      if (entry[0] !== 'spawn') continue;
      const refusal = inspectWords(stripOptions(entry.slice(1)), pty);
      if (refusal) return refusal;
    }
  }
  if (verb === 'socat') {
    const tty = args.some(arg => /(?:^pty(?::|$)|,(?:pty|openpty|ptmx)(?:[=,]|$))/i.test(arg));
    for (const arg of args) {
      if (!/^(?:EXEC|SYSTEM):/i.test(arg)) continue;
      const command = arg.slice(arg.indexOf(':') + 1).split(',')[0];
      const refusal = inspectText(command, tty ? pty : nested);
      if (refusal) return refusal;
    }
  }
  if (/^(?:python(?:3(?:\.\d+)?)?|py)$/.test(verb) && shellCommand >= 0) {
    return inspectPythonPty(args[shellCommand + 1] || '', pty);
  }
  return null;
}

try {
  const event = JSON.parse(fs.readFileSync(0, 'utf8'));
  const command = event.tool_input?.command;
  if (SHELL_TOOLS.has(event.tool_name) && typeof command === 'string') {
    const ps = event.tool_name === 'PowerShell';
    const reason = inspectText(command.replace(ps ? /`\r?\n/g : /\\\r?\n/g, ''), {
      cwd: path.resolve(event.cwd || process.cwd()), ps, tty: false, depth: 0,
    });
    if (reason) {
      // Static messages only: arguments, paths and state can contain secrets.
      const guidance = reason.endsWith('in your own terminal.') ? '' : ' Run the command yourself in your own terminal or sign in the panel.';
      process.stderr.write(reason + guidance + '\n');
      // The target is the command, redacted by recordBlock; the reason is the static message.
      recordBlock({ hook: 'check-human-gate', tool: event.tool_name, reason, target: command, cwd: event.cwd });
      process.exitCode = 2;
    }
  }
} catch { /* An invalid hook event or an internal error must not break the session. */ }
