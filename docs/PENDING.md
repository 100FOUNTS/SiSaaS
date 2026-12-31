# Pending — lo que falta del harness

> **Este archivo es exclusivamente lo que falta de SiSaaS** (el harness). Escrito porque
> un plan que vive en una conversación es un plan que muere con ella — la misma lección
> por la que existe el canal de handoff, aplicada a esta lista.
>
> Lo ya entregado se resume en `ROADMAP.md`.
>
> **Última actualización:** 2026-12-09 — §11, el lote «achicar antes de agregar» (§185). Antes: 2026-12-09 — §10, la interfaz por harness (construida, incluido `sisaas import` y el costo por historia en tokens). Antes: 2026-12-08 — §10 decidida, sin construir. Antes: 2026-11-18 — §9, lo que no espera a multi-proveedor. Antes: 2026-11-18, después del Sprint 28 (aprendizaje y diagnóstico;
> límites de esta adopción en §8, además de los anteriores).

---

## 1 · Bloqueados por uso real — se destraban corriendo, no programando

- **Calibrar el umbral de viabilidad ≥75 por core.** Documentado como convención sin calibrar
  en los seis cores. Necesita 2+ proyectos completados para que `ss-learn` tenga señal.
  **Es del fundador** (§185, §11 de este archivo): correr SiSaaS en un 2.º y un 3.er proyecto real.
- **Probar `impeccable` en una historia con UI real.** La inspección estática dice que está
  bien construido; nada reemplaza usarlo una vez.
- **Calibrar `risk: low|normal` con historias reales.** El mecanismo existe (§102,
  `StoryRisk`, ciclo reducido en Phase 11) — lo que falta es validar los tres criterios de
  `low` contra historias terminadas. *(Este item decía "definirlo sería intuición con formato
  de regla" cuando ya estaba definido e implementado — la lista también deriva. Y decía
  "cuatro criterios": el cuarto, `≤2 archivos`, salió el 2026-10-04, y desde entonces `risk`
  decide sólo lo que corre antes del código — cuán hondo se revisa sale del diff, §137.)*
- ~~**Calibrar las señales de riesgo de `sisaas review assess` con porciones reales.**~~ **Cerrado el 2026-10-05** (fa4e9b4, §150: 104 rangos y 863 commits de dos runs reales; P1–P8 adoptados). El
  mecanismo existe (§137): siete señales de ruta, patrones sobre las líneas agregadas, el
  markdown operativo, `risk-paths.json`, la porción de 400 líneas — todo elegido leyendo, nada
  medido contra las porciones de un proyecto. Lo destraba un run `build-first` que registre
  cada porción con `sisaas review record`: `review_log` dice cuántas salieron `high`, cuántas
  de ésas no dieron un solo hallazgo (falsas alarmas) y si alguna `medium` bajo presupuesto
  escondió un defecto que apareció después. **No bajar una señal leyendo:** el diseño falla
  hacia más revisión a propósito, y bajarla sin datos es la misma adivinanza que §105 rechazó.
- **`service_role` en markdown operativo da `high` — calibrar.** Medido el 2026-10-04: una
  línea de un `.md` bajo `agents/` que nombra `service_role` da `high` (`privileged_key`); la
  misma línea en un `.md` bajo `docs/` da `passive`. Es deliberado (la prosa de agentes es
  comportamiento), pero en un harness cuyos agentes explican RLS va a disparar seguido.
  Decidir con datos si el markdown operativo se escanea por llave privilegiada o sólo por
  forma de credencial.
- **Correr la revisión ciega doble sobre una porción real** (§143). El plan está probado
  (`dual: true` sólo con `strict` + `high`); el protocolo —dos jueces en fila, la fusión,
  `for_founder`— nunca corrió.
- **El puente de implementación n8n.** Solo n8n tiene puente desde `ss-solution-design`.
  **No hacer nada hasta que un proyecto real lo pida.**
