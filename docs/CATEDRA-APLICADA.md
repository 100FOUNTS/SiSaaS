# CATEDRA — Aplicada (§56–§120)

> **La segunda parte de [CATEDRA.md](CATEDRA.md).** La regla de búsqueda no cambió de
> dueño: **todo § se encuentra por CATEDRA.md** — su índice lista todas las secciones
> de las tres partes, y cada § de acá conserva allí su encabezado con un puntero hacia
> acá. Desde el 2026-10-05, §121 en adelante vive en [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md),
> lo aprendido corriendo el harness sobre proyectos reales. (§131 es la excepción al revés: su cuerpo quedó en CATEDRA.md. Y el conteo que
> esta línea decía se sacó por la misma razón que allá: un número restatado en prosa
> deriva en cuanto entra una sección.)
> Una referencia "CATEDRA §107" se resuelve igual que siempre: abrir CATEDRA.md,
> ubicar el §, seguir el puntero.
>
> **El corte es el que PENDING documentó como candidato:** §1–§55 es teoría general
> — principios que aplicarían a cualquier harness — y §56 en adelante es lo
> aprendido construyendo ESTE, cada sección con el fallo que la enseñó. Las
> secciones nuevas de `ss-learn` Pass 3 entraban acá hasta el 2026-10-05; desde entonces
> entran en CATEDRA-CORRIDAS.md. `check-docs` vigila el tamaño de las tres partes.

---

## 56. Guardas Deterministas — Freeze y Comandos Destructivos

Dos hooks PreToolUse que extienden la taxonomía de constraint harness (sección 2a/42) con bloqueos físicos adicionales, independientes del Transition Gate.

### `check-freeze.js`
Lee `state.json.frozen_paths[]` — una lista opcional de rutas que el founder marca como "no tocar" (ej: un módulo legacy que se está migrando manualmente, o un archivo que otro equipo está editando). Si un Write/Edit/MultiEdit/NotebookEdit cae dentro de una ruta congelada, exit 2 — bloqueo físico. Fail-open si `frozen_paths` no existe.

**Por qué importa:** el founder puede tener razones operacionales para congelar una parte del código que el agente no puede inferir del estado de fases. `frozen_paths` es la forma de comunicar esa restricción de forma que ningún agente pueda ignorarla por accidente.

### `check-destructive-command.js`
Bloquea patrones de comandos Bash irreversibles o de alto impacto: `rm -rf`, `DROP TABLE`, `DROP DATABASE`, `TRUNCATE TABLE`, `git push --force`, `git reset --hard`, `git clean -f`, `git branch -D`. Exit 2 con un mensaje explicando que el agente no puede ejecutar esto — el founder debe correrlo manualmente si realmente lo quiere.

**Por qué importa:** la sección "Executing actions with care" del harness pide al agente que pida confirmación antes de acciones destructivas — pero una instrucción puede ser ignorada bajo presión de contexto o un prompt malicioso. El hook lo hace estructuralmente imposible, igual que el Transition Gate hace estructuralmente imposible escribir código sin Viability Score ≥75.

**En SiSaaS:** ambos hooks viven en `hooks/` y se registran en `settings.json` como PreToolUse — `check-freeze.js` con matcher `Write|Edit|MultiEdit|NotebookEdit`, `check-destructive-command.js` con matcher `Bash` (desde el 2026-10-04, `Bash|PowerShell`: §144).

---

## 57. Taste Memory — Pipeline de Mockups y ADRs de Diseño

El problema que resuelve: en un proyecto con muchas historias de UI, cada implementer puede tomar decisiones de diseño visual ligeramente distintas — el resultado se ve "cosido de retazos" aunque cada componente individualmente esté bien hecho.

**El pipeline (Phase 11, `ss-spec-author`, Step 1.5 — solo para historias de UI):**
1. Antes de escribir el spec, el agente lee `Architecture Decisions.md` buscando ADRs previos de "Design preferences"
2. Genera 3-4 variantes HTML/Tailwind en `progress/mockups/[story-id]/variant-[1-4].html`
3. El founder revisa y elige una dirección (pausa explícita para feedback)
4. La elección se registra como un nuevo ADR bajo "Design preferences" en `Architecture Decisions.md`

**El implementer (`ss-implementer`)** lee `progress/mockups/[story-id]/` si existe y construye el componente real sobre la estructura/markup del variant elegido — no rediseña desde cero.

**Por qué "taste memory":** sin esto, cada historia de UI es una decisión de diseño aislada. Con el ADR acumulativo, la historia #10 hereda las decisiones de gusto visual de las historias #1-9 — espaciado, paleta, tono de los componentes — sin que el founder tenga que repetir el feedback.

**Analogía:** es lo mismo que un design system, pero construido incrementalmente vía decisiones registradas en lugar de un Figma library pre-existente — apropiado para un MVP de 1-2 devs donde construir un design system completo de antemano sería over-engineering.

**En SiSaaS:** `agents/ss-spec-author.md` (Step 1.5) y `ss-implementer.md` (Startup protocol, item 4). El output de `design.md` incluye una sección "## Mockup (if STEP 1.5 ran)" que enlaza al variant elegido y al ADR correspondiente.

---

## 58. Retro Metrics — `sisaas retro`

Cierre cuantitativo del ciclo SDD (sección 6). Al final de cada historia, el reviewer (`ss-reviewer`, Step 6) corre `sisaas retro --story <id> --lines-changed <n> --iterations <n> --bugs-found <n>`, que se anexa a `state.json.correction_log` con `phase: 11, category: 'retro', pattern: <story-id>`.

**Por qué importa:** `correction_log` ya capturaba correcciones cualitativas del founder (qué cambió y por qué — sección 54, `ss-learn`). Las métricas de retro agregan la dimensión cuantitativa por historia: cuánto código cambió, cuántas iteraciones tomó llegar a verde, cuántos bugs encontró el reviewer. Sin esto, `ss-learn` solo podía decir "el founder corrigió el scope 3 veces" pero no "las historias del epic de checkout tardan en promedio 2.3x más iteraciones que el resto".

**En SiSaaS:** `cli/src/commands/retro.ts`. El campo `CorrectionCategory` en `cli/src/lib/state.ts` se extendió con `'retro'` para que estas entradas convivan con las correcciones cualitativas en el mismo log, pero sean filtrables por categoría.

**Conexión con `ss-learn` (sección 54):** después de 2+ proyectos, el análisis cross-project de `ss-learn` puede ahora correlacionar patrones cualitativos (qué se corrigió) con señales cuantitativas (qué historias fueron más costosas) — por ejemplo, "las historias donde el founder corrigió el ICP en Phase 1 tardan en promedio el doble de iteraciones en Phase 11".

---

## 59. Doc Drift Detection — `sisaas doc-drift`

Comando informativo (nunca escribe nada) que compara tres pares de "lo que el código dice que es" vs "lo que la documentación dice que es", antes de generar el `Client Handoff.md` final (Phase 15).

**Las tres comparaciones:**
1. Dependencias en `package.json` vs menciones en `Architecture.md` (vía un mapa `KNOWN_PACKAGES`)
2. Carpetas de primer nivel (`src`, `app`, `lib`, `components`, `pages`, `api`, `e2e`) vs menciones en `docs/operations/conventions.md`
3. Directorios `specs/[id]/` que quedaron sin limpiar vs entradas correspondientes en `progress/history.md`

**Por qué "drift" y no "auto-fix":** la documentación describe decisiones e intenciones — un drift detectado no siempre significa que el código está mal; puede significar que la documentación quedó vieja, o que la dependencia se agregó por una razón que merece explicarse. Por eso el comando solo reporta — `ss-delivery` revisa los hallazgos con el founder antes de generar el handoff, en vez de "corregir" silenciosamente la documentación.

**En SiSaaS:** `cli/src/commands/doc-drift.ts`. Invocado desde `agents/ss-delivery.md` en una sección "Before generating anything — doc-drift check", previa a "What to generate".

**Relación con Correction Harness (sección 39):** `sisaas correct` propaga correcciones hacia adelante mientras el proyecto avanza. `doc-drift` es el chequeo final — detecta lo que ninguna corrección explícita capturó, justo antes del momento en que la documentación se convierte en el artefacto que el cliente recibe.

---

## 60. Session Continuity — `session-checkpoint.js`

Hook PostToolUse (matcher `Write|Edit|MultiEdit|NotebookEdit`) que commitea automáticamente el trabajo en progreso, throttled a un commit cada 15 minutos.

**El problema que resuelve:** una sesión de Claude Code puede terminar abruptamente — corte de contexto, cierre de la terminal, crash. Sin un commit reciente, ese trabajo se pierde o queda en un working tree difícil de reconstruir.

**Cómo funciona:**
1. Verifica que el repo sea un git work tree (si no, sale silenciosamente)
2. Lee `.claude/.session-checkpoint-last` — si el último checkpoint fue hace menos de 15 min, no hace nada
3. Si `git status --porcelain` está vacío, no hace nada
4. Construye un mensaje de commit con la fase actual (`state.json.current_phase`) y las últimas 5 líneas de `progress/current.md`
5. Escribe el mensaje a un archivo temporal y corre `git add -A && git commit -F <archivo>` (nunca `git commit -m` con interpolación directa — evita el bug de `\n` literales de `JSON.stringify`)
6. Borra el archivo temporal y actualiza el marcador de throttle

**Fail-open total:** cualquier error en el proceso (sin git, sin permisos, etc.) resulta en exit 0 silencioso — este hook nunca bloquea ni rompe el flujo del agente.

**Naturaleza del commit:** son commits "WIP — squash when the story/phase closes". No reemplazan los commits Conventional Commits (sección 41d) que documentan trabajo terminado — son una red de seguridad intermedia que el founder puede squashear o descartar.

**En SiSaaS:** `hooks/session-checkpoint.js`, registrado en `settings.json`. `cli/src/commands/init.ts` agrega `.claude/.session-checkpoint-last` y `.claude/.session-checkpoint-msg.txt` al `.gitignore` generado — son artefactos operacionales del hook, no parte del historial del proyecto.

---

## 61. Canary Checks y Visual QA — Verificación Post-Deploy y Pre-Release

Dos mecanismos que cierran la brecha entre "los tests pasan" y "el producto funciona en el mundo real".

### Canary check (Phase 14 — Deploy)
Después de promover a producción, `scripts/canary.sh <prod-url>` verifica: (1) la URL responde HTTP 200, y (2) un test Playwright tageado `@canary` no produce errores de consola. Si el canary falla, **bloquea todos los items restantes del checklist de Phase 14** — un deploy que rompe la app en producción no puede considerarse "completo" aunque el build haya sido exitoso.

**Por qué importa:** un build verde y un deploy exitoso no garantizan que la app cargue correctamente con la configuración real de producción (env vars, dominios, CORS, CDN). El canary es la única verificación que corre contra el artefacto real, en el entorno real.

### Core Web Vitals baseline + Visual QA (Phase 12 — Testing)
- `sisaas perf-baseline --lcp <ms> --cls <number> --inp <ms> --load-time <ms>` registra las métricas de Core Web Vitals (LCP, CLS, INP) en `state.json.perf_baseline` — un punto de referencia cuantitativo antes del lanzamiento.
- Visual QA: `ss-testing` navega cada flujo crítico listado en `backlog.md` (épicas MVP) con Playwright, capturando screenshots en `progress/visual-qa/[flow-name]/` y registrando cualquier `console.error`.

**Por qué un baseline y no solo "Lighthouse pasó":** un score de Lighthouse es un snapshot. Un baseline numérico permite detectar regresiones de performance en iteraciones futuras — "el LCP subió de 1.2s a 3.1s desde el baseline" es una señal accionable; "Lighthouse score: 87" por sí solo no lo es.

**En SiSaaS:** `cli/src/commands/perf-baseline.ts`, sección "Core Web Vitals baseline" y "Visual QA — Playwright" en `agents/ss-testing.md`, sección "Canary check" en `agents/ss-deploy.md`. Ambos gates se reflejan en `template/CHECKPOINTS.md` (Phase 12 y Phase 14).


---

## 62. Project Cores — qué ES el proyecto

El eje que hace que SiSaaS sirva para algo que no sea software. **Ortogonal a `archetype_hint`.**

| | Pregunta que responde |
|---|---|
| **`core`** | ¿Qué **es** el proyecto? |
| **`archetype_hint`** | ¿Qué **tipo de software** lleva? |

Un dispositivo con app es `core: hardware` + `archetype: iot`. Un producto que envuelve un modelo fine-tuneado es `core: model` + `archetype: saas`.

**Los 6 cores:** `software` · `hardware` (cualquier producto físico) · `model` (ML/DL) · `research` · `business` (negocio operativo) · `concept` (todavía no se sabe).

### El principio: las 18 fases son invariantes

Se consideró y **se descartó** partir el harness en "packs" de fases por dominio. Asumía que investigación, hardware y ML se saltean market/business/legal/GTM — y es **falso**. Un proyecto de investigación necesita panorama de financiación (eso es `ss-grants`), IP y ética. Un producto de hardware necesita **más** legal, no menos: la certificación *es* compliance.

**Lo que varía es qué produce cada fase.** Y crucialmente: **Phase 11 casi nunca desaparece** — cambia de rol. Hardware construye el companion, `model` construye el producto alrededor del modelo, `research` construye su tooling, `business` construye web y dashboards. El software casi siempre es *parte*, aunque no sea el *centro*.

### Cómo elegirlo

> **Si esto sale bien, ¿qué cosa existe al final?**

Y ante "ambos": **elegí el que es más caro de cambiar después.** Reescribir una app lleva una semana; retoolear un molde de inyección lleva un trimestre.

**El mecanismo es el mismo que `archetype_hint` ya usaba** en Phase 5 (leer el hint → plantilla → customizar), extendido de 3 agentes a 8. `ss-leader`, la correction cascade y el state machine no se tocaron. Matriz completa en `docs/process/cores.md`.

---

## 63. Stage gates de producto físico — POC / EVT / DVT / PVT

Lo que `core: hardware` aporta, y aplica a **cualquier producto manufacturado**: dispositivo, alimento, cosmético, prenda, mueble.

**Lo que los une y los separa de todo lo demás:** la iteración tiene un **piso de costo y un lead time que no se puede comprimir**. Un bug de software es un redeploy. Un error de molde son US$30k–200k de acero y 8–16 semanas. Un test de estabilidad fallido es una reformulación y otro reloj de 90 días.

| Pregunta | Electrónica | Alimento / cosmética | Textil |
|---|---|---|---|
| ¿Funciona? | POC → **EVT** | Formulación de banco | **Proto sample** |
| ¿Está bien y es legal? | **DVT** + certificación | **Estabilidad / shelf-life** | **Fit sample** |
| ¿La línea lo repite? | **PVT** | Corrida de co-packer | **PP sample** |

**La regla que más cuesta romper, por familia:**
- El **BOM se congela al final de EVT** — no cortar tooling antes
- La **fórmula se congela antes del test de estabilidad** — una reformulación reinicia 90 días e invalida el expediente regulatorio
- El **tech pack se congela antes de la tela a granel** — el MOQ no se devuelve

> Identificá tu **paso irreversible** y qué tiene que estar congelado antes. Ese es todo el core en una frase.

**El criterio que mata proyectos que pasan todos los demás:** el **ciclo de caja**. Tooling e inventario se pagan **meses antes** del primer cobro. Rentable por unidad e insolvente igual. Un gap de 90 días con 60 de runway es un *fail*, no un riesgo a mitigar después.

**Límite de alcance explícito:** SiSaaS cubre la *estructura de decisión* (stage gates, disciplina de BOM, plan regulatorio, unit economics, software companion). **No** hace la ingeniería de dominio — layout de PCB, química cosmética, patronaje. Si nadie en el proyecto tiene esa expertise, eso es **un hallazgo de Phase 9**, no algo que el harness compense.

---

## 64. RDD — Requirement-Driven Development y la matriz de trazabilidad

RDD es real y viejo (ISO 26262, aeroespacial, automotriz). Su núcleo **no es escribir requisitos** — es **trazabilidad bidireccional**:

> *"La capacidad de describir y seguir la vida de un requisito, hacia adelante y hacia atrás."*

**RDD no es una fase — es el hilo que atraviesa varias.** SDD es el *ciclo* dentro de una historia; RDD es el *hilo* vertical.

```
PRD (Phase 3)
  └─ criterio [AUTH-001-R1] del backlog (Phase 5)   ← los requisitos NACEN acá
       └─ requirements.md (Phase 11)                 ← los HEREDA verbatim
            └─ escenario Gherkin
                 └─ test
```

### IDs globales — no negociable

`AUTH-001-R1`, **nunca** un `R1` pelado. El mismo nombre corto en dos historias son **dos requisitos distintos**, y ninguna matriz se puede construir así. El id aparece verbatim en los cuatro eslabones, así un grep los enlaza.

### `sisaas trace`

