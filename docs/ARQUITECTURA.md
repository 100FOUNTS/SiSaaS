# SiSaaS — la arquitectura, descrita por sus conceptos

> Los conceptos de `CATEDRA.md` no son una lista: son **la arquitectura**.
> Cada uno da lugar a un mecanismo, y los mecanismos se agrupan en módulos con
> jerarquía, dependencias y un bus de comunicación.
>
> Un mecanismo del mapa que todavía no tenga sección se marca **(sin §)**. Hoy no queda
> ninguno.
>
> *(Acá decía "los 99 conceptos". El conteo se sacó por la misma razón que en CATEDRA: un
> número restatado en prosa deriva del archivo que describe. Y las cuatro marcas
> **(sin §)** que llevaba este mapa ya eran falsas — ruteo de modelo, presupuesto de
> delegación, un archivo una responsabilidad y regla de costo tienen §85, §84, §88 y §90
> desde hace sprints, y el mapa seguía diciendo que no. Una marca de "todavía no" es
> exactamente lo que nadie vuelve a mirar; `check-docs` avisa del hueco en la dirección
> contraria —mecanismo sin §— y nada miraba ésta.)*

---

## El mapa

```
╔══════════════════════════════════════════════════════════════════════════╗
║  M-1 · PLATAFORMA                    lo que SiSaaS NO inventó             ║
║      §24 MCP  ·  §25 skills  ·  §26 skill creator                         ║
║      §41 diseño de CLI  ·  §41b AGENTS.md  ·  §41c anatomía de .claude/   ║
║      §41d conventional commits  ·  §41e plan mode                         ║
║      §52 los 3 skills autónomos                                           ║
╚══════════════════════════════════════════════════════════════════════════╝
                                    │  SiSaaS se construye ENCIMA
                                    ▼
╔══════════════════════════════════════════════════════════════════════════╗
║  M0 · FUNDAMENTO                     nada depende de otra cosa            ║
║      §55 filosofía  ·  §1 Agent = Model + Harness  ·  §2 las tres capas   ║
║      §3 context engineering  ·  §4 agentic engineering                     ║
║      §70 el campo   ·  §66 EL PRINCIPIO                                   ║
╚══════════════════════════════════════════════════════════════════════════╝
                                    │
        ┌───────────────────────────┼───────────────────────────┐
        ▼                           ▼                           ▼
┌───────────────┐          ┌────────────────┐         ┌──────────────────┐
│ M1 · SUSTRATO │◄────────►│  M2 · GUARDAS  │────────►│   M3 · CONTROL   │
│               │          │                │         │                  │
│ §5  state.json│          │ §42 §101 hooks │         │ §11 phase-gate   │
│ §38 estado    │          │ §56 freeze     │         │ §68 §102 rigor   │
│ §67 memoria   │          │ §80 la guarda  │         │ §78 §108 HITL    │
│ §60 sesión    │          │     imposible  │         │ §76 §104 receipts│
└───────┬───────┘          └────────────────┘         │ §15 viability    │
        │                                              └────────┬─────────┘
        │  el bus: todo lee y escribe acá                       │
        │                                                        │
        ▼                                                        ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ M4 · ORQUESTACIÓN                                                         │
│   §4a tipos de agentes  ·  §71 orquestador-minion + worktree               │
│   §73 progressive disclosure  ·  §75 paralelismo  ·  §21 phase-jump        │
│   §42b edges tipados  ·  §85 ruteo de modelo  ·  §84 presupuesto            │
└────────────────────────────┬─────────────────────────────────────────────┘
                             │
         ┌───────────────────┴───────────────────┐
         ▼                                       ▼
┌─────────────────────────────┐    ┌──────────────────────────────────┐
│ M5 · MÉTODO DE DECISIÓN     │    │ M6 · MÉTODO DE CONSTRUCCIÓN      │
│      Harness 1 · fases 0–10 │    │      Harness 2 · fases 11–16     │
│                             │    │                                  │
│ entrada                     │    │ ciclo                            │
│   §74 ingesta               │    │   §6 SDD  ·  §27 vs vibe coding  │
│   §23 new vs existing       │    │   §7 TDD  ·  §8 Gherkin          │
│   §62 cores  §33 arquetipos │    │   §9 mutation  ·  §10 EARS       │
│                             │    │                                  │
│ negocio (15)                │    │ trazabilidad                     │
│   §12 §12b §13 §14 §15      │    │   §64 RDD  ·  §46 EARS→test      │
│   §16 §17 §18 §36 §37       │    │                                  │
│   §37b §37c §34 §35 §53     │    │ verificación                     │
│                             │    │   §61 canary  ·  §82 escáner     │
│ diseño                      │    │   §40 clean arch                 │
│   §72 Phase 4.5  §57 taste  │    │   §63 stage gates físicos        │
└──────────────┬──────────────┘    └───────────────┬──────────────────┘
               │                                   │
               └─────────────┬─────────────────────┘
                             ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ M7 · CONTRATOS — la fábrica se verifica a sí misma                        │
│   §69 deriva silenciosa  ·  §79 §110 contrato de MCPs  ·  §59 doc drift    │
│   §83 integridad de señal  ·  §81 la regla que sobrevive a su razón        │
│   §88 un archivo una responsabilidad  ·  §97–§100 los checks del harness   │
└────────────────────────────┬─────────────────────────────────────────────┘
                             ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ M8 · APRENDIZAJE — el ciclo de vuelta                                     │
│   §54 ss-learn  ·  §58 retro  ·  §19 §39 correction cascade                │
│   §77 §106 §107 herencia de patrones  ·  §96 auditar el pedido             │
└────────────────────────────┬─────────────────────────────────────────────┘
                             │  vuelve a M0…M7
                             └───────────────────────────────► ⟲

┌──────────────────────────────────────────────────────────────────────────┐
│ M9 · STACK — conocimiento de dominio, consumido por M5 y M6               │
│   §47 §28 §48 §49 §50 §51 §43 §44 §45 §54b                                │
│   IA: §29 RAG · §30 RRF · §31 caching · §32 judge                         │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## Por qué M-1 está separado

Son primitivas de **Claude Code**, no de SiSaaS: MCP, skills, hooks, el archivo de
instrucciones, plan mode. SiSaaS las usa; no las diseñó.

Separarlas importa por dos razones prácticas:

- **Cambian por debajo.** Cuando Claude Code movió las definiciones de MCP a carga
  bajo demanda, la regla "menos de 5 servidores" quedó sin su razón (§81). Un
  cambio en M-1 puede invalidar una decisión de M3 sin tocar una línea de SiSaaS.
- **Marcan el límite de la portabilidad.** Todo lo de M0 hacia arriba es
  transferible a otro runtime de agentes. M-1 no: es dependencia de plataforma.

## Los transversales — atraviesan todos los módulos

No pertenecen a ninguno porque **se aplican en todos**:

| Concepto | Qué impone en cada módulo |
|---|---|
| **§66** restricción determinista | ¿esto está escrito o está cableado? |
| **§68** rigor proporcional | ¿cuánta ceremonia merece **este** caso? |
| **§65** gate de consideración | decidí, y registrá el "no" con su razón |
| **§20** degraded mode | falta algo → degrada, no bloquea |
| **§90** regla de costo | gratis → fijo · pago con tier → opcional · sin tier → excluido |

**§66 es el único que además genera módulo:** M2 existe porque §66 exige que las restricciones sean físicas.

---

## Los de comunicación — cómo hablan los módulos entre sí

Esto es lo que hace que la arquitectura no sea nueve silos:

| Canal | Concepto | Qué transporta |
|---|---|---|
| **El bus** | **§5 `state.json`** | todo módulo lee y escribe acá. **Ningún agente hereda conversación** |
| **Entre agentes** | **§42b edges tipados** | y sobre todo **qué se retiene**: el reviewer no recibe la sesión del implementer |
| **Entre fases** | los documentos generados | `Architecture.md`, `backlog.md`, `specs/` — la fase N+1 lee lo que produjo N |
| **Cuando falta algo** | **§22 localizar o pedir** | protocolo único en vez de que cada agente improvise |
| **Decisiones** | ADRs, forma de **§65** | *considerado / elegido / por qué no* — append-only |
| **Hacia el producto** | **§77 herencia de patrones** | los patrones de M2 y M7 se ofrecen al producto en Phase 4 |

---

## Las dependencias que importan

**M0 → todo.** Si cae §66, el sistema es una guía de estilo.

**M1 ← todo.** `state.json` es el único punto que todos tocan. Por eso §67 (*la memoria que se escribe no se lee*) es un fallo de arquitectura y no de disciplina.

**Y desde el 2026-08-11 M1 carga también la identidad de la fábrica que produjo cada firma** (§117): `harness_version` en el proyecto y en cada entrada de `gate_log`. Eso reemplazó a las 24 copias de agentes que cada proyecto llevaba — **dos rosters ejecutables y nada declarando cuál corría**. Reproducir una corrida es instalar la versión sellada, no desempolvar una copia que nadie garantizaba que fuera la ejecutada.

**Y desde el 2026-12-09 los recibos de historia no viven en `state.json`** (§185): se agregan a `.sisaas/receipts.jsonl`, de sólo agregar, y `readState()` los devuelve como `state.receipts`; `writeState()` nunca los reescribe. `gate_log` y `correction_log` se quedan, porque el Transition Gate y `check-freeze` leen `gate_log`. `sisaas upgrade` guarda un manifiesto de lo instalado en el proyecto y el historial de hashes que cada archivo del harness llegó a publicar: lo que el proyecto cambió se conserva (`--take`, `--force`, `--dry-run`) y la imagen previa queda en `.sisaas/backups/`.

**M2 bloquea a M5 y M6.** El Transition Gate es literalmente M2 impidiendo que M6 arranque antes de que M5 termine.

**M7 vigila a M0–M6.** Es el único módulo que apunta hacia adentro. Los checkers viven acá —
quince `scripts/check-*.js` hoy; esta frase decía "los tres" porque tres eran cuando se
escribió, y el conteo restatado en prosa derivó exactamente como este archivo predice.

**M8 realimenta a todos** — y es el único **bloqueado**: necesita 2+ proyectos completos.

---

## La jerarquía, en una línea

```
FILOSOFÍA  →  PRINCIPIO  →  MECANISMO  →  MÉTODO  →  VERIFICACIÓN  →  APRENDIZAJE
   §55          §66          M1–M4        M5–M6         M7              M8
