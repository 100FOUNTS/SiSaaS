# SiSaaS — Roadmap

> Historial de cambios del harness. Los pendientes están en `PENDING.md` y las
> lecciones de ingeniería en `docs/CATEDRA.md`.

## Índice — Sprints 15–28 (última tanda: 2026-11-18)

- **15** — Fases identificadas por nombre, no por número (las dos mitades del rename)
- **16** — El pass de verificación por ejecución (cierre de la lista PENDING original)
- **17** — La revisión 80/20 desde adentro (PENDING item 5 ejecutado: 7 reviewers + 6 fixers)
- **18** — El pass de cableado (~55 hallazgos del 2026-08-10/11)
- [**19**](#sprint-19--validación-de-los-gates-y-el-cableado) — Validación de los gates y el cableado
- **20** — La auditoría externa completa y el primer CI verde de la historia (2026-08-22)
- **21** — La lista 3 completa: la deuda editorial se paga, y aparecen dos lógicas vivas más (2026-08-23)
- **22** — Layout v2: la raíz es de los entregables (2026-08-26)
- **23** — Revisión basada en el diff y protección de secretos (2026-10-04)
- **24** — Cerrar lo que el 23 dejó abierto: un hook una vez, riesgo calibrado contra lo real, cero rechazos sin salida (2026-10-05)
- **25** — Búsqueda de memoria, saneamiento y detección de conflictos (2026-11-17)

- **26** — Actualizaciones, memoria y pruebas en macOS (2026-11-17)

- **27** — Límites de guards: cierres parciales, captura concurrente y recuperación tras muerte abrupta (2026-11-18)

- **28** — El aprendizaje cierra con evidencia y la corrección empieza por su causa (2026-11-18)

## Alcance actual vs post-plan

| Producto / caso de uso                    | HOY             | POST-PLAN                                 |
| ----------------------------------------- | --------------- | ----------------------------------------- |
| SaaS B2C / B2B / B2G                      | ✅               | ✅                                         |
| Web app                                   | ✅               | ✅                                         |
| Marketing site / landing page             | ✅               | ✅                                         |
| Mobile app iOS/Android                    | ✅               | ✅                                         |
| API / Backend                             | ✅               | ✅                                         |
| Internal tool                             | ✅               | ✅                                         |
| Content platform                          | ✅               | ✅                                         |
| Dashboard analítico                       | ✅               | ✅                                         |
| Admin panel / backoffice                  | ✅               | ✅                                         |
| Portal de clientes                        | ✅               | ✅                                         |
| RAG / Knowledge base                      | ⚠️ posible       | ✅ skill dedicado                          |
| AI chatbot / atención al cliente          | ⚠️ posible       | ✅ skill dedicado                          |
| ERP con Odoo                              | ⚠️ sin arquetipo | ✅ arquetipo nativo                        |
| Workflow automation (n8n)                 | ⚠️ sin arquetipo | ✅ arquetipo nativo                        |
| E-commerce                                | ❌               | ✅ arquetipo nativo                        |
| Agencia / white-label                     | ❌               | ✅ arquetipo + discovery + handoff         |
| IoT / hardware-companion app              | ❌               | ✅ arquetipo nativo                        |
| Legacy / proyecto a medias                | ❌               | ✅ /ss-audit + legacy-modernizer           |
| Brand identity + contenido de lanzamiento | ⚠️ parcial       | ✅ Phase 8 expandida                       |
| Consultoría / discovery de cliente        | ❌               | ✅ /ss-discover                            |
| Pagos LATAM                               | ❌               | ✅ MercadoPago · Wompi · PayU en stacks.md |
| Marketing post-lanzamiento                | ❌               | ✅ /ss-growth                           |
| Tesis con componente de software          | ✅               | ✅                                         |
| Cualquier negocio físico con software     | ✅               | ✅                                         |

**Fuera del scope permanente:**
Firmware / embebido · Desktop apps · Browser extensions · CLIs / librerías ·
Web3 · Operación física del negocio · Hardware físico · Change management

---

## Skills externos — lista definitiva

### Instalar globalmente con `install.sh`

```bash
# n8n
npx skills add czlonkowski/n8n-skills@n8n-workflow-patterns -g -y
npx skills add czlonkowski/n8n-skills@n8n-node-configuration -g -y
npx skills add czlonkowski/n8n-skills@n8n-code-javascript -g -y
npx skills add czlonkowski/n8n-skills@n8n-expression-syntax -g -y

# Odoo 19
npx skills add unclecatvn/agent-skills@odoo-19 -g -y
npx skills add mindrally/skills@odoo-development -g -y

# Python / Go
npx skills add mindrally/skills@fastapi-python -g -y
npx skills add manutej/luxor-claude-marketplace@golang-backend-development -g -y

# RAG / AI
npx skills add sickn33/antigravity-awesome-skills@rag-implementation -g -y

# Pagos
npx skills add claude-office-skills/skills@stripe-payments -g -y

# DevOps
npx skills add jeffallan/claude-skills@devops-engineer -g -y

# Legacy / proyectos existentes
npx skills add jeffallan/claude-skills@legacy-modernizer -g -y

# Process mapping (base del discovery)
npx skills add aj-geddes/useful-ai-prompts@process-mapping -g -y

# IoT
npx skills add actionbook/rust-skills@domain-iot -g -y

# Marketing y marca
npx skills add travisjneuman/.claude@brand-identity -g -y
npx skills add kostja94/marketing-skills@copywriting -g -y
npx skills add kostja94/marketing-skills@meta-ads -g -y
npx skills add kostja94/marketing-skills@google-ads -g -y
npx skills add kostja94/marketing-skills@public-relations -g -y
npx skills add deanpeters/product-manager-skills@press-release -g -y
npx skills add jk-0001/skills@social-media-marketing -g -y
```

### Activar por arquetipo (Phase 0 los instala según Phase 4)

| Arquetipo  | Skills adicionales                                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| E-commerce | `apify/agent-skills@apify-ecommerce`                                                                                 |
| Agencia    | `peterbamuhigire/skills-web-dev@multi-tenant-saas-architecture` · `validkeys/sherpy@business-requirements-interview` |
| IoT        | `wedsamuel1230/arduino-skills@arduino-project-builder` · `alphaonedev/openclaw-graph@embedded-c`                     |
| Consulting | `melodic-software/claude-code-plugins@gap-analysis` · `validkeys/sherpy@business-requirements-interview`             |

---

## Sprint 15 — Fases identificadas por nombre, no por número (2026-08-10)
**Origen:** la reordenación de fases (`legal` antes de `business`, `refinement` antes de
`viability`) hizo que los números mintieran: la secuencia de ejecución leía
`3 → 4 → 4.5 → 7 → 5 → 8 → 6 → 10 → 9`. Doctrina en CATEDRA §94. La spec vivió en
`RENAME-SPEC.md`, absorbida acá el 2026-08-10.
**Estado: DONE, las dos mitades.**

### Por qué renombrar y no renumerar

| | Renumerar | Renombrar |
|---|---|---|
| Esfuerzo | ~1 hora, sin cambios de tipo | ~medio día, 58 touch points |
| Arregla el bug del 4.5 | sí | sí |
| Prosa existente | **se re-apunta en silencio** — "Phase 7 debe rebuild la banda de compliance" pasa a significar Backlog | queda legible; el error del CLI la traduce |
| Próximo reorder | renumerar todo otra vez | gratis |
| **Agregar una fase** | renumerar todo, **o** otro decimal | una línea en `PHASE_ORDER` |

La última fila lo decidió. `4.5` existe *porque* alguien necesitó agregar Design sin
renumerar, y ese decimal es lo que hizo que `parseInt("4.5") === 4` mandara correcciones a
Architecture en vez de Design. **El bug que seguimos custodiando nació de agregar una fase
bajo numeración.**

### Lo hecho

- [x] **Mitad 1 — la identidad ejecutable.** `PhaseId` es un nombre; `LEGACY_NUMBERS` está
  frozen y solo construye el mensaje de traducción (*"phases are named, not numbered · did
  you mean: legal"*); `parsePhaseArg` rechaza números a propósito; `migrateGateKeys`
  traduce estado viejo en lectura sin reescribir el archivo (una key no reconocida se
  conserva — una key suelta se ve, una aprobación perdida no). Los gate keys **son** los
  ids. `TRANSITION_GATE = 'transition'`. Los range checks `phase < 1 || phase > 10` se
  reemplazaron por membresía en `HARNESS_1` y posición en `PHASE_ORDER` — nunca aritmética.
- [x] **Mitad 2 — la identidad almacenada.** 22 archivos de agente renombrados
  (`ss-07-legal.md` → `ss-legal.md`), **362 referencias reescritas en 80 archivos**, más el
  frontmatter `name:` de cada agente — que es contra lo que resuelve `subagent_type`
  (`sisaas:ss-legal`). El orden dejó de ser un efecto secundario del listado del
  directorio: vive solo en `PHASE_ORDER`, y `check-phase-contract.js` obliga a que el
  prerequisito de cada agente concuerde con él.
- [x] **Tres nombres eran decisiones, no derivaciones:** `ss-06-business-docs` →
  **`ss-business`** (el agente escribe varios documentos; la fase es una sola cosa) ·
  `ss-15-handoff` → **`ss-delivery`** (su `PhaseId` se renombró lejos de "Handoff"
  precisamente para no colisionar con `HANDOFF.md`; `ss-handoff` habría re-importado la
  colisión) · `ss-13-seo` → **`ss-seo`**, que es una corrección más que un rename: no es
  una fase, corre dentro de `marketing`, y el `13` que cargaba pertenece a `security`.
- [x] **Una cuarta decisión que nadie había medido:** `ss-architecture` y `ss-backlog` son
  ahora nombre de **un agente y una skill a la vez**. Aceptado deliberadamente: son el
  mismo sujeto (la *fase* y la *técnica*), viven en registros separados alcanzados por
  herramientas distintas, y ningún mecanismo del repo los confunde. La alternativa era
  inventar un nombre nuevo para uno de los dos — que es como una migración adquiere una
  decisión que nadie tomó.
- [x] **Las copias pre-rename siguen resolviendo, a propósito.** `check-mcp-contract` y
  `check-phase-contract` consultan una tabla de alias *antes* que cualquier número — cada
  proyecto existente carga su propio snapshot de `.claude/agents/` con nombres numerados,
  y un check que solo entendiera la forma nueva perdería su sujeto en silencio en todos.
- [x] **`ROADMAP.md`: las 55 citas de archivos numerados se reescribieron, no se
  preservaron** — el valor de una entrada histórica es navegacional, y una ruta que ya no
  resuelve no tiene ninguno. `check-docs.js` sale 1 ante una cita rota, que es el
  mecanismo estando de acuerdo.

### Lecciones que costaron los cuatro intentos

1. **Commit first.** El intento 2 arrancó con 49 archivos sin commitear; volver atrás con
   `git checkout` revirtió los command files más allá de los fixes de la propia sesión, y
   reconstruirlos costó más que el refactor.
2. **`tsc` reportando 1 error puede esconder 57.** Pasó dos veces: un parse error en un
   archivo frena el chequeo de los demás. Arreglar sintaxis, re-correr, *recién entonces*
   leer el conteo.
3. **`current_phase` y `start_phase` de `number` a `PhaseId` es el paso raíz** — la mayoría
   de los errores restantes (range checks, comparaciones, casts) trazaban a esos dos
   campos. Hacerlo primero, no último.
4. **Los casts `as number` escondían nulls sin manejar** — hallazgo genuino, no chore:
   `parsePhaseArg` devuelve `PhaseId | null` y varios call sites nunca lo guardaban; un
   typo en `--phase` habría indexado `state.gates[null]` y leído `undefined` en vez de
   errorear. El rename destapó un bug latente que la numeración ocultaba.
5. Una regex de imports tipo `/import \{([\s\S]*?)\} from '..\/lib\/state'/` empieza a
   matchear en un `import {` **anterior** y se traga las líneas del medio — anclar con
   `lastIndexOf('import {', indexOf("} from '../lib/state'"))`.
6. **Shipeó con cuatro comparaciones ordinales latentes** que solo la ejecución podía ver
   (un `<` numérico que se volvió lexicográfico) — encontradas por `check-cli-smoke` en su
   primera corrida. El detalle está en el Sprint 16.

---

## Sprint 16 — El pass de verificación por ejecución (2026-08-10)
**Origen:** cierre de la lista `PENDING.md` original de la sesión 2026-08-10 (los items
cerrados se movieron acá; la lista quedó solo con lo abierto).
**El patrón, que vale llevar al próximo pass:** cada defecto cerrado acá era **invisible
para un lector y visible para una ejecución** — seis prerequisitos en inglés correcto, dos
insatisfacibles · un paso de CI que no podía fallar · un proyecto shipeando sin el único
archivo que todo agente debe leer primero · cuatro comparaciones que cambiaron de tipo
cuando las fases dejaron de ser números. **Nada se encontró leyendo con más cuidado.** Es
la misma lección de los 5 bugs del Sprint 14 de dogfooding.

### La clase más grande: herramientas que mentían

- [x] **28 — `sisaas init <name>` salía 1 con su propio default.** `--from-phase` era
  `'0'` y `parsePhaseArg` rechaza números a propósito — el comando de entrada del harness,
  sin flags, imprimía el mensaje del rename a alguien que no había tipeado nada. Fix:
  default `preflight`, y el help lista nombres en vez de `0–14`. Ningún check lo vio
  porque los seis leían archivos; `tsc` estaba feliz porque `'0'` es un `string` perfecto.
- [x] **28b — `scripts/check-cli-smoke.js`, en CI.** Ejecuta el CLI compilado contra un
  proyecto descartable y afirma exit codes en seis comandos — incluido `init` sin flags, el
  caso que shipeó roto — y que un `--phase` numérico se rechaza **y se traduce**.
- [x] **29 — Cuatro comparaciones ordinales que el rename dejó atrás.** Encontradas por
  28b en su primera corrida — el argumento a favor de 28b en una línea. La peor:
  `gate approve` con guard `phaseNum < LAST_PHASE`, comparación numérica vuelta
  lexicográfica — `'preflight' < 'growth'` es falso, así que **once de dieciocho fases
  dejaban `current_phase` donde estaba** tras aprobar su gate; las siete que funcionaban
  son las que casualmente ordenan antes de `growth`. Las otras: `phase skip` con el mismo
  guard más "¿esta fase quedó atrás?" decidido alfabéticamente · `--by-agent` en un gate
  siempre-humano imprimía el literal **`undefined`** donde va su razón (keys `phase_07`
  viejas) · `phase list` comparaba contra `transition_harness_2`, que `migrateGateKeys`
  traduce en lectura, así que **el gate que separa los dos harnesses renderizaba `?`**. Lo
  común no es el rename: `phase` y el approve path son los comandos menos ejercitados del
  CLI.
- [x] **16 — La migración de headers de CHECKPOINTS solo había corrido en un proyecto.**
  `gate review` ahora lee ambas formas (`## legal — Legal` y `## Phase 7 — Legal` vía
  `LEGACY_NUMBERS`), tolerante en lectura, sin reescribir el archivo del usuario. Trampa
  encontrada: matchear el número legacy con `\b` tras los dígitos **también matchea dentro
  de `4.5`** — mapeaba Design sobre Architecture, la colisión de tres identidades que el
  rename existía para matar, reintroducida por la migración hecha para sobrevivirlo.
- [x] **31 — El paso de CI que afirmaba el template en sync no podía fallar.**
  `cli/template/` está en `.gitignore` con cero archivos trackeados, así que
  `git diff --quiet -- cli/template` salía 0 con cualquier contenido. Hecho real en vez de
  borrado: genera el bundle en un directorio prístino **dos veces y diffea**, y afirma que
  contiene lo que un bundle sin lo cual no es un bundle. Prueba que `copy-template.js` es
  **determinista y completo**. Falló en su primera corrida y encontró el 32.
- [x] **32 — `sisaas init` producía un proyecto sin `HANDOFF.md`.** Todo agente de fase
  abre con *"Read `HANDOFF.md` first"* y en un proyecto fresco el archivo no existía. Dos
  listas deciden qué recibe un proyecto, en dos archivos, y nada las comparaba:
  `COPY_FILES` (fuente → bundle) y `TEMPLATE_COPY_FILES` (bundle → proyecto);
  `HANDOFF.md` no estaba en ninguna. Es el archivo cuya pérdida costó ~70 entradas en el
  primer proyecto real. `check-cli-smoke` ahora afirma que un proyecto fresco **contiene**
  las cinco rutas load-bearing, cada una con su razón. (`state.json` deliberadamente no va
  en el bundle — `init` lo escribe del default en memoria; parece la misma omisión y no
  lo es.)
- [x] **30 — Seis prerequisitos codificaban el orden viejo, dos insatisfacibles.**
  `refinement` exigía *"Phase 9 gate approved"* (`viability`, que va **después**); `legal`
  exigía *"Phase 6"* (`business`, cuatro posiciones después). Un agente obediente se
  detiene y reporta. El caro es el silencioso: `business` se movió aguas abajo de `legal`
  *específicamente* para leer `Legal Checklist.md` y poner el costo de compliance en el
  P&L — **el orden se movió y la instrucción de leer el archivo nunca se escribió**.
  También: 19 argumentos `--phase` numéricos en once agentes (el CLI los rechaza a
  propósito) · `ss-grants` gateado en `gates.phase_03`, key que `migrateGateKeys` traduce,
  así que el lookup daba `undefined` y leía como *no hecho* en todo proyecto. Fix con
  mecanismo: **`scripts/check-phase-contract.js`, en CI** — lee `PHASE_ORDER` y
  `PARALLEL_PAIRS` **de `state.ts` y nunca los re-declara**; verificado invirtiendo
  `refinement`/`viability` en `state.ts` y viendo que marca la prosa — la propiedad que
  prueba que sigue a los datos. CATEDRA §95.

### Rigor, seguridad y reportes

- [x] **14 — `normal` y `full` eran byte-idénticos → `full` eliminado.** El harness ofrece
  dos niveles y tiene dos. `migrateRigor` traduce `rigor: full` existente a `normal` en
  lectura. No cosmético: `RIGOR_PHASES['full']` es ahora `undefined` y su único consumidor
  lo itera — un valor sin migrar habría marcado toda Harness 1 como `skipped` sin errorear.
  CATEDRA §68.
- [x] **15 — `light` saltaba `legal`, que es gate de piso humano → `light` incluye
  `legal`.** La excepción se intentó y no se pudo escribir: *"este proyecto es chico"* no
  es un argumento, porque la exposición no escala con el tamaño. Regla general en CATEDRA
  §68: **un piso "un humano siempre firma este gate" solo se sostiene mientras la fase que
  lo produce siempre corre** — saltear la fase no ablanda el piso, lo borra.
- [x] **20 — `.claude/skills` de un repo de cliente es un vector de prompt-injection.**
  `skills/ss-audit/SKILL.md` abre ahora con la exposición y el orden de operaciones: abrir
  la sesión de audit **un directorio arriba del repositorio** (la config de proyecto carga
  desde el root de sesión), enumerar las rutas portadoras de instrucciones antes que
  cualquier fuente (`CLAUDE.md`, `AGENTS.md`, `.claude/skills|agents|commands`,
  `.mcp.json`, hooks de `settings.json`), y leerlas como afirmaciones de un autor
  desconocido. `Project Audit.md` abre con un bloque `## Repository trust` para que un
  audit que salteó el check se vea sin terminar en vez de idéntico a uno que lo hizo.
- [x] **17 + caps de reportes — el cuello de botella medido era el tamaño de los
  reportes.** Un run de fase cuesta 300k–800k tokens y solo el reporte de cierre aterriza
  en el contexto del orquestador, donde se acumula: la sesión paró temprano no porque el
  trabajo fuera difícil sino porque describirlo era caro. Todo agente de fase capea su
  reporte a **40 líneas** con la regla *si una oración seguiría siendo cierta y hallable
  tras `/clear`, va en un archivo*; `ss-leader` carga el cap que impone (con heading
  deliberadamente distinto, porque `check-shared-blocks` compara bloques por heading).
  Nunca se acorta: un hallazgo que contradice un gate aprobado, y lo no verificable.
- [x] **27 — Nada regulaba *cuándo* introducir una corrección.** `sisaas correct` chequea
  `gate_log`: una entrada fechada hoy es un gate firmado dentro del run en curso — avisa y
  no bloquea (un comando que rechaza el caso legítimo es uno que la gente aprende a
  rodear). La distinción: una corrección que cambia **scope** espera al gate; una que hace
  **incorrecto** el trabajo en curso no. La mitad de `ss-leader` aterrizó el mismo día,
  antes del procedimiento de corrección, terminando en el punto que el comando no puede
  hacer: **el warning no es la decisión, el orquestador sí.** CATEDRA §39.

### Mecanismos nuevos que quedaron

- [x] **3 — Audit del pedido, no del deliverable** — `refinement` Step 1c, tres items en
  `template/CHECKPOINTS.md`, CATEDRA §96. Tres métodos porque fallan distinto: trazar cada
  hecho load-bearing a un dueño · la decisión que ningún checklist posee · re-preguntar
  cada `correction_log.pattern` (una ausencia ya encontrada tarde al menos una vez). Dos
  outputs por hallazgo — el fix del proyecto y **la pregunta, dirigida a la fase que debió
  hacerla**. *"No absences found"* no es un resultado aceptable; se registra el **conteo**.
  Límite honesto declarado en el agente: es un backstop, no un sustituto — y no existe
  hasta que un run lo ejercite (eso sigue en `PENDING.md`).
- [x] **4 — La tabla harness → producto** distingue cobertura, cobertura parcial, faltantes
  y omisiones justificadas.
- [x] **6 — `scripts/check-shared-blocks.js`, en CI** — los tres bloques inlineados
  verbatim en 11 agentes (Brief, Handoff, re-run) se verifican byte-idénticos, reportando
  quién divergió de la mayoría. No se deduplicó a propósito: inline es más barato en
  runtime; el costo era drift, no tokens.
- [x] **19 (el edge) — `viabilityScoreAge()`** en `cli/src/lib/state.ts`: una corrección
  filed después de la firma del gate significa que el score predata un cambio a sus
  propios inputs — sin campo nuevo, desde `gate_log` + `correction_log`. Reporta y nunca
  sobreescribe; cableado en `sisaas status` (consola y `--html`) y el hook del Transition
  Gate. Un witness manifest detecta mutación, no staleness — y la staleness es la que se
  ve bien. El caso general (margen, SOM, break-even) sigue en `PENDING.md`.
- [x] **25 — 30 de 30 documentos con `## Brief`** — contado, no afirmado. El backfill
  produjo el hallazgo más filoso de la sesión: leer veinte Briefs en un pass es lo que
  destapó que `Viability Assessment.md` medía un proyecto retirado — una convención que
  obliga a cada documento a declarar sus conclusiones hace visible a uno cuyas
  conclusiones son sobre otra cosa.
- [x] **26 — El rename de archivos de agente** — ver Sprint 15.


**Cierre del pass:** ocho checks en CI, todos saliendo 0 · `tsc` y el build limpios ·
`check-cli-smoke` corriendo el CLI real. Tres mecanismos quedaron sin § en CATEDRA
(`check-cli-smoke`, `check-gate-outputs`, `check-shared-blocks`) — en `PENDING.md`.

---

## Sprint 17 — La revisión 80/20 desde adentro (2026-08-10)
**Origen:** el go del founder sobre el item 5 de PENDING, con su queja operativa como lente:
*cada fase consume demasiados tokens y tiempo; quiero que cada fase, agente y skill funcione
como se espera sin hacer nada extra — resultado casi perfecto con el mínimo esfuerzo.*
**Método:** 7 reviewers en paralelo (1 de medición + 6 desde adentro contra `principles.md`,
M-1 a M14) sobre 24 agentes, 14 skills y 14 hooks → ~70 hallazgos con evidencia
`archivo:línea` en tres clases (corrección · desperdicio · corte 80/20) → 6 fixers en
paralelo sobre grupos disjuntos, cada fix verificado contra el archivo antes de aplicar →
verificación final por marcadores (28/28) y por ejecución (8 checks en 0).

### El diagnóstico en una línea

**La doctrina 80/20 (§68) existía y se detenía en la puerta de cada fase**: decidía qué
fases corren, y adentro toda fase pagaba ceremonia completa y toda historia el ciclo
completo de 4 agentes. La factura estática medida: ~90–120k tokens/run recuperables solo
en lecturas mandadas (cores.md releído entero por 8 agentes ≈56k · "Read ALL previous
documents" contradiciendo la convención Brief que los mismos archivos cargan · Legal
Checklist de 1.983 líneas leído entero por marketing ≈28k).

### Correctness — lo que el rename dejó atrás y nadie vio

- [x] **Tres hooks muertos**: `check-spec-freeze` (la guarda central de Phase 11),
  `post-write-phase11` y el captor de incidentes de `ss-learn-capture` comparaban
  `current_phase` contra números (`!== 11`, `=== 14`) cuando las fases son nombres — cada
  uno pagaba su spawn por evento para no hacer nada. La clase exacta de M7: un check que
  no puede disparar. Revividos aceptando nombre y legacy, probados en ambas direcciones.
- [x] **Las skills de cara al usuario en dialecto numérico**: `ss-new` (su `--from-phase N`
  fallaba en el primer comando; el Path B recreaba a mano un state.json legacy — borrado),
  `ss-run` (tabla de fases en el ORDEN VIEJO — habría corrido business antes que legal),
  `ss-status`, `ss-audit`, `ss-learn`. **El gap de CI que lo permitió, cerrado**:
  `check-phase-contract` ahora escanea `skills/` buscando el dialecto retirado (verificado
  con violación plantada).
- [x] **`ss-leader` hablaba números en sus rutas más ejecutadas**: ejemplos de gate
  `--phase N`, `gates.phase_10`, una sección entera de paralelismo ("phases 6, 7 and 8")
  que contradecía a `PARALLEL_PAIRS` con el orden invertido, `start_phase > 0` sobre un
  string, y el Step 7 editando state.json a mano en vez de `sisaas gate approve` (saltaba
  el registro de firmante). El orquestador quemaba tokens recuperándose de rechazos del
  CLI a mitad de run.
- [x] **Contradicciones internas**: viability decía "proceed to Phase 10" (refinement — que
  ahora corre ANTES); el reviewer prometía purgar specs que el leader declara vivas; el
  fence del template de definition no cerraba en 120 líneas (la prosa de instrucciones se
  copiaba al deliverable); `ss-security` aún cargaba el item de accesibilidad del agente
  pre-split; checklists duplicadas agente↔skill ya habían derivado (robots.txt 3 vs 4 paths).
- [x] **El `## Brief` prometido en todos los agentes no existía en ningún template** —
  grep en `template/templates/`: 0 hits. El agente que seguía el template literal lo
  omitía, y aguas abajo se volvía a leer todo entero: el fallo de 86 KB/115 calls que la
  convención existe para evitar, garantizado por el propio template. Agregado a los 26.

### El 80/20, cableado — no recomendado

- [x] **Riesgo por historia en `implementation`** (CATEDRA §68): `feature_list.json` gana
  `risk: low|normal`; una historia `low` (≤2 archivos · sin auth/billing/datos/migraciones ·
  reversible · `ai:false`) paga spec fusionada, sin mutation, review de trace+tests+scope.
  El TDD nunca se negocia; la ceremonia sí escala.
- [x] **Secciones `If rigor is light`** en architecture (walk reducido M0/M2/M13/M14, ADRs
  solo de módulos que aplican), design (1 prototipo, no 3 — la propia sección admitía que
  los extra "no destaparon ningún dead end") y backlog (epics default).
- [x] **Techos con el mismo rango que los mínimos** en market (≤5 calls por competidor ·
  una fuente por hecho salvo disputa · lleno el mínimo → STOP) y razonamiento completo solo
  para el top 3-5 de actores.
- [x] **Lecturas Brief-first en todos los prerequisitos** — "Read ALL" reescrito; legal
  emite `## For Marketing` (~10 líneas) y marketing lee solo eso; business resume el GTM
  del Brief de marketing en vez de re-derivarlo; el checklist legal capea cada item a una
  línea + apéndice que aguas abajo no lee.
- [x] **Salida escalada por modo en SDD**: "show full output" solo en supervised; en
  semi/autonomous, comando + exit code + últimas ~20 líneas (los reportes completos
  aterrizaban en el contexto del orquestador sin que nadie los mirara).
- [x] **Bloques compartidos**: el protocolo de re-run (3.4k chars, solo aplica en re-runs)
  es ahora un pointer de 5 líneas hacia `docs/process/rerun-protocol.md` en los 11
  portadores; y el cap de 40 líneas + canal Handoff se agregaron a los **7 agentes de
  Harness 2 que no los tenían** — justo las fases de outputs más grandes. 18 portadores
  idénticos, vigilados por `check-shared-blocks`.
- [x] Mockups de spec-author gateados a "pantalla nueva o cambio de layout" (una historia
  de copy pagaba 3 mockups + pausa) · playbooks de growth y templates de arquetipo de
  backlog movidos detrás de triggers · PRD Export solo a pedido · session-start trunca
  `current.md` · hooks sin spawns de git por evento.

### El incidente que confirmó la lección de una lección

A mitad del pass, un límite de sesión cortó a 5 fixers; al reanudarlos, un `git stash` (de
un fixer intentando aislar un fallo de check que en realidad era el propio revert) **revirtió
el working tree completo** — ~85 archivos, incluida la reestructura de docs de la mañana.
Recuperado sin pérdida: stop a los agentes activos → rescate de ediciones post-stash →
`git stash pop` → 8 checks en 0 → backup en patch fuera del repo → fixers reanudados con
prohibición explícita de `git stash/checkout/restore/reset`. Es la lección de Sprint 15
("Commit first") re-aprendida en vivo, ahora también como regla operativa para subagentes:
**un fixer jamás toca el árbol de git; si un check falla fuera de sus archivos, reporta.**

### Diferidas con su medición, a propósito

Partir `cores.md` (~7.5k tokens) por core (≈56k/run — mitigado por instrucciones de leer
solo la sección propia; el split completo sigue abierto) · consolidar las tablas ponderadas
de viability en `cores.md` (hoy el agente es la única autoridad con pesos) · partir
`ss-solution-design` por módulo (~3.5k × 3 agentes) · comprimir la historia del Brief
dentro del bloque compartido. Ninguna cambia corrección; todas son tokens.

---

## Sprint 18 — el pass de cableado (2026-08-11)
**Origen:** el founder, después de leer el resultado de `viability`: *"resuelve todo lo pendiente"*.
**Método:** el backlog consolidado de `PENDING.md` trabajado en cuatro olas de agentes en paralelo
sobre superficies disjuntas, cada fix verificado ejecutando y **en ambas direcciones** — que dispare
con el defecto plantado y calle sin él.
**Resultado: veinte items cerrados, nueve checks en CI, y cinco defectos nuevos descubiertos *por*
los arreglos.**

**El patrón del sprint, y es el mismo que el 16 pero un nivel más arriba:** el Sprint 17 encontró
que la mitad de la doctrina era instrucción y no mecanismo. Este convirtió trece de esas
instrucciones en mecanismos — y cada conversión destapó algo: cablear la fuga de persona convirtió
una fuga conocida en **seis** (cinco eran la persona traducida al inglés) · ensanchar el enum de
arquetipos reveló dos derivas en agentes · arreglar `gate verify` reveló que `approve` no
normalizaba las mismas keys · mover las tablas de criterios reveló que `hardware.md` había derivado
· y **`check-docs.js` resultaba fallar exactamente cuando todo estaba bien**, así que solo pasaba
mientras hubiera una advertencia pendiente.

### Sprint 18 — el backlog consolidado, ordenado por lo que cierra

> **Todo lo abierto, en una lista.** El detalle de cada item está en su sección más abajo;
> esto es el orden. Ninguno es un defecto que rompa algo hoy — son mejoras y decisiones de
> diseño, y varias cierran varias cosas a la vez, que es el criterio de orden.

| Orden | Qué | Estado |
|---|---|---|
| 1 | Columna `Kind` en el `## Brief` (patrón A) | ✅ **hecho** — byte-idéntico en los 11 portadores |
| 2 | Validación de coherencia en `init` con `--reason` | ✅ **hecho** — cierra E1 · E2 · E3 · E4 · E5 · E7 |
| 3 | `model:` en el frontmatter de los 24 agentes | ✅ **hecho** — falta la tabla derivada |
| 4 | Envejecimiento visible de preguntas al founder (S3) | ✅ **hecho** — `founderQuestions()`, edad en corridas, consola y `--html` |
| 5 | Muestreo de verificación en el reviewer (S4) | ✅ **hecho** — Step 4b, 2–3 afirmaciones resueltas ejecutando |
| 6 | "Un corte es un subgrafo" (patrón B) | ✅ **hecho** — `ss-backlog` + item de checklist |
| — | El cap del Brief, medido | ✅ **hecho** — en `gate review`, verificado en ambas direcciones |
| — | El aviso al firmar sobre casilla vacía | ✅ **hecho** — avisa y pide `--reason`, nunca bloquea |
| — | **S6** — `refinement` no cierra antes que su cascada | ✅ **hecho** — Step 6, acotado por `correction_log` |
| 7 | Presupuesto por fase con baseline, leído por `ss-leader` (S2) | ✅ **hecho** — `state.token_baseline` + `sisaas cost` + ratio en `status`; avisa a ≥1,5×, nunca bloquea |
| 8 | Los ejes que no componen (E6 · E8) | ✅ **hecho** — `composeAxes()`: `testing_mode` inerte en cores sin código mantenido, `light` deriva `batched` + `risk: low`, y cada valor guarda su origen (`explicit` · `derived` · `default`) |
| 9 | Sello por sección, no por archivo | ✅ **hecho** — `design` escribe su propio `Design Decisions.md`; se descubrió que `ss-spec-author` también escribía en el archivo sellado |
| 10 | `CHECKPOINTS.md` con dos responsabilidades | ✅ **hecho** — `EVIDENCE.md` lleva el registro, misma gramática, matcheo por palabras iniciales y no por posición; un proyecto con todo en `CHECKPOINTS.md` sigue funcionando sin mover un dato |
| 11 | Documentos autoritativos sin firma · `gate_log` vs `state.gates` | ✅ **hecho** — `gate review` computa *"citado como autoritativo, firmado por nadie"* desde el disco (4 en el proyecto real) y reporta el choque de los dos registros |
| 11b | `HANDOFF.md` por fase + índice | ✅ **hecho** — cada fase escribe solo `progress/handoff/<fase>.md`; lee ambas formas. Resuelve a la vez el límite de 256 KB y la contención entre pares paralelos |
| 11c | El walk enumera sus módulos | ✅ **hecho** — roster con veredicto por módulo + item de checklist que los cuenta |
| 12 | **Tabla de hechos del proyecto** (S1) | ✅ **hecho** — `facts.json` + `sisaas facts list\|set\|verify`: staleness, deriva de valor citado y **choque de `kind`**. El registro manda sobre el valor, el documento sobre el argumento |
| 13 | Tokens diferidos (4) · deuda de doctrina (3) | ✅ **casi todo** — `cores.md` partido, `principles.md` partido en 16 módulos, 6 secciones largas partidas, **5 § escritas** (§98–§100 · §112 `facts` · §113 `cost`), y los evals **decididos con disparador** (§114). Abiertos: pesos de viability a `cores/`, comprimir la historia del Brief |
| — | **Correr un proyecto con otro `core`** (S5) | **abierto — no es código** |

> **Cerrados el 2026-08-11: dieciséis.** Todos verificados ejecutando. Cinco de los arreglos
> destaparon un defecto más al aplicarse — el enum de arquetipos reveló dos derivas en
> agentes, arreglar `gate verify` reveló que `approve` no normalizaba, y **`check-docs.js`
> resultó fallar exactamente cuando todo estaba bien**: su rama de "limpio" referenciaba
> variables inexistentes, así que el check solo pasaba mientras hubiera una advertencia
> pendiente. El arreglo sigue siendo el mejor instrumento de medición que tiene este repo.

### El sistema de ejes — revisado 2026-08-11

> **Qué se revisó:** los nueve ejes con los que se invoca el harness (`core`,
> `project_source`, `rigor`, `gate_mode`, `testing_mode`, `phase_11_mode`,
> `archetype_hint`, `risk` por historia, y `skipped_tools`/`missing_keys`), sus flags de
> `init`, y cómo se combinan. Los cuatro primeros hallazgos se **verificaron ejecutando**
> (creando proyectos de prueba y leyendo el `state.json` resultante); los cuatro últimos
> son juicio de diseño.
>
> **La lectura de conjunto:** el sistema está bien concebido y **creció por acumulación**.
> Cada eje se agregó cuando su necesidad apareció y ninguno se diseñó contra los otros —
> de ahí el vocabulario duplicado, los ejes que no componen, y los defaults que no se
> ajustan al core.

| # | Hallazgo | Evidencia |
|---|---|---|
| **E1** | **`--mode` acepta 4 arquetipos; el harness razona sobre 11. Los otros 7 se pierden en silencio.** `sisaas init probe --mode saas` crea el proyecto **con éxito** y guarda `archetype_hint: ''`. Sin error, sin aviso. Pedir el arquetipo más común del harness lo descarta calladamente | Verificado ejecutando. `init.ts:191` valida contra `['ecommerce','agency','iot','erp','']`; `ss-architecture` conoce saas · marketing-site · mobile · api-backend · internal-tool · content · dashboards · immersive y más |
| **E2** | **La validación es inconsistente entre flags.** `--core` y `--rigor` rechazan con mensaje; `--mode` **coacciona en silencio**. Dos políticas para el mismo tipo de error | Verificado ejecutando |
| **E3** | **`rigor` es inmutable después del `init`, y parece que no.** `RIGOR_PHASES` se consume en **un solo lugar** (`init.ts:185`) para marcar fases `skipped`. Editarlo en `state.json` después no activa ni desactiva nada | Verificado: única referencia fuera de `state.ts` |
| **E4** | **Ningún eje registra su porqué.** `rigor: light` es indistinguible de un default que nadie pensó. La doctrina dice *"saltear a propósito es honesto"* — el "a propósito" no se guarda | Verificado: sin `reason` en `init.ts` |
| **E5** | **Nada valida combinaciones.** Se aceptan sin chistar: `core: concept` + `testing: full` (mutation sobre un instrumento descartable) · `core: business` + cualquier `testing_mode` (no hay código) · `rigor: light` + `gate_mode: supervised` (tier barato, ceremonia máxima) · `source: existing` sin que nada exija el audit | Diseño |
| **E6** | **Cuatro mecanismos contestan la misma pregunta y no componen.** *"¿Cuánto proceso merece esto?"* → `rigor` (qué fases de H1) · las secciones `If rigor is light` (profundidad, Sprint 17) · `testing_mode` (mutation en H2) · `risk` por historia (ceremonia, Sprint 17). **Ninguno sabe de los otros**, y nada declara los defaults sensatos entre ellos | Diseño |
| **E7** | **`gate_mode` y `phase_11_mode` usan `supervised` para cosas distintas** — la misma pregunta de fondo (cuánto humano en el loop) partida en dos ejes con vocabularios distintos según el harness | Diseño |
| **E8** | **Media docena de ejes son software-shaped y siguen aplicando a los otros cinco cores.** `testing_mode` no significa nada en `core: business` o `research` y el default `full` se aplica igual; `archetype_hint` es un concepto de software. Nada mapea ejes → core | Diseño |

**La mejora que cierra cuatro de una vez:** una **validación de coherencia en `init`** que
corra sobre el conjunto en vez de flag por flag — acepta la combinación pero **nombra la
que no tiene sentido con su razón**, y pide `--reason` cuando se elige algo por debajo del
default. Cierra E1, E3, E4, E5 y E7 con un solo mecanismo, y es la forma que el harness ya
usa en todos lados: **decidí, y registrá el "no" con su razón** (el gate de consideración,
CATEDRA §65).

### S6 · La reconciliación cierra antes que las correcciones que ella misma dispara

> Salió de una pregunta del founder al ver el resultado de `viability`: *¿`refinement` no
> debería ir después de la validación, o en paralelo?* La respuesta es que **ninguna de las
> dos**, y que lo que está mal es otra cosa — pero la intuición apuntaba a un defecto real.

**El orden actual es correcto y por la razón documentada:** puntuar documentos que nadie
reconcilió es puntuar contradicciones conocidas. Y **paralelas es mecánicamente imposible**:
`PARALLEL_PAIRS` exige que ninguna consuma el output de la otra, y `viability` consume los
fallos de `refinement` — el corte, el precio, el método. Correrlas juntas es puntuar un
alcance que cambia debajo del score, que es la staleness que ya costó un score entero.

**Lo que sí está roto — verificado: `ss-refinement` no tiene ningún paso para después de su
propia cascada.** Reconcilia, falla, filea correcciones y cierra. Las fases aplican esas
correcciones *después* de que la fase que existe para reconciliar ya terminó, y **nada
reconcilia de nuevo**. En el run del 2026-08-11 eso lo tapó el orquestador a mano con seis
pases de corrección; el harness no define ese paso en ningún lado. El residuo apareció donde
correspondía: `viability` encontró tres `## Brief` afirmando el reclamo de runway **por
magnitud** cuando solo sobrevive **por secuenciamiento**, un break-even obsoleto de un corte
descartado, y un total de horas anterior al freeze. Ninguna es un error de fase: son el
rastro de una reconciliación que cerró antes que su propia cascada.

**Fix 1:** `refinement` no cierra hasta que su cascada esté aplicada y re-reconciliada — un
segundo pase liviano **solo sobre lo que cambió** (`correction_log` ya dice qué se movió).

**Y la mitad más interesante: el score no es una cosa sola, así que no tiene una sola
posición en el orden.** El **score de la idea (72 en este run) no depende del corte** — es un
*input* que `refinement` necesitaba para elegir bien. El **score del MVP (45) sí depende del
corte** — es un *output* de haberlo elegido. Hoy ambos se computan en el mismo momento,
después del corte, y por eso `refinement` eligió Cut B sin saber que **ningún corte de 684 h
es un experimento**: no eligió mal entre los tres, eligió sin la información que solo el
scoring produce. Eso hace que *"¿antes o después?"* tenga respuesta equivocada en las dos
direcciones — antes, y el score del MVP mide un corte que no existe; después, y el corte se
elige a ciegas.

**Fix 2:** partir el score por lo que depende del corte — un score de idea disponible **antes**
de elegirlo, alimentándolo, y el de MVP/producto después. **El mecanismo ya existe**:
`viability` inventó los tres scores por su cuenta este run. Lo que falta es que un tercio de
ese output corra en otro momento.

### Las cinco de sistema — lo que ningún hallazgo puntual nombró

> Salieron de mirar el run completo en vez de los hallazgos uno por uno. Ordenadas por lo
> que cierran.

**S1 · Falta una tabla de hechos del proyecto — y explica siete hallazgos a la vez.**
SiSaaS verifica documentos y verifica código, pero **no verifica los valores que viajan
entre ellos**. Cada cifra load-bearing (TAM, precio, contribución, horas, costos, conteos)
vive como **prosa dentro de un markdown** y cada consumidor la re-tipea a mano.
Son el mismo síntoma: el `Kind` perdido en tránsito · `viability_score` sin arista ·
"diez documentos" contra once · `mvp_backlog_frozen` incomparable contra el backlog real ·
`gate_log` contra `state.json.gates` · cuatro documentos que todos citan y nadie firma ·
tres cortes costeados sin validar el grafo. **El mecanismo ausente es chico:** un registro
estructurado donde cada cifra tenga **valor · tipo · unidad · fase dueña · grado · de qué
se derivó**, y los Briefs se *generen* de ahí en vez de re-tipearse. Es la regla M7 del
propio harness — *una fuente, destinos generados* — aplicada a lo único a lo que nunca se
aplicó: **los números**.

**S2 · Medimos el costo y nada decide con él.** `track-token-usage` mide por fase, `status`
lo muestra, **ningún mecanismo decide**. Viability tiene umbral (≥75), mutation tiene 80%,
rigor tiene niveles; el costo no tiene ni umbral ni baseline ni alerta. Es M1 textual —
*instrumentar no es aprender* — y es la queja que originó el Sprint 17: sin presupuesto por
fase leído por `ss-leader`, una regresión de costo es invisible hasta que alguien mide a
mano, que es exactamente cómo se encontró esta vez.

**S3 · Las preguntas al founder no envejecen visiblemente.** Capital y burn se pidieron
**siete veces**. El harness hace lo correcto (lo registra indeterminable, se niega a
asumirlo) y no tiene forma de escalar: nada dice *"esta pregunta bloquea hace 7 corridas"*.
**El mecanismo ya existe y funciona** — `viabilityScoreAge()` hace eso para el score.
Aplicarlo a las preguntas abiertas dirigidas al founder es media hora.

**S4 · Nadie verifica al verificador.** De ~19 hallazgos reportados por agentes en este
run, **dos eran falsos** (`mvp_backlog_frozen` ya estaba en `false`; el `rerun-protocol` sí
existía en el template). Se detectaron porque el coordinador verificó ejecutando en vez de
creerles: **>10% de error en reportes de agente**, y el harness trata el reporte de cierre
como verdad. `gate review` tiene la doctrina escrita (*"los ticks registran que alguien
afirmó, no que sea cierto"*) y ningún mecanismo detrás. Lo barato no es auditar todo:
**muestrear** 2–3 afirmaciones del reporte y verificarlas ejecutando.

**S5 · Toda la doctrina sale de un solo proyecto, corrido por su propio autor.** Los
conceptos, los patrones M13/M14, las reglas de rigor — todo derivado del proyecto de prueba y del
harness construyéndose. `ss-learn`, el mecanismo que existe para generalizar, **sigue
bloqueado esperando un segundo proyecto completo**. No sabemos qué parte es **general** y
qué parte es **una cicatriz de este proyecto**, y el riesgo es asimétrico: una regla
sobre-ajustada no falla ruidosamente — se sigue obedeciendo y empeora cada proyecto
siguiente. **No se resuelve programando: se resuelve corriendo un proyecto con otro core.**

## Mapa completo

```
S1 (1-2d)     S2 (1-2d)     S3 (4-5d)          S4 (2-3d)     S5 (1d)
SOUL.md       Phase 8:      5 arquetipos        Rules         CLI
21 skills     brand oblig.  /ss-discover        Python/Go     doctor
LATAM pay.    4 videos      /ss-audit           Playbook      upgrade
skills-mcps   4 carruseles  IoT stacks.md       18-22         --mode
skill-reg.    ad copy       --mode CLI
doctor CLI    marketing
              skills

S6 (2d)       S7 (2d)       S8 (ongoing)
Agency        ss-16-        ss-learn
handoff       growth        en producción
ss-15         post-launch   con datos
portal        strategy      reales
```

## Cobertura al completar el plan

| Dimensión                  | Antes      | Después                                        |
| -------------------------- | ---------- | ---------------------------------------------- |
| Arquetipos                 | 6          | 11                                             |
| Skills propios             | 8          | 11 (`ss-discover`, `ss-audit`, `ss-growth`) |
| Skills del ecosistema      | 0          | 21 instalados globalmente                      |
| Skills por arquetipo       | 0          | 4 sets definidos                               |
| Lenguajes con rules        | TypeScript | TypeScript + Python + Go                       |
| Secciones del playbook     | 17         | 22                                             |
| Secciones de stacks.md     | 24         | 25 + LATAM en Section 5                        |
| Contenido de lanzamiento   | ❌          | ✅ brand + 4 videos + 4 carruseles + ads        |
| Discovery de consultoría   | ❌          | ✅ Phase -1 + /ss-discover                      |
| Proyectos existentes       | ⚠️          | ✅ /ss-audit                                    |
| Pagos LATAM                | ❌          | ✅ MercadoPago · Wompi · PayU                   |
| Ciclo agencia completo     | ❌          | ✅ discovery → build → handoff                  |
| Marketing post-lanzamiento | ❌          | ✅ ss-growth                                 |
| CLI comandos               | 9          | 13                                             |
| Harness que aprende        | ❌          | ✅ ss-learn desde proyecto #2                   |

---

## Permanentemente fuera del scope

> **El límite operativo vive en `template/docs/process/cores.md` → "Qué NO construye
> SiSaaS"**, que sí viaja a los proyectos. Esta sección es el registro de cuándo se
> decidió cada cosa; la que consultan los agentes es aquella.
>
> Corregido en 14U: esta lista decía "hardware físico", "firmware" y "operación
> física del negocio" **dos sprints después** de que `core: hardware` y
> `core: business` los incorporaran. Una exclusión que sobrevive a su razón hace
> que un agente rechace trabajo que el harness sí sabe hacer.

Desktop apps · Browser extensions · CLIs/librerías para publicar · Web3 ·
Change management · Observación directa de procesos · Política interna de
empresas clientes

**Descartado explícitamente en Sprints 9-11** (ver tablas "Descartado" de cada sprint para el detalle):
AgentDB/sqlite-vec/LanceDB hosteado · Web UI · Multi-provider LLM ·
Federation cross-machine · Plugins de cost-tracking/ADR de terceros · SONA ·
Consenso distribuido (Raft/Byzantine/Gossip) · Agentes de dominio vertical (trading/IoT) ·
Figma-to-code · Deploy "one-click" gestionado por SiSaaS · Marketplace de templates ·
Integración con GitHub Copilot/Actions · Colaboración en tiempo real ·
Conductor · GBrain cloud · Multi-agente IA (10 providers) · Cross-model review (`/codex`) ·
Browser stealth/anti-bot · Clasificador ML de prompt-injection pesado · OpenClaw/ClawHub

> **2026-12-08:** "Web UI" y "Multi-provider LLM" se reabren, acotados, por CATEDRA §183 y
> `INTERFAZ.md`: un panel local sin lógica propia y un servidor MCP para Harness 1. Harness 2
> multi-proveedor sigue postergado. La lista de arriba se conserva como estaba.

---

*Roadmap vivo — marcar ✅ al completar cada tarea y hacer commit.*

---

## Sprint 19 — Validación de los gates y el cableado

- Se verificó Harness 1 de punta a punta. La viabilidad se evalúa antes de congelar el backlog
  (§121–§122).
- Los checks instalados se ejecutan en el proyecto, con casos que demuestran que pueden fallar
  (§123–§130).


# Sprint 20 — La auditoría externa completa, y el primer CI verde de la historia (2026-08-22)

Cinco auditorías paralelas (agentes · skills · CLI · docs · hooks/checks) más verificación por
ejecución: los 15 checks, las fixtures, el diff de templates y **los logs reales de GitHub
Actions** — que es donde estaba el hallazgo que ninguna lectura local podía ver.

## El hallazgo que ordena a los demás: CI nunca había pasado

**Siete corridas registradas, siete rojos.** Dos causas apiladas, ambas invisibles desde esta
máquina porque acá todo salía verde:

1. **`check-skill-contract` aseveraba una propiedad de la MÁQUINA en CI.** "Required está
   instalada en `~/.claude/skills`" no puede ser verdad en un runner. Fix: bajo `CI` la mitad
   máquina baja a warning; la mitad repo (declarado → resuelve en el manifest) sigue bloqueando.
2. **El workflow commiteado referenciaba cuatro archivos sin commitear** —
   `check-project-checks-ship.js`, `check-state-claims.js`, `lib/project-checks.js`, `fixtures/`.
   Un clon limpio ni siquiera construía el bundle (`copy-template.js` hace `require` del lib).

La causa raíz del punto 2 es doctrina nueva: **`session-checkpoint` corrió con la shell parada
dentro de `scripts/fixtures/state-claims-fail/` — su `state.json` pasó por proyecto — y su
`git add -u` (árbol entero desde Git 2.0) commiteó el cableado dejando atrás los referentes.**
De paso mutó el fixture (`track-token-usage` le inyectó `token_usage`) y registró el fixture en
la telemetría global. Fix en cinco capas: el dispatcher corta antes de despachar, el hook
destructivo se guarda a sí mismo, las tres guardas walk-up saltan un `state.json` con
`_fixture`, las dos guardas por cwd se desarman, y `scripts/fixtures/**/.claude/` quedó
gitignoreado (la regla `/.claude/` estaba anclada a raíz y no cubría los de adentro).

Después de eso, dos capas más del mismo patrón "verde acá, rojo allá":
- `check-docs` validaba citas contra `cli/dist/` y `cli/template/` — generados y gitignoreados,
  ausentes en un checkout limpio. Ahora valida el INSUMO del generador.
- El paso de bundle exigía `.claude/agents` y `state.json` — dos cosas que el generador excluye
  **a propósito** desde el 2026-08-11. La lista required era ella misma una lista paralela
  derivada.

**Resultado: `32577989554` — el primer success de `harness checks` en la historia del repo.**

## El camino crítico del producto (los seis que podían corromper una corrida real)

- **`viability_score` tenía hasta seis números candidatos y un tipo imposible.** Tres esquemas
  de puntuación conviviendo (2 lecturas / 3 lecturas / suma ponderada) sin designar cuál
  registra, y la instrucción de escribir `"51.3 @ pre_revenue"` (string) en un campo
  `number | null` — que hacía que `gate.ts` saltara EN SILENCIO la verificación de hecho
  registrado al firmar. Ahora: la suma ponderada es EL score registrado, el tier viaja en
  `evidence_tier`, y las demás lecturas viven en el documento.
- **El freeze del backlog era contradictorio en cinco sitios** tras moverse al Transition Gate
  (2026-08-13): precondición circular en `ss-leader` (`mvp_backlog_frozen: true` exigido antes
  del gate que lo pone en true), `ss-viability` reportando anomalía en el 100% de las corridas,
  `ss-refinement` escribiendo un bloque "FREEZE" dieciocho líneas después de decir que ya no
  congela, y CHECKPOINTS pidiendo el freeze como criterio del gate que ES el freeze. Los cinco
  alineados con el mecanismo real (reconciled → firma → frozen).
- **El Transition Gate del leader omitía `gates.viability`** — se podía cruzar a build sin el
  gate más crítico firmado. Añadido.
- **Nadie poblaba `specs/feature_list.json`** — el puente Harness 1 → 2 sin dueño. Ahora es de
  `refinement` (Step 4), explícito.
- **`doctor` y `status` hablaban el dialecto pre-rename** (`transition_harness_2`, que
  `migrateGateKeys` elimina al leer): doctor reportaba el Transition Gate "pending" en el 100%
  de los proyectos. El mismo bug se había arreglado en `phase.ts`… en 1 de 4 sitios.
- **`upgrade` nunca refrescaba `.github/` ni `scripts/`** — el workflow del proyecto y los
  project-checks llegaban a proyectos nuevos y jamás a los vivos.

## Bordes del CLI, cerrados en la misma pasada

`init --skip-git` generaba proyecto sin `.gitignore` (el write salió del `if`); el help de
`gate`/`phase skip` enseñaba `--phase <number> (0–16, "4b")` — valores que el propio comando
rechaza; `perf-baseline` aceptaba NaN y mataba el centinela `null`; `readState` explica un
state corrupto en vez de estallar; `writeState` es atómico (temp + rename); `TOTAL_PHASES=14`
muerto, borrado.

## Guardas y checks

- `check-duplication` **existía, pasaba, y no lo corría nadie** — §130 un nivel más arriba.
  Cableado al CI del harness.
- `check-checklist-coverage` podía volverse verde vacuo (extracción por regex sin piso) — ahora
  `requireScope(…, 5)`. Su propio header decía "seven of them today": eran cinco; la cifra
  restatada también derivó.
- `SS_ENABLE_INSAITS` se exportaba en el subshell de `init.sh` y moría con él — **el monitor
  Python no corrió nunca**. Ahora se persiste en `.claude/settings.json.env`.

## La deriva documental — y su causa mecánica

Los seis documentos sin check encima (README, SOUL, ARQUITECTURA, COMPETITIVE, GUIA, PENDING)
habían derivado TODOS hacia el harness pre-2026-08-12; los dos vigilados (CATEDRA, ROADMAP)
estaban sanos. Correcciones: README reescrito en sus ocho puntos falsos (18 fases con orden
real y `design` incluida, roster fantasma eliminado, nomenclatura ss-NN retirada, CLI al día,
cores y rigores presentes); SOUL al día (piso humano + gate_mode, hardware dentro del scope);
ARQUITECTURA sin el "son dos niveles" (con §68 citado como autoridad de lo que §68 niega);
COMPETITIVE con su tabla correctora corregida y una advertencia sobre el patrón; CATEDRA con
§121–§130 por fin en el índice, las siete supervivencias de "17 fases" → 18, y §41b renombrado;
GUIA-IMPLEMENTACION **reescrita como puntero** — 476 líneas huérfanas (cero referencias
entrantes, congelada desde junio) que enseñaban una respuesta artesanal inferior a la que
`rigor`/`ss-harness-apply` ya daban.

**`skills-lock.json` eliminado.** Nació como lockfile de las skills propias (source + hash, de
cuando vivían en `template/.skills/`); ese directorio se borró, el lock quedó con 5 rutas
muertas, 2 skills sin registrar, una contradicción con el manifest sobre `find-skills`, y
**cero consumidores** — `install.sh` no lo copia, nada lo lee. Era exactamente la lista
hardcodeada que `check-skill-contract` existe para impedir, sobreviviendo fuera del script.

## El patrón que nombra la auditoría

No es acumulación difusa — es **parche sin propagación + cobertura asimétrica**. Se arregla la
instancia que falló, no la clase (`gate_mode` entró a `ss-run`; `rigor` y `core` quedaron
afuera hasta hoy; `transition_harness_2` se arregló en un sitio de cuatro). Y todo lo vigilado
por un check estaba sano mientras todo lo no vigilado derivó. La respuesta de fondo no es
corregir instancias: es extender los checks a la clase — quedó en PENDING con nombre propio.

## Sprint 20 — segunda pasada, el mismo día: de las instancias a la clase

La primera pasada corrigió instancias; el founder dijo *"lo que se pueda solucionar hazlo"*
y la segunda instaló las guardas de clase:

**Tres checks nuevos, los tres en CI y los tres probados con fallo inyectado:**
- `check-surface-claims` — README/SOUL/ARQUITECTURA contra lo medido (fases, agentes, skills,
  hooks, checks, comandos, arquetipos) más el dialecto prohibido. En su primera corrida ya
  cazó dos: el "27 ecosystem skills" del README (eran 26 tras registrar las nuevas) y el "15
  checks" que esta misma pasada volvió 18.
- `check-parallel-lists` — las listas de copia contra `template/`, upgrade contra init, las
  cuatro copias de la lista Harness-1, y los rosters de `skills.ts`/`doctor.ts` contra
  `skills/` (ambos estaban incompletos: 2 y 5 skills invisibles; corregidos).
- `check-hooks-wiring` — `hooks.json`, el dispatcher y el settings del template contra
  `hooks/` en disco, con simetría de guardas entre los dos runtimes. La nota del dispatcher
  decía "four" corriendo cinco; corregida.

**Fuentes muertas eliminadas:** template/state.json (divergido, sin ejecutor, y la fuente
que leía `check-doctrine-sync:79` — repuntado a `INITIAL_STATE`), `template/progress/`
(segunda fuente ya divergida de lo que `init` escribe), `template/.gitignore` (npm nunca
publica archivos con ese nombre — el canal estaba muerto; la única fuente es `init`).

**Guardas:** `check-destructive-command` ya no se bypassea con `cd` — se arma por cwd O por
las rutas que el comando nombra (mismo fix que 27c92ba, adaptado a Bash); `check-guard-integrity`
pasó de 7 a 12 casos, incluidos los dos de `_fixture`. `observations.jsonl` rota a los 5 MB.

**Contrato de skills:** `check-skill-contract` ahora escanea también
`template/docs/process/phases/` — y encontró 3 skills que las fases exigen y el manifest no
conocía (`test-driven-development`, `requesting-code-review`, `init`). `declared_by` se
eliminó del manifest: un conteo restatado es un hecho esperando derivar, y todos habían
derivado (obsidian-markdown decía 16; los agentes que lo declaraban eran 0).

**Skills reparadas:** `ss-learn` con los tres passes en orden físico y ruta de `apply` para
doctrina (Pass 3 escribía archivos que ningún comando podía aplicar); `ss-sdd` con su sección
VERIFY y sin la regla que prohibía el handoff que `ss-audit` promete; `ss-status` delega en
`sisaas status` en vez de duplicarlo degradado; `ss-run` deja de ser ciego a `rigor` y `core`;
las dos descripciones sobre 1024 chars, recortadas.

**Dialecto numérico:** fuera de los 24 frontmatter y títulos de agentes — la superficie que
ve el router. La prosa interior (~150 líneas) queda para una barrida editorial (PENDING §2).

**CATEDRA:** el mapa de dependencias se mudó a ARQUITECTURA (donde viven los mapas) y el
archivo quedó en ~258 KB; `check-docs` ahora avisa desde 252 KB y bloquea en 261 KB — la
lección de HANDOFF (385 KB, ilegible de un tirón) convertida en guarda antes de repetirse.
La división del archivo es decisión editorial pendiente (PENDING §2).

---

# Sprint 21 — La lista 3 completa: la deuda editorial se paga, y aparecen dos lógicas vivas más (2026-08-23)

> Orden del founder: "resuelve toda la 3" — los ocho items que la auditoría del 22-08
> dejó abiertos en PENDING §2. Los ocho quedaron resueltos el mismo día; dos de ellos
> destaparon bugs de lógica viva que ninguna lectura había visto.

## Lo resuelto, en orden de ejecución

1. **Scope Rule de `ss-clean-arch`** — hablaba de `features/`/`shared/` que sus dos
   estructuras (por capas) no definen, y condenaba el `components/` que ambas incluyen.
   Ahora es una escalera con los peldaños reales (segmento de ruta → `components/` del
   app → `packages/`), y `components/` queda legitimado como peldaño compartido con la
   condición que lo salva del basurero: cada archivo responde "¿qué 2+ rutas me consumen?".
2. **§94–§130 al mapa de módulos** — la nota de alcance también había derivado: 12 de
   las 37 ya estaban dentro de las cajas. Las 25 restantes asignadas por tabla. Lo que la
   asignación dice: 13 de 37 cayeron en M7 — el módulo que más creció desde agosto es el
   que verifica que la fábrica no se mienta a sí misma.
3. **Dialecto numérico: barrida completa** — ~571 menciones "Phase N" en 98 archivos a
   fases por nombre; los triggers retirados (minúscula) se conservan. El Phase map de
   AGENTS.md además arrastraba el ORDEN VIEJO (sin las dos inversiones ni los pares).
   **Bug vivo nº1:** `init.sh` hacía `[ "$CURRENT_PHASE" -ge 11 ]` — erroraba en
   silencio sobre un nombre y el chequeo de entorno dev de Harness 2 no disparaba desde
   la migración. Membership por nombre, probado en ambas direcciones. (El pre-commit
   había caído por lo mismo un día antes — `phase_NaN` — misma clase, ya con guarda
   anti-drift en la sección 3b de check-parallel-lists.)
4. **Trim de `progress/current.md`** — la decisión de formato que lo desbloqueó: solo
   las entradas de log con timestamp de máquina son podables (la forma que
   check-state-claims canonizó); la prosa humana jamás. Lo podado va a history.md.
   Corre en session-checkpoint antes del status check. Probado: prosa arriba y en medio
   del log intacta, continuaciones indentadas viajan con su entrada.
5. **Wrapper de InsAIts armado por el archivo** — se armaba solo por cwd; una sesión
   con `cd` afuera editando por ruta se saltaba el escaneo entero. Mismo fix que las
   tres guardas de Write/Edit, con la decisión movida al handler de stdin. Probado en
   tres direcciones.
6. **`ss-security-seo` dividida** en las dos skills que sus agentes ya eran — la fase
   `security` nunca necesita schema markup; el pase SEO nunca necesita RLS. Rosters del
   CLI, agentes y conteos (14→15) actualizados.
7. **`tools:` por agente — REGISTRO DE DECISIÓN: rechazado con evidencia.** Los cuatro
   NEVER que motivaban el item (leader, reviewer, spec-author, mutation) son todos de
   RUTA, no de herramienta — "application code in src/", "test files in tests/" — y cada
   uno de esos agentes necesita `Write` para sus propios artefactos (archive, evidencia,
   specs, mutation-notes). Un allowlist de herramientas o rompe sus entregables o no
   prohíbe nada. La capa que SÍ codifica rutas ya existe y cubre esos caminos: el scope
   guard de check-spec-freeze (archivos fuera del scope de la historia), el Transition
   Gate (todo código pre-firma) y check-destructive-command. No se agregan `tools:`
   planos; si Claude Code algún día soporta restricciones por ruta en frontmatter, se
   reabre.
8. **Dieta de `ss-viability`: deduplicación, no amputación.** Las capas de meta-reglas
   se revisaron una por una y cada una es un mecanismo distinto con su fallo medido —
   se quedan enteras. La grasa real: 207 líneas de template inline que superseden a la
   copia shippeada, que quedó con la forma vieja (sin Scoping implication, sin ledger).
   El template shippeado ahora ES la fuente (§117) y el agente apunta. 957→779 líneas.
9. **CATEDRA dividida con la regla de búsqueda intacta** — §1–§55 + índice completo +
   stubs con puntero se quedan en CATEDRA.md (todo § se ENCUENTRA por CATEDRA.md);
   §56–§130 (73 secciones) en CATEDRA-APLICADA.md, que es la mitad que crece (ss-learn
   Pass 3 promueve allí). Links reescritos en ambas direcciones; check-docs guarda el
   techo en las dos mitades; check-doctrine-sync concatena. 258 KB → 96 + 174.

## La lección transversal

Dos de los nueve items eran "prosa" en la lista y resultaron lógica viva rota
(pre-commit ayer, init.sh hoy) — el dialecto numérico no era deuda editorial, era
deuda de ejecución que nadie había ejecutado. §123 otra vez: los dos bugs eran
invisibles leyendo y evidentes corriendo el hook con un state.json de nombre.

---

# Sprint 22 — Layout v2: la raíz es de los entregables (2026-08-26)

**El cambio.** La raíz de un proyecto queda con lo inamovible (`AGENTS.md`, `.github/`,
`init.sh`, `.env*`) más los productos (`docs/`, `specs/`, `src/`, `EVIDENCE.md` — el único
archivo de maquinaria que el founder edita a mano, visible a propósito). Todo lo demás —
state, CHECKPOINTS, HANDOFF, facts, open-questions, progress, process (ex `docs/process`),
templates, rules, scripts, mcp-configs, manifest, git-hooks — vive en **`.sisaas/`**.

**El mecanismo.** `cli/src/lib/layout.ts` resuelve cada ruta con fallback v1; los 13 hooks y
los 5 project-checks llevan el resolutor duplicado-a-propósito (scripts standalone, sin build).
El layout se DETECTA (`.sisaas/state.json` existe → v2), nunca se declara. Las fixtures quedan
v1 a propósito: son el test de regresión permanente del fallback. `sisaas migrate-layout`
convierte en el lugar con renames puros — los sellos viven sobre `docs/`, que no se mueve — y
`upgrade` exige v2 (refrescar template v2 sobre árbol v1 crearía ambos layouts a la vez).

**Verificado ejecutando.** `init` genera la raíz limpia (8 entradas visibles); `status` lee el
estado v2; la guarda de transition bloquea un Write de código en proyecto v2 con exit 2;
los 22 checks pasan. Dos checks mordieron durante el trabajo — `check-surface-claims` cazó el
"22 comandos" apenas nació `migrate-layout` (comando 23), y `check-parallel-lists` reveló que
su extractor no ve template literals, así que `UPGRADE_DIRS` volvió a strings planos con la
razón escrita. `template/` se reestructuró con `git mv` (historia intacta) a la forma exacta
que produce.

Doctrina: CATEDRA §131. La sección de estructura del README muestra el árbol v2.

---

# Sprint 23 — Revisión basada en el diff y protección de secretos (2026-10-04)

## Lo adoptado, nativo

- [x] **`sisaas review assess`** — tier `passive | medium | high` desde lo que cambió, nunca desde
  cuánto; pasivo probado por bytes; el markdown operativo nunca es pasivo; el `risk-paths.json`
  del proyecto sólo suma señales; `--raise` sólo sube; falla cerrado. `cli/src/lib/risk.ts`,
  `cli/src/lib/review-git.ts`, `cli/src/commands/review.ts` (c76ccd7) — §137.
- [x] **`sisaas review record`** — una sola corrección por porción, con presupuesto `max(2,
  min(200, ⌈líneas/2⌉))`; la segunda ronda se rechaza nombrando `sisaas ask add`; la causa de cada
  hallazgo se verifica contra los hunks agregados y lo preexistente nunca bloquea (c76ccd7) —
  §138, §139. Aprobar exige el ledger del reviewer (ad52f32) — §140.
- [x] **`sisaas review status`** — boundary, porción abierta, últimos registros y
  `boundary..HEAD` evaluado.
- [x] **Las bases, registradas** — `base_sha` en `sisaas story start`; `transition_sha` en
  `sisaas gate approve --phase transition` (c76ccd7) — §140.
- [x] **El presupuesto, audible** en `sisaas receipt seal --status failed` (c76ccd7) — §138.
- [x] **La prosa de los agentes** — `ss-leader`, `ss-reviewer`, `ss-implementer`,
  `ss-architecture`, `ss-security`, `ss-mutation`, la skill `ss-sdd`, `phase-11-sdd` y la
  plantilla de `feature_list` (d6adad0, 12ed01e): una corrección, el candidato congelado, sólo
  bloquea lo causado, la revisión ciega doble en `strict` + `high` — §138–§141, §143.
- [x] **El test preexistente que se pone rojo no se edita** — la regla en `ss-implementer`, el
  aviso al escribir (`hooks/warn-test-weakening.js`) y `tests_touched` en la evaluación (c8bc230)
  — §141.
- [x] **`hooks/check-secret-read.js` + `sisaas keys check`** (c8bc230) — §142.
- [x] **Las guardas de shell, también por PowerShell** — los cuatro guards de shell, el wrapper de
  InsAIts y la liberación del lock, registrados con `Bash|PowerShell` en los dos registros, y cada
  guard leyendo el dialecto de PowerShell; `check-hooks-wiring` rechaza todo matcher que vea Bash y
  no PowerShell (4290de1) — §144.
- [x] **`git worktree remove` a través de un link**, rechazado por
  `hooks/check-destructive-command.js` cuando el link apunta fuera del worktree (4290de1) — §140.
- [x] **Caracteres invisibles** — `hooks/check-nul-bytes.js` atrapa también el BOM fuera del
  offset 0, los de ancho cero, los controles bidi y el espacio duro en código (4290de1) — §145.
- [x] **`check-docs` bloquea el hueco que pasó dos veces** — un stub por sección de APLICADA, una
  entrada de índice por sección de las dos mitades, toda ancla hacia APLICADA resuelta (5a03833).
- [x] **Un mensaje sólo nombra un comando que resuelve** — `scripts/check-refusals.js` (ratchet
  sobre el AST, con la baseline que sólo achica en `scripts/refusals-baseline.txt`),
  `scripts/check-named-commands.js` + `scripts/lib/cli-surface.js` (cada `sisaas …` nombrado
  existe tal como está escrito) y `scripts/check-refusal-journeys.js` (bloqueado → la salida del
  mensaje → resuelto) (c1dcfa8) — §146.
- [x] **`sisaas status` en cuatro estados** — `● <Estado> — <por qué>` y `Next: <comando>`, `--json`;
  decisión pura en `cli/src/lib/next-step.ts`, con las funciones de `gate approve` (c43969c) — §147.
- [x] **E2E sin tokens con el Claude Code real** — `scripts/check-e2e-claude.js` +
  `scripts/e2e/fake-anthropic.js`, aislado, con un control sin hooks por recorrido (9894d51) — §148.
- [x] **`sisaas review record --outcome baseline`** — la base se registra una vez (dc6c6fc) — §140.
- [x] **Revisión de coherencia independiente (R2)** — 16 hallazgos (1 mayor, 10 menores, 5 info),
  todos arreglados en su ronda (4edb233, dc6c6fc).
- [x] **Revisión adversarial independiente (R1)** — un revisor limpio atacó CLI y hooks: 21 hallazgos (10 mayores), cuatro filtraron el secreto plantado EN VIVO por los hooks instalados. Arreglados en la ronda (commits del 2026-10-05): la herramienta **Monitor** corría shell sin ningún matcher (la clase de §144, otra vez) — auditado el binario: Bash, PowerShell y Monitor son los únicos, y `check-hooks-wiring` exige los tres; el **Grep** de Claude Code sí lee archivos ocultos; el guard del junction miraba 2 niveles (un `apps/web/node_modules` se borró); PowerShell con rutas calculadas; un `--base` acotado movía la frontera por encima de un commit de auth sin revisar; `risk-paths.json` sin commitear bajaba el tier; un rango cerrado se reabría; `pre-existing` no se verificaba; `.sisaas/rules|process|mcp-configs` nunca se revisaban; una aserción comentada contaba. Verde: 207 guards, 253 casos de secret-read, 138 recorridos de review, E2E con recorrido de Grep (omitido en Linux, donde Claude Code no ofrece Grep). Límites declarados: el ledger es un JSON escribible (frontera de confianza) y el estado de revisión vive en git.

## Defectos propios encontrados en el camino

Ninguno se buscaba: aparecieron al mapear los agentes contra el código y al ejecutar lo
construido. Salvo otro commit indicado, el arreglo está en d6adad0.

1. `check-marker-ids` disparaba sobre archivos fuera de todo proyecto (un archivo de memoria de
   Claude) diciendo que "bloquea el gate de esta fase"; ahora resuelve el proyecto desde el
   archivo (339837f).
2. El loop por historia de `ss-leader` no devolvía un REVIEW FAIL a nadie ni tenía tope; el modo
   autónomo marcaba `done` con los tests verdes, no con el veredicto; la mutación, sin tope.
3. El `receipt seal` que documentaba `ss-reviewer` no llevaba `--leaves-behind`, que el CLI exige
   para aprobar: el comando escrito no funcionaba.
4. `ss-implementer` mandaba probar un rojo ajeno con `git stash`, que
   `hooks/check-destructive-command.js` bloquea: un callejón sin salida escrito por el propio
   harness. Ahora, un worktree en la base.
5. `ss-reviewer` se contradecía dos veces —la suite entera y nunca la suite entera; nunca aprobar
   con un rojo y atribuir por contenido—. Una sola regla: bloquea lo que el candidato causó,
   probado corriendo el test en la base.
6. El riesgo por historia lo decidía "touches ≤2 files".
7. El "NEVER writes code" del leader contra el "escribí vos la épica chica" de build-first: las
   cuatro excepciones quedaron escritas en un solo lugar.
8. El reviewer afirmaba que la base de la historia "se registra al pasar a in_progress", y
   build-first revisaba "desde el commit del transition gate": nada registraba ninguna de las dos
   (c76ccd7).
9. Después del verde: el TAB con que git cierra `+++ b/<ruta>` cuando la ruta tiene espacios
   hacía PASIVO un `<script>` agregado a `docs/strategy/Market Intelligence.md`. Arreglado con
   rojo primero (c76ccd7).
10. `review record --outcome approved` sin ledger aprobaba una porción `high` con cero evidencia
    (ad52f32, 12 recorridos rojos), y la prosa del leader nombraba esa forma (12ed01e).
11. `check-spec-freeze` mandaba a editar el status a mano, salteando `story start` (c8bc230).
12. `cat .env.local` pasaba `check-destructive-command`, `check-bash-write` e InsAIts con exit 0, y
    el barrido de secretos de `ss-security` no nombraba herramienta: un `grep -r` habría impreso
    `.env.local` (c8bc230).
13. En git 2.45.1.windows.1, un `git worktree remove` siguió un junction de `node_modules` y borró
    sus archivos: la prosa manda sacar el link antes, y desde 4290de1 lo bloquea
    `check-destructive-command` (§140).
14. Dos ejes sin relación declarada —`rigor_tier` (`sisaas story tier`) y `risk`— y `ss-security`
    invocable en VERIFY sin que el leader lo nombrara. Ahora *tier = cuánta spec, risk = cuánta
    revisión*, y `plan.security` despacha ss-security antes del reviewer.
15. La herramienta PowerShell salteaba todos los guards de shell: sus matchers decían `Bash`, y
    varios hooks abrían con `if (tool !== 'Bash') exit 0` (4290de1, §144).
16. Por Bash pasaban también `git -C <dir> reset --hard`, un comando git partido con continuación
    de línea, `rm -r -f` y `cmd //c "rd /s /q"` (4290de1).
17. Tres BOM literales ya commiteados —dos en `cli/src/lib/facts.ts`, uno en
    `scripts/check-checklist-coverage.js`—: el escape de un BOM tipeado a través de la herramienta,
    que lo decodificó en el carácter invisible (4290de1, §145).
18. `copy-template.js` empaquetaba `hooks/__pycache__/` —el resto de una sonda en Python de
    InsAIts— en el bundle de cada proyecto (ef3d3ff).
19. `check-docs` no veía el hueco que ya había pasado dos veces (§121–§130, §132–§136): validaba
    sólo las anclas locales del índice (5a03833).
20. 50 nombres de comando que no corrían tal como estaban escritos: el README documentaba
    `sisaas facts register`, que nunca existió (es `facts set`); el bloque compartido de 18
    agentes mandaba a registrar con un `sisaas ask` pelado (→ `ask add`); `facts` sin `set` en
    seis agentes y en `ss-viability`; `tweak` sin `start` en `ss-leader` (c1dcfa8).
21. `check-spec-freeze` leía sólo la forma `{ stories }`: con un `feature_list.json` en lista,
    `sisaas story start` "resolvía" y la misma escritura se volvía a rechazar (c1dcfa8).
22. `readState` mandaba a un proyecto v2 a `git checkout -- state.json`, que ahí no existe: el
    archivo es `.sisaas/state.json` (c1dcfa8).
23. El governor de comandos pesados mandaba a `git stash` para confirmar una atribución, que el
    guard destructivo rechaza: el tercer lugar con ese callejón (c1dcfa8).
24. Tres afirmaciones falsas sobre `status`: comentarios en `state.ts` y `tweak.ts` decían que mostraba
    historias, recibos y el carril directo (no mostraba ninguno), y `founderQuestions` contaba asks
    `harness`/`post_build` como preguntas al founder (c43969c).
25. Cada hook corre dos veces en un proyecto de `sisaas init` —el plugin y `.claude/settings.json`
    del proyecto—; sólo un E2E con el Claude Code real podía verlo (9894d51). Reportado, no arreglado.
26. R2-01 (mayor): el rechazo "new work, not a correction" mandaba a escalar sin `--head`, y el trabajo
    `high` sin revisar quedaba detrás del boundary (dc6c6fc). Con él: rechazos de `review record` sin
    `--base/--head` concretos (el comando nombrado fallaba "No base"); un re-registro idéntico que decía
    "spent"; `next` que ignoraba `build_shape`; `story start` rechazado en build-first; la excepción (b)
    del leader, que `SPEC FREEZE` rechazaba (ahora el carril `sisaas tweak`); contradicciones en la prosa del
    reviewer, el implementer y el protocolo doble (4edb233, dc6c6fc).
27. `check-cli-smoke` corría `init` sin `--no-gh` —en una máquina autenticada podía crear un repo real en
    GitHub—; `warn-unguarded-write` disparaba dentro de un carril `tweak` abierto; y `check-named-commands`
    validaba flags pero no valores de elección: aprobó `--outcome baseline` antes de que existiera (dc6c6fc).

## Verificado ejecutando

- `scripts/check-review-assess.js` — 92 recorridos contra el CLI compilado sobre repos git
  temporales. Rojo primero: 71 de los 77 iniciales fallaban antes de implementar, y la ronda de
  ad52f32 sumó 15 (12 aprobaban sin ledger). 23/23 mutantes muertos.
- `scripts/check-secret-read.js` — 146 casos, rojo primero, 25/25 mutantes;
  `scripts/check-keys-check.js` — 28 casos, 10/10; `scripts/check-test-weakening.js` — 21 casos,
  8/8 (c8bc230).
- `check-marker-ids` — 8 casos, rojo exactamente en los dos apuntados (339837f).
- Sobre la historia real del harness: `sisaas review assess --base 920a762 --head 339837f` →
  `high` (`shell_source`: el workflow de CI), 4 archivos, 132 líneas.
- Sondas del 2026-10-04 en un repo temporal: el mismo diff `high` da `plan.dual: true` bajo
  `strict` y `false` bajo `fast`; `service_role` en un `.md` bajo `agents/` da `high`
  (`privileged_key`), y la misma línea en un `guide.md` bajo `docs/` da `passive`.
- CI verde en Linux (run 37198323437).
- Ola 2b, rojo → verde (4290de1): `check-hooks-wiring` 8 errores → 0; `check-guard-integrity` 57
  fallas → 171 guards; `check-heavy-command` 14 → 85 casos; `check-secret-read` hasta 191 casos;
  `check-nul-bytes` 18 → 36; mutantes 40/40. Medido además: sumar sólo el nombre de la
  herramienta alcanzaba para 25 de 32 formas; el resto pedía leer el dialecto.
- Re-ejecutado para la doctrina, con eventos fabricados sobre los hooks commiteados antes
  (6b03f45) y después (5a03833): `Remove-Item -Recurse -Force src`, `git reset --hard` y
  `Get-Content .env.local` por PowerShell, 0 → 2; `git -C <proyecto> reset --hard`, `rm -r -f src`
  y `cmd //c "rd /s /q src"` por Bash, 0 → 2; `gci -r src | Remove-Item -Force`, 0 → 0 (sin
  cubrir); y un heredoc de Bash con `Remove-Item -Recurse -Force src` en el cuerpo, 0 → 2 (el falso
  positivo nuevo). Los `check-secret-read` y `check-nul-bytes` commiteados: 191 y 36 casos, 0 fallas.
- `check-docs` (5a03833): rojo sobre una copia del árbol con seis defectos plantados que la versión
  anterior dejaba pasar; verde 85/85 · 151/151 · 85/85 (cada corrida imprime la cuenta del día).
- `copy-template` (ef3d3ff): un `.pyc` plantado no llega al bundle; 22 hooks empaquetados = 23
  fuentes menos `hooks.json`.
- Ola 3 (c1dcfa8): `scripts/check-refusals.js`, 205 sitios —99 en banda, 4 humanos, 11 por diseño,
  1 propagación, 90 congelados—, self-test con 12 fixtures y 18/18 mutantes;
  `scripts/check-named-commands.js`, 53 violaciones en la primera corrida, 50 reales y arregladas
  (el exit 0 de commander ante `sisaas nope --help`, medido antes de confiar en él);
  `scripts/check-refusal-journeys.js`, 12 recorridos —11 en banda, 1 fuera de banda (la salida de
  `frozen_paths`), 0 callejones—, con los dos callejones reales rojos antes de su arreglo. CI verde
  (run 37209500337).
- Leído en el código commiteado para la doctrina: la baseline tiene 90 líneas, todas de
  `cli/src/commands` (`ask.ts` 15, `story.ts` 12, `receipt.ts` 11, …), y hay 11 marcas
  `refusal:by-design` (5 `operator-knowledge`, 3 `world-action`, 3 `human-authority`).
- Ola 4 (c43969c): rojo en 41 de 54 contra el build anterior; 169 casos en
  `scripts/check-status-states.js`, cada `Next:` impreso corrido hasta resolver; 25/25 mutantes;
  `gate approve` byte a byte igual en 9/9 casos y `review status` en 16/16. CI 37214006239, 40/40.
- Ola 5 (9894d51): Claude Code 2.1.289, 9 sesiones, 18 requests, todas `POST /v1/messages?beta=true`;
  el valor plantado de `.env.local` en 0 requests; ningún intento de salir de la máquina; 3/3 corridas
  de ~22 s; 5/5 mutantes.
- R2 (4edb233, dc6c6fc): rojo primero en 29 recorridos de revisión y un callejón en los de rechazo;
  final 119/119 recorridos de revisión y los 49 checks verdes; CI 41/41 con el E2E en Linux.

Doctrina: CATEDRA §137–§148 (y el bloque "Re-evaluado contra v4.0.0" de §105).

---

# Sprint 24 — Cerrar lo que el 23 dejó abierto: un hook una vez, riesgo calibrado contra lo real, cero rechazos sin salida (2026-10-05)

> Orden: cerrar todo lo que el Sprint 23 y su revisión adversarial (R1) dejaron en PENDING, con el
> mismo método — rojo primero, cada rechazo con salida, un agente pesado a la vez. La doctrina vive
> en `CATEDRA-CORRIDAS.md` §149–§152; esto es la historia.

## Lo hecho

- [x] **Cada hook corre una vez; manda la copia del proyecto** — la del plugin difiere sólo si el
  proyecto registra el mismo archivo, para el mismo evento, con un matcher que cubre la herramienta,
  y la copia existe (`hooks/lib/defer-to-project.js`). E2E: 8/8 sesiones con cada hook una vez;
  fuera de proyectos el plugin sigue frenando. Las notas `_doc`/`_note` pasaron a `hooks/README.md`
  y `check-hooks-wiring` rechaza claves que Claude Code no lee (377ab58) — §149.
- [x] **Las evasiones que dejó R1, cerradas** — expansión de llaves, rutas armadas en one-liners,
  `git show <rev>:<secreto>`, tar/zip a stdout, `git checkout/restore .`, `Start-Process`, opciones
  del gestor de paquetes antes del script en el governor, y asserts tautológicos como debilitar
  (377ab58). Mutantes 5/5 y 17/17.
- [x] **Calibración contra 104 rangos reales** del proyecto de prueba y una corrida de campo, en sólo lectura, y P1–P8
  adoptados en `cli/src/lib/risk.ts` (fa4e9b4) — §150. P9, en prosa: `agents/ss-architecture.md`
  siembra `risk-paths.json` con los directorios de IA y de autorización.
- [x] **El ledger con hash, y un log de revisión que un checkout no retrocede** —
  `.sisaas/review-log.jsonl`, append-only (fa4e9b4) — §152.
- [x] **Cero rechazos sin salida** — los 90 congelados, a 0; baseline vacía, techo 0 (7cb2d01) — §151.
- [x] **`sisaas freeze add|remove|list`**, con `remove` del founder: el guard destructivo se lo frena
  a un agente por Bash, PowerShell y Monitor (7cb2d01) — §151.
- [x] **Los huecos de `status`** — `sisaas gate revised` registra que una gate devuelta se revisó; una
  pregunta del founder que bloquea una gate posterior sale bajo el titular; per-story, una historia
  "done" sin recibo aprobado es Checking; `trajectory` muestra PowerShell y Monitor (7cb2d01).
- [x] **`check-docs --self-test` y `check-spec-rows --self-test` en CI**; `check-spec-rows` ya no sale 2
  fuera de un proyecto (7cb2d01).
- [x] **CATEDRA en tres partes** — CATEDRA-APLICADA.md pasó la alarma de 240.000 bytes; §121 en
  adelante, lo aprendido corriendo el harness sobre proyectos reales, se movió verbatim a
  `CATEDRA-CORRIDAS.md`, con stubs e índice redirigidos y `check-docs` cubriendo la tercera parte
  (rojo primero: la versión anterior no vio un stub faltante, un ancla rota ni un tamaño excedido
  en el archivo nuevo; ahora los tres, y su self-test tiene un caso de tercera parte).
- [x] **Revisión adversarial R4** — 16 hallazgos (5 mayores), todos arreglados en la ronda
  (7e08d44, 285fee2): el plugin cede el paso SÓLO a una copia idéntica (sha256, con su lib) bajo el
  comando canónico, y `session-start` avisa `sisaas upgrade` si difieren — §149; los archivos de
  control del harness (`.claude/hooks/**`, `.claude/settings*.json`, los campos de guarda de
  `state.json`) se rechazan a la escritura del agente; el espejo de revisión ya no cierra nada —
  §152; el quitacomentarios es un lexer y falla hacia no quitar; las configs MCP son política de
  revisión; más evasiones de secretos, formas de debilitar tests, comandos del governor y resets
  destructivos cerrados. 194/194 recorridos de revisión, 16 journeys, baseline de rechazos en 0.

## Defectos propios encontrados en el camino

1. Los dos registros de hooks corrían el mismo guard dos veces, con el texto que llegara primero.
2. Cuatro guardas "Unknown gate" en el CLI que nunca podían dispararse (borradas al quemar la baseline).
3. El token `middleware` se había puesto para el archivo de auth de Next, y Next 16 lo renombró a
   `proxy.ts`: la frontera de auth del proyecto de prueba era invisible para `review assess`.
4. El escaneo de sinks leía comentarios: "no dangerouslySetInnerHTML" hacía `high` a un componente.
5. `check-spec-rows` salía 2 corrido desde la raíz del repo, así que el conjunto de checks no se
   podía correr entero.
6. La regla de §149 tal como salió en 377ab58 era un agujero (R4-01/02): el plugin cedía el paso a
   cualquier archivo con el nombre correcto, así que reemplazar la copia del proyecto por
   `process.exit(0)`, falsear el comando, o tener un proyecto anterior al sprint apagaba el guard.
7. Descongelar era del founder por comando, pero un Edit directo de `state.json` descongelaba igual (R4-05).
8. El espejo `.sisaas/review-log.jsonl` —gitignored, sin hash, escribible— cerraba rangos: una línea
   falsa dejó un rango de auth sin revisar como `already_reviewed` (R4-03).
9. El quitacomentarios de P1 cortaba en cualquier `//`, también dentro de un string: `const sep =
   "//"; return eval(s)` escondía el sink (R4-04).
10. Un mensaje reescrito al quemar la baseline cambió de sentido (el `ask add` sugerido perdía el
    owner); `receipt seal` sellaba un id inexistente; `keys check` podía imprimir un fragmento de un
    valor multilínea como nombre (R1-18, abierto desde R1) (285fee2).

## Verificado ejecutando

- E2E con el Claude Code real: 8/8 sesiones con cada hook una vez, y todos los recorridos bloquean.
- `check-review-assess`: 24 recorridos nuevos, rojos primero; 169/169. Calibración: los 12
  movimientos predichos, en la dirección predicha.
- `check-refusals`: 211 sitios — 196 en banda, 3 humanos, 11 por diseño, 1 propagación, 0 fuera de
  banda; techo 0. `check-refusal-journeys`: 14/14 con salida, 0 callejones.
- `check-docs --self-test`: 6 árboles fixture; el limpio pasa, los cinco con un defecto salen 1.

Doctrina: CATEDRA §149–§152 (§149 y §152 corregidos tras R4).

# Sprint 25 — Búsqueda de memoria, saneamiento y detección de conflictos (2026-11-17)

## Lo hecho — primera ola (5 de 14 adopciones)

- [x] **`ss-memory --text` busca en `content` y `findings`**, no sólo en `what` — bloqueos, incidentes
  y hallazgos eran inencontrables por texto (engram) — §153.
- [x] **El almacén de aprendizaje se sanea al escribir** — credenciales y `<private>` redactados en
  `appendObs()`; la lista de formas pasó a `hooks/lib/secret-shapes.js`, compartida con
  `check-mcp-secrets` (engram v3.7.1) — §154.
- [x] **`check-conflict-markers`** en el pre-commit y el CI de cada proyecto y en el CI del harness
  (gentle-shell v4.8.0) — §155.
- [x] **`review status` muestra el texto de los hallazgos no bloqueantes**, no sólo cuántos
  (gentle-ai v4.5.0) — §156.
- [x] **`ss-reviewer`: qué hace bloqueante a un hallazgo, la prosa que es contrato y sondas propias**
  (gentle-ai v4.5.0, `verify-method.md`) — §157.
- [x] **El CI de `main` estaba rojo desde el 2026-11-16**: el README decía 52 checks y había 55
  (`check-surface-claims`). Ahora dice 59.

Cuatro de las cinco las implementó un agente distinto del que integró (Codex: 1, 3, 4; Sonnet: 2, 5),
cada una en su worktree; la integración las leyó y corrigió dos defectos antes de aceptarlas.

## Lo que falló, en orden

1. `ss-memory --text` nunca encontró un bloqueo, un incidente ni un hallazgo de seguridad desde que
   existe: el buscador suponía un campo y el escritor usaba otros tres.
2. El almacén global de aprendizaje guardaba crudo el texto de auditorías de seguridad.
3. La redacción, tal como llegó: si faltaba el redactor, también borraba `ts`, `pid` y `event`.
4. `review status`, tal como llegó: un ledger que ya no verificaba convertía todo el status en un
   rechazo.
5. El README mintió un mes sobre el número de checks y el CI de `main` quedó rojo sin que nadie lo
   viera; como un paso fallido corta el job, los pasos posteriores —la E2E entre ellos— no corrieron.

## Verificado ejecutando

- 42 de los 43 checks del CI, verdes en la rama. `check-ss-memory` 4/8 → 8/8;
  `check-learning-redaction` 14 fallos → 0; `check-conflict-markers-test` rojo → verde;
  `check-review-assess` 195 → 201 recorridos. Todos rojos primero.
- `check-e2e-claude` falla **igual en `main` y en la rama** en macOS, con Claude Code 2.1.326 y con
  el 2.1.289 que fija el CI: las guardas de la copia del proyecto no se ejecutan (7 recorridos). No lo
  causa este sprint; queda abierto en PENDING §7.

Doctrina: CATEDRA §153–§157 y §105 (re-evaluado el 2026-11-17).


# Sprint 26 — Actualizaciones, memoria y pruebas en macOS (2026-11-17)

> La doctrina vive en `CATEDRA-CORRIDAS.md` §158–§167; esto es la historia.

## Lo hecho — segunda ola (9 adopciones)

- [x] **Upgrade transaccional**, con before-images y rollback incluso de escrituras MCP
  (gentle-ai v4.4.0) → §158.
- [x] **Captura idempotente**, identidad estable y búsqueda en el log vivo y `.1`
  (engram v3.3.0) → §159.
- [x] **Frescura de memoria al leer**, por tipo y sin cambiar el formato (engram) → §160.
- [x] **Lint de tests entregados**, SHA histórico literal y TMPDIR dentro del repo
  (gentle-shell) → §161.
- [x] **Scratch ledger**, con sesión dueña, identidad git y limpieza sólo de entradas registradas
  (gentle-shell) → §162.
- [x] **Aviso de ocupación de contexto**, una vez por cruce y lectura acotada del transcript
  (gentle-shell) → §163.
- [x] **Ratchet de tamaño de prompts** y protocolo dual bajo demanda (gentle-ai v4.5.0) → §164.
- [x] **Tope de reportes con conservación del texto y un pedido de resumen**, sin prometer
  truncamiento en tránsito (gentle-shell) → §165.
- [x] **Refuter antes de gastar la corrección**, para medium y high (gentle-ai v4.1.0 #5345)
  → §166.

Seis adopciones las implementó Codex y tres Sonnet, cada una en su worktree; integró el orquestador.
Codex corrigió el CI. Además, Sonnet encontró el bug de la E2E en macOS → §167.
Las superficies quedaron en README 63 checks y ARQUITECTURA 24 hooks, 30 comandos CLI.

## Decisiones de integración

- **Memoria vencida incluida por defecto**, detrás de la fresca; `--fresh-only` permite ocultarla.
  La primera versión la excluía: con pocos proyectos separados por meses, vaciaba la memoria justo
  al iniciar otro (§160).
- **Aviso de contexto fuera de Read/Grep/Glob**, para no lanzar Node por cada lectura; matcher
  verificado por `check-hooks-wiring`. Sólo lee el último 1 MiB del transcript (§163).
- **`build-first` volvió inline.** Se había movido suponiéndolo raro, pero pertenece a `fast`, el
  perfil por defecto de init. "Dual blind review" sí quedó bajo demanda con `plan.dual` (§164).

## Lo que falló, en orden

1. El tipo de los detalles no bloqueantes de status no conocía el grupo `refuted`: falló
   `tsc --noEmit`, no corrió el build y el dist viejo hizo fallar otros 4 pasos. Se corrigieron los
   tipos, sin `any`.
2. El paso de determinismo de copy-template reutilizaba `/tmp/template-a`; `mv` anidaba el bundle.
   Se cambió a un directorio temporal único.
3. `check-heavy-command` dependía de `ps`, bloqueado en sandbox: enumeración de procesos inyectable
   y cobertura de la salida conservadora ante error (112 casos).
4. `check-review-assess` era intermitente: el auto-maintenance de git podía empaquetar el objeto
   suelto que borraba una fixture. Se desactivó en las fixtures.
5. La E2E de macOS contaba rutas escritas distinto como lugares distintos: `os.tmpdir()` daba
   `/var/folders/…`, Node resolvía `argv[1]` a `/private/var/…`. `norm()` ahora usa
   `fs.realpathSync.native`. Era el test, no el producto (§167).

## Verificado ejecutando

- Corrida local final registrada al integrar: todos los bloques `run:` de harness-checks.yml,
  49 pasos, 0 fallos, más `tsc --noEmit`.
- Upgrade: fallo tras quinta copia y escritura parcial, exit 0 con árbol mezclado → exit 1 con
  restauración idéntica en bytes, modos y rutas. Captura: caída exit 73 entre append y cursor,
  11 observaciones en vez de 7 → 7.
- Lint: 55 fallos → 129 casos sin fallos; memoria: 8/20 → 20/20; scratch ledger: rojo → verde;
  contexto: 20 invocaciones; ratchet: líder +1.028 B rechazado y self-test de 11 casos.
- Report cap: 15 fallos → 26 casos verdes; muertos los mutantes sin loop guard y cap 41. Evento
  verificado contra 2.1.289 y sesión viva con API falsa. Refuter: 14 fallos → 223 recorridos verdes
  (22 nuevos).
- E2E macOS con 2.1.326 y 2.1.289: 7 recorridos fallaban, Firing 1/7 → Firing 7/7; sólo queda
  `powershell-control` local por falta de `pwsh` (Ubuntu CI lo tiene). Proyecto enlazado verificado
  en 3 combinaciones de cwd y `CLAUDE_PROJECT_DIR`: la copia del producto no estaba afectada.

Doctrina: CATEDRA §158–§167.

# Sprint 27 — Límites de guards: cierres parciales, captura concurrente y recuperación tras muerte abrupta (2026-11-18)

> Cinco implementaciones sobre los límites de PENDING §4, §5 y §7, integradas sin conflictos.
> La doctrina vive en `CATEDRA-CORRIDAS.md` §168–§176; esto es la historia.

## Lo hecho

- [x] **Guard de secretos:** asignaciones literales, listas de nombres hacia lectores reconocidos
  y traslado tar sin confundirlo con un volcado → §168.
- [x] **Sandbox separado y opt-in**, incluido en los proyectos generados, con límite de Windows
  nativo y sin atribuirle una denegación real aún no probada → §169.
- [x] **Heredocs como datos**, distinguiendo sustituciones y cuerpos ejecutados → §170.
- [x] **Inspección acotada de scripts locales y de paquete**, incluso con escotilla de escritura;
  formas PowerShell y listas de argumentos con comas → §171 y §176.
- [x] **Recorridos de rechazo ampliados** y mensaje de `receipt verify` corregido para pedir la
  evidencia que exige su sello → §172–§173.
- [x] **Captura con exclusión global sobre toda la decisión**, publicación del lock por rename
  y omisión tras 200 ms sin avanzar cursor → §174.
- [x] **Upgrade recuperable tras muerte abrupta**, journal anterior al apply y recuperación antes
  de leer desde `upgrade`, `doctor` o `status` → §175.

## Evidencia de los implementadores

- Secretos: primera ampliación con 8 fallos entre 330 casos; cierre en 337 casos sin fallos.
  El smoke detectó la ausencia de los dos archivos del perfil opt-in.
- Shell: cuatro ciclos rojo → verde, 330 controles finales; no se declara agotada la clase.
- Rechazos: 15 → 25 recorridos y 13 → 22 sitios distintos; 19 en banda y 6 correcciones de
  entrada `by-design`, cero callejones inesperados. El mensaje viejo de verificación fallaba
  al exigir el sello dos muestras y recibir cero; cinco mutaciones temporales fueron rechazadas.
- Captura: el original produjo 12 correcciones donde correspondía una; siete problemas detectados
  por el check ampliado. Controles con 12 procesos por pipeline, contención, reintento y dueño muerto.
- Upgrade: SIGKILL real durante la quinta copia; recuperación byte idéntica por los tres comandos,
  upgrade posterior y rechazo conservador con imagen faltante.

## Integración y verificación

- `tsc --noEmit` y build pasaron antes de ejecutar el runner. Primera corrida de
  `python3 .git/run-ci.py`: `steps 49 fails 0`; repetida tras documentar, también 0 fallos.
  No se necesitó una corrección adicional de código.
- `tsc --noEmit` y los checks documentales pedidos, incluido el self-test de `check-docs`,
  pasaron de nuevo tras documentar.
- Guard integrity: 330 controles; secret-read: 337 casos, 0 fallos, también ejecutados al integrar.
- `check-surface-claims`: 11/11 afirmaciones verificadas; se conservan README 63 checks y
  ARQUITECTURA 24 hooks, 30 comandos CLI.
- E2E intentado mediante `node scripts/check-e2e-claude.js`: exit 1 por
  `listen EPERM 127.0.0.1`. No se declara E2E verde. El runner omite ese bloque y el bloque
  de conflictos que incluye `--ci`.

## Lo que sigue abierto

Patrones **no agotados**, programas arbitrarios en el guard de secretos, generación dinámica y
anidamiento profundo; sandbox sin denegación real del SO probada y sin Windows nativo; recorridos
faltantes por familia; borrar logs y cursores elimina evidencia de deduplicación. Captura sin
verificación nativa en Windows/Linux; upgrade sin prueba de corte eléctrico físico ni Windows,
sin exclusión concurrente y dependiente de imágenes o backup externo. Siguen la autoría del
refuter (§166), la del ledger (§152) y `powershell-control` local sin `pwsh` (§167).

Doctrina: CATEDRA §168–§176. Los cierres parciales y pendientes conservan su lugar en PENDING.

# Sprint 28 — El aprendizaje cierra con evidencia y la corrección empieza por su causa (2026-11-18)

> La doctrina de este sprint vive en `CATEDRA-CORRIDAS.md` §177–§182.

## Lo hecho

- [x] Resolver lecciones mediante evidencia append-only separada; lectura histórica explícita → §177.
- [x] Sugerir nombres existentes antes de elegir el patrón, sin fusionar ni imponerlos → §178.
- [x] Procedencia saneada por observación, conservando IDs y compatibilidad histórica → §179.
- [x] Conservar sólo lecciones verificadas y costosas de reconstruir; buscar y enmendar → §180.
- [x] Delegar por una razón nombrada, conservando las excepciones del líder → §181.
- [x] Registrar causa diagnosticada y evidencia de parciales/bloqueados; el líder enruta §19 → §182.

## Evidencia de los implementadores

- Resolución: lector de 21/23 en rojo a 23/23; ledger append-only y observaciones intactas.
- Nombres canónicos: 20/27 inicialmente, lector final 26/26 e integración trasladada al smoke CLI.
  Coincidencia por dos tokens y Dice ≥0,5, o distancia de edición ≤20 % para nombres de ≥5 caracteres.
- Procedencia: cuatro errores iniciales por ausencia de procedencia; cierre con replay y concurrencia.
- Causa parcial: tres recorridos rojos por comando ausente y clasificación de bloqueados corregida;
  cierre del implementador con 28/28 recorridos.
- Criterio de lecciones: crecimiento reportado de 840 B; delegación por razón: 170 B.
  Los allowances de integración son aditivos; ningún número de baseline se reemplaza.

## Integración y verificación

- Tres conflictos de aplicación resueltos: dispatcher y pruebas conservan `resolve` y
  `suggest-pattern`; baseline conserva todos los allowances de ambos lados.
- El smoke sembraba observaciones directamente y chocaba con la guarda de escritor único:
  ahora genera su fixture mediante `ss-learn-capture.js`, conservando los conteos esperados.
- El lector integrado pasa 30/30, incluida resolución con vigencia y procedencia; redacción,
  smoke y 28 recorridos de rechazo pasan al integrar.
- La primera corrida del runner registró `steps 49 fails 2` durante esa corrección;
  la repetición integrada terminó con `steps 49 fails 0`. Typecheck y build pasaron antes del runner.
- Tras documentar, typecheck y build volvieron a pasar; el runner final terminó con
  `steps 49 fails 0`. Pasaron los ocho checks documentales pedidos, incluido el self-test.
  `check-surface-claims` no pidió actualizar conteos de README ni ARQUITECTURA.
- La búsqueda de marcadores sólo encuentra fixtures deliberados; el self-test de la guarda pasa.
  El entorno denegó crear `.git/index.lock` al ejecutar `git add -A`: el índice aún conserva
  entradas sin fusionar, por lo que `--staged` no certifica la resolución del árbol de trabajo.
  El runner omite el bloque de conflictos con `--ci` y la E2E de Claude; cero fallos no los certifica.

## Lo que sigue abierto

Resolución global exacta sin reapertura ni cierre retroactivo automático; búsqueda léxica sin
cobertura de todos los sinónimos; procedencia histórica no reconstruida y cachés sin evidencia
marcadas `unknown`; diagnóstico omitible mediante edición manual del JSON. Los criterios de
calidad y delegación requieren juicio del agente. El seguimiento elegido vive en PENDING.

Doctrina: CATEDRA §177–§182.