`ss-reviewer` ya chequeaba la dirección **hacia adelante** — pero leyendo y comparando. Mismo patrón que el scope guard antes de volverse hook. Ahora lo hace una herramienta, y agrega **la dirección que faltaba por completo**:

- **Hacia adelante:** ¿R1 tiene escenario y test?
- **Hacia atrás:** este test, **¿qué requisito lo justifica?**

Sin la segunda, nadie puede borrar un test dentro de seis meses sabiendo qué rompe. Y es **entregable obligatorio** en trabajo regulado — donde `core: hardware` entra de cabeza vía certificación.

**Cuatro clases de problema que detecta:** requisito sin test (bloqueante) · requisito sin escenario · test que referencia un requisito no declarado · archivos de test que no referencian ninguno *("no necesariamente mal — pero nadie puede decir por qué existen, así que nadie los puede borrar con seguridad")*.

### El eslabón que faltaba

Phase 5 escribía criterios EARS **sin id** y Phase 11 creaba ids nuevos: **dos conjuntos desconectados**. Si el spec perdía un criterio, nadie se enteraba y la historia salía sin la cosa para la que fue escrita. Ahora Phase 11 **hereda** y marca `(derived)` lo que agrega. Un criterio *equivocado* (no faltante) es `sisaas correct --phase 5`, no una edición silenciosa.

---

## 65. AI-native como gate de consideración — no como mandato

La definición de industria: *"AI-native = el producto fue diseñado alrededor de la IA desde el día 1 y dejaría de funcionar si le sacás la IA."*

**Esa definición NO se adoptó como requisito**, y la razón importa: se acuñó para **clasificar empresas de cara a inversión**, no como principio de diseño para una fábrica que construye cosas distintas. Aplicada como mandato produce **peor producto** — la versión AI-native de un sitio estático es peor que el sitio estático. Y es el mismo anti-patrón que el MVP stack self-check de Phase 4 ya prohíbe, con otro sustantivo.

**El riesgo real es el opuesto: omisión.** Un agente que diseña una solución tira hacia los patrones que más vio, que son CRUD. La opción con IA muchas veces **no se descarta — no se llega a considerar.**

**Solución: gate de consideración en el ADR que ya existía.**

```
Considered:  [opción determinista] · [opción con IA]
Decision:    [la elegida]
Why not:     [1 línea por opción rechazada]
```

`N/A — sitio estático` es una respuesta **completa y aprobatoria**. Lo que no se acepta es omitir la comparación.

### Gates de evals para historias `ai: true`

Antes, una historia con LLM pasaba **el mismo gate que un CRUD**. Mutation score 80% sobre código que envuelve un prompt no dice nada sobre si el prompt funciona.

| Fase | Qué |
|---|---|
| 5 | Campo `ai: true/false` por historia. Ante la duda, `true` |
| 11 | `ss-solution-design` (entonces `ss-harness-scope`) pasa de opcional a **obligatorio**; `evals.jsonl` como 5º archivo de spec |
| 12 | **Eval gate**: no-`judge` ≥90% · `judge` ≥80% · **adversariales 100%** · **3 corridas** con spread ≤10 pts |
| 13 | Prompt injection · PII **enumerada por campo** · spending caps verificados en el dashboard |
| 16 | Costo marginal por usuario · **LTV neto de costo de IA** |

**Por qué 3 corridas:** una sola no ve el no-determinismo. Un spread >10 puntos significa que la feature no es estable, aunque el promedio pase.

**Por qué casos adversariales:** un set de solo happy paths **siempre da 100% y no verifica nada**. Un fallo adversarial es **hallazgo de seguridad**, no métrica de calidad.

---

## 66. Guardas deterministas — de "el agente debería" a "el agente no puede"

El principio del harness llevado a cada punto donde antes había un chequeo de agente.

### Scope guard (Phase 11)

`ss-reviewer` verificaba scope con `git diff` **después del hecho, y lo hacía un agente**. Un reviewer distraído lo pasa por alto y nadie se entera.

Ahora `check-spec-freeze.js` parsea `specs/[id]/design.md` y **bloquea al momento de escribir**: archivo en "MUST NOT modify" → exit 2; archivo no declarado → exit 2.

**Fail-open deliberado:** si `design.md` no declara listas, permite. Inventar un contrato ahí bloquearía trabajo legítimo.

### Witness manifest + revalidación

`gate_log[]` guarda el sha256 de cada output al firmar su gate. `sisaas gate verify` **re-hashea y compara**: detecta documentos editados **después** de aprobado el gate.

> Un documento modificado no significa que algo esté mal — significa que **la firma ya no cubre lo que está en disco**. O se re-aprueba, o se revierte. Nunca dejar un gate aprobado sobre contenido que nadie firmó.

### El piso de gates humanos

`gate_mode` reduce ceremonia; **nunca** elimina estos tres:

| Gate | Por qué |
|---|---|
| **`definition`** | Alimenta seis fases: corregirla tarde es rehacer cuatro, no aplicar un diff |
| **`refinement`** | Es donde aterriza todo fallo y donde se congela el backlog |
| **Transition Gate** | Es la premisa del harness, y la única guarda física |

`--by-agent` sobre cualquiera **sale 1 con el motivo**. Un agente que firma su propio trabajo no es un gate, es un trámite.

> Eran `legal` y `viability` en lugar de las dos primeras hasta el 2026-08-10 — decisión del
> founder, con la disidencia registrada, en **§68**. Y el piso **solo obliga en `gate_mode:
> auto`**: en `supervised`, el default, un humano firma todos los gates igual.

### Contrato de skills

`skills-manifest.json` es la fuente única. **Declarar una skill en un agente sin agregarla ahí rompe el gate de Phase 0.** `check-skill-contract.js` cruza tres listas que se desincronizaban en silencio.

---

## 67. Memoria — el problema es el consumo, no la capacidad

SiSaaS tiene **seis capas** de memoria y `session-start.js` ya inyecta dos. **El problema nunca fue que faltara memoria — es que la que se escribe no se lee.**

| Capa | Alcance |
|---|---|
| `state.json` | Estado estructurado |
| `progress/current.md` | Sesión activa |
| `progress/history.md` | Histórico del proyecto |
| `progress/archive/` | Por historia, inmutable |
| `Architecture Decisions.md` | El *por qué* (ADR append-only) |
| `~/.claude/ss-learning/observations.jsonl` | Entre proyectos |

### Por qué NO un vector DB

Se descartó AgentDB / sqlite-vec / LanceDB, y el argumento se sostiene: **el problema no es encontrar memoria semánticamente, es que la memoria escrita nunca se leía.** Un modelo de embeddings no resolvía eso. Un índice grepeable sí, a costo cero.

### El archive y su índice

Al marcar una historia `done` se congela `progress/archive/YYYY-MM-DD-[story]/` con las specs verbatim + `archive-report.md` con **evidencia de git** (rango de commits, archivos realmente tocados, líneas), verificación, desviaciones de scope, y **"qué hizo esta historia más difícil de lo estimado"** — la señal para `ss-learn`, no una formalidad.

Y una línea en `progress/archive/index.md`, que **`ss-spec-author` grepea durante EXPLORE**. Esa es la lectura que faltaba: fricción que se va a repetir entra a `design.md` como restricción conocida, no como sorpresa en IMPLEMENT.

### Mecanismo, no disciplina

`AGENTS.md` decía que mantener `progress/` al día era *"tu responsabilidad"* — un recordatorio, justo lo que el harness reemplaza por mecanismos en todo lo demás. Ahora **`sisaas gate approve` escribe solo** en `current.md` e `history.md`.

---

## 68. Rigor proporcional y modos de gate

**El problema real:** 11 gates × una sesión cada uno es muchísimo para un proyecto chico.

**La solución incorrecta** (propuesta y rechazada): batchear toda la validación al final con corrección en cascada. El mapa de dependencias lo desarma — Phase 3 alimenta a **seis** fases:

```
TAM mal (2) → pricing mal (3) → tiers mal (5) → GTM mal (8) → viability sobre números falsos (9)
```

Corregir eso en la 10 no es aplicar un diff: es **rehacer cuatro fases**. **Los gates son detección temprana**, y el costo de un error crece con la distancia entre cometerlo y encontrarlo. Batchear maximiza esa distancia.

**La solución correcta: `rigor`.**

| Nivel | Fases | Profundidad | Ejes derivados |
|---|---|---|---|
| `reduced` | **8** — `preflight` `intake` `market` `definition` `architecture` `design` `backlog` `refinement`. **Solo diseño: sin `legal`, `marketing`, `business` ni `viability`** | reducida | `testing: batched` · `story_risk_default: low` |
| `light` | **Las 12** | reducida | iguales que `reduced` |
| `full` | **Las 12** | **completa — no se reduce nada en ningún lado** | ninguno (default) |

> **Saltear una fase a propósito es una decisión honesta. Aprobarla sin leerla es autoengaño.** `rigor` existe para que nadie sea empujado a lo segundo.

### Son tres niveles — y el tercero volvió cumpliendo la condición que se le puso

**Lo que decía esta sección hasta hoy.** Dos niveles, `light` (nueve fases) y `normal` (doce).
Un tercer nombre, `full`, había existido hasta el 2026-08-10 y **se sacó**: su lista de fases era
byte-idéntica a la de `normal` —mismas doce, mismo orden, mismos miembros— y la *"evidencia
extra"* que prometía no existía en ningún lado. Ningún agente leía el campo, ninguna nota
cambiaba, ninguna revisión adicional corría. El harness ofrecía tres niveles y tenía dos.

Se sacó en vez de llenarlo, y la condición para que volviera quedó escrita acá mismo, textual:

> *Si algún día se quiere un nivel más estricto, vuelve **junto con el mecanismo que lo hace
> estricto, en el mismo commit**.*

**Esa condición está cumplida, y por eso `full` vuelve.** El mecanismo son las secciones
`If rigor is reduced or light` que el Sprint 17 agregó a `ss-architecture.md`, `ss-design.md` y
`ss-backlog.md` (§102): walk de solution-design reducido, un prototipo hi-fi en vez de tres,
epics default en vez de las plantillas de arquetipo. Son secciones reales, los agentes las leen,
y son lo que un nivel ahora puede **declinar aplicar**. `full` es el nivel que no reduce nada —
una diferencia que existe en archivos, no en una tabla. Es exactamente lo contrario del `full`
anterior, y el contraste es el punto: **la regla no se ignoró, se cumplió**.

**`light` cambió de significado, y esa es la parte que hay que leer dos veces.** Antes *sacaba
fases*; ahora corre **las doce** y compra su velocidad adentro de ellas. Un proyecto que ya
tenía `rigor: light` estaba corriendo nueve fases y no se relee como doce: `rigor` se aplica una
sola vez, en `init`, y sus gates ya están en disco. Lo que la lectura sí traduce es `normal` →
`full` (`migrateRigor`), sin reescribir el archivo, porque `full` es el nombre nuevo de lo que
`normal` ya estaba corriendo. Un valor desconocido cae a `full`, el más estricto.

### Dónde sigue

`rigor` decide **qué fases corren**. Que además decida **cuánta ceremonia se paga adentro de cada
fase y de cada historia** es **§102**. Y qué le pasa a un piso de gate humano cuando un eje decide
que su fase no corre es **§103** — la sección que el piso nuevo vuelve a poner a prueba.

---

### Lo que salió de esta sección

- **§119** — por qué `reduced` no puede construir, y por qué eso es una guarda en el hook y no una advertencia en un documento.
- **§120** — el piso de firmas humanas: la decisión del founder, su razón, y el disenso registrado al lado.

## 69. Estructura de plugin y el patrón de deriva silenciosa

SiSaaS es un **plugin oficial de Claude Code**: `.claude-plugin/plugin.json` + `agents/` + `skills/` + `hooks/hooks.json` en la raíz. `claude plugin validate` pasa. Skills namespaceadas como `/sisaas:ss-*`.

### El defecto recurrente del proyecto

**Deriva silenciosa por copias editables duplicadas.** Apareció **cuatro veces**: skills instaladas vs declaradas · schema de `feature_list.json` · rutas de docs tras una reorganización · `~/.claude/skills` vs el repo.

### La regla: una fuente, destinos generados

`agents/` y `hooks/` son la **única copia editable**. Se ensamblan a `cli/template/.claude/` en build y al plugin dir en install, para que `sisaas init` deje un proyecto **autocontenido y pinneado** (auditable con los agentes que lo construyeron). **Ningún destino se edita a mano, así que ninguno puede derivar.**

### Guardas de scope en hooks de plugin

Un hook de plugin corre en **todo proyecto que abras**. `session-checkpoint.js` **hace commits de git** — sin guarda habría creado commits WIP en cualquier repo. Todos los hooks salen 0 sin `state.json`.

---

## 70. Harness Engineering como campo — y dónde está SiSaaS

Lo que en §1 se presenta como principio del proyecto, en 2026 es **un campo con nombre propio**: la tercera fase de madurez en ingeniería de IA.

```
2022-23  Prompt engineering    ← cómo lo pedís
2024-25  Context engineering   ← qué información le das
2026     Harness engineering   ← el entorno programático que lo gobierna
```

La frase que define el campo:

> *"Decirle a un agente 'seguí nuestros estándares' en un prompt es fundamentalmente distinto de cablear un linter que bloquea el PR. Lo primero es cumplimiento probabilístico; lo segundo es una restricción determinista."*

Eso es el Transition Gate, palabra por palabra. **SiSaaS estaba haciendo esto antes de que tuviera nombre.**

**Cobertura contra los 12 primitivos canónicos:** 11 de 12 desde §76 — el gate de CI que
bloquea un merge existe (`.github/workflows/sisaas-gates.yml`, sin depender del CLI privado).

**El que falta: observabilidad de trayectoria.** Hay `token_usage` por fase, `correction_log`,
métricas de retro y `gate_log` — todos son *resultados*. Ninguno reconstruye **el camino**: qué
leyó un agente antes de decidir, qué herramienta llamó y con qué, dónde se fue por una rama que
después descartó. Cuando una fase sale mal, hoy se ve el qué y no el cómo se llegó ahí.

No está resuelto y **no se va a resolver copiando una librería de tracing**: el harness no corre
en un runtime propio, corre dentro de sesiones de Claude Code. Lo honesto por ahora es que
`progress/` y los archivos generados son la trayectoria — parcial, escrita a mano, y sin las
llamadas a herramientas.

### Loop vs Graph Engineering

**Loop:** un agente que descubre → planifica → ejecuta → verifica → repite.
**Graph:** nodos especializados con **contextos separados** y edges tipados.

Los tres fallos del loop que el grafo arregla — y dónde está SiSaaS:

| Fallo del loop | SiSaaS |
|---|---|
| Contaminación de contexto | ❌ No lo tiene — una fase = una sesión |
| **Auto-validación** (el mismo contexto que escribió, revisa) | ❌ No lo tiene — reviewer en **sesión limpia** |
| Cuello secuencial | ⚠️ Parcial — resuelto en Phase 11 y en 6/7/8 |

**El ciclo de Phase 11 ya es un grafo.** Lo que se adoptó fue formalizar los **edges tipados** — y lo valioso no es qué cruza, es **qué se retiene a propósito**:

| Edge | Se retiene | Por qué |
|---|---|---|
| spec-author → implementer | `requirements.md` | `tasks.md` es el contrato; leer los requisitos lo lleva a **reinterpretar intención** |
| mutation → implementer | el reporte completo | solo los **mutantes sobrevivientes** son accionables |
| implementer → **reviewer** | **la sesión y sus afirmaciones** | cruzarla convierte revisión independiente en **auto-revisión** |

> La regla detrás: si el receptor usaría ese dato para **reinterpretar una decisión ya aprobada**, se retiene.

**No se adoptó** LangGraph/StateGraph: es infraestructura para grafos dinámicos, y el de SiSaaS es fijo y conocido.

---

## 71. Orquestador-Minion (Supervisor) y aislamiento por worktree

El patrón: un orquestador central descompone, delega a especialistas, monitorea y sintetiza. **SiSaaS ya lo era** — `ss-leader` orquesta, los agentes de fase y subagentes son los minions, y ya computa olas paralelas por `depends_on`.

**La pieza canónica que faltaba:** *"cada worker recibe una tarea, **un git worktree**, y un blueprint."*

El análisis de solapamiento de archivos es una **convención verificada por un agente**. Si juzga mal un archivo, dos implementadores escriben el mismo y **el daño es silencioso** — gana la escritura tardía y nadie ve desaparecer la primera. El worktree lo hace **físico**.

Con **fallback a secuencial** si `git worktree` no está disponible: no se corren writers paralelos en un directorio compartido.

**La advertencia documentada del patrón, que aplica:** *"el manager se convierte en punto único de falla."* `ss-leader` bajó de 387 a 246 líneas con progressive disclosure, pero si el leader se confunde, todo se confunde.

**No se adoptó** la variante *Minions* de Stanford (modelo local barato + remoto orquestando): es optimización de costo para alto volumen; SiSaaS ya rutea por modelo y su cuello de botella no es la inferencia.