```

Leído al revés explica por qué cada pieza existe: el aprendizaje corrige el método, el método necesita mecanismos, los mecanismos encarnan el principio, y el principio sirve a una sola frase — **"el código no es la parte difícil; saber qué construir sí lo es"**.

---

## Distribución — qué dice de SiSaaS

| Módulo | Conceptos |
|---|---|
| M5 · decisión (negocio + entrada + diseño) | **24** |
| M6 · construcción | 12 |
| M9 · stack | 14 |
| M4 · orquestación | 8 |
| M0 · fundamento | 5 |
| M7 · contratos | 6 |
| M3 · control | 5 |
| M1 · sustrato | 4 |
| M8 · aprendizaje | 4 |
| M-1 · plataforma | 9 |

**El módulo más pesado no es el que construye software: es el que decide si vale la pena construirlo.** Veinticuatro conceptos contra doce.

Eso no es un accidente de la documentación — es la tesis del proyecto, medida.

> **Alcance de esta tabla:** suma los conceptos hasta §91. Lo aprendido desde el 2026-08-11
> (§94–§130) está asignado en la tabla siguiente — doce de esas secciones ya vivían dentro de
> las cajas del mapa (§96–§102 · §104 · §106–§108 · §110) y venticinco se asignan abajo.

## §94–§130 — asignación a módulos

El mapa ASCII de arriba conserva los conceptos fundacionales; esta tabla lo extiende con lo
aprendido desde el 2026-08-11. Cada sección pertenece a exactamente un módulo — una sección
que parezca caber en dos es una sección que todavía no dijo cuál es su mecanismo.

| Módulo | Secciones nuevas |
|---|---|
| M-1 · plataforma | §105 límites de la plataforma · §109 TUI descartado · §111 MCPs no adoptados |
| M2 · guardas | §124 las guardas se salteaban con `cd` |
| M3 · control | §103 el piso humano exige que su fase corra · §116 fuga de persona → paso de `gate review` · §119 `reduced` no construye, con guarda · §120 el piso humano se movió, con disenso · §121 el PLAN se puntúa contra evidencia · §122 el freeze se movió al cruce · §129 cambiar el relato no es cambiar el instrumento |
| M4 · orquestación | §94 fases por nombre — el orden es dato |
| M6 · construcción | §114 los evals no gatean CI — decisión y disparador |
| M7 · contratos | §95 mover el hecho no mueve la prosa · §112 `sisaas facts` · §115 `check-duplication` · §117 una sola copia ejecutable · §118 cifra correcta en origen, mal en consumidor · §125 la fuente equivocada = no tener mecanismo · §126 una regla, veinte aplicaciones · §128 el chequeo que no chequea · §130 instalado donde no puede fallar |
| M8 · aprendizaje | §113 `sisaas cost` — medir sin decidir es instrumentar · §123 verificar ejecutando, medido · §127 el gap sin dónde vivir |

**Lo que la asignación misma dice:** de las 37 secciones nuevas, **13 cayeron en M7** (las 9
de arriba más §97–§100) y 9 en M3. El módulo que más creció desde agosto no es el que decide
ni el que construye — es **el que verifica que la fábrica no se mienta a sí misma**. La tesis
de la tabla anterior (decidir pesa más que construir) sigue en pie; la de esta es su
continuación: una vez decidido y construido, lo que la práctica exigió fue contratos.

---

# Cómo funciona — los diagramas

> **Por qué un diagrama de estados y no un flowchart.** SiSaaS *es* una máquina de
> estados: `state.json` guarda el estado, las fases son estados y los gates son
> transiciones condicionadas. Y la sintaxis de guarda —`[condición]` sobre la
> flecha— es exactamente §66: una transición que **no puede ocurrir** si la
> condición no se cumple. Un flowchart dibujaría el camino feliz y perdería lo
> único que distingue a este sistema.
>
> Hacen falta tres, porque hay tres dimensiones: el **flujo** (máquina de estados),
> la **orquestación** (secuencia) y la **corrección** (grafo).

## 1 · El harness completo — máquina de estados

```mermaid
stateDiagram-v2
    direction TB
    [*] --> Preflight

    state "HARNESS 1 — decidir qué construir" as H1 {
        direction TB
        Preflight --> Intake
        Intake --> Market
        Market --> Definition
        Definition --> Architecture
        Architecture --> Design
        Design --> Backlog
        state "6 Business · 7 Legal · 8 Marketing" as Paralelas
        Backlog --> Paralelas
        Paralelas --> Viability
        Viability --> Refinement
    }

    state "TRANSITION GATE" as TG
    Refinement --> TG

    TG --> Refinement : el fundador decide recortar<br/>o backlog sin reconciliar<br/>o sin firma humana
    TG --> H2 : viability documentada<br/>FIRMA HUMANA<br/>congela el backlog

    state "HARNESS 2 — construir" as H2 {
        direction TB
        SDD --> Testing
        Testing --> Security
        Security --> Deploy
        Deploy --> Handoff
        Handoff --> Growth
    }

    Growth --> [*]

    note right of TG
        check-transition-gate.js
        bloquea TODO Write/Edit
        sobre código — exit 2.
        No advierte: impide.
    end note

    note left of H1
        rigor: reduced corre 8 fases
        light y full corren las 12
        (light con menos profundidad)
        Tres niveles (§68, §119)
        Saltear a propósito es honesto.
        Aprobar sin leer no.
    end note
