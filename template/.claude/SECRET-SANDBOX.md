# Optional secret isolation for shell commands

Off by default. From the project root, opt in for one Claude Code session:

```sh
claude --settings .claude/sandbox-secrets.json
```

This changes how every Bash command runs, including subprocesses such as
`node seed.js`; PowerShell and Monitor shell commands are also covered. It blocks
credential stores and `.env*`, including examples and code loaders. Commands that
need these files must use another credential source or run in your own terminal.
The profile disables unsandboxed retries and explicitly keeps filesystem isolation
on. Network isolation also applies: configure approved hosts with `/sandbox`.

Available on macOS, Linux and WSL2. **The sandbox does not exist on native Windows**;
run Claude Code inside WSL2 instead. Check `/sandbox` and `/status` to confirm the
sandbox is active and these settings loaded; missing OS dependencies or managed
settings can prevent activation. This is defense in depth, not an assertion that
all secret reads are impossible. File tools, hooks and MCP servers run outside the
shell sandbox. Inherited environment secrets need separate protection. Existing
secret-read hooks and permission denials still apply.

Schema and path syntax verified against official Claude Code documentation on
2026-11-18: [sandboxing](https://code.claude.com/docs/en/sandboxing),
[settings reference](https://code.claude.com/docs/en/settings-reference#sandbox-filesystem-denyread),
and [session settings](https://code.claude.com/docs/en/settings#change-a-setting-for-one-session).
`--settings` accepts a JSON file; `sandbox.enabled` and
`sandbox.allowUnsandboxedCommands` are booleans; `sandbox.filesystem.disabled`
is a boolean and `sandbox.filesystem.denyRead` is an array of paths.
Home paths start with `~/`; project paths here start with `./`. The `.env*` rules
cover the root and nested files. Linux/WSL2 wildcard read denials require the
wildcard to follow the first directory component of the resolved absolute path.