---

## 72. Phase 4.5 — Design System, y el bug de orden que la creó

**El bug:** `ss-architecture` exigía en "What I NEVER do" *"no dejes el design system sin definir — es una decisión de arquitectura"*, y `CHECKPOINTS.md` lo pedía como gate de Phase 4. Pero la paleta y la tipografía se decidían en **Phase 8**, cuatro fases después.

**Phase 4 congelaba un sistema de diseño antes de que existiera la marca que debía definirlo.** Dependencia invertida que dispara la correction cascade en todo proyecto con UI.

**Costo neto de fases: cero.** `Brand Guidelines.md` se mudó de Phase 8 a la nueva 4.5.

| Fase | Antes | Ahora |
|---|---|---|
| **4** | Decidía paleta + tipografía + librería | Solo la restricción **técnica** |
| **4.5** | — | Marca + tokens + componentes + estados + wireframes |
| **8** | Generaba la marca | La **lee** |
| **11 STEP 1.5** | 3-4 variantes con color y tipo propios | 2-3 con **solo layout**, mismos tokens |

**Dos decisiones que importan:**
- **Cada par de color de texto lleva su ratio de contraste medido.** Ahí accesibilidad pasa de auditoría tardía (Phase 13) a **restricción de diseño**.
- **Cada variante debe renderizar loading/empty/error.** Un mockup que solo muestra el happy path esconde justo el trabajo que se subestima.

---

## 73. Progressive Disclosure aplicada a agentes

El concepto de §25 (skills en 3 niveles) aplicado a los agentes del harness.

**El problema:** `ss-leader` se carga **en toda sesión**. 387 líneas, de las cuales ~164 eran protocolos que solo aplican bajo un trigger específico.

**La solución:** los cuatro protocolos condicionales (localizar contexto, phase-jump, correction protocol, ejecución paralela) se movieron a `docs/process/leader-protocols.md`. En `ss-leader` queda un puntero **con su condición de disparo explícita**.

| Agente | Antes | Ahora |
|---|---|---|
| `ss-leader` (toda sesión) | 387 | **246** |
| `ss-marketing` | 263 | **188** |

**El riesgo real del refactor** — y por qué cada puntero dice *"no improvises este procedimiento de memoria"*: si el agente no lee la referencia cuando corresponde, el comportamiento degrada **en silencio**. La condición de disparo explícita es lo que lo evita.

---

## 74. Ingesta de material y detección de contexto (Phase 1)

**El hueco más grande que tenía el harness:** Phase 1 solo entrevistaba. Un founder que trabajó seis meses llega con deck, PRD viejo, export de Notion y capturas — y tenía que contarlo **de memoria**, que es justo donde se pierde fidelidad.

> Un número en un PRD es **evidencia**. El mismo número recordado es una **afirmación**. Phase 9 los puntúa igual si nadie dice cuál es cuál.

**Ahora abre con una pregunta, no con nueve:** *"¿tenés algo escrito? Pasámelo y lo leo — así solo te pregunto lo que falte."*

| Material | Cómo |
|---|---|
| Markdown, txt, CSV | Read directo |
| **PDF** (deck, PRD, contrato) | Read nativo |
| **Imágenes** (capturas, foto de pizarrón) | Read nativo |
| Repo existente | **`/ss-audit`**, no archivo por archivo |
| URLs | `defuddle` → `agent-browser` si bloquea |
| **Audio / video** | ❌ Se pide transcripción — no se adivina contenido que no se puede leer |

**Y marca procedencia por afirmación** (documento vs. entrevista) en `Idea Description.md`.

**Detección de contexto:** los flags de `init` (`--core`, `--mode`, `--source`) pasan a ser **pista, no decisión** — asumían que el founder ya sabe qué es su proyecto, y si supiera necesitaría menos el harness. La pregunta que elige el core es *"si esto sale bien, ¿qué cosa existe al final?"*.

---

## 75. Paralelismo — qué puede y qué no

Del mapa de dependencias real, no de intuición.

**Cadena obligatoria** (cada fase consume la anterior):

```
1 → 2 → 3 → 4 → 4.5 → 5 ──────► 10 ► TRANSITION ► 11 → 12 → 13 → 14 → 15
```

**Pueden ir en paralelo** — las tres consumen 3 y 5, **ninguna consume a otra**:

```
5 ──┬── 6  Business Docs
    ├── 7  Legal
    └── 8  Marketing (necesita también 4.5)
```

**La excepción que importa:** la **7 puede bloquear historias del backlog** (un requisito de compliance que hace una feature ilegal o no lanzable). En dominios con fricción legal real — salud, fintech, datos de menores — corre **primero y sola**. Enterarse en la 9 de que una story central no puede salir es la versión cara de esto.

**Nunca en paralelo:** la 10 (es la pasada de alineación cruzada — necesita todo terminado) y 12 → 13 → 14 (testear antes de asegurar antes de deployar).

**En Phase 11:** historias con `depends_on` resueltas y sin solapamiento de archivos, **cada una en su propio git worktree** (§71).

---

## 76. Receipts — el witness manifest aplicado al código

> ⚠️ **Colisión de siglas.** *Receipt*-Driven Development (`gentle-ai`) no es
> *Requirement*-Driven Development (§64, `sisaas trace`). Son cosas distintas y
> se complementan: RDD-requisitos responde *"¿esto está cubierto?"*;
> RDD-receipts responde *"¿esto es lo que se aprobó?"*.

**El concepto:** la aprobación se congela ligada a los **bytes exactos** del
candidato. Los gates de entrega validan **ese mismo sello** en vez de volver a
evaluar. Si el contenido cambia, el receipt muere.

### El hueco que existía

`gate_log` (§11) sellaba los **documentos** de salida de cada fase con sha256.
Las historias de Phase 11 — el código — no tenían equivalente:

```
reviewer → REVIEW PASS
ss-leader → story = done, purga specs, LIBERA el scope guard
                  ↑
        ventana sin ninguna guarda
                  ↓
commit
```

El `archive-report.md` (§67) registra rango de commits y archivos tocados, pero
**después, como evidencia, no antes como sello** — y nada valida contra él más
tarde.

### El bug que destapó

El reviewer verificaba scope con `git diff --name-only`, **sin ref base**. Pero
`session-checkpoint.js` (§60) commitea cada 15 minutos: al llegar la revisión el
working tree está limpio, ese comando devuelve **vacío**, y la verificación de
scope pasaba sin haber comparado nada.

Un chequeo que **reporta verde sin haber mirado** es peor que no tenerlo. Ahora
todo se compara contra el `base_sha` de la historia, y `receipt seal`
**se niega** a caer en HEAD por defecto — sellar un conjunto vacío reportando
éxito es exactamente el fallo que causó esto.

### Tres decisiones de diseño

**`inconclusive` no es un FAIL blando** · **normalización CRLF→LF antes de
hashear** · **re-sellar un receipt roto está prohibido**.

Las dos primeras no son sobre receipts: son sobre no corromper la señal que
después alimenta una decisión. Tienen sección propia — **§83**.

La tercera sí es del receipt y es simple: re-sellar haría pasar el gate aprobando
un cambio que nadie leyó. La historia vuelve a revisión y obtiene uno nuevo.

### Dónde sigue

**Dónde se ejecuta el sello** —y por qué el gate de CI es la única capa que sobrevive a la
fábrica— es **§104**. Los límites de la revisión y de la plataforma están en §105.

**En SiSaaS:** `cli/src/commands/receipt.ts` (`seal` · `verify` · `show`),
`StoryReceipt` en `cli/src/lib/state.ts`, ledger `.sisaas/receipts.jsonl`,
`agents/ss-reviewer.md` (Startup step 0, Steps 3/7/8, los tres outcomes),
`template/.sisaas/hooks/pre-commit`, `template/.sisaas/scripts/verify-receipts.js`,
`template/.github/workflows/sisaas-gates.yml`.

---

## 77. Herencia de patrones — el harness como fuente de ingeniería, no solo de proceso

**El único concepto de este documento que no vino de afuera.** Las otras 76
secciones adoptan, adaptan o descartan ideas del ecosistema. Esta nació de una
pregunta que no tenía respuesta escrita en ningún lado:

> *¿Todo este conocimiento se hereda en las soluciones que el proyecto produce?*

### Tres capas, con transferencia muy distinta

| Capa | Dónde vive | ¿Llega al producto? |
|---|---|---|
| **Método** — 18 fases, gates, SDD/TDD/mutation, cascada, cores | `docs/process/` | ✅ completo |
| **Oficio** — cómo se escribe buen código en este stack | `playbook.md` · `conventions.md` · `stacks.md` · `rules/` | ✅ completo |
| **Ingeniería del harness** — cómo se resuelve un problema estructural | disperso en `agents/`, `hooks/`, el CLI | ❌ **cero** |

Las dos primeras estaban bien resueltas. La tercera **no se transfería en
absoluto** — y no por decisión: `ss-architecture` definía stack, datos/API,
costos y orden de build, y no mencionaba **ninguno** de los patrones que este
harness pagó por aprender. Omisión, no criterio.

### Por qué el valor está justo ahí

Método y Oficio son reconstruibles: cualquiera con tiempo llega a *"usá RLS"* o
*"mutation ≥80%"*. Lo que no se reconstruye es **la razón por la que algo NO
está**, porque no deja rastro en el código. §65, §62, §68, §67 documentan
decisiones **rechazadas con su motivo** — y eso es lo que impide que dentro de un
año alguien "mejore" el sistema reintroduciendo un error ya pagado.

Un patrón probado en producción sobre este mismo proyecto, con su fallo
documentado, vale más que la misma idea leída en un blog. **Es la diferencia
entre una buena práctica y una cicatriz.**

### Qué cruza y qué no

**Lo que no debe heredarse** —y por qué copiar este archivo a cada proyecto sería cometer §69 a
propósito— es **§106**. **El patrón maestro, que sí cruza entero y sin adaptación**, con su tabla
de traducción harness → producto, es **§107**.

### El mecanismo

Un **gate de consideración** (§65), no un mandato — y esa forma se reusó tantas
veces que tiene sección propia: **§91**.

### La forma general

Este proyecto tiene un output visible —productos— y uno invisible: **el criterio
de ingeniería que acumuló resolviéndose a sí mismo.** El segundo no se transfiere
solo. Sin un mecanismo que lo obligue a aparecer en una decisión registrada, se
queda en la fábrica y cada producto vuelve a empezar de cero.

**En SiSaaS:** `template/docs/process/transferable-patterns.md` (11 patrones +
el maestro, filtro por core), `agents/ss-architecture.md` Step 5b,
`template/CHECKPOINTS.md` Phase 4, `template/AGENTS.md`.

---

## 78. Human-in-the-loop — la taxonomía canónica y dónde cae SiSaaS

En 2026 la industria convergió en tres niveles de supervisión humana sobre
sistemas agénticos, elegidos **dinámicamente por riesgo**, no fijados de entrada.
SiSaaS los tenía implementados antes de que la taxonomía se estabilizara — igual
que pasó con harness engineering (§70).

| Canon | Qué significa | En SiSaaS |
|---|---|---|
| **Human-in-the-loop** | el humano aprueba **antes** de ejecutar | `gate_mode: supervised` |
| **Human-on-the-loop** | el agente actúa, el humano monitorea y puede intervenir | `gate_mode: assisted` |
| **Human-out-of-the-loop** | autónomo en lo rutinario y de bajo riesgo | `gate_mode: auto` |

### Lo que SiSaaS tiene y el canon describe pero casi nadie cablea

**El piso.** `ALWAYS_HUMAN_GATES` — `definition`, `refinement` y el Transition
Gate — **no los firma un agente en ningún modo**. `gate approve --by-agent` sobre
ellos sale 1, con la razón impresa:

- *`definition`:* alimenta seis fases; equivocarse ahí no se corrige con un diff, se
  corrige rehaciendo cuatro fases
- *`refinement`:* es donde aterriza todo fallo y donde se congela el backlog; el agente
  que reconcilió las contradicciones es el peor posible para certificar que están
  reconciliadas
- *Transición:* es la premisa del harness — un humano se compromete con que el
  negocio vale la pena, y es la única guarda que se hace cumplir físicamente

**Eran `legal` y `viability` en los dos primeros lugares hasta el 2026-08-10.** El cambio
—decisión del founder, con su disidencia registrada— está en §68. Lo que hay que leer junto a
esta tabla es el alcance: **el piso solo obliga en `gate_mode: auto`**. En `supervised`, el
default, un humano firma todo; el piso es lo que queda cuando alguien se corre del default.

La literatura describe ese piso como necesario. Lo habitual es que el nivel de
autonomía sea un parámetro sin mínimo, y entonces *"poné todo en auto"* es una
decisión de una línea.

### Dónde sigue

**Qué tiene que ver un humano en el momento de firmar, y qué pasa con la razón de un rechazo**
—las dos mitades de `sisaas gate review` / `reject`— es **§108**. **El TUI que se evaluó para eso
y se descartó**, con las tres razones, es **§109**.

### La guarda que no se podía cumplir

El `pre-commit` de este harness preguntaba algo con una sola respuesta posible, y
bloqueó todo commit en `main` durante meses sin que nadie lo notara. Es un modo de
fallo propio de las guardas deterministas y tiene sección propia: **§80**.

**En SiSaaS:** `cli/src/commands/gate.ts` (`review` · `reject`), `GateMode` y
`ALWAYS_HUMAN_GATES` en `cli/src/lib/state.ts`, `previousPhase()`, `FEEDS` (el
mapa de qué alimenta cada fase), `template/hooks/pre-commit`.

---

## 79. Contrato de MCPs — la deriva que no tenía verificación

§25 y el `skills-manifest.json` resolvieron la deriva silenciosa **en skills**.
Los MCPs tenían el problema idéntico y **cero verificación**. Una auditoría lo
destapó:

| Lo que se encontró | Cuánto tiempo llevaba así |
|---|---|
| `github` apuntaba a `@modelcontextprotocol/server-github`, **archivado desde mayo 2025** | ~14 meses |
| `dataforseo` declarado **dos veces** en `ss-preflight`, definido en **ningún lado** | desconocido |
| `sequential-thinking` configurado para las fases 3, 4 y 9 — **ningún agente lo nombra** | desde siempre |

El primero es el más elocuente: un Tier 1 que toca tres fases y **no podía
funcionar**. Nada en el repo podía notarlo, porque nada lo miraba.

### El campo que documentaba una intención

`_phases` decía qué fases usan cada servidor. Decía `tavily: "2, 8"` y
`ss-marketing` no lo nombra nunca. Decía `context7: "4, 11"` y ninguno de los
agentes de Phase 11 lo menciona.

**No era mentira: era una aspiración escrita en tiempo presente.** Es el mismo
género que un tilde en un checklist — registra que alguien lo afirmó, no que sea
cierto (§78).

### El verificador

`check-mcp-contract.js` —sus dos direcciones con dos severidades, por qué deriva su lista del
config en vez de repetirla, y los tres errores que le atrapó a quien lo estaba escribiendo— es
**§110**.

### El límite de servidores cambió de razón

La regla "menos de 5 MCPs" sobrevivió a su justificación. Ver **§81** — es un modo
de fallo de las reglas, no de los MCPs.

### El hueco más grave no era un servidor roto

La fase cuyo trabajo entero es encontrar vulnerabilidades no tenía análisis
estático. Ver **§82**.

### Los que se evaluaron y no entraron

Chrome DevTools, Notion y Linear/Jira se consideraron y se rechazaron, cada uno con su razón
escrita para no re-evaluarlos cada seis meses: **§111**.

**En SiSaaS:** `template/mcp-configs/sisaas-mcps.json` (con `conditional`,
`considered` y `removed`, igual que el manifest de skills),
`scripts/check-mcp-contract.js`, `agents/ss-preflight.md`,
`agents/ss-security.md`, `agents/ss-growth.md`.

---

## 80. La guarda imposible de satisfacer

El reverso de §66. Ahí el riesgo era que el agente **ignorara** una instrucción;
acá, que la restricción sea **imposible de cumplir** — y entonces no falla
ruidosa: se cumple siempre, y lo que rompe es el trabajo legítimo.

El `pre-commit` preguntaba: *"¿está aprobado el gate de la fase actual?"*

**Esa pregunta tiene una sola respuesta posible: no.** Estar en una fase significa
que todavía no la aprobaste — es lo que *estar en ella* quiere decir. Y lo que la
condición bloqueaba era guardar el trabajo de esa misma fase: el documento **es**
el trabajo.

Peor, era un círculo cerrado. Aprobar la fase N avanza `current_phase` a N+1,
cuyo gate está `pending`. La ventana no se abre nunca:

```
fase 0 → bloqueado    fase 2 → bloqueado
fase 1 → bloqueado    fase 3 → bloqueado     (aprobando cada una en el medio)
```