```

## 2 · El ciclo por historia — secuencia, y qué se retiene

El valor no está en qué cruza entre agentes: está en **qué se retiene a propósito**.

```mermaid
sequenceDiagram
    autonumber
    participant L as ss-leader
    participant S as spec-author
    participant I as implementer
    participant M as mutation
    participant R as reviewer
    participant ST as state.json

    L->>ST: lee feature_list.json
    L->>S: story + core

    Note over S: EXPLORE · grepea<br/>progress/archive/index.md
    S->>S: PROPOSE ⏸
    S->>ST: requirements.md · design.md<br/>tasks.md · .feature

    S-->>I: tasks.md SOLAMENTE
    Note over S,I: requirements.md se RETIENE:<br/>leerlo lo lleva a reinterpretar<br/>una decisión ya aprobada

    Note over I: worktree propio<br/>TDD rojo → verde
    I->>M: código + tests

    M-->>I: solo mutantes SOBREVIVIENTES
    Note over M,I: el reporte completo se retiene:<br/>solo lo accionable

    I->>L: implementación lista
    L->>R: spec + design, sesión LIMPIA
    Note over I,R: la sesión del implementer<br/>NUNCA cruza — sería auto-revisión

    R->>R: sisaas trace · tests · scope
    R->>ST: receipt seal (sha256)
    R->>L: PASS · FAIL · INCONCLUSIVE

    Note over R: inconclusive ≠ FAIL blando.<br/>"no pude determinar" no es<br/>evidencia sobre el código
