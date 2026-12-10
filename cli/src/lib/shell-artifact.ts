/**
 * A free-text value that the shell rewrote on its way in.
 *
 * `sisaas ask assume --position "…3.5% + A$0.30 AUD…"` inside DOUBLE quotes: bash expands `$0`
 * to the shell's own path, and the registry recorded `A/usr/bin/bash.30` — in two fields, on a
 * closed question, with no `ask edit` to repair it (the field run, backlog, 2026-08-28). A second agent
 * hit the same thing an hour later with `node -e "…A$40…"`. Every currency figure in an
 * Australian project starts with `A$` followed by a digit, so this is not an edge case in a
 * project priced in AUD — it is the default way to get it wrong.
 *
 * The check is on the ARTIFACT, not on the input: by the time the value reaches the CLI the `$0`
 * is gone and only the shell path is left, and a shell path inside a founder question, an
 * assumed position or a fact note is never something anybody typed on purpose.
 */
const ARTIFACTS = [
  /\/usr\/bin\/(?:ba|z|da)?sh\b/,
  /\/bin\/(?:ba|z|da)?sh\b/,
  /\bbash\.exe\b/i,
  /[A-Za-z]:[\/](?:Program Files|Windows)[\/][^\s"']*(?:sh|exe)\b/i,
]

/** The offending substring, or null. */
export function shellArtifact(...values: Array<string | undefined>): string | null {
  for (const v of values) {
    if (!v) continue
    for (const re of ARTIFACTS) {
      const m = v.match(re)
      if (m) return m[0]
    }
  }
  return null
}

export const SHELL_ARTIFACT_ADVICE =
  'A shell path inside recorded text is almost always `$0` (or `$1`…`$9`) expanded by the ' +
  'shell — `"A$0.30"` becomes `"A/usr/bin/bash.30"`. Use SINGLE quotes, or write the value ' +
  'through a file, and re-run. Nothing here can tell what the original text said.'