Con `rigor: normal`, en `main` **no se podía commitear jamás**. Lo enmascaraban
dos cosas: el hook solo aplica a ramas protegidas, así que quien trabajaba en
ramas nunca lo veía; y `session-checkpoint.js` es fail-open, así que en `main`
simplemente dejaba de haber checkpoints, sin avisar.

**El arreglo es cambiar la pregunta, no el mecanismo:** *"¿la fase **anterior**
quedó aprobada?"* Eso sí se puede cumplir, y sigue detectando lo que la condición
original quería detectar — una fase salteada sin decisión.

| Se bloquea | Se permite |
|---|---|
| estar en la fase 8 con la 7 en `pending` | trabajar y guardar en la fase en curso |
| un gate en `needs_revision` | un gate en `skipped` (decisión honesta, §68) |
| código en fase 11+ sin Transition Gate | commitear en Phase 0 (no hay fase previa) |
| código que se desvió de su receipt (§76) | |

**La lección general:** una guarda determinista mal planteada no falla ruidosa —
**se cumple siempre, y lo que rompe es el trabajo legítimo**. Es el reverso del
riesgo de §66: ahí el peligro era que el agente ignorara una instrucción; acá, que
la restricción sea imposible de satisfacer y todos aprendan a rodearla.

**Cómo detectarlo antes de escribirlo:** preguntá si existe algún estado del
sistema en el que la condición sea verdadera. Si la respuesta necesita una
coincidencia de tiempos —"justo después de aprobar y justo antes de avanzar"—
no existe. Una guarda cuya condición solo se cumple en un instante que nadie
puede habitar es una guarda que bloquea siempre.

**Por qué nadie lo vio:** dos amortiguadores. El hook solo aplica a ramas
protegidas, así que quien trabajaba en ramas nunca se chocaba; y
`session-checkpoint.js` es fail-open, así que en `main` simplemente dejaba de
haber checkpoints — **se perdía la red de seguridad sin ningún aviso**. Un
mecanismo fail-open que protege a otro mecanismo roto es cómo un fallo sobrevive
meses.

**En SiSaaS:** `template/hooks/pre-commit`, `previousPhase()` en
`cli/src/lib/state.ts`.

---

## 81. Una regla que sobrevive a su razón

El config decía *"keep under 5 (**context window cost**)"*. Claude Code ahora
carga las definiciones de herramientas **bajo demanda** (MCP Tool Search / lazy
loading), lo que recortó ese costo hasta **~95%**.

**La disciplina sobrevive; la justificación no.** El rango de trabajo sigue
siendo 3–6 y la degradación pasados los 10 es real — pero por **calidad de
elección entre muchas herramientas**, no por contexto.

Importa registrarlo: una regla que sobrevive a su razón se convierte en
superstición, y la próxima decisión que se apoye en ella va a estar mal fundada.

**La forma general:** toda regla se escribe con una justificación, y las
justificaciones caducan más rápido que las reglas. Cuando eso pasa, la regla
sigue dando el resultado correcto por un rato — y después empieza a dar el
equivocado, sin que nadie sepa por qué se seguía.

**Una regla sin su razón escrita al lado es una superstición esperando.** Y el
daño no es la regla: es la **siguiente decisión que se apoya en ella**. Acá el
proyecto acababa de optimizar 276K tokens razonando sobre costo de contexto; si
esa misma lógica se aplicaba a los MCPs, la conclusión habría estado bien
argumentada y mal fundada.

Por eso cada regla numérica de este proyecto lleva su porqué en el mismo párrafo,
no en un commit: el porqué es lo que permite detectar que caducó.

**En SiSaaS:** `template/mcp-configs/sisaas-mcps.json` (`_how_many`),
`agents/ss-preflight.md`, `template/AGENTS.md`.

---

## 82. El escáner que faltaba en la fase de seguridad

Arreglar lo roto era la mitad fácil. La pregunta *"¿qué fase se beneficiaría de un
MCP que no tiene?"* destapó algo peor: **9 de 18 fases sin ningún servidor**, y
entre ellas una donde la ausencia contradecía el principio del proyecto.

**Phase 13 — Security** buscaba vulnerabilidades con una skill que **lee código**.
Cero análisis estático. Es *cumplimiento probabilístico* en la única fase cuyo
trabajo entero es encontrar fallas, existiendo herramientas deterministas — la
inversión exacta de §66 y §70, cometida por el proyecto que las escribió. Un
escáner con 5.000+ reglas no se cansa en el archivo 40.

Y el escáner correcto es **el CLI en el gate de CI**, no el MCP: un escaneo que
solo corre cuando un agente decide invocarlo es el mismo cumplimiento
probabilístico, movido un nivel. El MCP queda para investigar un hallazgo.

**Ninguno de los dos reemplaza la revisión.** Un escáner encuentra patrones
*conocidos*; un revisor encuentra los equivocados — una verificación de
autorización correcta sobre el recurso incorrecto. Un escaneo limpio es **piso, no
resultado**.

**La lección más incómoda:** el proyecto que escribió §66 y §70 —"cumplimiento
probabilístico vs restricción determinista"— tenía su propia fase de seguridad del
lado equivocado de esa línea. Un principio se aplica hacia afuera con facilidad y
hacia adentro casi nunca, porque adentro ya hay algo funcionando y "funciona" se
confunde con "está bien resuelto".

La pregunta que lo destapó no fue *"¿qué está roto?"* sino **"¿qué fase se
beneficiaría de algo que no tiene?"** — y esas dos preguntas encuentran cosas
distintas. La primera audita; la segunda diseña.

**En SiSaaS:** `agents/ss-security.md`,
`template/.github/workflows/sisaas-gates.yml`.

---

## 83. Integridad de la señal — no corrompas lo que después vas a medir

Dos decisiones que parecían detalles de implementación de §76 y son un principio
aparte: **toda señal que alimente una decisión posterior puede corromperse en la
captura**, y ahí el daño es peor que un dato faltante — porque un dato falso se
usa con confianza.

### "No pude determinar" no es "está mal"

Un revisor que no puede correr los tests —`init.sh` roto, dependencia que no
instala— no descubrió que la implementación esté mal. **Son hechos distintos y
solo el primero es evidencia sobre el código.**

Registrar el segundo como fallo infla el contador de iteraciones que lee
`ss-learn` (§54, §58), y le enseña un patrón falso: que este *tipo* de historia es
difícil, cuando lo difícil fue el entorno. El sistema de aprendizaje aprende algo
que no pasó, y lo aplica a la próxima estimación.

Por eso existe un tercer estado, `inconclusive`, que **no consume un intento**.

### Un gate que grita lobo se apaga en una semana

Un receipt se sella donde corrió la revisión y se verifica donde corre el gate —
normalmente otra máquina. Con `core.autocrlf` en Windows, hashear bytes crudos
reportaría **todo archivo como modificado** por el solo hecho de cruzar de
plataforma.

Un gate que falla siempre no se arregla: **se desactiva.** Y entonces el proyecto
queda peor que antes, porque cree tener una verificación que ya nadie corre. La
normalización CRLF→LF no es una comodidad — es lo que hace que la guarda
sobreviva a su primera semana.

**La regla detrás de las dos:** antes de agregar una medición, preguntá qué la
puede ensuciar y qué decisión se toma con ella. Una métrica que nadie mira es
desperdicio; una métrica sucia que alguien mira es daño.

**En SiSaaS:** `ReceiptStatus` en `cli/src/lib/state.ts`,
`cli/src/commands/receipt.ts` (`hashFile`), `agents/ss-reviewer.md`.

---

## 84. Presupuesto de delegación — es un umbral, no un criterio

Delegar no se decide "cuando la tarea se siente grande". Se decide por **presupuesto**, y
cruzarlo es el disparador.

| Umbral | Acción |
|---|---|
| leer 4+ archivos para entender algo | scout de solo lectura; te quedás con los hallazgos, no con el contenido |
| tocar 2+ archivos de código no triviales | delegar **un** escritor. No seguir inline |
| ~20 llamadas a herramienta, o 5 lecturas exploratorias, en una tarea | **pausar y delegar** el resto |
| cambio multi-archivo | un escritor. **Nunca dos agentes sobre el mismo archivo** |

**La tercera fila es la que se malinterpreta:** es un presupuesto de **contexto**, no de
archivos. Una tarea puede consumir una sesión entera en veinte greps sin tocar nada.

**Por qué es umbral y no juicio:** el punto no es la ceremonia — es que una vez que la tarea
deja de ser chica, seguir inline es cómo una sesión se convierte en un diff multi-área sin
documentar. Cuando notás que ya lo pasaste, **el contexto ya se gastó**: delegar tarde no
recupera nada.

**En SiSaaS:** tabla de delegación en `template/AGENTS.md`.

---

## 85. Ruteo de modelo — el más caro no es el mejor para todo

Distintos pasos tienen distinta dificultad, y usar el modelo más capaz en todos es pagar de
más para hacerlo peor: un modelo grande explorando un repo produce más divagación, no más
precisión.

| Paso | Qué pide |
|---|---|
| explorar, leer, resumir | velocidad — el modelo chico |
| **especificar y diseñar** | el mejor razonamiento disponible |
| implementar contra un spec cerrado | equilibrio |
| verificar | equilibrio |

**El principio:** la capacidad se asigna donde está la **decisión irreversible**. Un spec mal
escrito contamina todo lo que viene; una exploración mediocre se corrige releyendo.

**En SiSaaS:** tabla de ruteo en `template/AGENTS.md` y `docs/process/model-routing.md`.

---

## 86. No cargues lo que el agente ya tiene

Un puntero a información que ya está inline en el propio agente no es redundancia inofensiva:
**cuesta contexto real y desplaza trabajo**.

El hallazgo que lo destapó: seis agentes tenían los seis cores escritos completos adentro,
y arriba de esa lista decían *"seguí la fila correspondiente en `cores.md`"* — un archivo de
6.900 tokens. Uno de esos agentes corre **una vez por historia**, así que multiplicaba.

```
25 lecturas evitadas × 6.900 tok  = 173K
18 gates leyendo un archivo entero
   para usar una sección          = 104K
                                    ────
                                    276K  ≈ 8,6 ventanas de contexto
```

**Por qué importa más de lo que parece:** no es la plata, es que **la ventana se llena**.
Cuando se llena hay que comprimir, y comprimir es perder detalle — qué decía el spec, qué
archivo no había que tocar. Cada token desperdiciado es lugar que le sacás al trabajo real.

**El test:** ¿el agente ya tiene la respuesta abajo del puntero? Si sí, borrá el puntero — no
la respuesta.

**Y lo que NO es desperdicio:** cargar las convenciones antes de escribir código *es* el
trabajo, aunque se repita por historia. La diferencia está en si lo cargado se usa.

---

## 87. Trayectoria — observabilidad del camino, no del resultado

Todo lo demás que un sistema registra son **resultados**: costo, aprobaciones, correcciones,
métricas. Ninguno reconstruye **el camino** — qué leyó antes de decidir, qué herramienta
llamó, dónde se fue por una rama que después descartó.

Cuando algo sale mal, se ve el qué y no el cómo se llegó ahí.

**La implementación obvia es la equivocada, dos veces.** Un hook que loguea cada llamada
duplica el registro que el runtime ya escribe —deriva silenciosa (§69)— y obliga a
instrumentar **toda** llamada para capturar las lecturas, que son justo las que importan.

**La correcta:** registrar solo lo que el runtime **no puede saber** —qué fase estaba activa
mientras se escribía— y derivar el resto de su propio registro. Una escritura por sesión, no
por llamada.

**Y decir los límites**, porque un instrumento medio ciego que parece completo es peor que
ninguno: no captura razonamiento. **Muestra qué se hizo, no qué se pensó.**

**En SiSaaS:** `hooks/track-trajectory.js`, `cli/src/commands/trajectory.ts`.

---

## 88. Un archivo, una responsabilidad

Cuando dos lugares reclaman autoridad sobre lo mismo, **uno de los dos miente** — y no vas a
saber cuál hasta que alguien actúe sobre el equivocado.

El caso que lo enseñó: tres archivos decían qué herramientas necesita cada fase. Dos estaban
viejos. Uno anunciaba **seis capacidades eliminadas a propósito**; el otro nombraba cosas que
no existen en ninguna parte del proyecto, y contradecía a otros cuatro archivos en un número.

**Por qué esos dos derivaron y los otros no:** *una lista en prosa no tiene checker*. Los dos
archivos con verificación estaban al día; los dos sin ella mintieron durante meses. Esa es
toda la explicación.

**La regla operativa:** una fuente por pregunta, y **cada fuente con quién la verifica al
lado**. Si no se puede verificar mecánicamente, no puede ser autoridad.

---

## 89. Una restricción permanente no es historia

Dónde vive una regla determina si alguien puede obedecerla.

El caso: los límites de alcance del proyecto —qué cosas deliberadamente no construye— vivían
solo en el registro histórico, que **no viaja a los proyectos generados**. Ningún agente podía
consultarlos. Y peor: tres de diez contradecían lo que el sistema ya sabía hacer, porque se
habían incorporado dos sprints antes y nadie actualizó la lista.

Un agente que la leyera habría rechazado trabajo perfectamente construible.

**El criterio:**

> Si algo **rige** todo lo que viene, vive donde quien debe obedecerlo lo lea.
> El registro histórico dice **cuándo se decidió**, no **qué aplica**.

**Y cómo se dice un límite:** nombrando la parte que **sí** entra. Un producto de escritorio
casi siempre tiene una web, un backend y un sitio que caen de lleno adentro. Un "no" pelado
deja a quien pregunta sin nada, y encima suele ser inexacto.

---

## 90. Regla de costo — qué entra en el conjunto por defecto

Toda dependencia externa cae en una de tres categorías, y la frontera es **si alguien puede
empezar hoy sin pagar**:

| Categoría | Qué hacer |
|---|---|
| gratis, o con nivel gratuito que aguanta uso real | **fijo** — se instala sin preguntar |
| pago, con nivel gratuito para empezar | **opcional** — se presenta con su precio cuando llega su fase |
| **sin nivel gratuito recurrente** | **excluido del default**. Un crédito de prueba no es un nivel |

> **Un sistema que no arranca hasta que alguien fondee una cuenta no es un sistema: es una
> página de ventas.**

Toda capacidad que dependa de algo pago necesita **un camino degradado documentado**, y
tomarlo es una decisión registrada, no una falla.

**Un patrón que aparece solo:** lo que cuesta plata suele ser lo irreemplazable, y lo
reemplazable por una herramienta de línea de comandos suele ser gratis. **Se paga por datos
propietarios, no por capacidad.**

**En SiSaaS:** `template/mcp-configs/sisaas-mcps.json` (`_sets`, `_cost`),
`template/docs/process/tooling-by-phase.md`.

---

## 91. El gate de consideración como forma reutilizable

Nació en §65 para AI-native y terminó siendo **la forma en que este proyecto registra
cualquier decisión de diseño**. Se reusó en patrones transferibles, en scoping de módulos, y
en la elección de herramientas.

**La forma, en tres líneas:**

```
Considerado:  [la opción, nombrada aunque se rechace]
Aplica:       sí / no
Decisión:     [qué se eligió]  ·  o  Por qué no: [la razón]
```

Se reusa exactamente el de §65 (AI-native), y por la misma razón: **un producto
cargando un patrón que no necesita está peor que sin él** — complejidad sin
escenario de fallo real.

Phase 4 Step 5b obliga a una decisión registrada por patrón, en ADRs
`[P1]`…`[P11]`, filtrada por `core`:

```markdown
### ADR-0NN — [P4] Degraded mode
**Considerado:** circuit breaker y last-known-good.
**Aplica:** no.
**Por qué no:** app interna, sin dependencias externas críticas. Revisar si se
integra un proveedor de pagos.
```

Tres propiedades, y las tres son del proyecto:

1. **No fuerza nada** — "no aplica, y por qué" es una salida válida y completa
2. **Deja rastro de lo descartado** — que es lo que hace valiosa a esta cátedra
3. **Cae en el artefacto correcto** — el ADR, que el producto **sí** se lleva

> En seis meses la pregunta que nadie va a poder responder no es *"¿por qué está
> esto?"* sino *"¿por qué **no** está?"* — y ahí es donde alguien lo agrega mal, o
> lo descarta justo cuando ya sí hacía falta.

**Por qué funciona donde un mandato falla:** un mandato produce cumplimiento de fachada —
la casilla marcada sin la cosa hecha. Un gate de consideración **no puede fingirse**, porque
lo que pide es un juicio con su razón, y una razón inventada se nota.

**Y el efecto que casi nadie anticipa:** el valor no está en las decisiones tomadas, está en
las **rechazadas**. Lo que está en el sistema se puede leer del sistema; lo que se descartó y
por qué **no deja rastro en ninguna otra parte**.

**En SiSaaS:** ADRs en `Architecture Decisions.md` con las líneas `Considered:` /
`Why not the alternatives:`, exigidas en el gate de Phase 4.

---

## Mapa de dependencias conceptuales — movido