```

## 3 · Corrección en cascada — por qué los gates son tempranos

> **Nota sobre el orden de ejecución (2026-08-10).** Este diagrama muestra el *fan-out de
> dependencias* desde la Fase 3 — por qué corregirla es caro — no la secuencia en que las
> fases corren. Esa secuencia dejó de ser `fase + 1` y ahora vive como dato en
> `PHASE_ORDER` (`cli/src/lib/state.ts`):
>
> `preflight → intake → market → definition → architecture → [design ∥ legal] →`
> `[backlog ∥ marketing] → business → refinement → viability → transition → …`
>
> Dos inversiones deliberadas: **`legal` antes que `business`**, porque el plan de negocio
> necesita el costo de compliance y antes lo escribía sin él; y **`refinement` antes que
> `viability`**, porque puntuar
> viabilidad sobre documentos que la 10 todavía no reconcilió es puntuar contradicciones
> conocidas. Los pares `∥` corren en paralelo — verificado contra sus inputs reales, no
> contra el mapa de correcciones.

```mermaid
flowchart TD
    P3["Phase 3 — Definición<br/>TAM · pricing · segmentos"]

    P3 --> P4[Phase 4 · Arquitectura]
    P3 --> P5[Phase 5 · Backlog]
    P3 --> P6[Phase 6 · Business]
    P3 --> P7[Phase 7 · Legal]
    P3 --> P8[Phase 8 · GTM]
    P3 --> P9[Phase 9 · Viabilidad]

    P9 --> V{"¿corregir la 3<br/>desde acá?"}
    V -->|"no es un diff<br/>es rehacer 4 fases"| REDO["sisaas correct --phase 3<br/>+ cascada forzada"]

    style P3 fill:#1f4e5f,color:#fff
    style V fill:#7a3b2e,color:#fff
    style REDO fill:#7a3b2e,color:#fff
```

**El mapa desarma la propuesta de "validar todo al final":** la Phase 3 alimenta a
seis fases. Corregirla en la 9 no es aplicar un diff — es rehacer cuatro. **El
costo de un error crece con la distancia entre cometerlo y encontrarlo**, y
batchear la validación maximiza esa distancia.

## 4 · Las capas de control — dónde actúa cada mecanismo

```mermaid
flowchart LR
    subgraph PREV["PREVENTIVO · antes del error"]
        H1["hooks PreToolUse<br/>exit 2 · bloquean"]
    end
    subgraph CORR["CORRECTIVO · después del error"]
        SDD["ciclo SDD<br/>reviewer independiente"]
    end
    subgraph DET["DETERMINISTA · criterio binario"]
        G["mutation &ge; 80%<br/>viability &ge; 75<br/>receipts · trace"]
    end

    A[["agente"]] --> H1
    H1 -->|pasa| SDD
    SDD --> G
    G -->|falla| SDD
    G -->|pasa| OK([gate])

    style H1 fill:#7a3b2e,color:#fff
    style G fill:#1f4e5f,color:#fff
