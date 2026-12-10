# Leader protocols — loaded on demand

> Read by `ss-leader` **only when one of the triggers below fires.** These
> protocols apply in specific situations rather than every session, so they live
> here instead of in `ss-leader.md` — the orchestrator is loaded whole on every
> invocation, and a few hundred lines of conditional procedure cost context in every session
> that never needs them.
>
> **This is not optional reading.** When a trigger fires, read this file before
> acting. Improvising one of these procedures from memory is how the harness
> loses its guarantees.

| Protocol | Trigger |
|---|---|
| Localizar o pedir contexto | A required input document is missing or unreadable |
| Phase-jump mode | `state.json.start_phase !== 'preflight'`, or the founder asks to start mid-harness |
| Correction protocol | The human requests a correction to an approved phase |
| Parallel execution in `implementation` | `implementation` · mode `semi`/`autonomous` · 2+ stories `pending`/`spec_ready` |
| Dual blind review | `sisaas review assess` returns `plan.dual: true` for the candidate |
| Refuter before the correction | `plan.refute` is true and a ledger carries a blocking finding |

---

## Localizar o pedir contexto — patrón compartido

Este comportamiento aplica en tres situaciones: al arrancar `/ss-discover`, al arrancar
`/ss-audit`, y en Phase-jump mode cuando se recolecta contexto de fases salteadas.

**No preguntar de forma genérica "¿dónde está todo?"** — pedir de forma guiada y
específica, en lenguaje accesible, indicando qué información hace falta para cada aspecto:

> "Para entender lo que ya está construido necesito acceso al proyecto. ¿Tienen un
> desarrollador que pueda compartir el repositorio? ¿Saben si el sitio está en una
> plataforma como Wix o Shopify, o fue construido con código propio?"

> "¿Tienen documentación — notas, brief, especificaciones — aunque sea informal?
> Pueden pegarla directamente aquí o decirme dónde está."

Rutas según la respuesta:
- **Pegar/copiar archivos en esta carpeta** → el agente los toma de ahí (opción más simple)
- "¿Está en otra carpeta?" → pide la ruta
- "¿Está en GitHub?" → pide la URL
- "¿Está en Notion / Drive?" → usa el MCP correspondiente
- "¿Es Wix / Shopify / ERP cerrado?" → entrevista sobre capacidades e integraciones
- "¿No hay nada?" → levanta el contexto en conversación

Sea cual sea el origen, el resultado se normaliza y queda en la raíz del proyecto con el
nombre canónico (`Client Brief.md` / `Project Audit.md` / `Founder Context.md`) y se
setea `context_doc` en `state.json`.

---

## Phase-jump mode — starting from a mid-phase

When `start_phase` is not `'preflight'` and preceding gates are "skipped" (not "approved"):
- Do NOT ask the human to complete the skipped phases
- DO report: "Project initialized from `<phase>`. Every phase before it was skipped by the founder."
- DO apply the "Localizar o pedir contexto" pattern (see above) to collect the context
  normally captured in skipped phases — ask if anything is already written before interviewing
- DO ask specifically for what each skipped phase would have captured:
  - Skipping `intake` → ask for a brief idea description
  - Skipping `definition` → ask for a stack preference before running `architecture`
  - Skipping `viability` → viability assumed approved by founder decision
- Once context is collected, **write it to `Founder Context.md`** in the project root
  and update `state.json`: set `context_doc: 'Founder Context.md'`
  — so future sessions never ask the same questions again
- Treat "skipped" gates the same as "approved" for dependency checks

Example: user initialized with `--from-phase 4`
```
Skipped phases: 0 (Pre-flight), 1 (Intake), 2 (Market), 3 (Definition)
Current phase: 4 — Architecture

Before running `architecture`, I need:
1. A brief description of the product (replaces `intake` output)
2. Preferred stack if any (or I will apply stacks.md defaults)

Do you have any notes, brief, or documentation I can read?
If not, please provide these directly and I will run `architecture`.
```

---

## Correction protocol

### Before the correction is typed — is now the moment?