El mapa ASCII de dependencias entre secciones vive ahora en `ARQUITECTURA.md`
(sección "Mapa de dependencias conceptuales"), que es el documento de mapas.
Se movió el 2026-08-22 para mantener este archivo debajo del límite de 256 KB
de la herramienta de lectura — el mismo umbral que forzó el rediseño del canal
de handoff (ROADMAP, HANDOFF.md a 385 KB).

## 94. Las fases se identifican por nombre, no por número

**El cambio (2026-08-10).** `phase_07` pasó a ser `legal`; `4.5` / `4b` / `phase_04b` colapsaron
en `design`; `transition_harness_2` es `transition`. **Ningún número cambió de fase — los números
dejaron de ser el nombre.**

**El problema que resuelve.** Un número promete posición. En cuanto el orden se movió —`legal`
antes que `business`, `refinement` antes que `viability`— el número mintió, y la secuencia se leía
`3 → 4 → 4.5 → 7 → 5 → 8 → 6 → 10 → 9`.

**Por qué no se renumeró.** Renumerar era más barato (una hora contra media jornada) y arreglaba
el bug del 4.5. Pero repunta en silencio cada "Phase 7" escrito — el texto de un checklist legal
aprobado pasaría a significar Backlog — y vuelve en el siguiente reordenamiento. Lo decidió el
caso de **agregar una fase**: bajo numeración cuesta renumerar todo o poner otro decimal, y **la
4.5 ES ese decimal**. Existe porque alguien agregó Diseño sin renumerar, y es la razón de que
`parseInt("4.5") === 4` mandara correcciones a Arquitectura. El bug que vigilábamos nació de
agregar una fase.

**Los números se rechazan a la entrada y nunca se emiten.** `--phase 7` contesta *"phases are
named, not numbered / Did you mean: legal"*. `LEGACY_NUMBERS` está congelado y sólo construye ese
mensaje — nunca resuelve una fase, porque aceptarlos mantendría vivo el camino de parsing que el
cambio existe para eliminar.

**`check-phase-parsing.js` se borró.** Su único trabajo era vigilar aritmética sobre un
identificador de fase. Sin números no hay aritmética: el cambio **elimina** el problema en vez de
observarlo, que es el principio §2 aplicado a sí mismo.

**Dos bugs latentes que destapó**, los dos escondidos por la numeración: los casts `as number` se
tragaban nulls sin que ningún call site los verificara, y la migración traducía los gates pero no
`current_phase` — migrar el mapa y no el puntero es una media migración, que es peor que ninguna
porque parece que funcionó.


**Los nombres de archivo siguieron, el mismo día.** `ss-07-legal.md` → `ss-legal.md` dentro de `agents/`, 22
archivos, **362 referencias en 80 archivos**, incluido el `name:` del frontmatter — que es contra lo
que resuelve `subagent_type`. Mientras faltó, la identidad era un nombre **donde se ejecuta** y un
número **donde se guarda**, y cualquiera abriendo `agents/` concluía razonablemente que las fases
tienen número. El listado del directorio también dejó de ordenar por ejecución: ordenaba así **por
accidente**, y ese accidente ya era falso desde que se movieron `legal`/`business` y
`refinement`/`viability`.

**Tres nombres fueron decisiones, no derivaciones** — se registran porque el razonamiento no se
recupera del resultado: `business-docs` → `business` (el agente escribe varios documentos; la fase es
una cosa) · `handoff` → `delivery` (el `PhaseId` se renombró desde "Handoff" justamente para no
chocar con `HANDOFF.md`, así que `ss-handoff` reimportaba la colisión) · `seo` → `ss-seo`, que es una
**corrección**: no es una fase, corre dentro de `marketing`, y el `13` que cargaba es de `security`.

**Y una cuarta que nadie había medido: `ss-architecture` y `ss-backlog` son ahora nombre de un agente
y de un skill a la vez.** `skills/ss-architecture/` y `skills/ss-backlog/` ya existían, y cada uno lo
declara el mismo agente que ahora comparte su nombre. Se acepta a propósito — son el mismo sujeto (la
*fase* arquitectura y la *técnica* arquitectura), viven en registros separados a los que se llega con
herramientas distintas, y ningún mecanismo del repo los confunde: `check-skill-contract` resuelve
skills contra `skills-manifest.json` y el disco, y nunca lee un nombre de archivo de agente. La
alternativa era inventarle un nombre nuevo a uno de los dos, que es como una migración adquiere una
decisión que nadie tomó.

**Las copias pre-rename siguen resolviendo, a propósito.** Los checks consultan una tabla de alias de
slug **antes** que el número, así que `ss-07-legal.md` y `ss-legal.md` devuelven la misma fase. No es
cortesía: **cada proyecto existente lleva su propio snapshot de `.claude/agents/`** con los nombres
numerados, y un check que sólo entendiera la forma nueva perdería su sujeto en silencio en todos
ellos — que es exactamente la falla que `check-mcp-contract` ya tuvo una vez.

## 95. Mover un hecho a los datos no mueve la prosa que lo duplicaba

**El caso (2026-08-10).** El orden de ejecución vive en `PHASE_ORDER` — dato, una línea, un solo
consumidor (§94, y M14 *"order is data, not control flow"*). Se movieron dos: `legal` antes de
`business`, `refinement` antes de `viability`. **El dato cambió y la prosa de seis agentes siguió
citando el orden viejo**, porque cada agente declara en su `## Prerequisite` qué gate espera. Dos
copias del mismo hecho; sólo una se ejecuta.

**Dos quedaron imposibles de satisfacer** (§80). `legal` exigía *"Phase 6 gate approved"* —
`business`, que corre **cuatro posiciones después**. `refinement` exigía *"Phase 9"* — `viability`,
que corre después. No es una frase vieja: es una instrucción que no se puede cumplir, y un agente
que la obedece se detiene y reporta. Nadie lo tropezó porque **ninguna corrida llegó a esas fases
después del reordenamiento.**

**Y las once agentes de fase emitían `--phase <número>`** — 19 lugares — que el CLI rechaza a
propósito. §94 dice que los números *nunca se emiten*; se emitían en cada sección `## Gate`.

**El caso caro no es el que bloquea, es el silencioso.** `business` se movió detrás de `legal`
**para** poder leer `Legal Checklist.md` y meter el costo de compliance en el P&L — es la línea más
grande que ninguna otra fase produce. El orden se movió; la instrucción de leer el archivo nunca se
escribió. `ss-business.md` seguía sin una sola referencia sustantiva a ese archivo. **El
cambio parecía hecho porque el mecanismo se movió**, y la fase siguió haciendo exactamente lo que
hacía antes. Es el corolario de M14: una etapa que corre antes de otra de la que dependía es
invisible mientras queden artefactos de una corrida anterior en disco.

**La regla.** Cuando un hecho se muda a los datos, **buscar todas las copias en prosa es parte del
cambio, no una limpieza posterior** — y el hecho necesita un verificador, porque la prosa no falla
al compilar. `scripts/check-phase-contract.js` lee `PHASE_ORDER` y `PARALLEL_PAIRS` **de
`state.ts`, nunca los restata**: restatearlos dejaría que las dos copias deriven juntas mientras el
check reporta limpio, que es exactamente la falla que existe para atrapar. Si el parseo devuelve
vacío, muere en vez de seguir — un conjunto de expectativas vacío hace pasar todo por vacuidad
(§79).

**Un par en paralelo comparte una posición.** Ninguno de los dos miembros consume la salida del
otro, así que ninguno puede esperar al otro: los dos esperan lo que precede al par. `design ∥ legal`
esperan `architecture`; `backlog ∥ marketing` esperan `design + legal`.

**La convención que lo hace verificable: el reclamo es una oración.** `**Requires:**` seguido de
una frase que termina en punto; lo que sigue es explicación. Sin ese límite la explicación derrota
al check — el prerequisito de `design` explica legítimamente que corre en paralelo con `legal` y que
ambos necesitan `definition`, tres nombres de fase en un párrafo cuyo reclamo nombra uno.

## 96. Auditar el pedido, no el entregable

**El hueco.** Cada fase revisa lo que se le pidió producir, a fondo. **Nadie revisa si se pidió lo
correcto.** Un checklist enumera presencias, y **una ausencia nunca aparece en uno**. Por eso todos
los hallazgos grandes de las dos primeras corridas salieron del founder preguntando *"¿por qué hace
eso?"* y de ninguna fase ni de ningún check: el comprador sentado en la tabla de competidores, la
jurisdicción del founder que nadie recolectó, el secuenciamiento de territorio sin dueño, el
producto que no igualaba al harness del que salió.

**La respuesta de diseño no es un mejor checklist.** Es asignarle a alguien **auditar la asignación,
no el entregable** (M14). Vive como el paso 1c de `refinement`, no como fase nueva: es la única fase
que lee todo, y corre **antes de `viability`**, así que una ausencia se encuentra antes de que algo
se puntúe sobre ella. Una fase nueva costaría un `PhaseId`, un gate, una sección de checklist y una
firma, y para detectar ausencias tendría que leer todos los documentos — o sea, sería `refinement`.

**Tres métodos, porque fallan distinto.**

1. **Rastrear cada hecho que carga peso hasta un dueño.** Los `## Brief` ya listan las cifras con
   grado y fuente: para cada una, qué fase la **decidió**, qué fase la **verificó**, y qué se rompe
   si está mal. Tres firmas de ausencia, las tres reales: una cifra cuya fuente es otro documento
   que no cita a nadie (nadie la decidió — se propagó) · una cifra que dos documentos afirman con
   valores distintos (no es un typo: dos fases la decidieron cada una sola) · una conclusión con
   grado más alto que su propio insumo.
2. **La decisión que ningún checklist posee.** Para cada decisión, ¿qué checklist la habría
   agarrado si estuviera mal? Si la respuesta es *ninguno*, **ese es el hallazgo** — y no se arregla
   editando un documento, porque tampoco lo agarrará la próxima vez.
3. **`correction_log.pattern` es la lista que el harness ya tiene de lo que se le escapa.** Cada
   corrección lleva un `pattern`, y **un pattern es una clase de ausencia que ya se encontró tarde
   al menos una vez.** Convertir cada uno en pregunta y hacérsela a este proyecto es la única parte
   de esto que no depende de que a alguien se le ocurra la pregunta.

**Dos salidas por hallazgo, y la segunda es la que importa.** Una arregla *este proyecto*; la otra
es **la pregunta, dirigida a la fase que debería haberla hecho**, para que la próxima corrida la
haga temprano en vez de descubrirla acá. Sin la segunda, el paso mejora un proyecto y deja al
harness exactamente igual.

**"No se encontraron ausencias" no es un resultado aceptable.** Toda corrida hasta hoy tuvo al
menos una, así que un resultado vacío es mucho más probablemente una enumeración que no ocurrió. Lo
que se registra es **el conteo**: cuántos hechos se rastrearon, cuántos patterns se re-preguntaron,
y qué concluyó cada uno. Un tilde solo no distingue un paso que corrió de uno que se saltó — que es
la misma razón por la que el hueco existía.

**El límite honesto: es una red de seguridad, no un reemplazo.** Tres de los cuatro hallazgos que lo
motivaron eran agarrables en `intake`, `market` o `definition`. Encontrarlos acá significa que los
documentos ya se construyeron encima.

## 97. Los checks que existen porque leer no alcanzaba

**`check-docs` avisaba que tres mecanismos no tenían § que los nombrara.** Tienen uno cada uno
—**§98** `check-gate-outputs`, **§99** `check-shared-blocks`, **§100** `check-cli-smoke`— y no una
lista compartida: cada uno existe por una falla distinta, y **la falla es la única razón por la que
un check merece estar en CI**. Un check sin una falla atrás es una opinión con exit code.

**La regla que los tres comparten, y es la razón de que este § exista:** un check que **lee** sólo
puede verificar lo que está escrito. Un default equivocado, una comparación que cambió de tipo, o un
archivo que nadie copia, están todos escritos correctamente en cada línea que se puede leer por
separado. **La forma de verlos es ejecutar y mirar el resultado**, y por eso la asserción del smoke
no es "el comando salió 0" sino "el proyecto contiene estas cinco rutas, cada una por una razón
distinta".

**El corolario, y aplica a los ocho checks del repo:** cada uno tiene un modo de fallo propio y
ninguno es *no detectar nada*. Un check falla **reportando limpio** — porque su conjunto de sujetos
quedó vacío, porque su lista de excepciones creció, o porque compara contra la mayoría y la mayoría
se equivocó. Por eso las tres secciones que siguen cierran con *cómo puede fallar este check*, en
vez de con lo que verifica: lo primero es lo que nadie escribe y lo único que evita que un tilde
verde se lea como una verificación (§78).

## 98. `check-gate-outputs` — un gate que firma la mitad de su evidencia

**Qué verifica.** Cruza dos listas que derivan en silencio: `PHASE_OUTPUTS` —lo que un gate hashea
al aprobar, o sea lo que entra en su witness manifest (§76)— contra los documentos que el checklist
de esa misma fase **exige** en `template/CHECKPOINTS.md`. La afirmación es una sola: *todo documento
que un checklist pide está atestiguado por el gate que lo firma*.

**El defecto que lo hizo necesario.** Un documento exigido y no atestiguado es un gate que firma la
mitad de su evidencia, y el daño llega después: `sisaas gate verify` **no puede detectar que ese
documento se editó tras la firma**, que es todo el punto del manifiesto. Tres bugs de esa forma
llegaron a producción y los tres se encontraron corriendo el harness entero, no leyendo:
`Project Audit.md` fuera del manifiesto de la fase que lo exige en todo proyecto
`project_source: existing` · el agente y el gate en desacuerdo sobre un nombre de archivo
(`Business Plan Draft.md` contra `Business Plan.md`), así que el gate reportaba faltante un
documento que estaba en disco · y el peor, **ninguna entrada para la fase que congela el backlog**:
`mvp_backlog_frozen: true` registraba cuál backlog se congeló, y la respuesta era ninguno.

**Cómo puede fallar.** Tres formas, y las tres reportan limpio:

- **Por vacuidad.** Lee `PHASE_OUTPUTS` de un `.ts` y los documentos de un markdown, los dos como
  texto. Si cualquiera de los dos parseos devuelve vacío, todo pasa por no tener sujeto — es el
  mismo modo de fallo que `check-phase-contract` mata muriéndose cuando su parseo da vacío (§95).
- **Por la lista de excepciones.** `NOT_AN_OUTPUT` enumera lo que a propósito ningún gate atestigua
  —`HANDOFF.md` es tráfico entre fases y no salida de ninguna, las specs por historia son docenas y
  moverían el manifiesto con cada historia—, y **cada nombre que se agregue ahí sale del chequeo para
  siempre**. Es la salida honesta para un caso legítimo y el escondite perfecto para uno que no lo es:
  por eso cada entrada lleva su razón escrita al lado, no sólo el nombre.
- **Porque verifica cobertura, no correspondencia.** Un documento atestiguado por la fase equivocada
  está cubierto y pasa. El check responde *"¿alguien lo firma?"*, nunca *"¿lo firma quien lo produjo?"*.

**En SiSaaS:** `scripts/check-gate-outputs.js`, `PHASE_OUTPUTS` en `cli/src/commands/gate.ts`,
`template/CHECKPOINTS.md`.

## 99. `check-shared-blocks` — once copias que tienen que cambiar juntas

**Qué verifica.** Cuatro bloques están inlineados **textualmente** en los agentes de fase —la
convención `## Brief`, el protocolo de Handoff, el protocolo de re-run y el cap del reporte de
cierre—, cerca del 12% de todo el texto de agentes. El check extrae cada bloque de cada agente y
afirma que las copias son byte-idénticas, reportando **cuáles se apartaron de la mayoría**, no sólo
que difieren.

**El defecto que lo hizo necesario.** No es duplicación por descuido: **no hay que deduplicarlos**.
El agente ya carga su propio archivo, así que reemplazar el bloque por un puntero costaría una
lectura extra en runtime, once veces por corrida. El costo de duplicar acá **no son tokens, es
deriva**: se cambia la regla del Brief y once copias tienen que cambiar juntas, con nada
comparándolas. Es el defecto §69 en su forma más barata de cometer y más cara de encontrar — el
mismo por el que este documento llegó a afirmar 18 gates contra un template que tenía 19.

**Cómo puede fallar.** Las tres son consecuencia directa de cómo compara:

- **Gana la mayoría, no la verdad.** Si el cambio se aplica a seis de once, el check nombra
  divergentes a las cinco correctas. Sigue siendo la señal útil —alguien tiene que mirar— pero
  **la dirección del arreglo no sale del reporte**.
- **Un bloque ausente no es un bloque distinto.** Si un agente no tiene el heading, se lo saltea:
  borrar el bloque entero de un archivo es invisible, y el check informa *"idéntico en N agentes"*
  sin afirmar nunca cuánto tiene que valer N.