- **Correr un proyecto con otro `core`.** Toda la doctrina deriva de UN proyecto corrido por
  su propio autor. Cinco de los seis cores no los ha corrido nadie; un proyecto `business` o
  `concept`, chico a propósito, dice más sobre este harness que cualquier item programable.
  Sigue siendo **lo que más vale de esta lista**.

## 2 · Lo que la auditoría del 2026-08-22 dejó abierto

La segunda pasada del Sprint 20 (mismo día) cerró la mayoría de la lista original: tres
checks nuevos en CI (`check-surface-claims` para README/SOUL/ARQUITECTURA,
`check-parallel-lists` para las listas paralelas del CLI, `check-hooks-wiring` para
`hooks.json ↔ hooks/`), `template/state.json` y `template/progress/` borrados con
`check-doctrine-sync` apuntando a `INITIAL_STATE`, la guarda de comandos destructivos sin
bypass por `cd` (y `check-guard-integrity` ejercitando 12 casos, fixtures incluidos),
rotación de `observations.jsonl`, el dialecto numérico fuera de los 24 frontmatter/títulos
de agentes, `ss-learn` con los tres passes en orden y ruta de `apply` para doctrina,
`ss-audit → ss-sdd` sin autoprohibición, `ss-status` delegando en `sisaas status`,
`declared_by` eliminado del manifest (y el check escaneando también
`template/docs/process/phases/` — encontró 3 skills sin registrar), `ss-security-seo`
dentro del contrato en ambos agentes, y el mapa de dependencias movido a ARQUITECTURA con
alarma de tamaño en `check-docs`.

**Cerrado el 2026-08-23 — los nueve items, por orden del founder ("resuelve toda la 3").**
El detalle completo vive en ROADMAP Sprint 21. Lo que conviene saber al releer esta sección:

- La división de CATEDRA se hizo con la regla de búsqueda intacta (todo § se ENCUENTRA por
  CATEDRA.md; cuerpos §56+ en CATEDRA-APLICADA.md, que es la mitad que crece).
- `tools:` por agente se **rechazó con registro** — los cuatro NEVER son de ruta, no de
  herramienta, y las guardas físicas ya codifican esas rutas. Se reabre solo si Claude Code
  soporta restricciones por ruta en frontmatter.
- La dieta de viability fue deduplicación (el template inline vs el shippeado — §117), no
  consolidación de capas: las meta-reglas se revisaron una por una y cada una es un mecanismo
  distinto con su fallo medido. La consolidación de capas *con el founder* sigue disponible
  si algún día molesta el peso — pero ya no es el candidato nº 1 a nada.
- El "dialecto numérico residual en prosa" resultó contener **dos lógicas vivas rotas**
  (el pre-commit del template y el `-ge 11` de init.sh) — no era deuda editorial, era deuda
  de ejecución. §123 otra vez.

## 3 · Re-sello de documentos

`gate verify` indica cómo corregir un sello cuando cambia un documento de otra fase.
El re-sello conserva la revisión humana del contenido.

## 4 · Lo que el Sprint 23 dejó abierto (2026-10-04) — y lo que cerró el 24

Cerrado el 2026-10-05 (Sprint 24; el detalle, en ROADMAP): ~~el doble disparo de hooks~~ (377ab58,
§149) · ~~`_doc`/`_note` en `hooks.json`~~ (377ab58: a `hooks/README.md`) · ~~las evasiones que dejó R1~~
—expansión de llaves, rutas armadas en one-liners, `git show <rev>:<secreto>`, tar/zip a stdout,
`git checkout/restore .`, `Start-Process`, opciones del gestor antes del script, `expect(true)`—
(377ab58) · ~~los 90 rechazos congelados~~ y ~~la salida de `frozen_paths` sin comando~~ (7cb2d01,
§151) · ~~la gate devuelta que nunca salía lista~~ (`sisaas gate revised`), ~~per-story sin "Checking"~~
y ~~`trajectory.ts` sin PowerShell~~ (7cb2d01) · ~~sin self-test permanente de `check-docs`~~ (7cb2d01) ·
~~el ledger y el estado de revisión reescribibles sin rastro~~ (fa4e9b4, §152, con su límite abajo) ·
~~calibrar las señales de riesgo con porciones reales~~ (fa4e9b4, §150). Y tras la revisión R4
(7e08d44, 285fee2): ~~R1-18, `keys check` imprimiendo fragmentos de un valor como nombre~~, ~~el
espejo de revisión que cerraba rangos~~, ~~la copia del proyecto que cualquier archivo podía
suplantar~~, ~~el descongelamiento por un Edit de `state.json`~~.

