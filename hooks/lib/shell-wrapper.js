'use strict';

const path = require('node:path');

function program(word = '') {
  return path.posix.basename(word.replace(/\\/g, '/')).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
}

function stripOptions(args, withValue = []) {
  let i = 0;
  while (args[i]?.startsWith('-')) {
    const option = args[i++];
    if (option === '--') break;
    if (withValue.includes(option)) i++;
  }
  return args.slice(i);
}

const WRAPPERS = {
  command: [],
  env: ['-u', '--unset', '-C', '--chdir', '-S', '--split-string', '-a', '--argv0'],
  exec: ['-a'],
  nice: ['-n', '--adjustment'],
  nohup: [],
  stdbuf: ['-i', '-o', '-e', '--input', '--output', '--error'],
  sudo: ['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-r', '-t', '-T', '-U',
    '--user', '--group', '--host', '--prompt', '--close-from', '--chdir', '--chroot',
    '--role', '--type', '--command-timeout', '--other-user'],
  time: ['-f', '-o', '--format', '--output'],
  timeout: ['-k', '-s', '--kill-after', '--signal'],
  xargs: ['-a', '-d', '-E', '-e', '-I', '-i', '-L', '-l', '-n', '-P', '-R', '-s',
    '--arg-file', '--delimiter', '--eof', '--replace', '--max-lines', '--max-args', '--max-procs', '--max-chars'],
};

function commandWords(words, assignment = () => {}) {
  let args = words;
  while (args.length) {
    const word = args[0];
    const verb = program(word);
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) {
      assignment(word);
      args = args.slice(1);
    } else if (/^(if|then|elif|else|while|until|do|!)$/.test(word)) {
      args = args.slice(1);
    } else if (Object.hasOwn(WRAPPERS, verb)) {
      args = stripOptions(args.slice(1), WRAPPERS[verb]);
      if (verb === 'timeout') args = args.slice(1);
    } else break;
  }
  return args;
}

module.exports = { commandWords, program, stripOptions };