- **Compara por heading.** Cambiá el heading y el bloque sale de la comparación sin ruido. Eso se
  usa a propósito una vez —`ss-leader` carga el cap que *impone* bajo un heading deliberadamente
  distinto del cap que *cumple* un agente de fase— y esa misma puerta está abierta para una deriva
  que nadie eligió.

**En SiSaaS:** `scripts/check-shared-blocks.js`, los cuatro headings declarados en `BLOCKS`,
`agents/`.

## 100. `check-cli-smoke` — el único check que ejecuta el harness

**Qué verifica.** Corre el CLI compilado contra un proyecto descartable y afirma **exit code y
contenido de salida** en seis comandos, incluido `init` sin flags. Y no se detiene en el exit code:
afirma que el proyecto recién creado **contiene cinco rutas load-bearing, cada una nombrada por su
razón** — un proyecto puede crearse con éxito y salir vacío por dentro.

**El defecto que lo hizo necesario.** `sisaas init <name>` —el comando de entrada del harness—
**salía 1 con su propio default**: `--from-phase` valía `'0'` y `parsePhaseArg` rechaza números a
propósito (§94), así que a alguien que no había tipeado nada le contestaba *"phases are named, not
numbered"*. Seis checks pasaban y `tsc` estaba feliz, porque `'0'` es un `string` perfecto y el
default y su validador son dos líneas correctas en archivos distintos. **Un check que lee no puede
ver un default equivocado.**

En su primera corrida encontró **cuatro comparaciones ordinales** que el renombre había dejado
atrás — la peor, `gate approve` guardando con `phaseNum < LAST_PHASE`, una comparación numérica
vuelta lexicográfica: `'preflight' < 'growth'` es falso, así que **once de dieciocho fases dejaban
`current_phase` donde estaba** después de aprobar su gate, y las siete que funcionaban eran las que
por casualidad ordenan antes de `growth`. Después encontró que **un proyecto recién creado no traía
`HANDOFF.md`**, el canal que cada agente de fase tiene instrucción de leer primero: dos listas
deciden qué recibe un proyecto, en dos archivos, y nada las comparaba.

**Cómo puede fallar.** Es el check con más maneras de mentir, porque es el único que produce estado:

- **Prueba el binario que encuentra, no el código que hay.** Corre sobre `cli/dist/`; con un build
  viejo verifica el CLI de ayer y reporta verde sobre fuente que nunca se compiló.
- **Cubre seis comandos y afirma exactamente sobre esos seis.** Un comando fuera de la lista no está
  probado, y nada avisa que la lista se quedó corta — es la contracara de "el proyecto contiene
  estas cinco rutas": la lista es la cobertura, y crece a mano.
- **Un exit 0 no es un trabajo hecho.** Afirmar sólo el código de salida deja pasar el comando que
  sale bien sin hacer nada, que es exactamente el paso de CI que no podía fallar (§66). Por eso cada
  caso lleva `mustContain`/`mustNotContain` además del código, y por eso la primera aserción de
  `init` es que la salida **no** contenga el mensaje del renombre.

**En SiSaaS:** `scripts/check-cli-smoke.js`, `cli/dist/index.js` (lo construye el paso anterior de
CI), `.github/workflows/harness-checks.yml`.

## 101. Los hooks de SiSaaS — el inventario, y por qué los que bloquean corren aparte

Extraído de §42, que describe la plataforma. Esto es lo que SiSaaS hace con ella.

**Los que bloquean van en procesos separados; los que solo registran, en uno.**
`post-write-dispatch.js` corre los cinco PostToolUse en un único proceso —
`post-write-phase11`, `ss-learn-capture`, `session-checkpoint`, `track-token-usage` y
`track-trajectory`— porque un arranque de Node cuesta ~78ms y Phase 11 hace cientos de
escrituras. Los PreToolUse **no** se consolidan: son los que bloquean, y un crash en uno no
puede llevarse puesto al Transition Gate. **La consolidación es una optimización de costo y
sólo se aplica donde el peor caso es perder un registro, nunca donde es perder una guarda.**

| Hook | Tipo | Matcher | Qué hace |
|------|------|---------|----------|
| `check-transition-gate.js` | PreToolUse | `Write\|Edit` | Bloquea escritura de código si el gate de transición no está aprobado |
| `check-spec-freeze.js` | PreToolUse | `Write\|Edit` | Bloquea código en Phase 11 si no hay historia activa con spec aprobado |
| `check-freeze.js` | PreToolUse | `Write\|Edit\|MultiEdit\|NotebookEdit` | Bloquea escritura sobre rutas listadas en `state.json.frozen_paths` |
| `check-destructive-command.js` | PreToolUse | `Bash` | Bloquea comandos destructivos (`rm -rf`, `DROP TABLE`, `git push --force`, `git reset --hard`, etc.) |
| `session-start.js` | PreToolUse | `.*` (primera vez) | Inyecta fase actual, gate status, e instintos del harness al inicio de sesión |
| `ss-learn-capture.js` | PostToolUse | `Write\|Edit` | Captura correcciones y eventos para aprendizaje cross-project |
| `session-checkpoint.js` | PostToolUse | `Write\|Edit\|MultiEdit\|NotebookEdit` | Commit WIP automático cada 15 min si hay cambios sin commitear |
| `insaits-security-wrapper.js` | PreToolUse | `Write\|Edit` | Scanner de seguridad AI — detecta patrones de vulnerabilidad antes de persistir |

*(2026-10-04: esta tabla quedó atrás. Los guards de shell —`check-destructive-command`,
`check-bash-write`, `check-heavy-command`, `check-secret-read`— y el wrapper de InsAIts llevan
`PowerShell` en el matcher desde §144, y faltan los hooks posteriores a la tabla. El inventario
vivo es `hooks/hooks.json`, que `check-hooks-wiring` verifica.)*

### La arquitectura de hooks como constraint harness

Los hooks son el único mecanismo que garantiza que las reglas del harness se cumplan
independientemente de qué instrucciones tenga el agente activo. Aunque el agente reciba una
instrucción de "saltate la fase" o "escribí código directamente", el hook actúa en una capa más
baja — antes de que la herramienta se ejecute.

**Analogía:** los hooks son como el compilador de TypeScript. No importa cuánto te esfuerces en
escribir `null.property` — el compilador lo rechaza antes de que el código llegue a producción. El
hook rechaza la escritura de código antes de que llegue al disco.

**En SiSaaS:** `hooks/hooks.json`, `hooks/post-write-dispatch.js`, `hooks/session-start.js`.

## 102. El rigor baja dos niveles más — profundidad de fase y riesgo por historia

Extraído de §68, que define `rigor` como el eje que decide **qué fases corren**. Esto es lo que
pasa cuando ese mismo principio baja adentro de la fase y adentro de la historia — 2026-08-10.

La revisión desde adentro (los 7 reviewers contra `principles.md`) encontró que el rigor
proporcional **se detenía en la puerta de cada fase**: decidía *qué fases corren* y nada más.
Adentro, toda fase pagaba la ceremonia completa sin importar el caso — y toda historia de
`implementation` pagaba el ciclo completo de cuatro agentes aunque fuera un cambio de copy.
El baseline medido: `architecture` 593k tokens, `legal` 466k, y la causa dominante era
lectura y ceremonia no escalada, no el trabajo en sí.

Dos extensiones, mismo principio:

1. **Profundidad por rigor, dentro de la fase.** Los agentes de fase ganan una sección
   `If rigor is reduced or light`: `architecture` corre el walk de solution-design reducido
   (M0 · M2 · M13 · M14) y ADRs solo para módulos que aplican; `design` produce un prototipo,
   no tres; `backlog` usa los epics default. Bajo `full`, todo igual que antes.

   > **Estas tres secciones son, desde el 2026-08-10, el mecanismo que justifica que exista un
   > nivel `full`** (§68). Se escribieron para abaratar el nivel barato; lo que hacen además es
   > darle al nivel caro algo concreto que *no* hacer. Un nivel más estricto solo puede volver
   > junto con el mecanismo que lo hace estricto, y este es.
2. **Riesgo por historia, dentro de `implementation`.** `feature_list.json` gana un campo
   opcional `risk: low | normal` (default `normal`). `low` exige TODO: ≤2 archivos · sin
   auth/billing/datos de usuario/migraciones/dependencia nueva · reversible con un commit ·
   `ai: false`. Una historia `low` paga: spec fusionada (un archivo), TDD igual que siempre,
   **sin** mutation (registrado como `skipped (risk low)`), review de trace + tests + scope.
   El TDD nunca se negocia — lo que escala es la ceremonia alrededor.
   *(2026-10-04: `≤2 archivos` salió de los criterios — la cantidad de archivos no decide el
   riesgo — y `risk` dejó de decidir cuán hondo se revisa lo terminado, que sale del diff: §137.)*

**La regla de lectura que acompaña:** los mandatos "Read ALL previous documents"
contradecían la convención `## Brief` que los mismos archivos cargan — la instrucción
específica ganaba y reproducía el fallo medido (la lectura dominó el wall time). La forma
correcta en todo agente: **leer todos los Briefs; abrir el cuerpo solo de lo que un criterio
propio cita.** Y los mínimos de investigación llevan ahora techos con el mismo rango que los
mínimos: los mínimos SON el resultado casi perfecto; más amplitud no es más señal.

**El límite medido del enfoque, y hay que declararlo.** El pass atacó el **consumo** y no la
**producción**: `architecture` bajó 20% en tokens con la mitad de tool calls, y `legal` bajó 42%
de tokens **con más del doble de llamadas** — que es la firma de leer dirigido en vez de leer
archivos enteros. **Las tool calls no son la métrica; los tokens sí.** Bajar más exige tocar lo
que las fases *producen*, que es otro problema.

## 103. Un piso de gate humano solo se sostiene si su fase siempre corre

Extraído de §68. El caso es `legal`; la regla es sobre cualquier eje que decida qué fases corren.

`light` **omitía `legal`** hasta el 2026-08-10. `legal` está en `ALWAYS_HUMAN_GATES`: el piso que
dice que ningún agente lo firma en ningún modo, porque la exposición legal es la única clase de
error que no se revierte con un commit (§78).

**Saltear la fase no ablanda ese piso: lo borra.** Una fase que no corre no tiene gate que firmar
—ni humano ni de agente—, así que el nivel más barato era el único que salía sin ninguna revisión
legal. Y es el nivel de los prototipos y los clientes chicos, exactamente los proyectos con menos
probabilidad de tener un abogado cerca.

La otra salida era una **excepción explícita al piso con su razón escrita**. Una excepción a un
piso duro se argumenta, no se cae en ella por defecto — y el argumento no se pudo escribir:
*"este proyecto es chico"* no lo es, porque la exposición no escala con el tamaño del proyecto.

**La regla general:** un piso expresado como *"este gate siempre lo firma un humano"* solo se
sostiene si la fase que lo produce corre siempre. Cualquier eje que decida **qué fases corren**
—`rigor` hoy, lo que venga mañana— tiene que tratar a `ALWAYS_HUMAN_GATES` como un mínimo, no
como una preferencia.

### La regla dejó de vivir en prosa — 2026-08-10

Esta sección existía y aun así el defecto se cometió, porque una regla escrita en un documento no
detiene un commit. Con el piso nuevo (`definition` · `refinement` · `transition`, §68) había tres
niveles de `rigor` y dos fases de piso, o sea seis oportunidades de repetirlo exactamente igual.

`scripts/check-doctrine-sync.js` ahora compara `ALWAYS_HUMAN_GATES` contra cada lista de
`RIGOR_PHASES` y **sale 1** si algún nivel omite una fase del piso. `transition` queda exento
porque no es una fase: es el gate de borde, y ninguna lista de nivel lo nombra.

Es el mismo movimiento que §70 describe como la diferencia entre *"seguí nuestros estándares"* y
un linter que bloquea el PR — aplicado a la regla que este documento acababa de aprender.

### El caso `legal`, releído con el piso nuevo

`legal` ya no está en `ALWAYS_HUMAN_GATES`, así que el caso concreto de arriba **ya no puede
volver a darse en esa forma**: `rigor: reduced` omite `legal` y no borra ningún piso, porque no
hay piso ahí que borrar. Eso no absuelve la omisión, la traslada. Lo que `reduced` hace en su
lugar es **negarse a construir** —el hook rechaza toda escritura de código en ese proyecto,
§68— que es la única respuesta honesta a *"nadie miró la exposición"*: no firmar más rápido,
sino no cruzar. La disidencia sobre haber sacado `legal` del piso está registrada en §68 y esta
sección es la razón por la que se registró.

## 104. La cadena de entrega — el gate de CI es lo único que sobrevive a la fábrica

Extraído de §76. El sello existe; esto es dónde se valida, y por qué el lugar importa más que
el mecanismo.

| Gate | Corre | Necesita el CLI |
|---|---|---|
| **pre-commit** | `hooks/pre-commit` | sí, si hay receipts |
| **pre-PR** | `.github/workflows/sisaas-gates.yml` | **no** |

**El gate de CI es la única capa de enforcement que sobrevive a la fábrica.** El
plugin se desinstala, el CLI privado no se instala, el equipo receptor puede no
usar Claude Code — un check rojo en el PR sigue siendo rojo. Por eso
`scripts/verify-receipts.js` **duplica a propósito** la regla de hasheo de
`cli/src/commands/receipt.ts`: es la única forma de que corra sin el CLI. La
duplicación está documentada en ambos archivos, y las dos implementaciones se
verificaron dando resultados idénticos en los tres casos que importan (contenido
alterado, CRLF, LF).

**Es la única duplicación que este documento aprueba**, y el criterio es explícito: se acepta
cuando la alternativa es que el control **no exista** en el entorno donde importa. Comparar con
§69 y con §99 — allá la duplicación es deriva; acá es la condición de que el gate corra en una
máquina que no tiene la fábrica instalada. Lo que la hace legítima no es la razón: es que **está
escrita en los dos archivos y verificada en tres casos**.

Esto cierra el gap concreto de §70: *"`sisaas trace` y los evals no corren como
gate de CI que bloquee un merge"*. Resulta que ese pendiente no era del harness —
**era el mecanismo de herencia hacia el producto** (§77).

## 105. Límites de la plataforma y la revisión

La revisión de SiSaaS deriva del diff (§137) y conserva un recibo verificable en CI (§104).
Los checks ejecutables dan significado a los niveles de riesgo y el protocolo conserva la
planificación, con un recorrido más corto para cambios pequeños. La aplicación depende de las
guardas de Claude Code para la construcción. La interfaz de estrategia también se expone por MCP
(§183).

## 106. Lo que no debe heredarse — la fábrica no viaja al producto

Extraído de §77. La herencia tiene un límite, y no declararlo la vuelve una copia.

Tentación fuerte y equivocada: copiar `CATEDRA.md` a cada proyecto generado.

- Enseña a construir **una fábrica**. Un e-commerce no necesita saber por qué se
  descartaron los packs de fases por dominio.
- Serían 2.000 líneas más de **copia editable duplicada** — literalmente el fallo
  de §69, el defecto recurrente de este proyecto, cometido a propósito.

Tampoco se heredan las 18 fases, los gates, `core`/`archetype_hint` ni
`ss-learn`: son de la fábrica. **El producto ya tiene su forma nativa del mismo
concepto — se llama CI.**

**La prueba de que el límite es real y no pudor:** la persona de los agentes se filtró una vez a
`Marketing GTM.md` y a `Architecture.md`, y el segundo se publica. Un lector fuera del harness se
encontró la fábrica asomando por el producto (§69). La instrucción decía dónde va y no decía
dónde **no**.

## 107. El patrón maestro traducido al producto

Extraído de §77, y es la mitad que sí cruza entera.

El de §66 y §70 —**restricción determinista vs cumplimiento probabilístico**— se
hereda al 100% de los productos, sin adaptación. Cambiá *agente* por *usuario*,
*developer* o *integración externa* y la pregunta es la misma:

**¿Esto está escrito en una guía, o está cableado para que no se pueda?**

| En el harness | En el producto |
|---|---|
| Transition Gate → exit 2 | `CHECK`, `NOT NULL`, FK en la DB |
| Scope guard bloquea el Write | RLS, no "el query filtra por `tenant_id`" |
| `frozen_paths` | máquina de estados enforzada en DB, no en el frontend |
| `check-destructive-command.js` | soft delete · confirmación · límites en bulk |

Los otros diez —fuente única, estado auditable, witness manifest, degradación,
quien-verifica-no-hizo, memoria que nadie lee, estados de UI, cascada, rigor
proporcional, trazabilidad, progressive disclosure— están en
`docs/process/transferable-patterns.md`, **cada uno con su columna "Does not
apply"**, que es la mitad que se pierde al resumirlos.

## 108. El informe de aprobación, y la razón del rechazo que se tiraba

Extraído de §78. La taxonomía dice **quién** aprueba; esto es **con qué** aprueba, que era el
hueco real.