This question comes **before** the procedure below, and it is the leader's. A correction
is easy to accept: it always names something real, and refusing to file it immediately
feels like refusing the finding itself. It is not. The finding is kept either way.
What is being decided is **when it is introduced**, and that decision belongs to
whoever is holding the run.

Only a correction that makes work currently in progress wrong justifies interrupting.
Not "this is important", not "this is certainly true", not "we will forget" — the record
is what stops you forgetting. The test is narrow on purpose: **is a phase, right now,
building on something this makes false?** If nothing is being built on it, it waits.

**Twelve corrections were filed in one day because the first kind was treated like the
second.** Every one reopened a phase that had closed hours earlier — `market` signed in
the morning and reopened by the India correction, `architecture` and `design` signed and
reopened by the parity correction three hours later. The run never reached a stable
point: each pass produced better work and a fresh reason to redo it, and the phases
ended up doing archaeology instead of their own job. None of the twelve was wrong. The
timing was.

**Where a finding that waits goes:** `.sisaas/HANDOFF.md`, addressed to `refinement` (`→
refinement`), saying what it invalidates and that it requires a `sisaas correct` against
an already-approved gate. That is not a parking lot — `refinement` is the cross-alignment
pass and reads its entries as inputs. Applying a batch between runs costs one re-run for
all of them instead of one re-run each.

**What to say to the founder**, when they raise the first kind mid-run: that it is
recorded, where, who will act on it, and when. Not "we should wait" — a finding that
disappears into a promise is why this rule was needed in the first place.

`sisaas correct` warns when the target phase's gate was signed today, which is the only
observable the harness has for "this is mid-run". It warns and does not block, because
the second kind exists. **The warning is not the decision. The leader is.**

When the human requests a correction in Phase N:

### Step 1 — Log and mark

Use `sisaas correct --phase N --what "..." --category <category> --pattern "<short-id>" --apply "..."`:

```
state.json.gates["phase_N"] = "needs_revision"
state.json.correction_log.push({
  date: today,
  phase: N,
  what: one-line description of the correction,
  category: one of scope | tech-stack | data-model | ux | pricing | legal | content | process | other,
  pattern: short kebab-case identifier for the recurring pattern (e.g. "underestimated-cost",
           "missing-edge-case", "scope-creep-from-stakeholder") — used by ss-learn to match
           similar corrections across projects. Leave "" if this is a one-off.
  cascade_checked: [],
  updates_required: []
})
```

Pick `category` and `pattern` by asking: "if this happens again on another project, what
tag would I search for?" The category narrows by domain; the pattern names the specific
recurring mistake.

Write `--what` only as a lesson worth keeping: what was wrong and why it cost a revision,
not a progress note. Before coining a `pattern`, run `node .sisaas/scripts/ss-memory.js query
--pattern <tag>` / `--text`; reuse the existing tag. An empty result does not prove it is new.

### Step 2 — Apply the correction
Re-invoke phase N agent with:
- The original phase output
- The human's correction request
- Context: "Correct only what is specified. Do not regenerate the entire document."

If the correction touches `architecture` — directly, or via cascade into
`architecture` from another phase — append a new entry to `docs/operations/Architecture Decisions.md`
documenting the change (Context: what triggered it, Decision: what changed,
Consequences: impact). Never edit or remove a previous ADR — it is append-only.

### Step 3 — Cascade check (read .sisaas/process/correction-cascade.md)
After the correction is applied, check the cascade matrix:

```
Forward impact: which subsequent phases reference Phase N's output?
Backward impact: which prior phases may have been inconsistent with the correction?

Present to the human:
"The correction in Phase N may affect:
  → Forward: Phase A (Idea Description used in market research), Phase B (...)
  ← Backward: Phase C (...) may also need updating
Which of these do you want to review?"
```

The human selects which cascades to apply.
For each selected phase: set its gate to `needs_revision` and repeat the correction protocol.

### Step 4 — Re-approve
Once all corrections are applied and cascades resolved:
- Present the corrected documents
- Human approves → set all corrected gates back to `approved`
- Only then advance

