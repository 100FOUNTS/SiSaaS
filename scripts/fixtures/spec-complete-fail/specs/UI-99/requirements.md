# UI-99 — requirements

Reduced from the real UI-02, whose spec author was killed by a rate limit after writing this
file and before `design.md`, `tasks.md` and the `.feature`. The story was then moved to
`in_progress` and handed to an implementer.

- **[UI-99-R1]** The wizard must persist each step's answers before advancing.

## Traceability

| requirement | test |
|---|---|
| UI-99-R1 | `src/components/wizard/Wizard.test.tsx` |

Note that the table above NAMES a test file. That is exactly what makes this shape dangerous: it
reads like a contract and authorises nothing, because the scope guard reads the "Files to
CREATE" / "Files to MODIFY" headings and nothing else.