Sigue abierto de ese sprint:

- ~~**Variables literales y listas de nombres hacia lectores reconocidos en el guard de secretos.**~~
  **Cerrado el 2026-11-18 (Sprint 27, §168)**. Sigue fuera el interior de `node seed.js` y los
  programas arbitrarios; la clase de patrones permanece **no agotada** (§142).
- **`plan.dual` no tiene un recorrido que lo fije** (§143). Se verificó a mano (`strict` → `true`,
  `fast` → `false`). Cerrable por el harness, y barato.
- ~~**Las formas de PowerShell enumeradas sin cubrir**, incluido `New-Object IO.StreamWriter`
  y `Start-Process -ArgumentList` con comas separadas por espacios.~~ **Cerrado el 2026-11-18
  (Sprint 27, §176)**; controles para las demás formas ya cubiertas. La clase está **no agotada**.
- ~~**Un heredoc de Bash leído como comando.**~~ **Cerrado el 2026-11-18 (Sprint 27, §170)**:
  datos, sustituciones y cuerpos ejecutados se distinguen sin omitir consumidor ni destino.
- **Los tres límites de diseño del ratchet de rechazos** (§146): un rechazo de varias ramas se
  juzga como un mensaje; el texto de helpers de otro archivo no se sigue; el exit dinámico del
  wrapper de InsAIts no se cuenta.
- **La herramienta PowerShell con un modelo real** (§148): el E2E la probó con el modelo guionado y
  la herramienta activada a mano (opt-in en 2.1.289). Se destraba corriendo.

## 5 · Lo que el Sprint 24 dejó abierto (2026-10-05)

- **El pre-commit nunca aplicó `arch-boundaries` en proyectos v2** — **cerrado**: buscaba el check en
  `scripts/` y v2 lo trae en `.sisaas/scripts/`; imprimía "not shipped" y dejaba pasar la importación
  prohibida. Rojo/verde con el fixture (hook viejo 0, nuevo 1).
- ~~**Diferir a un settings que no se cargó**~~ — **cerrado (851e489)**: los guards que bloquean
  NUNCA difieren; corren desde las dos copias con el mismo veredicto, así que si Claude Code no
  cargó los settings del proyecto el plugin guarda igual. Sólo difieren los hooks de aviso/registro.
- **La pregunta del founder que bloquea una gate posterior** (B4b) sale ahora como la línea bajo el
  titular, sin parar una corrida en auto. La regla fuerte —que encabece cuando contestarla
  destrabaría la próxima gate humana— sigue sin decidir: no frenar corridas automáticas sin
  necesidad pesa del otro lado.
- ~~**`tar … | (cd dir && tar x)` es un falso positivo.**~~ **Cerrado el 2026-11-18
  (Sprint 27, §168)** para las extracciones desde stdin reconocidas; volcar secretos sigue bloqueado.
- ~~**Faltaban recorridos para las negativas ampliadas de `ask`, tier de `story`, recibos y gates.**~~
  **Cierre parcial el 2026-11-18 (Sprint 27, §172–§173)**: 25 recorridos, 22 sitios distintos;
  corregido el mensaje de `receipt verify` que omitía muestras obligatorias.
  **Sigue abierto:** cobertura parcial en `ask`, `story`, `receipt`, `gate` y `review`; negativas
  propias de `freeze`; sin recorridos añadidos para `check`, `correct`, `cost`, `facts`, `init`,
  `migrate-layout`, `mode`, `perf-baseline`, `phase`, `profile`, `prove-red`, `trace`, `trajectory`,
  `tweak` o `upgrade`. No se agotó el inventario histórico de 86 mensajes.