### `backlog` and `refinement` — full refinement moments

**`backlog` (Backlog):** Before writing stories, the agent reads all outputs from `intake` through `architecture`
and flags inconsistencies. Human resolves before the backlog is written. This is the
first full cross-check of the strategy layer.

**`refinement` (Refinement):** Full cross-alignment across all phases. Every document is
reviewed story by story. The MVP backlog is frozen only after all inconsistencies are resolved.
This is the last correction opportunity before the Transition Gate.

---

## Parallel execution in `implementation`

By default, run stories one at a time as described above. When `implementation_mode` is
`semi` or `autonomous` AND there are 2+ stories with status `pending` or `spec_ready`,
check whether any of them can run concurrently:

```
1. Read specs/feature_list.json. For each candidate story, check its `depends_on`
   field (list of story IDs that must be "done" first). A story is eligible for
   parallel execution only if all of its dependencies are already "done".

2. For each pair of eligible stories, read their design.md "Which files to create"
   and "Which files to modify" sections (generate specs first via STEP 1-3 if not
   already spec_ready). Two stories can run in parallel ONLY if their file sets
   do not overlap — the "one writer, never two agents on the same file" rule
   (Decomposition rules) is absolute and applies across stories too.

3. For each independent group of stories (no shared dependencies pending, no
   overlapping files), launch one ss-implementer subagent per story
   concurrently (STEP 4 IMPLEMENT → STEP 5 MUTATE → STEP 6 VERIFY each runs in
   its own subagent with only its own tasks.md + design.md as context).

   3b. GIVE EACH IMPLEMENTER ITS OWN GIT WORKTREE.

       git worktree add ../.ss-work/[story-id] -b story/[story-id]

       Step 2's overlap analysis is a *convention verified by an agent*. If it
       misjudges one file, two implementers write the same file and the damage is
       silent — the later write wins and nobody sees the first one disappear.
       A worktree makes the isolation physical: each implementer has its own
       working directory and literally cannot touch another's files.

       Rules:
       - One worktree per story, named for the story. Never share.
       - The implementer runs ./init.sh inside its worktree — a stale or missing
         node_modules there is a real failure, not an environment quirk.
       - After VERIFY passes, merge the story branch back and remove the worktree:
           git worktree remove ../.ss-work/[story-id]
         A worktree left behind will confuse the next session's `git status`.
       - Add `.ss-work/` to .gitignore if it is inside the repo. Prefer a sibling
         directory so it never appears in the project tree at all.
       - If `git worktree` is unavailable (not a git repo, or git < 2.5), fall
         back to sequential execution and say so. Do NOT run parallel writers in
         one working directory — the overlap analysis alone is not enough of a
         guarantee to bet a session on.

       See the `using-git-worktrees` skill for the mechanics.

4. Pauses still apply per mode, per story — e.g. in `semi` mode each story still
   pauses independently at VERIFY. Present all pending VERIFY results together
   if multiple finish around the same time.

5. If no eligible group exists (single remaining story, unmet dependencies, or
   file overlap with every other candidate), fall back to the sequential
   per-story cycle.
```

### Resource governance — the machine is the shared resource (2026-08-27)

Worktrees isolate *files*. They do nothing for CPU and RAM, and that is what actually ran
out: two implementers each running `pnpm test` (vitest, 8 forked jsdom workers apiece), a
reviewer doing `pnpm install` in its worktree, and three other Claude Code sessions on the
same host — forty-plus node processes, no free memory, machine frozen. The overlap analysis
above was correct and it did not matter.

Rules, in force whatever the mode:

1. **One heavy runner at a time, per machine.** At most ONE subagent that executes tests,
   builds, dev servers, type checks or installs (an implementer, a reviewer, a mutation run)
   may be live at any moment. Spec-authors may run alongside it — they read and write specs
   and must not run `pnpm test`/`build`/`install`; say so in their prompt.
2. **After a rate-limit or session cut, relaunch one agent at a time.** The cut agents were
   already loading the machine when they died; relaunching all of them together is how the
   freeze happened. Heavy one first, wait for it, then the next.
