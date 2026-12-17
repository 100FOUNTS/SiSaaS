#!/usr/bin/env node
'use strict'

// A release is a tag plus the CHANGELOG section it publishes. Nothing held the two together: v1.1.0
// sat as a hand-made draft whose text had already drifted from CHANGELOG.md, with no tag behind it.
//
//   node scripts/check-release.js                          every CI run: the harness version agrees
//                                                          across its files and has a section
//   node scripts/check-release.js --tag v1.2.0 [--notes f] release.yml: also the tag, the CLI version
//                                                          line, and nothing left under [Unreleased];
//                                                          writes the section to f
//   node scripts/check-release.js --self-test              the fixtures below must be refused
//
// The harness version (plugin.json) is what a tag names. The CLI version moves on its own, so it is
// compared with the changelog only when a tag is being released.
const fs = require('node:fs')
const path = require('node:path')
const { requireScope } = require('./lib/scope')

const root = path.join(__dirname, '..')

function section(changelog, name) {
  const lines = changelog.split(/\r?\n/)
  const start = lines.findIndex(line => line.startsWith(`## [${name}]`))
  if (start === -1) return null
  const length = lines.slice(start + 1).findIndex(line => /^## |^\[[^\]]+\]: /.test(line))
  return lines.slice(start + 1, length === -1 ? undefined : start + 1 + length).join('\n').trim()
}

// A release page is not served from the repo root, so the changelog's relative links would be dead there.
const absoluteLinks = (text, base) => text.replace(/\]\((?!https?:|#)([^)\s]+)\)/g, `](${base}/$1)`)

function problems({ plugin, rootPackage, cli, changelog, tag }) {
  const found = []
  if (rootPackage !== plugin) found.push(`package.json is ${rootPackage}, .claude-plugin/plugin.json is ${plugin}: they carry one version.`)
  const notes = section(changelog, plugin)
  if (!notes) found.push(`CHANGELOG.md has no text under "## [${plugin}]".`)
  if (!tag) return found

  if (tag !== 'v' + plugin) found.push(`Tag ${tag} does not match plugin.json ${plugin}: bump the version or tag v${plugin}.`)
  const stated = notes?.match(/^CLI package version: (\d+\.\d+\.\d+)/m)?.[1]
  if (notes && stated !== cli) found.push(`The ${plugin} section says CLI package version ${stated ?? '(nothing)'}, cli/package.json is ${cli}.`)
  if (section(changelog, 'Unreleased')) found.push('CHANGELOG.md still has entries under [Unreleased]: the tag would ship them without saying so. Move them into the section being released.')
  return found
}

function selfTest() {
  const good = {
    plugin: '1.2.0', rootPackage: '1.2.0', cli: '0.3.0', tag: 'v1.2.0',
    changelog: '# Changelog\n\n## [Unreleased]\n\n## [1.2.0] - 2026-01-01\n\nCLI package version: 0.3.0 (was 0.2.0).\n\n- New.\n\n## [1.1.0] - 2025-01-01\n\n- Old.\n\n[1.2.0]: https://example.com\n',
  }
  const pending = good.changelog.replace('## [Unreleased]\n', '## [Unreleased]\n\n- Pending.\n')
  const cases = [
    ['a consistent release', good, 0],
    ['pending entries between releases', { ...good, tag: undefined, changelog: pending }, 0],
    ['a CLI bump between releases', { ...good, tag: undefined, cli: '0.4.0' }, 0],
    ['a tag for another version', { ...good, tag: 'v1.3.0' }, 1],
    ['package.json left behind', { ...good, rootPackage: '1.1.0' }, 1],
    ['no section for the version', { ...good, changelog: good.changelog.replace('## [1.2.0]', '## [1.2.1]') }, 1],
    ['a CLI version the notes do not state', { ...good, cli: '0.4.0' }, 1],
    ['a tag with entries still unreleased', { ...good, changelog: pending }, 1],
  ]
  const wrong = cases.filter(([, input, expected]) => problems(input).length !== expected)
  for (const [name, input] of wrong) console.error(`✗ ${name}: ${JSON.stringify(problems(input))}`)
  const text = section(good.changelog, '1.1.0')
  if (text !== '- Old.') wrong.push(['notes'], console.error(`✗ the last section must stop at the link list, got ${JSON.stringify(text)}`))
  const linked = absoluteLinks('[a](docs/A.md) [b](https://b.test) [c](#c)', 'https://r.test')
  if (linked !== '[a](https://r.test/docs/A.md) [b](https://b.test) [c](#c)') wrong.push(['links'], console.error(`✗ only relative links become absolute, got ${linked}`))
  if (wrong.length) process.exit(1)
  console.log(`✓ ${cases.length} release fixtures judged as expected`)
}

function option(name) {
  const at = process.argv.indexOf(name)
  if (at === -1) return undefined
  const value = process.argv[at + 1]
  if (!value || value.startsWith('--')) {
    console.error(`${name} needs a value.`)
    process.exit(1)
  }
  return value
}

if (process.argv.includes('--self-test')) {
  selfTest()
} else {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8')
  const version = file => JSON.parse(read(file)).version
  const changelog = read('CHANGELOG.md')
  requireScope('release sections in CHANGELOG.md', (changelog.match(/^## \[\d/gm) ?? []).length)

  const plugin = version('.claude-plugin/plugin.json')
  const tag = option('--tag')
  const notes = option('--notes')
  const found = problems({ plugin, rootPackage: version('package.json'), cli: version('cli/package.json'), changelog, tag })
  if (found.length) {
    for (const problem of found) console.error('✗ ' + problem)
    process.exit(1)
  }
  if (notes) {
    const { repository } = JSON.parse(read('.claude-plugin/plugin.json'))
    fs.writeFileSync(notes, absoluteLinks(section(changelog, plugin), `${repository}/blob/${tag ?? 'main'}`) + '\n')
  }
  console.log(tag ? `✓ ${tag} matches its versions and its changelog section` : `✓ harness ${plugin} has one version and a changelog section`)
}