- ~~**Un `.mcp.json` en la raíz no lo ve ninguna revisión.**~~ — **cerrado (851e489)**, decisión
  del founder: se escribe con referencias `${VAR}` y se commitea; `check-mcp-secrets` rechaza
  claves literales (proyecto y harness, pre-commit y CI); `sisaas upgrade` migra.
- ~~**Descongelar por un script local o de `package.json`.**~~ **Cerrado el 2026-11-18
  (Sprint 27, §171)** dentro de un nivel, 64 KiB por archivo y 16 intentos por llamada.
  Siguen fuera generación dinámica, variables no resolubles y anidamiento profundo: **no agotada**.
- **La clase de evasiones del guard de secretos no termina** (§142): **no agotada**.
  ~~**Faltaba ofrecer un perfil opt-in de sandbox de secretos.**~~ **Cerrado el 2026-11-18
  (Sprint 27, §169)**: `claude --settings .claude/sandbox-secrets.json`; desactivado por defecto.
  No existe en Windows nativo; requiere macOS, Linux o WSL2. **Sigue pendiente probar una
  denegación real del sistema operativo**; validar el perfil no demuestra ese aislamiento.
- **La autoría de un ledger** (§152). El hash prueba que no cambió después de registrarse, no que lo
  escribió un reviewer; y quien escribe `state.json` puede escribir el espejo. Lo que la cierra es
  el protocolo y el recibo verificado en CI (§104), no un mecanismo local.

## 6 · Propuesta sin decidir: SiSaaS multi-proveedor (2026-11-17)

Que SiSaaS funcione con el CLI de cada proveedor (Claude Code, Codex CLI, OpenCode y Pi — elegidos por el founder el 2026-11-18) usando la
suscripción del usuario, y que sirva a no técnicos con una app local. Reabre §105 y §109: **no se
construye nada antes de la decisión escrita (E0)**.

> **2026-12-08:** la interfaz se decidió aparte (§10 de este archivo, `INTERFAZ.md`, CATEDRA §183):
> Harness 1 llega a otros proveedores por `sisaas mcp`; Harness 2 multi-proveedor queda postergado;
> la "app local" es `sisaas panel`. Lo demás de esta propuesta sigue sin decidir.

## 7 · Lo que el Sprint 25 dejó abierto (2026-11-17)

- ~~**Mejoras en actualizaciones, memoria y verificación.**~~ **Cerrada el 2026-11-17
  (Sprint 26, §158–§166)**; decisiones y verificación en ROADMAP.
- ~~**`check-e2e-claude` falla en macOS: la copia del proyecto no se ejecuta.**~~ **Cerrado el
  2026-11-17 (Sprint 26, §167)**: era la comparación de `/var/…` con `/private/var/…` en el test.
  Ahora cuenta Firing 7/7; el producto no estaba afectado.

Sigue abierto:

- **`powershell-control` local:** este Mac necesita `pwsh`; el CI Ubuntu lo tiene (§167).
- ~~**Captura concurrente sin exclusión.**~~ **Cerrado el 2026-11-18 (Sprint 27, §174)**:
  lock durante toda la decisión, rename de directorio preparado y espera de 200 ms antes de omitir
  sin avanzar cursor. **Sigue abierto:** borrar cursor y logs borra la evidencia para deduplicar;
  no se verificó ejecución nativa en Windows/Linux.
- ~~**Upgrade sin recuperación ante muerte abrupta.**~~ **Cerrado el 2026-11-18
  (Sprint 27, §175)**: journal previo y recuperación desde `upgrade`, `doctor` y `status`,
  probados con SIGKILL real. **Sigue abierto:** corte eléctrico físico y Windows sin probar
  (Windows omite sincronizar directorios), upgrades concurrentes sin exclusión e imágenes
  perdidas que requieren backup externo; el rechazo conserva el journal, no reconstruye bytes.
- **Autoría del refuter:** el CLI no prueba que haya corrido ni quién escribió el ledger; un
  veredicto falsificado deja rastro en status (§166).

## 8 · Lo que el Sprint 28 dejó abierto (2026-11-18)

