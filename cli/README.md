# sisaas

> An idea goes in. A production-ready product comes out.

`sisaas` is the command-line tool of [SiSaaS](https://github.com/100FOUNTS/SiSaaS), a harness that
takes a product idea through 18 named phases with enforced gates between them. Strategy
(`preflight` → `viability`) produces only documents; a hook blocks code writing until a human signs
the Transition Gate; Construction (`implementation` → `deploy`) then builds each feature spec-first.

The harness itself is a Claude Code plugin. This CLI is what the plugin, its hooks and you use to
read and change a project's state (`.sisaas/state.json`).

## Install

```bash
npm i -g sisaas        # Node >= 18
```

For the plugin (agents, skills and hooks), see the
[main README](https://github.com/100FOUNTS/SiSaaS#install).

## Use

```bash
sisaas init my-product                       # create a project
sisaas status                                # one of four states and the next command
sisaas gate approve --phase definition       # sign a gate — a human, in their own terminal
sisaas panel                                 # local panel: read, comment, answer, sign
sisaas setup codex                           # use Strategy from another MCP client
sisaas import --prd prd.md --architecture arch.md --backlog feature_list.json
sisaas guards                                # what the guards refused, and when
sisaas cost                                  # tokens per phase, and per story
```

Run `sisaas --help` for every command.

## Who signs

Three gates (`definition`, `refinement`, `transition`) only a human can sign. An agent's
`sisaas gate approve` on them is refused by a hook, and the panel asks for a one-time code that is
printed only in the terminal where you started `sisaas panel`.

## License

MIT — see [LICENSE](LICENSE).
