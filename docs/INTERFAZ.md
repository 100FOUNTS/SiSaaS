# SiSaaS — la interfaz, por harness

> **Estado:** Ya funcionan `sisaas mcp`, `sisaas setup` y el panel local `sisaas panel`, con
> documentos, comentarios, preguntas y firma en Estrategia y una vista de sólo lectura en Construcción.
>
> La decisión del founder del 2026-12-08 está registrada en [CATEDRA §183](CATEDRA.md#183-la-interfaz-es-por-harness-ver-y-decidir-en-un-panel-conversar-donde-ya-se-conversa).
> Reabre CATEDRA §109 (TUI descartado) y la línea «Web UI» de los descartados de los Sprints 9–11 del ROADMAP.
>
> Las tareas de distribución y de interfaz están en `PENDING.md` §9–§10.

---

## 1 · Dos harnesses de cara al usuario, un sistema por dentro

SiSaaS son dos harnesses unidos por el Transition Gate (`hooks/check-transition-gate.js` hace
cumplir el paso a Construcción):

| | Harness 1 · Estrategia | Harness 2 · Construcción |
|---|---|---|
| Fases | `preflight` → `viability` | `implementation` → `deploy` |
| Produce | sólo documentos | código |
| Para quién | quien decide qué construir, técnico o no | quien construye |

**Lo que se parte es la cara, no el sistema.** Presentación, instalación e interfaz se muestran
como dos productos; por dentro siguen siendo un repo, un CLI (`sisaas`) y un `state.json`. El
Transition Gate sigue uniéndolos, y quien use sólo Estrategia no necesita saber que existe
Construcción (y al revés, ver §4).

## 2 · Las interfaces

### Harness 1 · Estrategia

- **Conversar:** donde hoy (Claude Code, sin cambios) **o** desde cualquier cliente de chat con
  MCP —Claude Desktop, ChatGPT, Codex…— por un servidor nuevo, `sisaas mcp`.
- **Panel local, `sisaas panel`** (127.0.0.1, con token): leer y comentar documentos **por
  párrafo** (los comentarios vuelven al chat por MCP), responder las preguntas pendientes
  (`.sisaas/open-questions.json`), ver la viabilidad y firmar gates.

### Harness 2 · Construcción

- **Trabajar:** en Claude Code, en la terminal, como hoy.
- **Mismo panel, pestaña "Construcción", sólo lectura:** historias, revisiones, recibos,
  bloqueos de guardas y costo por historia medido en tokens.

### Los cuatro estados públicos

Cada proyecto muestra **uno** de cuatro estados:

| Estado | Qué significa |
|---|---|
| **trabajando** | un agente está en una fase o una historia |
| **revisando** | hay una revisión en curso |
| **listo** | nada pendiente, o la fase terminó |
| **te necesita** | **H1:** preguntas abiertas o un gate sin firmar · **H2:** una historia bloqueada, una revisión rechazada o una guarda que disparó |

*Punto de partida real:* `sisaas status` ya imprime hoy cuatro estados (Working · Checking ·
Ready · Needs your decision, `cli/src/commands/status.ts`, vigilados por
`scripts/check-status-states.js`). Lo que falta es agregar a "te necesita" los disparadores de H2
(sobre todo "una guarda disparó", que hoy no deja registro, ver §9 paso 2) y exponerlos por proyecto.

### El panel no tiene lógica propia

Es la lección de CATEDRA §109 aplicada: la interfaz que interpreta fases y gates es un segundo
lugar donde vive esa lógica. Por eso el panel:

- **lee** `sisaas status --json` y los archivos que el CLI ya escribe;
- **escribe** sólo a través de las funciones del propio CLI (responder una pregunta, registrar una
  firma, anexar un comentario);
- **no cambia** modos ni perfiles (`sisaas profile`, `sisaas mode`, `sisaas axis` siguen siendo
  del CLI);
- se lo puede borrar sin perder nada de SiSaaS: es un cliente más.

Ya existe `sisaas status --html` (estático, `cli/src/commands/status.ts`). El panel es su sucesor
con servidor local; el HTML estático puede quedar como salida sin servidor.

### Rechazado

- **App nativa** (Rust, Electron, Tauri).
- **Chat o loop de agente propio.** La conversación es de Claude Code o del cliente MCP del usuario.
- **Versión web alojada.** El panel corre en la máquina del usuario.

### Cómo se ve (bocetos)

**Harness 1 · Estrategia** — un proyecto, fase `definition`:

```
┌─ SiSaaS · mi-proyecto ──────────────── Estrategia │ Construcción ┐
│  Estado:  ● TE NECESITA   2 preguntas abiertas · 1 gate sin firmar │
│                                                                    │
│  preflight ✓─ intake ✓─ market ✓─ … ─ definition ◉─ … ─ viability  │
│                                                                    │
│  ┌ Documento: definition/PRODUCT-DEFINITION.md ─────────────────┐  │
│  │ ## Usuario objetivo                                          │  │
│  │ Dueños de talleres mecánicos con 2 a 10 empleados…  [💬 2]   │  │
│  │ ## Propuesta de valor                                        │  │
│  │ Reducir el tiempo de presupuesto de 40 a 5 minutos… [💬 +]   │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                    │
│  ┌ Preguntas pendientes (2) ────────────────────────────────────┐  │
│  │ 1. ¿Cobrás por taller o por usuario?   [ respuesta…       ]  │  │
│  │ 2. ¿Ya tenés tres talleres dispuestos?  [ respuesta…       ] │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                    │
│  ┌ Firma: gate `definition` ────────────────────────────────────┐  │
│  │ Para firmar, escribí:  apruebo definition                    │  │
│  │ [ ______________________ ]            [ Firmar ]  [ Rechazar ]│ │
│  └──────────────────────────────────────────────────────────────┘  │
│  Viabilidad: 68 / 75 (umbral)  ▓▓▓▓▓▓▓░░░                          │
└────────────────────────────────────────────────────────────────────┘
```

**Harness 2 · pestaña Construcción** (sólo lectura):

```
┌─ SiSaaS · mi-proyecto ──────────────── Estrategia │ Construcción ┐
│  Estado:  ● REVISANDO     3 de 12 historias hechas                │
│                                                                   │
│  ID     Historia               Estado      Revisión  Recibo  Costo│
│  S-001  Alta de taller         hecha       aprobada  ✓   45.8k tok│
│  S-002  Presupuesto en 5 min   en curso    —         —   24.3k tok│
│  S-003  Pago con tarjeta       bloqueada ⚠ rechazada —   67.1k tok│
│  S-004  Panel de métricas      pendiente   —         —           —│
│                                                                   │
│  Guardas que dispararon (últimas)                                 │
│  · 2026-12-08 14:02  secret-read bloqueó la lectura de .env       │
│  · 2026-12-08 13:40  freeze: escritura fuera de la historia S-002 │
└───────────────────────────────────────────────────────────────────┘
```

*(Los datos son ilustrativos; los nombres de columnas y de guardas se ajustan a lo que el CLI
registre de verdad.)*

## 3 · La firma

- **En el panel**, firmar exige la frase exacta ("apruebo definition") y un código de seis
  caracteres que se muestra sólo en la terminal. El código cambia después de cada firma.
- **En la terminal**, `sisaas gate approve` sigue igual.
- **En las herramientas de shell del agente**, `check-human-gate.js` bloquea `sisaas gate approve`
  y `sisaas gate reject` para los gates siempre-humanos (`ALWAYS_HUMAN_GATES` en
  `cli/src/lib/state.ts`: `definition`, `refinement`, `transition`). Con `gate_mode: auto` el agente
  puede seguir firmando los demás (ver §10).
- **Sin una terminal interactiva**, la firma se deshabilita. Cinco códigos incorrectos seguidos
  bloquean la firma hasta reiniciar el panel. La guarda de shell bloquea el panel dentro de una
  pseudoterminal y `check-local-browser.js` bloquea los destinos locales en las herramientas MCP
  de navegador.

## 4 · Harness 2 usado sin Harness 1: "importar y firmar"

Quien ya tiene su PRD, su spec o su backlog no tiene por qué pasar por Estrategia:

1. el usuario **trae** sus documentos;
2. SiSaaS hace una **validación mínima** (que estén, que tengan lo que Construcción lee);
3. un **humano firma**.

**La regla no se mueve: sin algo firmado no hay código.** Importar es otra forma de llegar al
Transition Gate, no una forma de saltarlo.

**Construido.** En un proyecto de Estrategia sin firmas previas, ejecutá
`sisaas import --prd <archivo> --architecture <archivo> --backlog <feature_list.json>`
y agregá `--design <archivo>` para traer el sistema de diseño de una interfaz. El comando valida
los archivos y los criterios de aceptación de cada historia, genera el backlog de lectura y
registra la procedencia y las fases omitidas. Con `--dry-run` sólo muestra el plan. Evaluá la
lista del Transition Gate y firmá desde tu terminal con `sisaas gate approve --phase transition`
o en `sisaas panel`, donde figura «importado — sin evaluación de viabilidad».

## 5 · Multi-proveedor

- **Harness 1** llega a otros proveedores por **`sisaas mcp`** más **`sisaas setup <agente>`**,
  que registra el servidor MCP en Codex, OpenCode, etc. No necesita `sisaas run`.
- **Harness 2 multi-proveedor queda postergado**: `sisaas run` / `accept`, worktrees, revisión
  cruzada entre proveedores.
- **Consecuencia:** los modos de ejecución (perfiles, `rigor`, `gate_mode`, `implementation_mode`,
  `build_shape`, `testing_mode`, `story_risk`) **no cambian en nada**.

## 6 · Distribución

1. **Marketplace de Claude Code** con el plugin que ya existe: `/plugin marketplace add` y
   `/plugin install sisaas`. El plugin declara el servidor MCP y un comando que abre el panel.
2. **CLI por brew, npm y Scoop** (ya en `PENDING.md` §9).
3. **Más adelante:** una extensión de Claude Desktop para Harness 1 sin terminal.

**Inconsistencia 17 vs 18 fases:** corregida el 2026-12-09; el plugin, el `README.md` y la
plantilla dicen 18.

## 9 · Orden de trabajo

Estado al 2026-12-09.

| # | Qué | Tamaño | Estado |
|---|---|---|---|
| 1 | **Esta decisión escrita** (CATEDRA §183, este archivo, PENDING y ROADMAP) | S | hecho |
| 2 | **Base común:** `schema` y `capabilities` en `status --json`; los cuatro estados con los disparadores de H2; un **registro persistente de rechazos de guardas** (hoy salen con exit 2 por stderr y nada queda guardado) y de **delegaciones** | S | hecho (`sisaas guards` los lee) |
| 3 | **Distribución:** marketplace, brew/npm, y la corrección 17 vs 18 | S–M | hecho en el repo; falta publicar en npm, brew y Scoop |
| 4 | **H1:** `sisaas mcp`, el panel (documentos, preguntas, firma), `sisaas setup <agente>` y el hook de `gate approve` | M | hecho |
| 5 | **H2:** la pestaña Construcción, sólo lectura | S–M | hecho, con costo por historia en tokens |

«Importar y firmar» (§4) también está hecho.

**Después, sin fecha (pendiente):** Harness 2 multi-proveedor · Engram
opcional para Harness 2 · extensión de Claude Desktop · vistas en línea con MCP Apps (verificar
antes la visibilidad de herramientas "app-only" y el soporte de cada cliente).

**Por qué este orden.** El 2 va antes que el panel porque el panel sólo puede mostrar lo que el
motor registra: sin el log de guardas, "una guarda disparó" no existe para mostrar. El 3 es el que
más usuarios nuevos destraba y no depende de nada del 4. La pestaña de H2 va al final porque es de
sólo lectura y reutiliza el servidor del panel.

## 10 · Verificaciones abiertas

Ninguna se asume; cada una se cierra antes de construir lo que depende de ella.

1. **Verificado:** las guardas existentes dejaban pasar `sisaas gate approve --phase definition` por
   Bash. `check-human-gate.js` bloquea la aprobación y el rechazo de los gates siempre-humanos
   desde las herramientas de shell del agente, y `check-local-browser.js` bloquea los destinos
   locales en las herramientas MCP de navegador (§3).
2. **Abierta:** ¿una extensión de Claude Desktop necesita Node instalado? Decide si "H1 sin
   terminal" puede ser realmente sin instalar nada. Sin cerrar porque la extensión no se construyó:
   Claude Desktop se registra hoy con `sisaas setup claude-desktop`, que supone el CLI instalado.
3. **Abierta:** MCP Apps: si se usan vistas en línea, verificar la visibilidad de herramientas
   "app-only" y si Codex las soporta. Sólo si se usan; ninguna vista se construyó.
