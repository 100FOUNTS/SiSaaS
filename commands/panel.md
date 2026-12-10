---
description: Open the SiSaaS panel (documents, open questions, signing). Run it in your own terminal.
---

The SiSaaS panel is started by the founder, never by you.

Tell the user to run this in their own terminal, from the project folder:

```
sisaas panel
```

Why, in one line: the signing code is printed only in that terminal, so an agent cannot sign a gate for them.

Do not run `sisaas panel` yourself, with Bash or any other tool, and do not try to read or work around the signing code. If the `sisaas` command is not found, tell the user the CLI is not installed (`npm i -g sisaas`) and stop there.

Reply in the user's language, in two or three lines.