- **Reapertura y alcance del cierre de lecciones** (§177): hoy el patrón exacto se resuelve
  globalmente, incluidas futuras recurrencias. No hay reapertura ni cierre automático de instincts
  ya aplicados; las entradas sin patrón permanecen abiertas. Revisar al aparecer una recurrencia real.
- **Sinónimos y procedencia histórica** (§178–§179): la sugerencia es léxica, no una fusión
  semántica; no reconstruye fuentes antiguas. Conservar lectura semántica y `unknown` cuando falta
  evidencia; no inferir historia de un ID ni prometer búsquedas exhaustivas.
- **Diagnóstico fuera del comando** (§182): editar manualmente el backlog puede omitir causa y
  evidencia; los registros antiguos cargan sin diagnóstico inventado. El CLI valida sus escrituras,
  no todas las ediciones posibles del JSON.

## 9 · Lo que no espera a multi-proveedor (2026-11-18)

Prioridades de distribución y documentación en Claude Code.

- **Instalación en un comando.** Hoy: `git clone` + `bash install.sh --cli` (compila el CLI con
  npm), Node ≥ 18, y en Windows Git Bash porque PowerShell no corre `install.sh`. Cerrarlo:
  `sisaas` en npm (`npx sisaas init`), fórmula de Homebrew y bucket de Scoop, un camino de
  Windows sin Git Bash, y hashes publicados y verificados al instalar. `install.sh` queda para
  quien desarrolla el harness. Terminado cuando un usuario nuevo, en cada uno de los tres sistemas
  operativos, pasa de nada a `/ss-new` con un solo comando más el login de Claude Code — probado en
  CI, no leído.
- **El README muestra primero lo liviano.** Hoy abre con "18 fases con gates", y quien sólo quiere
  arreglar un bug se va aunque SiSaaS le sirva. Cerrarlo: antes de las fases, el uso sin proyecto
  inicializado — `/ss-harness-apply` (tier 0 = sin ceremonia), las skills sueltas (`/ss-sdd`,
  `/ss-security`, `/ss-architecture`…) y `sisaas tweak` — y después el proceso completo.
  `check-surface-claims` ya vigila que lo que el README afirma siga siendo cierto.

**2026-12-08:** el primer ítem (instalación en un comando) es el paso 3 del orden de la interfaz
(§10), junto con el marketplace del plugin y la corrección 17 vs 18 fases; el panel y `sisaas mcp`
se instalan con el mismo comando.

## 10 · La interfaz por harness — construida el 2026-12-09, con lo que quedó abierto

Decisión del founder en CATEDRA §183; diseño completo en `INTERFAZ.md`. Reabre §109 y la línea
"Web UI" del ROADMAP. Orden de trabajo, con su estado:

1. **La decisión escrita** (S) — **hecha** el 2026-12-08.
2. **Base común** (S) — **hecha**: `schema: "sisaas.status/v1"` y `capabilities` en `status --json`;
   los cuatro estados con los disparadores de Harness 2 (historia bloqueada, revisión rechazada,
   guarda disparada); registro persistente de los rechazos de guardas
   (`.sisaas/logs/guard-blocks.jsonl`) y de las delegaciones (`.sisaas/logs/delegations.jsonl`);
   `sisaas guards` y `sisaas guards ack` para leerlos.
3. **Distribución** (S–M) — **hecha en el repo, sin publicar**: marketplace del plugin
   (`.claude-plugin/marketplace.json`), el servidor MCP declarado en el plugin, `/sisaas:panel`,
   y los archivos de empaquetado de npm, brew y Scoop (`cli/package.json`, `packaging/`). La
   inconsistencia 17 vs 18 fases está corregida (18). **Abierto:** publicar en npm, brew y Scoop
   y probar la instalación desde cada uno; hoy sólo lo vigila `check-distribution.js`.