```

La mayoría de los sistemas tiene solo la del medio. **La primera es la que define a
SiSaaS** — y es la única que no depende de que el agente coopere.

## 5 · Límites de confianza — lo que NO puede cruzar

**El diagrama más específico de SiSaaS**, porque todo su valor está en las líneas
que algo no puede atravesar. Un flujo muestra qué pasa; esto muestra qué está
prohibido.

```mermaid
flowchart TB
    subgraph HUMANO["🔒 SOLO HUMANO · ningún agente firma acá"]
        direction LR
        L7["definition<br/>alimenta 6 fases"]
        L9["refinement<br/>congela el backlog"]
        LT["Transition<br/>Gate"]
    end

    subgraph AGENTE["zona de agentes"]
        direction TB
        subgraph IMPL["contexto del implementer"]
            I["implementer<br/>worktree propio"]
        end
        subgraph REV["contexto del reviewer · SESIÓN LIMPIA"]
            R["reviewer"]
        end
        S["spec-author"]
    end

    subgraph FABRICA["la fábrica · no viaja al producto"]
        CAT["CATEDRA · ROADMAP"]
        AG["agents/ · hooks/"]
    end

    subgraph PRODUCTO["el proyecto generado"]
        DOC["docs/process/ · CHECKPOINTS · EVIDENCE<br/>state.json + sello de versión<br/>(sin roster propio)"]
        CI[".github/workflows<br/>sobrevive sin plugin ni CLI"]
    end

    S -. "tasks.md" .-> I
    S x-. "requirements.md<br/>RETENIDO" .-x I
    I x-. "su sesión<br/>RETENIDA" .-x R
    I -- "código + receipt" --> R

    AG ==> DOC
    CAT x-. "NO viaja" .-x PRODUCTO

    R --> LT
    LT -- "firma" --> PRODUCTO

    classDef prohibido stroke:#c0392b,stroke-width:2px,stroke-dasharray:4
    classDef humano fill:#7a3b2e,color:#fff
    class HUMANO humano
```

**Las cuatro fronteras, y qué las hace reales:**

| Frontera | Mecanismo | Si se cruza |
|---|---|---|
| agente ↛ gates críticos | `ALWAYS_HUMAN_GATES` = `definition` · `refinement` · `transition`, `--by-agent` sale 1 | un error en `definition` no se corrige con un diff: se corrige rehaciendo cuatro fases |
| spec-author ↛ implementer | solo cruza `tasks.md` | leer `requirements.md` lo lleva a **reinterpretar** una decisión aprobada |
| implementer ↛ reviewer | sesión limpia, invocación separada | revisión independiente se vuelve **auto-revisión** |
| fábrica ↛ producto | `copy-template.js` decide qué viaja | copiar CATEDRA sería §69 a propósito |
| dos rosters ↛ uno | el plugin es la única copia ejecutable; el proyecto sella la versión (§117) | dos copias ejecutables y nada que declare cuál corre — y ninguna falla |

## 6 · C4 nivel 1 — dónde termina SiSaaS

```mermaid
C4Context
    title SiSaaS en su entorno

    Person(founder, "Founder", "Decide. Firma los gates que ningún agente puede firmar")

    System_Boundary(sisaas, "SiSaaS") {
        System(plugin, "Plugin", "24 agentes · 27 hooks · 15 skills")
        System(cli, "CLI sisaas", "35 comandos · import · gates · receipts · trace · guards")
    }

    System_Ext(cc, "Claude Code", "Runtime. MCP, skills, hooks son SUYOS — M-1")
    System_Ext(proyecto, "Proyecto generado", "Autocontenido. CI que sobrevive sin nada de esto")
    System_Ext(mcp, "Servidores MCP", "9 fijos · 1 condicional · costo $0")

    Rel(founder, cc, "conversa")
    Rel(cc, plugin, "carga agentes y hooks")
    Rel(plugin, cli, "invoca")
    Rel(cli, proyecto, "genera y verifica")
    Rel(plugin, mcp, "consulta")
    Rel(founder, proyecto, "firma los gates")
```

**Lo que este nivel deja claro y ningún otro:** *Claude Code es externo*. MCP,
skills y hooks son primitivas suyas — eso es M-1, y es el límite de la
portabilidad. Y el **proyecto generado también es externo**: se va con un CI que
funciona sin el plugin, sin el CLI privado y sin que nadie use Claude Code.

## 7 · El DAG de fases — de donde sale el paralelismo

§75 no se decidió por intuición: **se leyó de este grafo.**

```mermaid
flowchart LR
    P1((1)) --> P2((2)) --> P3((3)) --> P4((4)) --> P45((4.5)) --> P5((5))
    P5 --> P6((6))
    P5 --> P7((7))
    P5 --> P8((8))
    P45 --> P8
    P6 --> P10((10))
    P7 --> P10
    P8 --> P10
    P3 -.-> P9((9))
    P6 --> P9
    P8 --> P9
    P9 --> P10
    P10 --> TG{{"TRANSITION"}}
    TG --> P11((11)) --> P12((12)) --> P13((13)) --> P14((14)) --> P15((15))

    style TG fill:#7a3b2e,color:#fff
    style P3 fill:#1f4e5f,color:#fff
