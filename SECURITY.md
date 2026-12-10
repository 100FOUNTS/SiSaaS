# Security policy

SiSaaS is a set of guards (hooks that run before an agent's tool call) and a CLI that keeps a founder's project state. The
security-relevant promise is narrow: an agent working in a SiSaaS project cannot sign a human gate, read secrets, write the
harness's protected files, or run destructive commands, and the CLI does not delete or overwrite anything outside its own scope.
The [Security model](README.md#security-model) section of the README says what the guards block and what never turns off.

## Supported versions

| Version | Supported |
|---|---|
| Harness 1.1.x (plugin) with CLI 0.2.x | Yes: security fixes land here. |
| Harness 1.0.x | No. Update the plugin, then run `sisaas upgrade --dry-run` and `sisaas upgrade` in each project. |

The harness version is the `version` in `.claude-plugin/plugin.json`; the CLI version is what `sisaas --version` prints. See
[`CHANGELOG.md`](CHANGELOG.md) for what each release changed. `sisaas upgrade` keeps files your project has edited; the
`.claude/hooks` and `.claude/settings*.json` files are listed loudly when they differ, because they are the guards.

## Reporting a vulnerability

Please report privately, and do not open a public issue or pull request for a vulnerability.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab, choose **Report a vulnerability**, and fill in
the form. Only the maintainers can see it.

Include what you can of the following:

- The harness version, the CLI version (`sisaas --version`), your operating system, and the Claude Code version.
- What you did, step by step, ideally the smallest command or tool call that reproduces it.
- What you expected to be refused and what happened instead.
- Which guard or file you believe is involved, if you know (for example `hooks/check-human-gate.js`).
- Whether the report needs an agent's tool call, your own terminal, or both.

Do not include real secrets or a real client's project data; a placeholder value shows the same thing.

What to expect: an acknowledgement within 7 days. SiSaaS has a small maintainer team, so a fix or an assessment follows as soon as
it can, and you will be told if a report is not a vulnerability and why. When a fix ships it is listed under **Security** in the
changelog, and the reporter is credited if they want to be.

## Scope

In scope, when reproducible through an agent's tool calls in a SiSaaS project:

- A way for an agent to bypass a floor guard: the human-signed gates and the Transition Gate, frozen paths, destructive commands,
  secret reads, the local-panel guard, the security scanner hook, or shell writes to the harness's control files.
- A way for an agent to sign `definition`, `refinement` or `transition`, or to read the panel's one-time signing code.
- A way to read secrets (private keys, credential stores, environment dumps, `.env*`) through a tool the guards should cover.
- A way for an agent to write protected harness files (`.sisaas/state.json` fields, the receipts ledger, logs, `.claude/hooks`,
  guard mode) without the founder.
- A way to make the CLI (`sisaas upgrade`, `sisaas setup`, `sisaas import`, `sisaas init`, `sisaas panel`) delete or overwrite
  files outside its scope, or to make `sisaas panel` or `sisaas mcp` expose data beyond the project to something other than the
  person at the terminal.
- A secret leaking into a log or a state file that SiSaaS writes.

Out of scope:

- Anything that needs the founder's own terminal. The founder can change guard mode, thaw frozen paths and sign gates, by design.
- A hook disabled or edited by someone who already has write access to the project's `.claude/` or to the plugin directory.
- The known limits listed in [`docs/PENDING.md`](docs/PENDING.md). That list says plainly that some guard classes are not
  exhausted; a new, reproducible bypass is still welcome as a report, but a limit already listed there is not a new vulnerability.
- Vulnerabilities in Claude Code, in MCP servers or skills you installed from elsewhere, in Node.js, or in your project's own code.
  Report those to their maintainers.
- A model deciding on its own to give you bad advice. The guards constrain tool calls, not what an agent says.