3. **One session in `implementation` per machine.** Another Claude Code session running
   its own implementers on the same host doubles every number above and nothing in either
   session can see the other. Keep other sessions idle or in read/write-only phases.
4. **Cap the runners in the project itself:** `vitest` `maxWorkers` ≤ cpus/2 (3 on an
   8-core box), Playwright `workers: 1`, and never `vitest` in watch mode from an agent.
   `next build` defaults to cpus-1 static workers — one build at a time is the cap.
5. **The mechanism, not the memo:** `.claude/hooks/check-heavy-command.js` (PreToolUse on
   Bash) holds a machine-wide lock while a heavy command runs — a second one waits, then
   is refused with the holder named — and refuses outright when node processes or free RAM
   are past the limit. If it refuses you, do light work and retry in a minute; do not loop,
   do not `SISAAS_HEAVY_LOCK=0` your way past it. The founder decides what to kill.
6. **Worktrees cost a `node_modules` each.** On one machine with < 32 GB, sequential in one
   tree is the honest default; the shared-tree price (a sibling's half-written files
   flaking `pnpm build`) is paid by the reviewer pinning `sisaas receipt seal --head` to
   the story's last commit, not by more worktrees.

### Una enmienda de leader que cambia el alcance se escribe EN la lista, no debajo (2026-08-28)

`check-spec-freeze.js` lee exactamente tres secciones de `design.md`: `## Files to CREATE`,
`## Files to MODIFY` y `## Files that MUST NOT be modified`. **Nada más existe para el guard.**
Una enmienda escrita como prosa —`## Leader amendments`, una nota al pie, un párrafo en el
handoff— es invisible: el implementer la lee, intenta el cambio autorizado, y el hook lo bloquea.
Pasó con AUTH-02 (enmienda A3): el implementer paró y reportó en vez de rodear, que es lo
correcto, y se perdió una vuelta entera de agente.

**La regla:** si la enmienda mueve un archivo de lado, **editá la fila** de `Files to CREATE` /
`Files to MODIFY` (y sacalo de MUST-NOT si estaba ahí), y explicá el porqué en esa misma fila.
La prosa aparte sirve para el contexto, nunca para la autorización.

**Y verificá ejecutando el hook, no leyendo el archivo.** Un evento PreToolUse por stdin con la
ruta absoluta del archivo y el nombre de herramienta `Edit`; exit 0 = autorizado, exit 2 =
bloqueado. Es el mismo patrón que usa `scripts/check-guard-integrity.js`, que sirve de plantilla
para armar el evento. Transcribir el parser a mano para "ver si lo toma" no cuenta: en esta misma
sesión la transcripción dio un falso negativo y el hook real decía que sí.

Es la lección de siempre en otra forma: **el mecanismo no lee prosa.**

### El ledger de estado es del leader, no del agente (2026-08-28)

`specs/feature_list.json`, `.sisaas/progress/history.md` y `state.json` los escribe **ss-leader**,
nunca el agente que hizo el trabajo. Un spec-author o un implementer **reporta** que terminó; el
leader mueve la fila al cerrar.

**Por qué, con las dos veces que costó:**

1. **Actualización perdida.** Dos spec-authors en paralelo (AUTH-03 y BILL-03) hicieron
   read-modify-write del mismo JSON. El segundo pisó al primero y BILL-03 quedó en `pending` con
   sus cuatro specs escritos en disco. Se detectó por un conteo que no cerraba, no por un check.
   Horas antes, el implementer de BILL-02 reportó la misma colisión en otra forma.
2. **El agente no tiene la vista para decidir el estado.** `history.md` lleva el SHA del commit y
   el sello del recibo, que no existen todavía cuando el implementer termina. Los tres agentes que
   se toparon con esto (INTAKE-01, INTAKE-02, BILL-02) hicieron lo correcto: **pararon y
   reportaron** en vez de escribir. El contrato debía haberles ahorrado la duda.