```

**Lo que el grafo dice y una lista no:**

- **6, 7 y 8 son hermanas** — consumen 5, ninguna consume a otra. Van en paralelo
- **La 3 tiene grado de salida 6.** Por eso corregirla tarde cuesta cuatro fases
- **La 10 no puede paralelizarse**: es el nodo de convergencia, necesita todo cerrado
- **La excepción:** la 7 puede *bloquear historias del backlog*. En dominios con
  fricción legal real —salud, fintech, datos de menores— corre **primero y sola**

## Por qué no las otras dos

**BPMN.** Los swimlanes humano/agente/hook serían legítimos, pero la máquina de
estados ya expresa el flujo con guardas —que es más preciso que un gateway
exclusivo— y mermaid no tiene BPMN nativo: sería una imitación con flowchart.
Notación prestada sin la semántica que la hace valer.

**Onion / hexagonal.** La cebolla expresa **dependencias que apuntan al centro**,
con el dominio adentro y los adaptadores afuera. La jerarquía de SiSaaS es
**apilada**: M-1 sostiene a M0, que habilita a M1–M4. Nada apunta hacia un núcleo
de dominio. Dibujarla como cebolla quedaría bien y **explicaría mal** — que es
peor que no dibujarla. §40 aplica a los productos que SiSaaS construye, no a
SiSaaS.

---

# El diagrama único

> **Tres de los siete anteriores eran la misma información en proyecciones
> distintas** — el flujo, sus guardas y sus límites de confianza. Este los funde.
> Los otros dos que quedan aparte no es por pereza: mermaid no mezcla tipos en un
> bloque, y una secuencia por historia y un C4 de contexto **no son el mismo
> zoom**.

```mermaid
flowchart TB

  subgraph PLAT["M-1 · PLATAFORMA — Claude Code. No es nuestro"]
    direction LR
    MCP["MCP · skills · hooks<br/>plan mode · AGENTS.md"]
  end

  subgraph GUARD["M2 · GUARDAS — hooks PreToolUse, exit 2"]
    direction LR
    HG["check-transition-gate<br/>check-freeze · check-spec-freeze<br/>check-destructive-command"]
  end

  subgraph H1["HARNESS 1 — decidir qué construir · rigor: reduced corre 8 de 12 · light y full, las 12"]
    direction TB
    P0(("0<br/>pre-flight")) --> P1(("1<br/>intake"))
    P1 --> P2(("2<br/>market")) --> P3(("3<br/>definición 🔒"))
    P3 --> P4(("4<br/>arquitectura")) --> P45(("4.5<br/>diseño")) --> P5(("5<br/>backlog"))
    P5 --> P6(("6<br/>business"))
    P5 --> P7L(("7<br/>legal"))
    P5 --> P8(("8<br/>GTM"))
    P45 --> P8
    P6 --> P9(("9<br/>viabilidad"))
    P8 --> P9
    P3 -. "alimenta a 6 fases" .-> P9
    P6 --> P10(("10<br/>refinamiento 🔒"))
    P7L --> P10
    P8 --> P10
    P9 --> P10
  end

  TG{{"⛔ TRANSITION GATE 🔒<br/>viability documentada · Stage 0 respondido o aceptado · FIRMA HUMANA → congela el backlog"}}
  P10 --> TG

  subgraph H2["HARNESS 2 — construir"]
    direction TB
    P11(("11<br/>SDD")) --> P12(("12<br/>testing")) --> P13(("13<br/>security"))
    P13 --> P14(("14<br/>deploy")) --> P15(("15<br/>handoff")) --> P16(("16<br/>growth"))
  end

  TG -->|"todas ✓"| H2
  TG -->|"alguna ✗"| P10

  subgraph PROD["EL PRODUCTO — se va sin plugin, sin CLI, sin Claude Code"]
    CI[".github/workflows<br/>receipts · trace · semgrep"]
  end
  P15 --> PROD

  ST[("M1 · state.json<br/>el bus — todos leen y escriben")]
  H1 <--> ST
  H2 <--> ST
  TG <--> ST

  LEARN["M8 · ss-learn<br/>🔒 bloqueado: necesita 2+ proyectos"]
  P16 -.-> LEARN
  LEARN -.->|"corrige el harness"| H1

  PLAT ==> GUARD
  GUARD ==>|"bloquea Write/Edit<br/>hasta que TG esté firmado"| H2

  classDef humano fill:#7a3b2e,color:#fff,stroke:#c0392b,stroke-width:2px
  classDef bus fill:#1f4e5f,color:#fff
  classDef bloq fill:#4a4a4a,color:#fff,stroke-dasharray:4
  class TG,P3,P10 humano
  class ST bus
  class LEARN bloq
