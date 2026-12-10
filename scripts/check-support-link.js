#!/usr/bin/env node
'use strict'

const { existsSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { requireScope } = require('./lib/scope')

function readLink(file, pattern, label) {
  const path = resolve(__dirname, '..', file)
  requireScope(file, Number(existsSync(path)))
  const match = readFileSync(path, 'utf8').match(pattern)
  requireScope(label + ' in ' + file, Number(Boolean(match)))
  return match[1]
}

const source = 'cli/src/lib/support.ts'
const expected = readLink(source, /^export const SUPPORT_URL = '([^']+)'\s*$/m, 'SUPPORT_URL')
const links = [
  ['.github/FUNDING.yml', /^custom:\s*\["([^"]+)"\]\s*$/m, 'custom funding URL'],
  ['README.md', /^\[!\[Support SiSaaS\]\([^\r\n]+?\)\]\(([^)\r\n]+)\)\s*$/m, 'support badge destination'],
]

for (const [file, pattern, label] of links) {
  if (readLink(file, pattern, label) !== expected) {
    console.error(`${file}: ${label} must match SUPPORT_URL in ${source}.`)
    process.exitCode = 1
  }
}

if (!process.exitCode) console.log('Panel, funding, and README support URLs match.')