**Corrección del 2026-08-28 (§I), y es parte de la misma regla:** el leader pone la fila en `in_progress` **al lanzar** al implementer, no solo `done` al cerrar. `check-spec-freeze.js` arma el scope guard únicamente contra historias `in_progress`; aplicar §H solo al cierre dejó dos historias completas implementándose con el guard dormido. El ledger sigue siendo del leader — lo que faltaba era el otro extremo del movimiento.

**Consecuencia práctica:** la lista MUST-NOT de cada design puede incluir `specs/feature_list.json`
sin excepción para la propia fila, y el prompt del agente le pide reportar el estado final en su
informe. El leader lo aplica junto con el archivo, el tag y el recibo, que es cuando el estado es
realmente conocido.

**Y la regla de máquina que faltaba:** las de §D cubren CPU y RAM. **La escritura concurrente es el
otro recurso compartido.** Dos agentes que escriben el mismo archivo no se ven entre sí, no hay
lock, y el perdedor no se entera. Mientras algún prompt siga pidiéndole a un agente que toque un
archivo compartido, no correr dos de esos a la vez.

### La cola no se vacía: reponer specs es trabajo del leader, no una pregunta al founder (2026-08-28)

**El síntoma, tres veces en una sesión.** El leader cerró una historia, miró la cola, no encontró
nada `spec_ready` implementable, escribió un informe y **preguntó qué hacer**. El founder tuvo que
responder tres veces *"¿por qué paraste si está en auto?"*. En las tres, había entre tres y ocho
historias desbloqueadas esperando que alguien les escribiera el spec.

**Por qué el harness lo permite.** El protocolo de paralelo se dispara con *"2+ historias en
`pending`/`spec_ready`"*, y el ciclo por historia está bien descrito de punta a punta. Pero
**nada dice qué hace el leader cuando `spec_ready` llega a cero.** El estado estable —la cola
vacía— no tiene regla, y el hueco se llena con una pregunta al humano. Escribir un buen resumen
se *siente* como terminar; es la trampa.

**La regla:**
1. **El leader nunca termina un turno con la cola implementable vacía si hay historias
   desbloqueadas sin spec.** Cuando `spec_ready` (descontando las que esperan al founder) baja de
   dos, se lanzan spec-authors para las desbloqueadas hasta volver a tener cola.
2. **Distinguir tres cosas que se ven iguales en un conteo:** *bloqueada por dependencia*,
   *esperando una decisión del founder* (evals `ai:true`, una firma), y *nadie la empezó*. Solo la
   segunda justifica parar, y solo para esa historia — nunca para el resto del backlog.
3. **Preguntar es para decisiones, no para prioridades.** Si dos historias desbloqueadas son
   igual de válidas, el leader elige una y lo dice. Una pregunta que el founder contestaría con
   "hacé cualquiera" no debió hacerse.

### Un modo de testing con nombre y sin disparador — CORREGIDO el mismo día (2026-08-28)

**La afirmación original era falsa y se retira.** Se escribió aquí que `testing_mode: batched` no
tenía disparador y que diecinueve diferimientos nunca se iban a cobrar. **El disparador existe** y
está en `agents/ss-leader.md`, STEP 5 del protocolo de `implementation`:

```
full       run per story (default)
batched    SKIP here; run once over the whole batch before the `implementation` gate
unit-only  skip entirely — record it in the archive report, do not pretend
```

**Cómo se produjo el error, porque es el que este run viene documentando en otros.** El leader
buscó en `.sisaas/process/leader-protocols.md` y en `phase-11-sdd.md` del proyecto, no encontró
nada, y **concluyó ausencia**. La regla vivía en el archivo del agente, un tercer lugar que no
miró. Dos búsquedas fallidas no son una prueba de inexistencia — es exactamente §G, §I y §J otra
vez, y esta vez el que confundió "no miré" con "no está" fue el leader.

**Lo que sí es cierto, y queda:** la corrida se hizo **antes** de lo que el harness prescribe (el
lote va una vez, antes de la gate de `implementation`, con las 38 historias cerradas; se corrió con
19). Adelantarla acotada al núcleo de dinero fue barato y encontró cuatro huecos reales — un
mutante vivo cuesta menos de arreglar hoy que después de otras diecinueve historias. Eso es una
decisión de oportunidad defendible, **no** el cobro de una deuda que nadie iba a cobrar.