```

**🔒 = ningún agente puede firmarlo.** `--by-agent` sale 1 en los tres, en
cualquier `gate_mode`.

El piso se movió el **2026-08-10**: era `legal` (7) · `viability` (9) · Transition, y es
`definition` (3) · `refinement` (10) · Transition. La decisión y **la disidencia registrada**
están en CATEDRA §68 — el criterio pasó de *irreversibilidad* a *cascada*, y la objeción de que
la exposición legal no se revierte con un commit no fue respondida, se anotó. Dos precisiones
que este diagrama no puede dibujar: el piso **solo obliga en `gate_mode: auto`** (en
`human`, un humano firma todo), y el Transition Gate **no se tocó** — no es una
fase, es el borde, y sigue siendo la única guarda que se hace cumplir físicamente.

**`rigor: reduced` no llega al Transition Gate.** Corre 8 fases —sin `legal`, `marketing`,
`business` ni `viability`— y `check-transition-gate.js` rechaza toda escritura de código en ese
proyecto, firmado o no. Es el único nivel del que el harness se niega a construir.

## Qué se ganó y qué se perdió

**Se ganó:** una sola imagen muestra el flujo, el paralelismo real (6·7·8), las
guardas físicas, el piso humano, el bus de estado, la frontera con la plataforma,
la frontera con el producto, y el ciclo de aprendizaje. Ocho cosas que antes
estaban en cuatro dibujos.

**Se perdió:**

- **Las guardas dejaron de ser transiciones y pasaron a ser una caja.** En
  `stateDiagram` la condición vive *sobre la flecha* — semánticamente "esta
  transición no ocurre". Acá es un subgrafo que apunta con una línea gruesa. Más
  débil.
- **La cascada de corrección se redujo a una línea punteada.** El diagrama que
  mostraba a la Phase 3 alimentando seis fases —el que desarma "validar todo al
  final"— ahora es un `-.->` que hay que leer al pie.
- **Densidad.** 24 nodos, 6 subgrafos y 4 estilos. Sirve para *entender el
  sistema*; no sirve para *explicarle a alguien una parte*.

## La regla que sale de esto

**Un diagrama por pregunta, no por sistema.**

| Pregunta | Diagrama |
|---|---|
| ¿cómo funciona todo junto? | **este** |
| ¿qué no puede hacer un agente? | trust boundaries |
| ¿qué pasa dentro de una historia? | secuencia |
| ¿dónde termina SiSaaS? | C4 |
| ¿por qué los gates son tempranos? | cascada |

Los cinco no compiten: **el único responde la primera y solo la primera.** Si lo
usás para explicar por qué el reviewer no recibe la sesión del implementer, el que
escucha se pierde — y ese detalle es más importante que el mapa completo.

Los dos que **no pueden** fundirse son técnicos, no de criterio: la secuencia por
historia es otro tipo de mermaid y otra escala de tiempo, y el C4 es otro nivel de
zoom. Meterlos acá no sería denso, sería incorrecto.

---

## Mapa de dependencias conceptuales

```
HARNESS ENGINEERING  (§70 — campo con nombre propio desde 2026)
  prompt eng. → context eng. → harness eng.
  "cumplimiento probabilístico" vs "restricción determinista"
    │
    └─ Agent = Model + Harness  (§1)
        ├─ Context Engineering  (§3)
        │   ├─ Lost in the Middle · Tool Overloading
        │   └─ Progressive Disclosure → skills (§25) Y agentes (§73)
        │
        ├─ Agentic Engineering  (§4)
        │   ├─ Orquestador-Minion / Supervisor  (§71)
        │   │   ├─ ss-leader = orquestador
        │   │   ├─ minions = phase agents + subagentes de Phase 11
        │   │   └─ aislamiento FÍSICO por git worktree
        │   ├─ Loop vs Graph Engineering  (§70)
        │   │   ├─ contaminación de contexto → resuelto (1 fase = 1 sesión)
        │   │   ├─ auto-validación → resuelto (reviewer en sesión limpia)
        │   │   └─ EDGES TIPADOS: qué se retiene, no qué cruza
        │   └─ Comunicación: file-based + blackboard (state.json)
        │
        └─ SiSaaS
            │
            ├─ DOS EJES ORTOGONALES
            │   ├─ core (§62): QUÉ ES  → software|hardware|model|research|business|concept
            │   └─ archetype (§33): QUÉ SOFTWARE LLEVA  → 13 arquetipos
            │       Las 18 fases son INVARIANTES; varía qué produce cada una
            │
            ├─ HARNESS 1 — Estrategia (0-10)
            │   ├─ Phase 1: ingesta de material + detección de contexto  (§74)
            │   ├─ JTBD (§12) + ICP (§12b) + Van Westendorp (§17)
            │   ├─ TAM/SAM/SOM (§13) · Seven Powers (§16) · Lean Canvas (§14)
            │   ├─ Phase 4.5 DESIGN (§72) ← arregla la dependencia invertida
            │   ├─ EARS (§10) → los requisitos NACEN en el backlog (§64)
            │   ├─ Feature Tier (§18) · Freemium (§37) · PLG (§37b) · MoR (§37c)
            │   ├─ Viability 7 criterios (§15) — +5 para hardware (§63)
            │   ├─ rigor: reduced|light|full  (§68)
            │   └─ 6, 7 y 8 EN PARALELO — pero 7 primero si hay fricción legal (§75)
            │
            ├─ ⚠️ TRANSITION GATE — hook físico, exit 2
            │
            ├─ HARNESS 2 — Ejecución (11-14)
            │   ├─ SDD (§6, §27): EXPLORE → MOCKUP → PROPOSE → SPEC
            │   │                 → IMPLEMENT → MUTATE → VERIFY → ARCHIVE
            │   │   ├─ TDD estricto + triangulate (§7)
            │   │   ├─ Gherkin / BDD (§8)
            │   │   ├─ Mutation testing ≥80% (§9)
            │   │   └─ evals.jsonl si ai:true (§65)
            │   ├─ Clean / Hexagonal + SCOPE RULE (§40)
            │   ├─ OWASP · RLS · Security-First (§28, §43)
            │   └─ Programmatic SEO (§45)
            │
            └─ Post-launch: Handoff (15) · Growth (16) · ∥ Grants (§53)

