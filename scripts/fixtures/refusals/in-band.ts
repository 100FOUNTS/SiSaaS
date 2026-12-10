// Fixture for check-refusals.js — two refusals that name a way out: a `sisaas` command that
// exists, and a tool from the closed vocabulary. Never executed.
export function a(open: boolean): void {
  if (open) {
    console.log('A review slice is open. See it with:')
    console.log('   sisaas review status')
    process.exit(1)
  }
}

export function b(shell: boolean): void {
  if (shell) {
    process.stderr.write('Write source files with the Write or Edit tool instead.\n')
    process.exit(2)
  }
}
