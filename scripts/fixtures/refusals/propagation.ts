// Fixture for check-refusals.js — a catch that only relays the caught error is propagation
// (exempt); a catch that frames it with text of its own is judged; a `: never` function that
// throws is a terminator whose CALLS are sites. Never executed.
function printErr(e: unknown): void { console.error(e) }

export function a(fn: () => void): void {
  try { fn() } catch (e) {
    printErr(e)
    process.exit(1)
  }
}

export function b(fn: () => void): void {
  try { fn() } catch (e) {
    console.error('The config could not be loaded: ' + String(e))
    process.exit(1)
  }
}

function refuse(head: string, ...body: string[]): never {
  throw new Error([head, ...body].join('\n'))
}

export function c(ok: boolean): void {
  if (!ok) refuse('Not configured.', 'See what is missing: sisaas status')
}