El canon dice que una tarea de aprobación debe presentar **qué se hizo · por qué ·
qué puede salir mal · y controles simples**. SiSaaS presentaba lo primero y nada
más, repartido en tres superficies: el checklist en un archivo, los documentos
generados en otra ventana, y el comando de memoria.

`sisaas gate review` las junta. Tres decisiones de diseño valen más que la lista
de lo que imprime:

- **Un documento que existe pero está casi vacío se marca.** "Existe y está vacío"
  es el modo de fallo que un tilde en un checklist nunca detecta.
- **Dice qué se rompe aguas abajo si el gate está mal**, desde el mapa real de
  dependencias (§75). Aprobar mal la Phase 3 obliga a rehacer seis fases, y el
  comando lo dice con esas palabras en vez de dejarlo implícito.
- **Tres marcas, tres glifos.** `[ ]`, `[~]` y `[x]` se renderizaban con dos símbolos, así que
  *"evaluado y dejado sin cumplir a propósito, con su razón al lado"* se leía idéntico a
  *"nadie miró"* — la distinción borrada justo en el momento en que un humano decide si firma.

**La razón del rechazo.** `gate reject --reason` era un `requiredOption`: obligaba a escribirla, la
imprimía y **no la guardaba en ningún lado**. El gate volvía a `pending`, o sea
indistinguible de uno que nadie miró.

Lo único que el canon dice que hay que conservar de una decisión de supervisión
—**por qué se rechazó**— era justo lo único que se perdía. Y dejaba a `ss-learn`
ciego a los rechazos: veía gates aprobados sin saber cuáles costaron tres
intentos.

Ahora: estado `needs_revision` (que ya existía en el tipo y nunca se usaba),
entrada en `correction_log` con categoría `gate-rejection` —mismo patrón que
`retro` (§58): convive con las correcciones cualitativas pero es filtrable— y
línea en `progress/history.md`. A partir del segundo rechazo del mismo gate, el
comando avisa:

> *Un gate que vuelve una y otra vez suele ser un problema aguas arriba de él.*

**En SiSaaS:** `cli/src/commands/gate.ts` (`review` · `reject`).

## 109. TUI — evaluado y descartado

> **Reabierto el 2026-12-08 por §183** — una interfaz por harness (panel local y servidor MCP).
> Se conserva el criterio de acá: la interfaz no tiene lógica propia. Lo que cambió fue el usuario.

Extraído de §78, donde nació como respuesta candidata al informe de aprobación.

Una **interfaz interactiva de terminal** (una pantalla persistente que se navega
con el teclado, tipo `lazygit` o `k9s`) se consideró para reemplazar los comandos
sueltos. **No.** Tres razones:

- **La interfaz interactiva ya es Claude Code.** Un TUI sería una segunda
  superficie compitiendo con la que el founder ya usa.
- De los 18 comandos, **la mayoría los invoca un agente**, no una persona:
  `receipt seal`, `retro`, `perf-baseline`, `doc-drift`, `check`, `trace`. Un TUI
  no tendría a quién servir en esos.
- Un TUI tiene que interpretar la lógica de fases y gates para pintarla: **un
  segundo lugar donde vive esa lógica**, que es el patrón de deriva silenciosa de
  §69 — el defecto que ya costó cuatro veces.

La necesidad legítima detrás del TUI era **ver el estado para decidir**, y eso lo
resuelve `gate review` (§108) sin dependencias nuevas y sin duplicar semántica: lee el
mismo `state.json` y el mismo `CHECKPOINTS.md`.

## 110. `check-mcp-contract` — dos direcciones, dos severidades

Extraído de §79, que documenta la deriva. Esto es el verificador.

```
declarado y no definido   →  exit 1   un agente depende de algo que nadie puede arrancar
definido y no declarado   →  warning  un servidor ocupando lugar que nada llama
```

La asimetría es deliberada. Lo segundo no es incorrecto: **cuesta calidad de
elección de herramienta, no corrección.**

Hereda dos lecciones del checker de skills: salta las líneas `>` (prosa que
nombra un servidor no es declararlo — y el checker atrapó exactamente eso en el
párrafo que se escribió para explicarlo), y **un script, dos layouts** — el mismo
archivo corre en el repo y en un proyecto generado, en vez de dos copias que
derivan.

### La lista se deriva del config, no se repite

El checker tenía los servidores hardcodeados. Eso significaba que agregar uno
exigía editar dos archivos — y el que se olvida es el checker, **que entonces
reporta un contrato limpio que nunca verificó**. Poner la deriva silenciosa
adentro de la herramienta hecha para detectarla habría sido el lugar más
divertido para dejarla.

Ahora `collectServers()` la deriva de `sisaas-mcps.json`; los nombres genéricos
(`github`, `supabase`) llevan `"_match": "strict"` y solo cuentan en una fila de
tabla, como `Name MCP`, o en un code span.

### La prueba de que sirve

Mientras se construía, el checker atrapó **tres errores del que lo estaba
escribiendo**: nombrar un servidor removido en el párrafo redactado *para explicar
el checker*, poner una nota de MCPs dentro de "Skills to activate" —donde el
checker de *skills* la leyó como dependencia inexistente—, y declarar un servidor
para dos fases cuando solo una lo usa, que es el `_phases` aspiracional cometido
mientras se documentaba que no se hace.

Las tres eran invisibles leyendo. **Una guarda que solo atrapa los errores de otros
no está probada** — el detalle de cada una está en `docs/ROADMAP.md`.

## 111. MCPs considerados y no adoptados

Extraído de §79. Se registran para no re-evaluarlos cada seis meses — un rechazo sin registro
se vuelve a discutir, y la segunda discusión no tiene la evidencia de la primera.

- **Chrome DevTools** (Phase 12) — mide exactamente LCP/CLS/INP, que es lo que
  `perf-baseline` guarda. **No:** Playwright ya está activo en esa fase y puede
  medirlos; un segundo servidor que maneja navegador agrega ambigüedad de
  selección para una capacidad ya presente (§90).
- **Notion** (Phase 15) — el handoff sugiere compartir por Notion. **No:** el
  artefacto es Markdown por diseño y pegarlo es una acción humana única al final.
- **Linear/Jira** (Phase 5) — **no, y es de principio:** `backlog.md` +
  `feature_list.json` son la fuente única. Sincronizar con un tracker externo crea
  la segunda copia editable que ya costó cuatro veces (§69). Exportar en el
  handoff, nunca sincronizar.

## 112. `sisaas facts` — los valores que viajan entre los documentos

**Qué es.** Un registro estructurado —`facts.json`, en la raíz del proyecto— donde cada cifra
load-bearing tiene **valor · tipo (`kind`) · unidad · fase dueña · grado de evidencia · de qué se
derivó**. `facts set` la registra en el momento en que una fase la falla, `facts list` la muestra en
orden de fase, y `facts verify` cruza el registro contra sí mismo y contra cada documento que lo cita.

**La dirección es el diseño entero, no un detalle.** El registro es **autoritativo** y los documentos
lo **citan**; nunca al revés. Un registro que espeja lo que dicen los documentos es una segunda copia
de cada número que alguien tiene que mantener verdadera a mano, y la primera vez que se olvida está
mal **en la dirección que se lee como bien**. Por eso `verify` no sincroniza nunca: reporta la
divergencia, y el arreglo es corregir el documento o correr `facts set` porque la cifra genuinamente
cambió. Es M7 —una fuente, destinos generados— aplicada a lo único a lo que nunca se había aplicado:
**los números**. Con su corolario: **el registro manda sobre el valor, el documento manda sobre el
argumento** — `facts.json` sabe que el precio es 614 AUD y no sabe por qué.

**El defecto que lo hizo necesario, y es uno solo detrás de siete hallazgos.** El harness verifica
documentos (`gate verify` los re-hashea, §76) y verifica código (receipts, mutation), y **nunca
verificó los valores que se mueven de unos a otros**. Cada cifra vivía como prosa adentro de un
markdown y cada consumidor la re-tipeaba. Los siete son el mismo hueco: una contribución de
US$380,02 aterrizando en un slot de precio · `viability_score` sin arista a lo que midió · "diez
documentos" contra once · `mvp_backlog_frozen` incomparable contra el backlog real · cuatro
documentos que todos citan y ningún gate firma · un break-even de un corte descartado · un total de
horas anterior al freeze. **Que una causa explique siete síntomas es la evidencia de que el hueco era
estructural** y no una anécdota de un run.

**Tres verificaciones, y la tercera no existía antes:**

- **Staleness** — una cifra cuyo `derived_from` se movió después de que ella se registró. Es
  `viabilityScoreAge()` **generalizado, no re-inventado**: el `computedAt` pasa a ser el timestamp
  propio del fact (así la respuesta deja de depender de que un gate esté firmado), `correctionsSince`
  usa el mismo `correctionsAfter()` compartido, y `gateReopened` se pregunta sobre la fase dueña. Y
  gana la arista que el original no podía tener porque `viability_score` no tenía `derived_from`: **un
  input registrado *después* del fact que lo consume.** Eso no es heurística, es un orden probable
  desde el registro solo — por eso es error, mientras las correcciones quedan en warning.
- **Deriva del valor citado** — un documento que afirma otro número para una cifra que nombra.
- **El `kind`** — un documento que declara un tipo distinto del que el registro le da. Solo es
  expresable donde un consumidor **declara qué cree que es** el número: la columna `Kind` de la tabla
  de load-bearing figures del `## Brief`, que es un bloque compartido en once agentes (§99). El check
  nació el mismo día que la columna que lo hace posible; sin ella no había nada que contradecir.

**Cómo puede fallar.** Cinco formas, y todas reportan limpio:

- **Por vacuidad, que es la más probable.** Sin `facts.json` no hay nada contra qué verificar, y el
  comando **lo dice en vez de pasar**: un proyecto sin registro no está sano, está exactamente en el
  estado que el registro existe para dejar. La cobertura tiene el mismo agujero un nivel más arriba —
  **una cifra que nadie registró no es una cifra verificada**, y nada mide qué fracción de las cifras
  del proyecto entró al registro. Es opt-in, y su omisión es silenciosa.
- **La prosa no carga tipo, y eso está impreso en la salida en vez de tapado.** Un número en una
  oración solo se puede contradecir por valor. El chequeo de `kind` alcanza únicamente las tablas del
  Brief, o sea que **la falla original —una contribución viajando como precio dentro de un párrafo—
  sigue siendo invisible** salvo que el consumidor la tabule. Prevención donde hay declaración,
  detección en ningún otro lado.
- **Compara solo lo que nombra al fact.** Una cita se compara cuando la fila o la línea lo nombra por
  id, label o alias; un documento que dice el número **sin nombrar la cifra** pasa entero. La
  alternativa —todo número contra todo fact— es un muro de coincidencias, y un control que grita lobo
  se apaga (§83). El falso negativo se eligió a propósito por encima del falso positivo, y conviene
  saber cuál se compró.
- **Reporta cuando *ningún* valor de la línea coincide, no cuando alguno difiere.** Una celda que dice
  `US$364,86 (91,4%)` o `Cut B · 103 stories · 684h` lleva varias cifras a propósito, y exigir que
  todas coincidan marcaría cada documento correcto del proyecto. El precio es que basta una para
  callar el hallazgo: la fila donde el número correcto convive con el equivocado pasa.
- **La unidad decide qué cuenta como número.** El reconocimiento es una tabla de patrones (`A$`,
  `US$`, `684h`, `12 %`) y una unidad desconocida cae al fallback "número seguido de su palabra".
  Escribir la misma cifra en una notación que la tabla no conoce la saca de la comparación sin ruido,
  y las unidades vacías (un conteo pelado) se saltean en prosa por completo — porque ahí todo número
  sería candidato.

**En SiSaaS:** `cli/src/lib/facts.ts` (el registro, la detección de citas y `verifyFacts`),
`cli/src/commands/facts.ts`. Vive en `facts.json` y **no** dentro de `state.json` por la razón de M4:
ese archivo lo re-escriben los hooks después de cada tool call y cada comando que toca un gate, así
que un fact registrado mientras un hook lo tiene en memoria desaparece en la próxima escritura del
hook. Se escribe con temp-then-move: es el único artefacto que no se puede reconstruir desde los
documentos, que es lo que significa "autoritativo".

## 113. `sisaas cost` — medir sin decidir es instrumentar, no aprender

**Qué es.** Un baseline de tokens por fase en `state.token_baseline` y una comparación contra lo
medido: `sisaas cost` imprime usado · baseline · ratio por fase, y `sisaas status` muestra el mismo
ratio sin que haya que pedirlo. Avisa a partir de **1,5×** y **nunca bloquea**. Los baselines vienen
sembrados con los del harness —medidos en otro proyecto, y la salida lo dice fila por fila— y se
reemplazan por los propios con `--from-measured` o `--set-baseline <fase> --tokens <n>`.

**El defecto que lo hizo necesario.** `track-token-usage.js` mide tokens por fase desde el Sprint 9A y
`status` los muestra desde entonces. **Ningún mecanismo decidía con el número.** Viability tiene
umbral (≥75), mutation tiene 80%, `rigor` tiene niveles; el costo no tenía ni umbral ni baseline ni
alerta, así que **una fase costando el doble se veía idéntica a una costando lo de siempre**. Es M1
textual —*instrumentar no es aprender*— y es la queja que originó el Sprint 17: la regresión que lo
motivó se encontró **midiendo a mano**, que es el único método que deja un instrumento sin comparación.

**Por qué avisa y no bloquea.** Una fase legítimamente cuesta más cuando hace más — una que re-corrió
después de una corrección paga dos veces la misma lectura. Lo que no puede ser es **pasar
inadvertida**. Un control que frena el trabajo por un número que nadie acordó se termina removiendo en
vez de obedeciendo (§83), así que el aviso viene con la salida honesta al lado: si el costo nuevo es el
real, adoptalo como baseline y que el próximo se compare contra la verdad.

**Cómo puede fallar.** Cuatro formas:

- **Un baseline es el número de otro proyecto hasta que alguien lo adopta.** Los defaults se midieron
  en un run con un core, un rigor y un alcance concretos. Contra otro proyecto el ratio mide la
  diferencia entre dos proyectos y se lee como una regresión — o al revés: un proyecto grande queda
  cómodamente "bajo baseline" porque el baseline es de uno más grande todavía. Por eso existe
  `--from-measured` y por eso la salida marca cuáles siguen siendo el default del harness.
- **La fila peligrosa es la que no tiene ratio.** Una fase sin baseline imprime `no baseline` en vez de
  omitirse, y eso es deliberado: **la fase nueva es justamente la que nadie midió**, y si la ausencia
  no se ve, la única fase sin control es la única que no se estaba mirando.
- **Compara tokens, no trabajo.** El ratio no sabe si la fase produjo más. `legal` gastó 42% menos
  tokens con **más del doble de tool calls** — la firma de Brief-first: muchas lecturas chicas y
  dirigidas en vez de pocas de archivos enteros. Un ratio a la baja puede ser una fase que leyó menos
  **y también entendió menos**, y nada acá distingue las dos.
- **Mide lo que el hook atribuyó.** El uso llega de `track-token-usage.js`; lo que caiga bajo una clave
  que no resuelve a ninguna fase se imprime como **no atribuible** en vez de sumarse en silencio. Pero
  un hook que no corrió no deja hueco visible: **una fase que no gastó nada y una fase que nadie midió
  se ven igual**, que es la forma §66 aplicada al instrumento mismo.

**En SiSaaS:** `cli/src/lib/cost.ts`, `cli/src/commands/cost.ts`, `DEFAULT_TOKEN_BASELINE` y
`COST_WARN_RATIO` en `cli/src/lib/state.ts`, `hooks/track-token-usage.js`.

## 114. Los evals no corren como gate de CI — la decisión y su disparador

**La decisión: no se cablean, y se registra por qué.** Los dos sets de evals que existen
—`ss-harness-apply` y `ss-solution-design`, en los directorios `ss-*-workspace/`— **no** se
suman a CI. Un diferimiento sin disparador es un deseo (M13), así que abajo van los eventos
observables que lo revierten.

**Qué son hoy, y es la mitad de la razón.** No son un runner: son el **registro** de una
corrida de `skill-creator` — prompt, assertions, transcripts y gradings, `with_skill` contra
`without_skill`. Miden, y bien: +0,69 y +0,73 de pass rate atribuibles a la skill. Pero
**ejecutar un eval lo hace un modelo y corregirlo lo hace otro modelo** (LLM-as-judge, §32).
En el repo hay evidencia de que alguien los corrió; no hay nada que los corra.

**Tres razones, y la segunda es la estructural:**

1. **La varianza no admite umbral.** 88% ± 25% de pass rate con n=3. Un gate con cualquier
   corte cambia de color por ruido, y **un control que grita lobo se apaga** (§83). El umbral
   no puede escribirse antes que la medición estable exista.