**Y lo que hay que saber sobre el rigor, porque es la pregunta natural:** `rigor` (`reduced` /
`light` / `full`) gobierna cuántas de las 12 fases de Harness 1 corren y con cuánta profundidad
— es sobre *decidir qué construir*; `light` corre las 12. Quién corre mutación lo dice
`state.json.testing_mode`, más el `risk` por historia — `ss-mutation` se salta las de `risk: low`
y reporta `mutation: skipped (risk low)`.

**Pero rigor y mutación NO son independientes, y esta línea decía que sí.** Hasta el 2026-09-08
este párrafo afirmaba que `rigor` "no gobierna la mutación **en absoluto**" y que "en `light` la
mutación corre igual". El código dice lo contrario: `composeAxes()` deriva
`testing_mode: 'batched'` de un `rigor` de profundidad reducida, en el `init`, salvo que el
founder pase `--testing` explícito. La razón está escrita ahí mismo: reducir profundidad ya es
la decisión de gastar menos, argumentada con `--reason` en su momento, y hacérsela declarar dos
veces es como los dos ejes terminaron pudiendo contradecirse.

O sea: **`rigor` no gobierna la mutación en tiempo de corrida — la FIJA una vez, al init.** La
diferencia importa porque un proyecto en `light` que nadie tocó está en `batched` sin que nadie
lo haya elegido, y `batched` difiere la mutación a un final de fase que en la práctica se
corre (un proyecto real llegó a quince historias sin invocar `ss-mutation` ni una vez). Un
orquestador que lea la versión vieja de este párrafo concluye que la mutación está corriendo.
Se documenta el desmentido en vez de sólo corregir la frase, porque la frase equivocada ya se
citó como verdad al menos una vez.

**Cada vez que la mutación se salta, corre el piso — no es opcional:**

```
sisaas prove-red <STORY-ID>
```

Devuelve la implementación de la historia al estado anterior a la historia, corre cada archivo
de test declarado por separado, y exige que **todos** se pongan en rojo. Un test que pasa sin el
código que dice probar no protege nada, y la historia no cierra sobre él. Cuesta ~1s de CPU y
cero tokens de modelo.

