import { Command } from 'commander'
import { progressDir } from '../lib/layout'
import chalk from 'chalk'
import { existsSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'

// Common stack keywords worth cross-checking between Architecture.md and package.json
const KNOWN_PACKAGES: Record<string, string[]> = {
  'next.js': ['next'],
  'react': ['react'],
  'supabase': ['@supabase/supabase-js'],
  'stripe': ['stripe', '@stripe/stripe-js'],
  'tailwind': ['tailwindcss'],
  'prisma': ['prisma', '@prisma/client'],
  'vitest': ['vitest'],
  'playwright': ['@playwright/test'],
  'sentry': ['@sentry/nextjs', '@sentry/node'],
  'posthog': ['posthog-js', 'posthog-node'],
  'resend': ['resend'],
  'trpc': ['@trpc/server', '@trpc/client'],
}

export const docDriftCommand = new Command('doc-drift')
  .description('Phase 15 — compare docs/ against the actual repo (folder structure, dependencies) and flag drift. Informational only, never autogenerates or modifies files.')
  .action(() => {
    const cwd = process.cwd()
    const findings: string[] = []

    console.log('')
    console.log(chalk.bold('SiSaaS — Documentation Drift Check'))
    console.log(chalk.gray('─'.repeat(40)))

    // 1. Dependencies vs Architecture.md
    const pkgPath = join(cwd, 'package.json')
    const archPath = join(cwd, 'docs', 'operations', 'Architecture.md')
    if (existsSync(pkgPath) && existsSync(archPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'))
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }
      const arch = readFileSync(archPath, 'utf-8').toLowerCase()

      console.log(chalk.bold('\nDependencies vs docs/operations/Architecture.md:'))
      for (const [name, pkgNames] of Object.entries(KNOWN_PACKAGES)) {
        const mentioned = arch.includes(name)
        const installed = pkgNames.some(p => p in deps)
        if (mentioned && !installed) {
          const msg = `Architecture.md mentions "${name}" but no matching package found in package.json (${pkgNames.join(', ')})`
          console.log(chalk.yellow(`  ⚠️  ${msg}`))
          findings.push(msg)
        } else if (!mentioned && installed) {
          const msg = `package.json has ${pkgNames.filter(p => p in deps).join(', ')} but Architecture.md doesn't mention "${name}"`
          console.log(chalk.yellow(`  ⚠️  ${msg}`))
          findings.push(msg)
        }
      }
      if (findings.length === 0) console.log(chalk.green('  ✅ No drift detected'))
    } else {
      console.log(chalk.gray('\nDependencies vs docs/operations/Architecture.md: skipped (package.json or docs/operations/Architecture.md not found)'))
    }

    // 2. Folder structure vs docs/operations/conventions.md
    const conventionsPath = join(cwd, 'docs', 'operations', 'conventions.md')
    if (existsSync(conventionsPath)) {
      const conventions = readFileSync(conventionsPath, 'utf-8')
      const topLevelDirs = ['src', 'app', 'lib', 'components', 'pages', 'api', 'e2e']
        .filter(d => existsSync(join(cwd, d)) || existsSync(join(cwd, 'src', d)))

      console.log(chalk.bold('\nFolder structure vs docs/operations/conventions.md:'))
      let dirFindings = 0
      for (const dir of topLevelDirs) {
        if (!conventions.toLowerCase().includes(dir)) {
          console.log(chalk.yellow(`  ⚠️  "${dir}/" exists in the repo but is not mentioned in docs/operations/conventions.md`))
          findings.push(`"${dir}/" exists but is not documented in docs/operations/conventions.md`)
          dirFindings++
        }
      }
      if (dirFindings === 0) console.log(chalk.green('  ✅ No drift detected'))
    } else {
      console.log(chalk.gray('\nFolder structure vs docs/operations/conventions.md: skipped (docs/operations/conventions.md not found)'))
    }

    // 3. specs/ stories vs progress/history.md
    const specsDir = join(cwd, 'specs')
    const historyPath = join(progressDir(cwd), 'history.md')
    if (existsSync(specsDir) && existsSync(historyPath)) {
      const history = readFileSync(historyPath, 'utf-8')
      const leftoverSpecs = readdirSync(specsDir, { withFileTypes: true })
        .filter(e => e.isDirectory())
        .map(e => e.name)
        .filter(id => !history.includes(id))

      console.log(chalk.bold('\nLeftover spec directories vs progress/history.md:'))
      if (leftoverSpecs.length > 0) {
        for (const id of leftoverSpecs) {
          console.log(chalk.yellow(`  ⚠️  specs/${id}/ has no entry in progress/history.md`))
          findings.push(`specs/${id}/ has no entry in progress/history.md`)
        }
      } else {
        console.log(chalk.green('  ✅ No drift detected'))
      }
    }

    console.log('')
    console.log(chalk.gray('─'.repeat(40)))
    if (findings.length > 0) {
      console.log(chalk.yellow(`⚠️  ${findings.length} drift item(s) found — review manually before Client Handoff.md`))
      console.log(chalk.gray('This check is informational only — it does not modify any file.'))
    } else {
      console.log(chalk.green('✅ No drift detected'))
    }
    console.log('')
  })