2. **Falta la separación entre el harness que mide y la skill medida, y ya cobró.** Las
   assertions citan el **vocabulario interno** de lo que miden: `Block 5`, `Block 7`,
   `Block 9 = Full`, `Tier 0`, "no genera `requirements.md`". Eso es un test de
   implementación, y muere en la próxima refactorización de lo que mide. **Ya falló una vez y
   está escrito en el propio benchmark**: un eval marcó fallo porque la skill contestó `Lite`
   donde la assertion esperaba `Full`, y la nota concluye que el desacuerdo era **del eval**.
   La separación no es de carpetas: es que las assertions describan **comportamiento
   observable por quien llama**, no nombres que la skill eligió para sus propias secciones.
3. **Tres assertions ya no discriminan** — pasan idénticas con y sin skill, porque el baseline
   nunca hace lo que prohíben. Un eval que ambas configuraciones aprueban mide cero y suma
   verde, que es el paso de CI que no podía fallar (§66) con formato de evidencia.

**Y la salida intermedia tentadora es la peor.** Correrlos en CI **sin** bloquear parece la
opción prudente y es §113 textual: un job que cuesta API key y tokens por PR, produce un
número que ninguna decisión consume, y nadie lee después de la segunda semana. Instrumentar
no es aprender — no se agrega un instrumento nuevo sabiendo de antemano que no habrá lector.

**Los disparadores, en orden. El primero manda:**

- **Una edición de skill que cambia el comportamiento y nadie lo nota hasta que llega a un
  proyecto.** Es exactamente la falla que el gate previene, y **todavía no ocurrió ninguna
  vez**: mientras no ocurra, el gate es un costo cierto contra un beneficio hipotético. La
  primera vez que ocurra, deja de serlo.
- **Las assertions reescritas en términos del llamador** — sin `Block N`, sin `Tier N`, sin
  nombres de archivos internos. Con eso hecho, cablear es mecánico y la razón 2 desaparece.
- **La desviación de `with_skill` por debajo de ~10 puntos con n≥5.** Es el número que hace
  que un umbral discrimine, y se mide sin cablear nada.

**Lo que protege mientras tanto, y por qué no alcanza.** Los ocho checks deterministas
(§97–§100, §110) atrapan lo que se puede ver leyendo y ejecutando el CLI. Ninguno mide
**calidad de output**, que es lo único que un eval mide — por eso este item se difiere y no
se cierra.

**En SiSaaS:** `ss-harness-apply-workspace/`, `ss-harness-scope-workspace/`,
`.github/workflows/harness-checks.yml` (los checks del repo),
`template/.github/workflows/sisaas-gates.yml` (los del proyecto generado).


## 115. `check-duplication` — el inverso de `check-shared-blocks`

**Qué verifica.** Bloques casi idénticos de cinco líneas o más que viven en **dos archivos donde
ninguno declara al otro como fuente**, a lo ancho de `agents/`, `docs/`, `template/` y `skills/`.
Los bloques que `check-shared-blocks` ya gobierna se excluyen leyendo su lista, no re-declarándola.

**El defecto que lo hizo necesario.** §99 verifica que lo que **debe** ser idéntico lo siga siendo.
Nada verificaba lo contrario, y esa es la duplicación peligrosa: **la que nadie sabe que existe**.
El caso: `template/docs/process/cores/hardware.md` cargaba una tabla ponderada de criterios que
había derivado de la de `agents/ss-viability.md` — una escrita solo para electrónica, la otra
neutral de familia cubriendo alimentos, cosmética y textil. Dos casas para un hecho, ningún
comparador, y se descubrió **solo porque alguien movió el contenido**. Misma clase que las dos
listas de copia que shipearon un proyecto sin `HANDOFF.md`.

**Cómo puede fallar.** De cuatro maneras, y la primera es la que mata la herramienta:

1. **Gritando lobo.** Un check ruidoso se apaga, y entonces el sistema está peor que antes porque
   cree tener una verificación que ya no corre (M8). El umbral se calibró para señal, no para
   cobertura: **≥5 líneas sustantivas · ≥240 chars · ≥55% de similitud**.
2. **El umbral al revés.** 0,55 y no 0,65 por una razón contraintuitiva: **un par que ya derivó
   puntúa más bajo**. Una tabla de siete filas con dos cambiadas —el defecto histórico exacto—
   puntúa 0,55, así que un umbral estricto reportaba las copias sanas y perdía la enferma.
3. **Una familia contada como muchos pares.** Once copias del mismo bloque son 53 pares y **un solo
   hallazgo**; sin clustering el reporte entierra la señal en su propia aritmética.
4. **La cita que silencia de más.** La detección de "uno cita al otro" comparaba el basename pelado,
   así que las palabras `hardware` y `concept` en prosa cualquiera silenciaban justamente el par que
   el check existe para encontrar. Se ancla en la extensión.

## 116. La fuga de persona — una instrucción que se volvió un paso de `gate review`

**Qué verifica.** Que la línea de persona de un agente —*"**Diego — Arquitecto.** «Traduzco la
estrategia en decisiones técnicas»"*— no aparezca **dentro de un documento del proyecto**. Corre
como paso de `gate review`, contra el `.claude/agents/` **pinneado del proyecto** y no contra el
roster del harness: un agente renombrado se perdería, y uno ausente se inventaría.

**El defecto que lo hizo necesario.** La persona orienta a quien te está hablando; en un documento
es **la fábrica asomando por el producto** (§69). Se filtró a dos documentos de un proyecto real,
uno de ellos `/example/architecture`, que **se publica a clientes**: un lector de afuera se encontró
una persona en español en medio de un entregable. El arreglo del 2026-08-11 fue una frase en 22
agentes diciendo que no. Eso es §66 del lado equivocado — una instrucción que un agente puede
ignorar sin que nada falle.

**Cómo puede fallar.**

- **Comparando strings.** La fuga real estaba **reflowada** a otra forma (`> Diego (Arquitecto): "…"`).
  Un compare exacto la habría declarado limpia. Se matchea por prefijo de cita normalizado en
  espacios, o por nombre+rol dentro de una ventana corta.
- **Perdiendo las traducciones.** Al cablearlo aparecieron **seis fugas donde se conocía una**, y
  **cinco eran la persona traducida al inglés** — solo la firma de atribución las atrapa.
- **Reportándose a sí mismo.** `HANDOFF.md` y `CHECKPOINTS.md` se excluyen: el HANDOFF real lleva un
  *hallazgo sobre* esta fuga, y citarlo sería el check reportando su propio papeleo.
- **Nombre solo.** Un nombre de pila suelto no matchea a propósito. Un documento puede nombrar
  legítimamente a una persona; lo que no puede es citar su línea de presentación.


## 117. Una sola copia ejecutable, y un sello de versión en vez de veinticuatro copias

**El estado anterior.** Los 24 agentes de fase existían **dos veces**: en el plugin instalado
(`~/.claude/skills/sisaas/agents/`, invocados `sisaas:ss-backlog`) y copiados dentro de cada
proyecto (`.claude/agents/`, 476 KB, invocados `ss-backlog` sin prefijo). **Las dos copias eran
ejecutables y nada declaraba cuál corría** — `ss-leader` decía sólo *"invocá el agente de fase
con el nombre que le corresponde"*.

**Por qué existía la copia, y por qué no cumplía.** Estaba para hacer reproducible una corrida:
el proyecto guarda los agentes con los que corrió. Pero **copiar archivos no reproduce nada si
nadie garantiza que son los que se ejecutan**, y no lo eran: en el run del 2026-08-11 el
orquestador invocó los del plugin de punta a punta, así que los 476 KB del proyecto no
participaron en una sola fase y quedaron viejos respecto de los que sí corrieron.

**Lo que sí reproduce una corrida es un sello de versión.** `state.json` registra la versión del
harness con la que se creó el proyecto, y **cada entrada de `gate_log` registra la versión que
produjo esa firma** — por gate y no por proyecto, porque un run que se actualiza a mitad de
camino abarca dos versiones, que es exactamente lo que pasó ese día. Repetir una corrida es
instalar esa versión, no desempolvar una copia.

**La forma general, que es la misma que §69.** Un artefacto duplicado "por las dudas" no
conserva nada: **crea una segunda respuesta a una pregunta que sólo admite una.** Y cuando las
dos respuestas son ejecutables, la ambigüedad no se nota — ninguna falla, producen resultados
distintos. La versión es un dato; el dato no deriva.

**⚠ Cómo puede fallar.**

- **Refrescando la copia muerta.** `upgrade` mantenía al día los 24 archivos que nadie ejecuta,
  lo que hacía que la mitad obsoleta **pareciera mantenida** — peor que dejarla visiblemente
  vieja. Dejó de tocarla, y avisa que está ahí.
- **Un check que resuelve el roster y no encuentra ninguno.** Dos checks lo buscaban sólo en el
  repo o en el proyecto: en un proyecto nuevo salían con *"No agents directory found"*. El
  arreglo consultó también el plugin. **Un check que no encuentra roster y sale 1 es honesto;
  uno que encuentra un roster vacío y reporta limpio es la dirección en la que un control nunca
  debe fallar.**
- **Leyendo la versión de la fuente equivocada.** Se lee de `.claude-plugin/plugin.json`, no de
  `cli/package.json`: lo versionado es el **plugin** —la copia ejecutable—, no el build del CLI.
  Los dos archivos declaran el mismo nombre de paquete con versiones distintas, así que buscar
  por nombre toma el equivocado.
- **Y lo que el sello no dice.** Registra con qué versión se firmó, no que esa versión siga
  siendo instalable. Un sello sobre una versión que ya nadie puede instalar es un recibo, no
  una reproducción.


## 118. Una cifra correcta en su origen y equivocada en su consumidor — el alcance

**El hermano de §112.** Ahí una cifra cambiaba de **tipo** en tránsito (una contribución
llegando a un slot de precio). Acá cambia de **alcance**: nadie la altera, nadie se equivoca
al calcularla, y la decisión que se toma con ella es sobre otra cosa que la que midió.

**El caso, medido.** Una fase legal publicó el costo de compliance de su etapa —
US$9.200–21.000— porque nada le pidió dos cifras. La fase de viabilidad puntuó **el MVP**
contra ese número y devolvió 45, razonando *"684 horas más esa factura no es un
experimento"*. **El número del MVP ya existía**, en la celda de mitigación de un registro de
riesgos: **US$2.600–5.600 son los que genuinamente no pueden esperar antes de la primera
venta**, contra US$6.173 de caja neta del primer año. **Pagable.** El programa completo no lo
era; el mínimo inevitable sí.

Nadie mintió. La cifra era correcta donde se produjo y falsa donde se usó.

**Por qué es más difícil de ver que un cambio de tipo.** Un precio donde va una contribución
suele chocar con algo — una unidad, un orden de magnitud, un lector que lo nota. **Una cifra
del alcance equivocado es plausible por construcción**: mide algo real, del mismo dominio,
con la misma unidad y un valor razonable. Lo único que está mal es *de qué* es.

### Las tres reglas, y las dos últimas son las que fallan sin ellas

1. **Todo output que lleve costo, esfuerzo, obligación o alcance se emite en las dos escalas**
   —el objeto completo y el corte reducido—, cada una etiquetada.
2. **Una cifra sola no es un default a la escala mayor.** Si solo aplica una, se dice cuál y
   por qué: **un número sin etiqueta se lee como la escala que el consumidor necesitaba**, y
   el consumidor casi nunca sabe que está eligiendo.
3. **El alcance no es una resta.** El costo del corte no es el del total menos lo recortado:
   **algunas obligaciones vienen de la actividad, no del tamaño** — vender exige términos,
   reembolso y privacidad con un producto de la mitad de features. Recortar features no las
   toca. Lo mismo con infraestructura, esfuerzo y riesgo.

### ⚠ Cómo puede fallar

- **La escala faltante se rellena en silencio.** El consumidor tiene una decisión que tomar y
  un solo número; sin una regla explícita lo usa. La forma correcta es que **la ausencia sea
  un hallazgo que nombra a la fase que la debe**, no un hueco que el consumidor tapa.
- **Se emiten dos escalas por resta**, que satisface la letra de la regla y reproduce el
  error con más pasos.
- **Y la más silenciosa: el número correcto existe y nadie lo busca.** Acá estaba escrito, en
  el mismo proyecto, en un documento que la fase consumidora había leído. Estaba en una celda
  de mitigación en vez de en un Brief — **una cifra que decide algo y no aparece donde se
  buscan las cifras es una cifra que no existe** para quien decide.

## 119. Un nivel que no construye, y la guarda que lo hace cierto

> Extraído de §68 el 2026-08-12: es un concepto propio —**un tier cuyo límite es una guarda y no una nota**— y §68 quedaba sosteniendo cuatro.

`reduced` entrega **una definición, una arquitectura, un design system y un backlog**, y para.
`viability` no corrió, así que nadie puntuó si vale la pena construirlo; `legal` no corrió, así
que nadie miró la exposición. No son huecos del registro: **son el nivel**.

Sin nada más, ese nivel quedaba bloqueado **por accidente** —sin fase `viability` no hay score— y
un accidente no es un control: es silencioso, da la razón equivocada y desaparece en cuanto
cambia algo que no tenía nada que ver. Así que `hooks/check-transition-gate.js` lee
`rigor === 'reduced'` y rechaza **toda** escritura de código en ese proyecto, **antes** de mirar
el estado del gate: que este nivel no construya es una propiedad del *nivel*, no de una firma, y
una firma no puede levantarla.

**No hay flag de bypass, a propósito.** La salida es hacer verdadera la afirmación en vez de
saltearla: subir `rigor` en `state.json` y correr las fases que faltan
(`sisaas gate reject --phase <name>` devuelve al ruedo una `skipped`). El hook imprime esos pasos.

## 120. El piso humano se movió — la decisión, y el disenso registrado al lado

> Extraído de §68 el 2026-08-12. Vive aparte porque **el piso y el rigor son ejes distintos**: uno dice cuánto proceso corre, el otro quién firma. Tenerlos en una sección fue lo que hizo que una decisión sobre fases se leyera como una sobre gates.

`ALWAYS_HUMAN_GATES` pasó de `legal · viability · transition` a **`definition` · `refinement` ·
`transition`**.

**La decisión, como la tomó el founder.** El piso se pone donde un error **cascadea más lejos**,
no donde suena más fuerte. `definition` alimenta **seis** fases —es el diagrama con el que abre
esta misma sección: TAM → pricing → tiers → GTM → viability— así que corregirla tarde no es
aplicar un diff, es **rehacer cuatro fases**. `refinement` es donde aterriza todo fallo: decide
cuál de dos documentos que se contradicen tiene razón, y congela el backlog del que construye
todo lo que sigue. Poner ahí las paradas obligatorias hace que la cascada se corra a mano en los
dos momentos que de verdad deciden el proyecto, y saca paradas forzadas que no estaban comprando
atención donde importaba.

**La disidencia, registrada porque no fue respondida.** El piso nunca fue sobre apalancamiento:
era sobre **irreversibilidad**.

- **`legal`.** La exposición legal no se revierte con un commit, y **no escala con el tamaño del
  proyecto**. Esa excepción exacta se intentó escribir el 2026-08-10 —cuando `light` omitía
  `legal`— y **no se pudo**: *"este proyecto es chico"* no es un argumento (§103). Sacar `legal`
  del piso deja a ese gate sin la única regla que impedía firmarlo sin un humano.
- **`viability`.** Quien decide seguir o parar no puede ser quien produjo el argumento para
  seguir. Un agente puntuando su propia investigación y después firmando el score no es un gate;
  es un trámite. Eso era, palabra por palabra, la razón que imprimía el CLI al rechazarlo.

**El alcance del cambio, dicho con precisión.** `ALWAYS_HUMAN_GATES` **solo obliga en
`gate_mode: auto`**. Bajo `supervised` —el default— un humano firma todos los gates, incluidos
`legal` y `viability`. El piso es lo que sobrevive cuando alguien se mueve del default, no la
lista de gates que un humano llega a ver.

> ⚠️ **La afirmación de imposibilidad de este párrafo era falsa hasta el 2026-08-13 — ver §124.**
> El hook existía y se salteaba con un `cd`. Corregido; la frase es cierta ahora.

**`transition` no se tocó y nunca estuvo en discusión.** No es una fase: es el borde entre los
dos harnesses y la **única guarda de este sistema que se hace cumplir físicamente**
(`hooks/check-transition-gate.js`, exit 2 sobre un Write). *"Es imposible escribir código antes
de validar"* sigue siendo literalmente cierto porque esa entrada sigue en la lista — y esa frase
es central para poder auditar el trabajo del harness.

**Las dos entradas nuevas corren en los tres niveles, a propósito.** `definition` y `refinement`
están en `reduced`, `light` y `full`. Es §103 aplicado antes de que haga falta:
`scripts/check-doctrine-sync.js` compara `ALWAYS_HUMAN_GATES` contra `RIGOR_PHASES` y sale 1 si
algún nivel omite una fase del piso, así que la regla que en 2026-08-10 vivía solo en prosa —y
por eso se violó— ahora es un check.

---