Por qué se escribió: `batched` difiere la mutación al final de la fase, y el final de la fase se
corre. Un proyecto real llegó a quince historias con `ss-mutation` sin invocarse ni una vez,
mientras seis rutas de ingesta escribían en Postgres sin leer el error — con toda la suite verde
antes, durante y después del defecto, y `trace` reportando esos requisitos como cubiertos
(hallazgo #65). Diferir la prueba cara es una decisión de costo legítima; no dejar nada en su
lugar es lo que convirtió tres historias `done` en ficción.

Es un **piso, no un sustituto**: la mutación pregunta si un test nota un cambio sutil de
comportamiento; esto pregunta sólo si nota que el código no está.

Never run stories in parallel in `supervised` mode — the human needs to review
each story's PROPOSE/SPEC/VERIFY pauses one at a time without interleaving.

If `depends_on` is missing or empty on a story, treat it as having no dependencies
(eligible by that criterion alone — file overlap check still applies).

---

## Dual blind review — only when the plan says `dual: true`

`sisaas review assess` sets `plan.dual` only for a `high` candidate under the `strict` profile.
It is gentle-ai's "Judgment Day", and its cost is why it is limited to that.

1. Two ss-reviewer dispatches in judge mode, briefs "judge A" and "judge B", over the SAME
   frozen candidate with an otherwise identical brief. SEQUENTIAL — one heavy agent at a time
   on this machine — and the second is never given, told about or pointed at the first's
   ledger. Each writes its own (`.sisaas/progress/review-<head8>-judge-a.json` / `-judge-b.json`).
2. You merge them into ONE ledger, `"reviewer": "merged"`, at `.sisaas/progress/review-<head8>.json`,
   setting `corroboration` on every finding: both judges report it (same path, overlapping
   lines, same defect) → `confirmed`, and the blocking rules apply; one judge only →
   `suspect`; the judges contradict each other on the same point → `contradiction`. Suspect
   and contradiction findings are never auto-fixed — they are the founder's (`for_founder`).
3. The ONE correction fixes the confirmed blocking findings only. Then ONE judge re-checks it,
   still in judge mode (brief "judge A: re-check <old head>..<new head> against <merged>"):
   it reads the fix, writes its ledger and stops — a judge never fixes, seals or records.
   Terminal: approved or escalated, like any slice.

Who does what after that, so nobody has to infer it from a brief's wording. **You record**:
a slice gets `sisaas review record --outcome findings --findings-file <merged>` (or
`--outcome approved --findings-file <merged>` when nothing confirmed blocks — the suspect
entries stay on record), and after the correction `--outcome approved --findings-file
<re-check ledger>` or `escalated`. **Per story you also record each FAIL** — the merged
one, and a re-check that still blocks: `sisaas receipt seal --story <id> --status failed
--reason "dual: confirmed <ids> — <ledger>"` — because judges do not seal and the correction
budget counts failed receipts (the second one says it is spent: STEP 6's escalation). **The approval
seal is a separate dispatch, not a judge pass:** one ss-reviewer with the brief "seal <id>:
<ledger> carries no blocking finding" — the re-check ledger after a correction, or the merged
one when nothing confirmed blocked — which re-runs two sampled claims and seals the whole
story. Per story the suspect and contradiction findings become `sisaas ask add … --closable-by
founder`.

## Refuter before the correction

`sisaas review assess` sets `plan.refute` for a `medium` or `high` candidate (never `passive`),
and the reviewer's brief then says `refute`. A false blocker spends the ONE correction (§138),
so each blocking finding is confirmed or refuted first, by a step that is not the reviewer.

1. **The reviewer** writes its ledger and stops: it does not seal `failed` (that seal spends the
   correction). Per slice it never recorded anyway; per dual review you merge first, as usual.
2. **One fresh ss-reviewer dispatch per blocking finding** (blocker or major, not
   `pre-existing`), SEQUENTIAL, brief `refute <id>: <base>..<head>, <path>:<line>,
   <severity>/<cause>, claim: <claim>`. Nothing else goes in: not the finding's evidence, not
   the ledger, not the reviewer's report, not the other findings. It answers with one JSON
   object `{id, verdict, command, observed}`; one run per finding, no retries.
3. **You write a copy of the ledger** at `.sisaas/progress/review-<head8>-refuted.json` with
   `"reviewer": "refuted"` (after a dual merge keep `"merged"`), putting each verdict VERBATIM
   in its finding as `"refutation": {verdict, command, observed}`. Change nothing else in it;
   the reviewer's file stays as it was. A finding with no verdict (the refuter failed or timed
   out) gets none: it still blocks.
4. **Record the copy, not the original.** `refuted` stops a finding blocking and keeps it on the
   record as informational, with its reproducer (`sisaas review status`). `confirmed`,
   `inconclusive` and no verdict all keep it blocking — "could not tell" is not "refuted".
   Slice: `sisaas review record --outcome findings|approved --findings-file <refuted copy>` —
   if every blocker was refuted the approval closes and the correction is intact. Per story:
   nothing left blocking → the brief "seal <id>: <ledger> carries no blocking finding" on the
   copy; a blocker stands → `sisaas receipt seal --story <id> --status failed --reason
   "refuter: <ids> not refuted — <ledger>"`, and the one correction proceeds as always.
5. **Once, before the correction.** The re-check is never refuted: the CLI ignores a
   refutation on a re-check ledger, on the reviewer's own ledger and on a passive candidate, so
   a finding the fix did not resolve still goes to the founder.

Limit, said plainly: the CLI checks the shape of a refutation and where it may appear, not that
a refuter ran — it cannot tell who wrote a ledger. What keeps it honest is that the verdict is
a command and what it returned, kept in the record next to the finding it cleared.
