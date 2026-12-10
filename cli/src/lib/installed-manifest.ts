import { createHash, randomUUID } from 'crypto'
import { lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { SISAAS_DIR } from './layout'

export const INSTALLED_MANIFEST = `${SISAAS_DIR}/installed-manifest.json`
export const UPGRADE_BACKUPS = `${SISAAS_DIR}/backups`
export const UPGRADE_BACKUP_IGNORE = `/${UPGRADE_BACKUPS}/`

export function fileHash(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

export function readInstalledHashes(cwd: string): Record<string, string> {
  const files: Record<string, string> = Object.create(null)
  const path = join(cwd, INSTALLED_MANIFEST)
  try {
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return files
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    if (manifest?.version === 1 && manifest.files && typeof manifest.files === 'object') {
      for (const [rel, hash] of Object.entries(manifest.files)) {
        if (typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)) files[rel] = hash
      }
    }
  } catch (err) {
    // Older projects and malformed manifests both fall back to shipped hashes.
    if (!(err instanceof SyntaxError)) throw err
  }
  return files
}

export function installedManifestContent(harness_version: string, files: Record<string, string>): string {
  const sorted = Object.fromEntries(Object.keys(files).sort().map(rel => [rel, files[rel]]))
  return JSON.stringify({ version: 1, harness_version, files: sorted }, null, 2) + '\n'
}

export function installedManifestTemp(cwd: string): string {
  return join(cwd, INSTALLED_MANIFEST + '.' + randomUUID() + '.tmp')
}

export function writeInstalledManifest(cwd: string, content: string, temp = installedManifestTemp(cwd)): void {
  writeFileSync(temp, content, { flag: 'wx' })
  try {
    renameSync(temp, join(cwd, INSTALLED_MANIFEST))
  } finally {
    rmSync(temp, { force: true })
  }
}