RDD — el hilo vertical  (§64)
    PRD → criterio [STORY-ID-Rn] del backlog → requirements.md
        → escenario Gherkin → test
    ├─ IDs GLOBALES (AUTH-001-R1, nunca R1)
    ├─ sisaas trace: hacia adelante Y hacia atrás
    └─ RDD ≠ SDD:  RDD es el hilo, SDD es el ciclo

GUARDAS DETERMINISTAS  (§66)  — "el agente no puede", no "el agente debería"
    ├─ check-transition-gate.js  → código antes del gate
    ├─ check-spec-freeze.js      → sin story activa · FUERA DE design.md (scope guard)
    ├─ check-freeze.js           → frozen_paths[]
    ├─ guard-mode.json (§184)    → ajuste del fundador, aplicado por cada hook
    ├─ check-destructive-command.js → rm -rf, DROP TABLE, push --force
    ├─ insaits-security-wrapper.js
    ├─ gate_log[] + sisaas gate verify → witness manifest revalidado
    ├─ PISO DE GATES HUMANOS: 7, 9, transition — --by-agent sale 1
    └─ skills-manifest.json + check-skill-contract.js

MEMORIA  (§67) — el problema es el CONSUMO, no la capacidad
    ├─ state.json (blackboard) · .sisaas/receipts.jsonl (recibos, §185) · current.md · history.md
    ├─ progress/archive/ + index.md  → LEÍDO en EXPLORE (esa era la pieza faltante)
    ├─ Architecture Decisions.md (append-only, el por qué)
    ├─ observations.jsonl → ss-learn (§54)
    └─ ✗ vector DB descartado: no era problema de retrieval

ESTRUCTURA  (§69) — una fuente, destinos generados
    .claude-plugin/plugin.json · agents/ · skills/ · hooks/hooks.json
    └─ patrón de falla recurrente: DERIVA SILENCIOSA por copias editables duplicadas
       (4 instancias · agent-teams-lite murió por esto)

DOMINIOS NO-SOFTWARE
    ├─ hardware (§63): POC/EVT/DVT/PVT · el paso irreversible · ciclo de caja
    ├─ model: data architecture ANTES que producto · test set tocado una vez
    ├─ research: hipótesis falsables · gate de reproducibilidad
    ├─ business: procesos antes que sistemas · validar con el personal real
    └─ concept: kill criterion decidido de antemano · "no" es stop, no pivot

CONFIGURACIÓN DEL FLUJO — un perfil fija todo junto (sisaas profile set)
    ├─ profile      explore | fast (default) | balanced | strict
    └─ ajustes (sisaas axis set, quedan como override: fast*)
        ├─ rigor        reduced | light | full      (§68)
        ├─ gate_mode    human | assisted | auto (§68, con piso §66)
        ├─ build_shape  per-story | build-first
        ├─ implementation_mode supervised | semi | autonomous   (pausas por historia; inerte en build-first)
        └─ testing_mode full | batched | unit-only               (inerte en build-first)
```

---

*Generado el 2026-06-09. Actualizado el 2026-07-31 — Sprints 12-14: eje `core`, Phase 4.5,
contrato de skills, gates de eval, migración a plugin oficial, scope guard determinista,
y trazabilidad RDD.*
*Fuentes: `docs/ROADMAP.md`, `SOUL.md`, `agents/`,
`skills/`, `docs/process/`.*

> Movido desde CATEDRA.md el 2026-08-22 (límite de 256 KB). Las referencias § apuntan a CATEDRA.