4. **Harness 1** (M) — **hecho**: `sisaas mcp`, `sisaas setup <agente>` (Claude Code, Claude
   Desktop, Codex y OpenCode, con una copia de la configuración antes de escribir), `sisaas panel`
   (documentos con comentarios por párrafo, preguntas, firma con frase y código) y el hook
   `check-human-gate`, que impide a un agente aprobar o rechazar los gates siempre-humanos por
   shell.
5. **Harness 2** (S–M) — **hecho:** la pestaña "Construcción" del panel muestra historias,
   revisiones, recibos, guardas que dispararon, delegaciones y costo por historia en tokens.

6. **Importar y firmar** — **hecho**: `sisaas import` valida el PRD, la arquitectura, el backlog
   y el sistema de diseño si se incluye. Registra la procedencia y deja pendiente la firma
   humana del Transition Gate. Ver `INTERFAZ.md` §4.

**Sigue abierto — no está construido:**

- **Extensión de Claude Desktop** (Harness 1 sin terminal): depende de la verificación 2 de
  abajo. Hoy Claude Desktop se registra con `sisaas setup claude-desktop`, que necesita el CLI.
- **Vistas MCP Apps**: sólo si se usan; ninguna se construyó.
- **Harness 2 multi-proveedor** (`sisaas run` / `accept`, worktrees, revisión cruzada) y
  **Engram opcional**: postergados, sin cambios (§6 de este archivo).

**Verificaciones:** *cerrada* — las guardas existentes dejaban pasar `gate approve` por Bash;
`check-human-gate` lo bloquea para los gates siempre-humanos. *Abiertas:* si una extensión de
Claude Desktop necesita Node; MCP Apps (herramientas "app-only", soporte de Codex), sólo si se
usan.

## 11 · El lote «achicar antes de agregar» — cerrado el 2026-12-09 (§185), con lo que queda

Cerrado: ~~`npm test` y pruebas unitarias~~ (`scripts/run-checks.js`, `cli/test/`) · ~~`init --from-phase`
y `phase skip` saltaban los gates siempre-humanos~~ · ~~el candado de comandos pesados esperaba 240 s
y no nombraba quién lo tenía~~ (ahora 60 s y lo nombra) · ~~`CLAUDE.md` y `AGENTS.md` generado~~ ·
~~`sisaas upgrade` pisaba lo que el proyecto cambió~~ (`--take`, `--force`, `--dry-run`, respaldos en
`.sisaas/backups/`) · ~~los recibos engordaban `state.json`~~ (`.sisaas/receipts.jsonl`) · ~~sin
interruptor de guardas~~ (`sisaas guards mode`, §184).

Sigue abierto:

- **Correr SiSaaS en un 2.º y un 3.er proyecto real** — del fundador. Calibra el umbral de
  viabilidad (≥75) y las señales de riesgo (§1). **No se agrega nada al harness antes de eso**
  (§185): lo que no se adoptó queda con su razón en esa sección.
- **`sisaas upgrade` en field run.** Su copia del hook de comandos pesados es la vieja (la causa de
  su cuelgue, corregida en 679009d). `sisaas upgrade --dry-run` primero; su `settings.json` vacío se
  conserva, y reemplazarlo es decisión del fundador (`--take .claude/settings.json`).
- **Medir Stage 0 y el recorrido por épica en esa corrida** (§187): si `backlog` registra
  `stage-0-result`, si el fundador lo corre antes de cruzar, y cuántas filas devuelve cada recorrido.
  Si el leader se saltea la pregunta, el paso siguiente es que la exija el CLI.
- **`gate_log` sigue en `state.json`** a propósito (§185); sólo se reabre si el tamaño vuelve a doler.

## Una nota sobre esta lista

La razón por la que este archivo existe y no se borra: **nada audita si se hicieron las
preguntas correctas.** Ninguno de los hallazgos grandes salió de un checklist — salieron de
**ejecutar** (los 5 bugs de Sprint 14, los 39 del run v2, el CI rojo de Sprint 20 que solo se
veía en los logs remotos), o de que alguien preguntara *"¿por qué hace eso?"*.

Tratá esta lista como vigente-a-su-última-edición y nunca como exhaustiva. El uso honesto es:
**leerla, y después preguntar qué no está en ella.**
