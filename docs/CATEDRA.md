# SiSaaS — Cátedra Completa
> Todo concepto, teoría, metodología, herramienta y principio aplicado en este proyecto.
>
> **Los números son IDs, no un orden de lectura.** Se asignan cuando el proyecto
> aprende algo y no se reasignan nunca — hay 40+ referencias cruzadas `§NN` que
> se romperían. Para leer, usá el índice: agrupa por tema, que es distinto del
> orden en que se escribió.
>
> **El mapa de cómo estos conceptos forman la arquitectura está en
> `docs/ARQUITECTURA.md`** — once módulos, qué comparten y por dónde se comunican.
>
> *(Acá decía "estos 93 conceptos". El número se sacó, no se actualizó: un conteo restatado en
> prosa deriva del archivo que describe en cuanto se agrega una sección, y ya lo había hecho. El
> conteo real lo imprime `node scripts/check-docs.js` cada vez que corre.)*
>
> Verificado con `node scripts/check-docs.js` — referencias cruzadas, anclas del
> índice, rutas citadas (acá y en el ROADMAP) y secciones que crecieron de más.
>
> ## ⚠ Regla de actualización — no opcional
>
> **Todo cambio estructural del harness actualiza este archivo y `docs/ARQUITECTURA.md`
> en el mismo commit.** No después, no en un issue, no "cuando se estabilice".
>
> Estructural es: agregar o sacar una fase, cambiar el orden de ejecución, cambiar qué
> gates son siempre humanos, agregar o sacar un gate, cambiar el modelo de estado, o
> cambiar cómo se comunican los agentes entre sí.
>
> **Por qué es una regla y no una sugerencia.** Este documento describe al harness, y
> nada lo obligaba a seguir describiéndolo bien. El 2026-08-10 afirmaba **18 gates**
> contra un template que tenía **19**, y su propia aritmética en esa misma línea
> —"17 fases + Phase 4.5 + el Transition Gate"— daba 19. Se contradecía sola y nadie
> se enteró, porque un documento desactualizado no se rompe: sigue funcionando mientras
> afirma algo que dejó de ser cierto. Es el modo de falla que este mismo archivo
> documenta en otro lado.
>
> **Qué está automatizado y qué no.** `scripts/check-doctrine-sync.js` (en CI) verifica
> lo mecánicamente verificable: los gates siempre-humanos contra `ALWAYS_HUMAN_GATES`,
> el conteo de gates contra `INITIAL_STATE` (la fuente que `init` ejecuta de verdad —
> antes leía un template/state.json que nada ejecutaba, que ya había divergido, y que
> se borró el 2026-08-22), que el orden documentado no
> contradiga `PHASE_ORDER`, y qué conceptos de acá no aplica ningún agente ni skill.
>
> **La prosa no la puede verificar un script.** Esa parte es esta regla, y por eso está
> escrita acá arriba en vez de vivir en la memoria de alguien.

---

## Índice temático

### Fundamentos — qué es un harness
[§1](#1-el-principio-fundacional-agent--model--harness) Agent = Model + Harness ·
[§2](#2-harness-engineering--las-tres-capas) Las tres capas ·
[§3](#3-context-engineering--no-es-prompt-engineering) Context engineering ·
[§4](#4-harness-de-agentes-agenticos--agentic-engineering) Agentic engineering ·
[§4a](#4a-tipos-de-agentes-en-sisaas) Tipos de agentes ·
[§70](CATEDRA-APLICADA.md#70-harness-engineering-como-campo--y-dónde-está-sisaas) **El campo, y dónde cae SiSaaS** ·
[§55](#55-la-filosofía-detrás-de-sisaas) La filosofía

### El principio que genera a los demás
[§66](CATEDRA-APLICADA.md#66-guardas-deterministas--de-el-agente-debería-a-el-agente-no-puede) **Restricción determinista vs cumplimiento probabilístico** ·
[§56](CATEDRA-APLICADA.md#56-guardas-deterministas--freeze-y-comandos-destructivos) Freeze y comandos destructivos ·
[§11](#11-phase-gate-methodology) Phase-gate ·
[§68](CATEDRA-APLICADA.md#68-rigor-proporcional-y-modos-de-gate) Rigor proporcional ·
[§119](CATEDRA-APLICADA.md#119-un-nivel-que-no-construye-y-la-guarda-que-lo-hace-cierto) **El nivel que no construye** ·
[§120](CATEDRA-APLICADA.md#120-el-piso-humano-se-movió--la-decisión-y-el-disenso-registrado-al-lado) **El piso humano, y su disenso** ·
[§102](CATEDRA-APLICADA.md#102-el-rigor-baja-dos-niveles-más--profundidad-de-fase-y-riesgo-por-historia) Rigor dentro de la fase y de la historia ·
[§103](CATEDRA-APLICADA.md#103-un-piso-de-gate-humano-solo-se-sostiene-si-su-fase-siempre-corre) **El piso de gate humano y la fase que no corre** ·
[§78](CATEDRA-APLICADA.md#78-human-in-the-loop--la-taxonomía-canónica-y-dónde-cae-sisaas) Human-in-the-loop ·
[§108](CATEDRA-APLICADA.md#108-el-informe-de-aprobación-y-la-razón-del-rechazo-que-se-tiraba) El informe de aprobación y la razón del rechazo ·
[§109](CATEDRA-APLICADA.md#109-tui--evaluado-y-descartado) **TUI — evaluado y descartado** ·
[§183](CATEDRA-CORRIDAS.md#183-la-interfaz-es-por-harness-ver-y-decidir-en-un-panel-conversar-donde-ya-se-conversa) **La interfaz es por harness** (reabre §109) ·
[§184](CATEDRA-CORRIDAS.md#184-el-fundador-puede-bajar-la-exigencia-de-las-guardas) El fundador puede bajar la exigencia de las guardas ·
[§185](CATEDRA-CORRIDAS.md#185-achicar-antes-de-agregar-lo-que-se-adoptó-del-análisis-externo-y-lo-que-no) Achicar antes de agregar: lo adoptado del análisis externo y lo no ·
[§186](CATEDRA-CORRIDAS.md#186-el-enlace-de-apoyo-va-al-pie-del-panel) El enlace de apoyo va al pie del panel ·
[§187](CATEDRA-CORRIDAS.md#187-lo-que-nadie-ejecuta-sigue-afirmando-archivos-de-fase-huérfanos-y-un-stage-0-que-nadie-esperaba) Lo que nadie ejecuta sigue afirmando: archivos de fase huérfanos y Stage 0 ·
[§80](CATEDRA-APLICADA.md#80-la-guarda-imposible-de-satisfacer) **La guarda imposible de satisfacer** ·
[§81](CATEDRA-APLICADA.md#81-una-regla-que-sobrevive-a-su-razón) **Una regla que sobrevive a su razón** ·
[§89](CATEDRA-APLICADA.md#89-una-restricción-permanente-no-es-historia) **Una restricción permanente no es historia**

### Estado, memoria y trazabilidad
[§5](#5-state-machine--statejson) `state.json` ·
[§38](#38-dependency-injection--estado-como-máquina) Estado como máquina ·
[§67](CATEDRA-APLICADA.md#67-memoria--el-problema-es-el-consumo-no-la-capacidad) **Memoria: el problema es que no se lee** ·
[§64](CATEDRA-APLICADA.md#64-rdd--requirement-driven-development-y-la-matriz-de-trazabilidad) RDD y trazabilidad ·
[§46](#46-gherkin--trazabilidad-ears--test) EARS → test ·
[§76](CATEDRA-APLICADA.md#76-receipts--el-witness-manifest-aplicado-al-código) Receipts ·
[§104](CATEDRA-APLICADA.md#104-la-cadena-de-entrega--el-gate-de-ci-es-lo-único-que-sobrevive-a-la-fábrica) **La cadena de entrega** ·
[§59](CATEDRA-APLICADA.md#59-doc-drift-detection--sisaas-doc-drift) Doc drift ·
[§79](CATEDRA-APLICADA.md#79-contrato-de-mcps--la-deriva-que-no-tenía-verificación) Contratos verificados ·
[§94](CATEDRA-APLICADA.md#94-las-fases-se-identifican-por-nombre-no-por-número) **Fases por nombre, no por número** ·
[§95](CATEDRA-APLICADA.md#95-mover-un-hecho-a-los-datos-no-mueve-la-prosa-que-lo-duplicaba) **Mover un hecho a los datos** ·
[§112](CATEDRA-APLICADA.md#112-sisaas-facts--los-valores-que-viajan-entre-los-documentos) **`sisaas facts` — los valores que viajan entre documentos** ·
[§118](CATEDRA-APLICADA.md#118-una-cifra-correcta-en-su-origen-y-equivocada-en-su-consumidor--el-alcance) **La cifra del alcance equivocado** ·
[§83](CATEDRA-APLICADA.md#83-integridad-de-la-señal--no-corrompas-lo-que-después-vas-a-medir) **Integridad de la señal** ·
[§88](CATEDRA-APLICADA.md#88-un-archivo-una-responsabilidad) **Un archivo, una responsabilidad** ·
[§87](CATEDRA-APLICADA.md#87-trayectoria--observabilidad-del-camino-no-del-resultado) Trayectoria ·
[§158](CATEDRA-CORRIDAS.md#158-una-actualización-restaura-todo-lo-que-llegó-a-tocar) Una actualización restaura todo lo que llegó a tocar ·
[§159](CATEDRA-CORRIDAS.md#159-repetir-una-captura-no-duplica-lo-aprendido) Repetir una captura no duplica lo aprendido ·
[§160](CATEDRA-CORRIDAS.md#160-la-vigencia-se-calcula-al-leer-sin-borrar-la-memoria-vieja) La vigencia se calcula al leer sin borrar la memoria vieja ·
[§162](CATEDRA-CORRIDAS.md#162-la-limpieza-sólo-visita-temporales-cuya-identidad-registró) La limpieza sólo visita temporales cuya identidad registró ·
[§174](CATEDRA-CORRIDAS.md#174-la-exclusión-cubre-toda-la-decisión-de-captura) La exclusión cubre toda la decisión de captura ·
[§175](CATEDRA-CORRIDAS.md#175-la-recuperación-de-upgrade-sobrevive-al-proceso-que-escribía) La recuperación de upgrade sobrevive al proceso que escribía ·
[§177](CATEDRA-CORRIDAS.md#177-resolver-una-lección-añade-evidencia-sin-reescribir-su-origen) Resolver una lección añade evidencia sin reescribir su origen ·
[§178](CATEDRA-CORRIDAS.md#178-los-nombres-convergen-al-elegirlos-sugerir-no-es-fusionar) Los nombres convergen al elegirlos; sugerir no es fusionar ·
[§179](CATEDRA-CORRIDAS.md#179-la-procedencia-pertenece-a-cada-observación) La procedencia pertenece a cada observación ·
[§180](CATEDRA-CORRIDAS.md#180-una-lección-merece-memoria-si-está-verificada-y-cuesta-reconstruirla) Una lección merece memoria si está verificada y cuesta reconstruirla

### Cómo se construye software acá
[§6](#6-spec-driven-development-sdd) SDD ·
[§27](#27-spec-driven-development-vs-vibe-coding) SDD vs vibe coding ·
[§7](#7-test-driven-development-tdd-estricto) TDD estricto ·
[§8](#8-gherkin--bdd-behavior-driven-development) Gherkin ·
[§9](#9-mutation-testing) Mutation testing ·
[§10](#10-ears--easy-approach-to-requirements-syntax) EARS ·
[§40](#40-clean-architecture-y-hexagonal-architecture) Clean architecture ·
[§61](CATEDRA-APLICADA.md#61-canary-checks-y-visual-qa--verificación-post-deploy-y-pre-release) Canary y visual QA ·
[§82](CATEDRA-APLICADA.md#82-el-escáner-que-faltaba-en-la-fase-de-seguridad) **El escáner que faltaba**

### Revisar lo construido — proporcional al riesgo (2026-10-04)
[§137](CATEDRA-CORRIDAS.md#137-el-riesgo-sale-del-diff-no-de-la-predicción) El riesgo sale del diff, no de la predicción ·
[§138](CATEDRA-CORRIDAS.md#138-una-corrección-no-rondas) Una corrección, no rondas ·
[§139](CATEDRA-CORRIDAS.md#139-sólo-bloquea-lo-que-el-candidato-causó) Sólo bloquea lo que el candidato causó ·
[§140](CATEDRA-CORRIDAS.md#140-el-candidato-se-congela-antes-de-revisarse) El candidato congelado ·
[§141](CATEDRA-CORRIDAS.md#141-un-test-que-ya-existía-y-se-pone-rojo-no-se-edita) El test preexistente no se edita (`warn-test-weakening`) ·
[§143](CATEDRA-CORRIDAS.md#143-dos-jueces-ciegos-sólo-donde-el-riesgo-lo-paga) Dos jueces ciegos, sólo donde el riesgo lo paga ·
[§150](CATEDRA-CORRIDAS.md#150-calibrar-contra-lo-que-pasó-104-rangos-reales) Calibrar contra 104 rangos reales ·
[§152](CATEDRA-CORRIDAS.md#152-el-registro-de-una-revisión-no-se-reescribe-sin-que-se-note) El registro de una revisión no se reescribe sin que se note ·
[§156](CATEDRA-CORRIDAS.md#156-un-contador-esconde-lo-que-hay-que-hacer) Un contador esconde lo que hay que hacer ·
[§157](CATEDRA-CORRIDAS.md#157-qué-hace-bloqueante-a-un-hallazgo--y-la-prosa-que-es-contrato) Qué hace bloqueante a un hallazgo ·
[§166](CATEDRA-CORRIDAS.md#166-refutar-antes-de-gastar-la-corrección) Refutar antes de gastar la corrección

### Corrección y aprendizaje
[§19](#19-correction-cascade) Correction cascade ·
[§39](#39-correction-harness--cross-phase-propagation) Propagación cross-phase ·
[§54](#54-continuous-learning--ss-learn) `ss-learn` ·
[§58](CATEDRA-APLICADA.md#58-retro-metrics--sisaas-retro) Retro metrics ·
[§20](#20-degraded-mode--principio-de-no-bloqueo) **Degraded mode** ·
[§22](#22-patrón-localizar-o-pedir-contexto) Localizar o pedir contexto ·
[§96](CATEDRA-APLICADA.md#96-auditar-el-pedido-no-el-entregable) **Auditar el pedido, no el entregable** ·
[§105](CATEDRA-APLICADA.md#105-límites-de-la-plataforma-y-la-revisión) **Límites de la plataforma y la revisión** ·
[§153](CATEDRA-CORRIDAS.md#153-la-memoria-se-busca-donde-se-escribió) La memoria se busca donde se escribió ·
[§154](CATEDRA-CORRIDAS.md#154-un-almacén-global-se-sanea-al-escribir--y-si-el-saneador-falla-se-descarta) Un almacén global se sanea al escribir

### Los checks — el harness verificándose a sí mismo
[§97](CATEDRA-APLICADA.md#97-los-checks-que-existen-porque-leer-no-alcanzaba) **Por qué leer no alcanzaba** ·
[§98](CATEDRA-APLICADA.md#98-check-gate-outputs--un-gate-que-firma-la-mitad-de-su-evidencia) `check-gate-outputs` ·
[§99](CATEDRA-APLICADA.md#99-check-shared-blocks--once-copias-que-tienen-que-cambiar-juntas) `check-shared-blocks` ·
[§100](CATEDRA-APLICADA.md#100-check-cli-smoke--el-único-check-que-ejecuta-el-harness) `check-cli-smoke` ·
[§110](CATEDRA-APLICADA.md#110-check-mcp-contract--dos-direcciones-dos-severidades) `check-mcp-contract` ·
[§114](CATEDRA-APLICADA.md#114-los-evals-no-corren-como-gate-de-ci--la-decisión-y-su-disparador) **Los evals no son un gate — la decisión y su disparador** ·
[§115](CATEDRA-APLICADA.md#115-check-duplication--el-inverso-de-check-shared-blocks) **`check-duplication` — el inverso** ·
[§116](CATEDRA-APLICADA.md#116-la-fuga-de-persona--una-instrucción-que-se-volvió-un-paso-de-gate-review) **La fuga de persona, cableada** ·
[§117](CATEDRA-APLICADA.md#117-una-sola-copia-ejecutable-y-un-sello-de-versión-en-vez-de-veinticuatro-copias) **Una copia ejecutable, y un sello en vez de copias** ·
[§146](CATEDRA-CORRIDAS.md#146-un-mensaje-sólo-puede-nombrar-un-comando-si-correrlo-resuelve-el-bloqueo) Un mensaje sólo nombra un comando que resuelve — `check-refusals`, `check-named-commands`, `check-refusal-journeys` ·
[§147](CATEDRA-CORRIDAS.md#147-cuatro-estados-para-el-humano) Cuatro estados para el humano — `check-status-states` ·
[§148](CATEDRA-CORRIDAS.md#148-el-agente-real-el-razonamiento-guionado) El agente real, el razonamiento guionado — `check-e2e-claude` ·
[§151](CATEDRA-CORRIDAS.md#151-cero-rechazos-sin-salida) Cero rechazos sin salida — `sisaas freeze` ·
[§155](CATEDRA-CORRIDAS.md#155-un-conflicto-sin-resolver-no-entra) Un conflicto sin resolver no entra — `check-conflict-markers` ·
[§161](CATEDRA-CORRIDAS.md#161-un-test-entregado-no-debe-depender-de-un-pasado-fijo) Un test entregado no debe depender de un pasado fijo ·
[§167](CATEDRA-CORRIDAS.md#167-comparar-rutas-reales-y-no-sus-escrituras) Comparar rutas reales y no sus escrituras ·
[§168](CATEDRA-CORRIDAS.md#168-seguir-un-nombre-de-secreto-sin-confundir-un-traslado-con-un-volcado) Seguir un nombre de secreto sin confundir un traslado con un volcado ·
[§169](CATEDRA-CORRIDAS.md#169-el-aislamiento-de-secretos-exige-activar-el-sandbox-del-sistema-operativo) El aislamiento de secretos exige activar el sandbox del sistema operativo ·
[§170](CATEDRA-CORRIDAS.md#170-el-cuerpo-de-un-heredoc-conserva-su-condición-de-dato) El cuerpo de un heredoc conserva su condición de dato ·
[§171](CATEDRA-CORRIDAS.md#171-un-guard-inspecciona-el-script-que-el-comando-ejecuta) Un guard inspecciona el script que el comando ejecuta ·
[§172](CATEDRA-CORRIDAS.md#172-la-salida-de-un-rechazo-se-demuestra-ejecutándola) La salida de un rechazo se demuestra ejecutándola ·
[§173](CATEDRA-CORRIDAS.md#173-el-mensaje-de-verificación-debe-pedir-la-evidencia-que-exige-el-sello) El mensaje de verificación debe pedir la evidencia que exige el sello ·
[§176](CATEDRA-CORRIDAS.md#176-la-forma-del-comando-también-importa-en-powershell) La forma del comando también importa en PowerShell

### Orquestación y contexto
[§71](CATEDRA-APLICADA.md#71-orquestador-minion-supervisor-y-aislamiento-por-worktree) Orquestador-Minion ·
[§75](CATEDRA-APLICADA.md#75-paralelismo--qué-puede-y-qué-no) Paralelismo ·
[§73](CATEDRA-APLICADA.md#73-progressive-disclosure-aplicada-a-agentes) Progressive disclosure ·
[§42b](#42b-patrones-de-comunicación-entre-agentes) Comunicación entre agentes ·
[§60](CATEDRA-APLICADA.md#60-session-continuity--session-checkpointjs) Continuidad de sesión ·
[§21](#21-phase-jump-mode--onboarding-a-medio-camino) Phase-jump ·
[§84](CATEDRA-APLICADA.md#84-presupuesto-de-delegación--es-un-umbral-no-un-criterio) Presupuesto de delegación ·
[§85](CATEDRA-APLICADA.md#85-ruteo-de-modelo--el-más-caro-no-es-el-mejor-para-todo) Ruteo de modelo ·
[§86](CATEDRA-APLICADA.md#86-no-cargues-lo-que-el-agente-ya-tiene) **No cargues lo que el agente ya tiene** ·
[§113](CATEDRA-APLICADA.md#113-sisaas-cost--medir-sin-decidir-es-instrumentar-no-aprender) **`sisaas cost` — el costo medido contra su baseline** ·
[§163](CATEDRA-CORRIDAS.md#163-avisar-de-contexto-no-debe-cobrar-cada-lectura) Avisar de contexto no debe cobrar cada lectura ·
[§164](CATEDRA-CORRIDAS.md#164-el-contexto-se-reduce-según-el-uso-y-su-crecimiento-se-declara) El contexto se reduce según el uso y su crecimiento se declara ·
[§165](CATEDRA-CORRIDAS.md#165-un-hook-pide-un-resumen-pero-no-trunca-el-reporte-en-tránsito) Un hook pide un resumen pero no trunca el reporte en tránsito ·
[§181](CATEDRA-CORRIDAS.md#181-delegar-exige-una-razón-nombrada-no-contar-archivos) Delegar exige una razón nombrada, no contar archivos ·
[§182](CATEDRA-CORRIDAS.md#182-un-resultado-parcial-lleva-una-causa-diagnosticada) Un resultado parcial lleva una causa diagnosticada

### Alcance del proyecto — qué puede construir
[§62](CATEDRA-APLICADA.md#62-project-cores--qué-es-el-proyecto) **Project cores** ·
[§33](#33-archetypes--plantillas-de-producto) Arquetipos ·
[§23](#23-project_source--new-vs-existing) new vs existing ·
[§63](CATEDRA-APLICADA.md#63-stage-gates-de-producto-físico--poc--evt--dvt--pvt) Stage gates físicos ·
[§74](CATEDRA-APLICADA.md#74-ingesta-de-material-y-detección-de-contexto-phase-1) Ingesta de material ·
[§77](CATEDRA-APLICADA.md#77-herencia-de-patrones--el-harness-como-fuente-de-ingeniería-no-solo-de-proceso) **Herencia de patrones** ·
[§106](CATEDRA-APLICADA.md#106-lo-que-no-debe-heredarse--la-fábrica-no-viaja-al-producto) **Lo que no debe heredarse** ·
[§107](CATEDRA-APLICADA.md#107-el-patrón-maestro-traducido-al-producto) El patrón maestro traducido al producto

### Negocio, mercado y precio
[§12](#12-jobs-to-be-done-jtbd) JTBD ·
[§12b](#12b-icp--ideal-customer-profile) ICP ·
[§13](#13-tam--sam--som) TAM/SAM/SOM ·
[§14](#14-lean-canvas) Lean Canvas ·
[§15](#15-viability-scoring--7-criterios-ponderados) Viability scoring ·
[§16](#16-seven-powers-hamilton-helmer) Seven Powers ·
[§17](#17-van-westendorp-price-sensitivity-meter) Van Westendorp ·
[§18](#18-feature-tier-audit--free--premium--pro) Feature tiers ·
[§36](#36-cac-y-unit-economics) CAC ·
[§37](#37-freemium--principio-de-diseño-del-límite) Freemium ·
[§37b](#37b-product-led-growth-plg) PLG ·
[§37c](#37c-merchant-of-record-mor) MoR ·
[§34](#34-territory-first-launch-strategy) Territory-first ·
[§35](#35-b2g--business-to-government) B2G ·
[§53](#53-grants-track--financiamiento-no-dilutivo) Grants

### Diseño
[§72](CATEDRA-APLICADA.md#72-phase-45--design-system-y-el-bug-de-orden-que-la-creó) **Phase 4.5 y el bug de orden** ·
[§57](CATEDRA-APLICADA.md#57-taste-memory--pipeline-de-mockups-y-adrs-de-diseño) Taste memory

### IA en el producto
[§65](CATEDRA-APLICADA.md#65-ai-native-como-gate-de-consideración--no-como-mandato) **AI-native como gate, no mandato** ·
[§91](CATEDRA-APLICADA.md#91-el-gate-de-consideración-como-forma-reutilizable) **El gate de consideración como forma** ·
[§29](#29-rag--retrieval-augmented-generation) RAG ·
[§30](#30-hybrid-search-con-rrf-reciprocal-rank-fusion) Hybrid search ·
[§31](#31-prompt-caching) Prompt caching ·
[§32](#32-llm-as-judge) LLM-as-judge

### Herramientas del harness
[§24](#24-model-context-protocol-mcp) MCP ·
[§25](#25-skills--claude-code-skills-system) Skills ·
[§26](#26-skill-creator--loop-de-evaluación-iterativa) Skill creator ·
[§42](#42-hook-system--claude-code-hooks) Hooks ·
[§101](CATEDRA-APLICADA.md#101-los-hooks-de-sisaas--el-inventario-y-por-qué-los-que-bloquean-corren-aparte) Los hooks de SiSaaS ·
[§142](CATEDRA-CORRIDAS.md#142-los-secretos-no-se-leen-se-pregunta-si-están) Los secretos no se leen — `check-secret-read` y `sisaas keys check` ·
[§144](CATEDRA-CORRIDAS.md#144-un-guard-atado-al-nombre-de-la-herramienta-tiene-un-bypass-de-una-palabra) Un guard atado al nombre de la herramienta — PowerShell y `check-hooks-wiring` ·
[§145](CATEDRA-CORRIDAS.md#145-un-escape-tipeado-puede-llegar-al-archivo-como-el-carácter-que-nombra) El escape que llega como carácter invisible — `check-nul-bytes` ·
[§149](CATEDRA-CORRIDAS.md#149-un-hook-corre-una-vez-y-la-copia-del-proyecto-manda) Un hook corre una vez, y la copia del proyecto manda ·
[§111](CATEDRA-APLICADA.md#111-mcps-considerados-y-no-adoptados) **MCPs no adoptados** ·
[§41](#41-cli--command-line-interface-design) Diseño de CLI ·
[§41b](#41b-agentsmd-né-claudemd--el-archivo-de-instrucciones-del-proyecto) AGENTS.md ·
[§41c](#41c-claude--la-anatomía-física-del-harness) Anatomía de `.claude/` ·
[§41d](#41d-conventional-commits) Commits ·
[§41e](#41e-plan-mode--planificación-antes-de-implementación) Plan mode ·
[§52](#52-ss-discover-ss-audit-ss-sdd--los-3-skills-autónomos-más-importantes) Los 3 skills autónomos ·
[§69](CATEDRA-APLICADA.md#69-estructura-de-plugin-y-el-patrón-de-deriva-silenciosa) **Plugin y deriva silenciosa** ·
[§90](CATEDRA-APLICADA.md#90-regla-de-costo--qué-entra-en-el-conjunto-por-defecto) **Regla de costo**

### Stack y operación
[§47](#47-supabase--postgresql-as-a-service) Supabase ·
[§28](#28-row-level-security-rls) RLS ·
[§48](#48-nextjs-app-router--server-components) Next.js ·
[§49](#49-tanstack-query--server-state-management) TanStack Query ·
[§50](#50-zod--runtime-type-validation) Zod ·
[§51](#51-monorepo-vs-multi-repo--decisión-de-arquitectura-multi-producto) Monorepo ·
[§43](#43-security-first--owasp-top-10) OWASP ·
[§44](#44-infisical--doppler--secrets-management) Secrets ·
[§45](#45-programmatic-seo) pSEO ·
[§54b](#54b-observabilidad--posthog--sentry) Observabilidad

### Lo aprendido corriendo — el proyecto de prueba y después (2026-08-12 en adelante)
[§121](CATEDRA-CORRIDAS.md#121-harness-1-entrega-un-plan-y-viability-lo-puntúa-contra-evidencia-que-solo-existe-ejecutándolo) Plan vs evidencia en `viability` ·
[§122](CATEDRA-CORRIDAS.md#122-el-backlog-se-congela-antes-del-score-que-diría-si-hay-que-congelarlo--y-nadie-corta-una-etapa-0) El freeze se movió al Transition Gate ·
[§123](CATEDRA-CORRIDAS.md#123-verificar-ejecutando-dónde-fallan-de-verdad-los-agentes-medido) **Verificar ejecutando, medido** ·
[§124](CATEDRA-CORRIDAS.md#124-las-tres-guardas-físicas-se-salteaban-con-un-cd--y-120-afirmaba-lo-contrario) **Las guardas bypassables con `cd`** ·
[§125](CATEDRA-CORRIDAS.md#125-un-mecanismo-que-lee-la-fuente-equivocada-es-indistinguible-de-no-tener-mecanismo) La fuente equivocada ·
[§126](CATEDRA-CORRIDAS.md#126-una-regla-se-enuncia-en-un-lugar-y-se-aplica-en-veinte--el-agente-obedece-los-veinte) Una regla, veinte aplicaciones ·
[§127](CATEDRA-CORRIDAS.md#127-un-gap-que-el-harness-podía-cerrar-no-tenía-dónde-vivir-así-que-vivía-en-prosa-honesta) El gap sin dónde vivir ·
[§128](CATEDRA-CORRIDAS.md#128-un-regex-que-empezaba-con-un-backspace-y-otras-cuatro-formas-de-un-chequeo-que-no-chequea) Cinco formas de un chequeo que no chequea ·
[§129](CATEDRA-CORRIDAS.md#129-cambiar-el-relato-no-es-cambiar-el-instrumento) Relato vs instrumento ·
[§130](CATEDRA-CORRIDAS.md#130-los-chequeos-existian-y-estaban-instalados-donde-no-podian-fallar) **Instalados donde no podían fallar** ·
[§131](#131-la-raíz-del-proyecto-es-de-los-entregables--la-maquinaria-se-detecta-no-se-exhibe) La raíz es de los entregables (layout v2) ·
[§132](CATEDRA-CORRIDAS.md#132-nueve-gates-firmadas-sobre-las-preguntas-que-nadie-hizo) Las preguntas que nadie hizo (Question Coverage) ·
[§133](CATEDRA-CORRIDAS.md#133-el-doble-no-tiene-la-fisica-del-original) El doble no tiene la física del original ·
[§134](CATEDRA-CORRIDAS.md#134-la-arquitectura-tiene-que-decir-que-rechazo-el-producto-no) La arquitectura dice qué rechazó; el producto no ·
[§135](CATEDRA-CORRIDAS.md#135-el-estado-mutable-no-vive-dentro-de-un-artefacto-sellado) El estado mutable, fuera del sello ·
[§136](CATEDRA-CORRIDAS.md#136-el-default-correcto-no-protege-del-override) El default correcto no protege del override

> **Las secciones en negrita son las que documentan una decisión rechazada con
> su razón.** Es la parte que no se reconstruye leyendo el código, porque la
> razón por la que algo *no* está no deja rastro.
>
> *(Este índice no se completaba solo: §121–§130 — todo lo aprendido desde el
> 2026-08-12 — estuvieron tres semanas fuera de él, en un archivo cuya cabecera
> instruye "para leer, usá el índice". Volvió a pasar: §132–§136, escritas entre
> el 2026-08-29 y el 2026-09-07, no tuvieron stub ni entrada hasta el 2026-10-04.
> Desde ese día `check-docs` lo bloquea: cada sección de CATEDRA-APLICADA.md con su
> stub de título idéntico acá, cada sección de las dos mitades con su entrada en
> este índice, y cada ancla `CATEDRA-APLICADA.md#…` resolviendo a un título real.)*

---

## 1. El principio fundacional: Agent = Model + Harness

La ecuación central de todo el proyecto. Un agente de IA no es solo el modelo — es el modelo más la infraestructura que lo rodea y lo mantiene en carril.

- **Model**: el LLM (Claude Sonnet 4.6, Haiku 4.5, etc.) — el "cerebro" que razona y genera
- **Harness**: todo lo que rodea al modelo para que produzca outputs correctos, verificables y seguros — instrucciones, checkpoints, gates, hooks, memoria, herramientas

**Origen:** Gentleman Programming / comunidad de ingeniería de agentes.

**Por qué importa:** sin harness, el agente es libre pero impredecible. Con harness, el agente es constrained pero confiable. La diferencia entre un prototipo y un sistema en producción.

---

## 2. Harness Engineering — las tres capas

El harness no es una sola cosa. Tiene tres tipos distintos de mecanismos de control:

### 2a. Constraint harness (preventivo / feedforward)
Bloquea antes de que el error ocurra. En SiSaaS: el hook `check-transition-gate.js` que bloquea toda operación Write/Edit sobre código hasta que el gate de transición esté aprobado. No advierte — bloquea.

### 2b. Feedback loop harness (correctivo / Plan-Execute-Verify)
Detecta errores después de que ocurren y corrige. En SiSaaS: el ciclo SDD (EXPLORE → PROPOSE → SPEC → IMPLEMENT → VERIFY), donde cada historia tiene un reviewer independiente que verifica en sesión limpia.

### 2c. Quality gates (deterministas)
Criterios binarios que deben cumplirse para avanzar. No son subjetivos ("¿se ve bien?") sino verificables ("¿existe `Viability Assessment.md` con score ≥75?"). En SiSaaS: cada una de las 18 fases tiene un gate con checklist explícito.

**Taxonomía completa de harnesses** (de Gentleman Programming): constraint, feedback, quality gate, context injection, role harness, spec harness, review harness, memory harness, correction harness, degraded mode harness — SiSaaS implementa al menos 12 de los 20.

---

## 3. Context Engineering — no es Prompt Engineering

**Prompt engineering**: cómo formular una instrucción para obtener mejor output.

**Context engineering**: qué información colocar en el contexto, en qué orden, y qué información excluir — para que el modelo tenga exactamente lo que necesita y nada más.

**Por qué la distinción importa:**
- "Lost in the Middle" (paper de Stanford 2023): los LLMs recuerdan mejor lo que está al inicio y al final del contexto. Lo que está en el medio se pierde.
- "Tool Overloading": tener demasiadas herramientas activas degrada la calidad de las decisiones del agente — activa solo lo que necesitas para la tarea actual.

**Implementación en SiSaaS:**
- Regla "una fase = una sesión": el historial de fases anteriores no se arrastra — solo los documentos generados
- Tabla de inputs mínimos por fase: Phase 2 recibe `Idea Description.md`, no todo el historial
- Regla del 40%: si el contexto supera el 40% de la ventana, guardar progreso y abrir sesión nueva con solo los inputs necesarios
- `context_doc` field en `state.json`: el documento de contexto consolidado se carga una sola vez al inicio de la sesión, no repetidamente

---

## 4. Harness de Agentes Agenticos — Agentic Engineering

Nivel superior al prompt engineering y al context engineering: el diseño de la arquitectura del sistema de agentes.

- Qué agente hace qué tarea
- Cuándo los agentes corren en paralelo vs secuencia
- Cómo los agentes se comunican (documentos en disco, `state.json`)
- Cómo el orchestrator humano aprueba o rechaza

**En SiSaaS:**
- `ss-leader` es el orchestrator maestro
- Sub-agentes especializados: `ss-spec-author`, `ss-implementer`, `ss-reviewer`
- Paralelización real: `dispatching-parallel-agents` skill — los 6 subagentes de eval del skill-creator corriendo en paralelo
- Comunicación vía archivos: no hay API entre agentes — todo pasa por documentos en disco con nombres canónicos

---

## 4a. Tipos de Agentes en SiSaaS

No todos los agentes hacen lo mismo. Hay roles bien diferenciados:

### Orchestrator
Gestiona el flujo general. Lee `state.json`, decide qué sub-agente activar, valida que los gates se cumplan antes de avanzar. En SiSaaS: `ss-leader`. Nunca implementa directamente — delega.

**Responsabilidades del orchestrator:**
- Leer la fase actual y el estado de los gates
- Presentar el checklist del gate al founder para aprobación
- Invocar el sub-agente correcto según la fase
- Gestionar los modos especiales (phase-jump, degraded, correction cascade)
- Persistir cambios de estado en `state.json`

### Phase Agents (`ss-preflight` → `ss-growth`, uno por fase)
Uno por fase. Cada uno tiene inputs definidos (qué documentos lee), un proceso definido (qué hace), y un output canónico (nombre exacto del archivo que genera). No pueden avanzar a la siguiente fase — solo hacen su fase.

**Inputs/outputs son contratos, no sugerencias.** Si `ss-architecture.md` dice que genera `Architecture.md`, genera exactamente ese nombre. `ss-backlog.md` lo espera con ese nombre exacto.

### Specialist Agents (Fase 11 — el más complejo)
Phase 11 tiene tres agentes distintos coordinados por el orchestrator:

| Agente | Rol | Input | Output |
|--------|-----|-------|--------|
| `ss-spec-author` | Escribe la especificación técnica de una historia | Historia del backlog + código existente | `spec-[ID].md` + `.feature` (Gherkin) |
| `ss-implementer` | Implementa el código siguiendo el spec | `spec-[ID].md` aprobado | Código + tests |
| `ss-reviewer` | Verifica en sesión limpia sin contexto previo | Código + spec original | Reporte de revisión |

**Por qué tres agentes separados:** el implementer tiene sesgo de confirmación — tiende a creer que lo que escribió está bien. El reviewer entra sin ese sesgo. Son el mismo modelo pero con contextos completamente distintos.

### Standalone Skill Agents
Operan fuera del harness de fases. No requieren `state.json`. Pueden correr en cualquier proyecto en cualquier momento.

- `ss-discover`: entrevista de discovery
- `ss-audit`: mapeo de proyecto existente
- `ss-sdd`: ciclo SDD completo standalone
- `ss-backlog`: crear/importar/refinar backlog
- `ss-market-research`, `ss-security-seo`, `ss-learn`, etc.

### Background Agents (subagentes paralelos)
Agentes lanzados en background para correr en paralelo. No bloquean el agente principal.

**Limitación crítica descubierta en este proyecto:** los background agents en este entorno no pueden ejecutar operaciones Write — el permiso de escritura de archivos no se hereda. En el skill-creator eval loop, todos los subagentes describieron sus outputs pero no los pudieron persistir. La solución: el agente principal escribe los archivos basándose en los outputs descritos.

**Patrón correcto:** usar background agents solo para operaciones de lectura/análisis/generación de texto — nunca para escritura de archivos cuando hay restricciones de permisos.

### Grader Agents
Especializados en evaluación cuantitativa. Leen los outputs de otros agentes y evalúan assertions (pasa/falla con evidencia). Parte del skill-creator eval loop.

**Principio:** el grader debe ser independiente del agente que generó el output. Si el mismo agente evalúa su propio output, se introduce sesgo de autoconfirmación.

### Reviewer Agent (independiente de sesión)
El concepto más importante de Phase 11. No es solo "otro agente" — es el mismo modelo pero en una **sesión completamente nueva**, sin historial de la conversación de implementación.

**Por qué la sesión limpia importa:** un agente que implementó algo durante 30 minutos tiene en contexto todos sus propios razonamientos, decisiones intermedias, y autojustificaciones. Un reviewer que entra fresh solo ve el código final vs el spec original — y ve discrepancias que el implementer normalizó inconscientemente.

---

## 5. State Machine — `state.json`

El estado del proyecto como máquina de estados finitos. No es una base de datos — es el contrato que define en qué punto exacto está el proyecto.

**Campos:**
- `current_phase`: fase actual (0-16, con **4.5** para Design)
- `gates`: mapa de `<nombre>: pending | approved | skipped | needs_revision`, con los nombres
  de `PhaseId` (`intake`, `legal`, `design`, `refinement`…) más `transition`. **Las claves eran
  numéricas (`phase_07`, `phase_04b`, `transition_harness_2`) hasta el 2026-08-10**; los proyectos
  anteriores se traducen al leerse (`migrateGateKeys`), sin reescribir su `state.json`.
  **`CHECKPOINTS.md` tenía el mismo problema y ninguna traducción**: el renombre actualizó
  `template/CHECKPOINTS.md` a secciones con nombre, pero cada proyecto lleva su propia copia,
  así que en cualquier proyecto no migrado a mano `gate review` informaba *"CHECKPOINTS.md no
  tiene sección para este gate"* sobre un archivo completo y correcto. Ahora el lector acepta
  **las dos formas** (`## legal — Legal` y `## Phase 7 — Legal`, con el número traducido por
  `LEGACY_NUMBERS`). Leer tolerante sí; reescribir el archivo del usuario al leerlo no
- **`core`**: qué ES el proyecto (`software | hardware | model | research | business | concept`) — ver §62
- `archetype_hint`: qué software lleva (`ecommerce | agency | iot | erp | ''`) — **ortogonal a `core`**
- `project_source`: origen (`new | existing`)
- **`rigor`**: cuánto del Harness 1 se corre y con qué profundidad (`reduced | light | full`) — ver §68
- **`gate_mode`**: quién firma (`supervised | assisted | auto`) — con piso inviolable, ver §68
- **`testing_mode`**: cuándo corre mutation (`full | batched | unit-only`)
- `implementation_mode`: interrupciones en SDD y concurrencia de historias (`supervised | semi | autonomous`) — hasta 2026-09-08 se llamaba `phase_11_mode`; `readState` migra la clave vieja y la borra
- `context_doc`: documento de contexto consolidado
- **`gate_log[]`**: witness manifest — sha256 de cada output al firmar su gate (ver §66)
- `token_usage`, `perf_baseline`, `correction_log[]`, `skipped_tools`, `missing_keys`

**Migración defensiva:** `readState()` usa `?? default` para cada campo — proyectos creados antes del nuevo campo siguen funcionando sin romper.

**Por qué importa:** cualquier agente que se inicia puede leer `state.json` y saber exactamente qué existe, qué falta, qué fue aprobado. No depende del historial de conversación.

---

## 6. Spec-Driven Development (SDD)

La metodología de implementación de Phase 11. El spec es el prompt.

**Ciclo por historia:**
1. **EXPLORE** — lee el código existente **y `progress/archive/index.md`**: qué aprendieron historias previas que tocaron estos mismos archivos (ver §67)
2. **MOCKUP** *(solo historias con UI)* — 2-3 variantes derivadas del Design System de Phase 4.5
3. **PROPOSE** — propone el approach; el founder aprueba antes de que se escriba código
4. **SPEC** — requirements.md + design.md + tasks.md + `.feature` — **y `evals.jsonl` si la historia es `ai: true`** (ver §65)
5. **IMPLEMENT** — tests primero (TDD estricto: rojo → verde → **triangulate**)
6. **MUTATE** — mutation testing (respeta `testing_mode`)
7. **VERIFY** — reviewer independiente en sesión limpia + `sisaas trace`
8. **ARCHIVE** — congela `progress/archive/YYYY-MM-DD-[story]/` con evidencia de git (ver §67)

**Por qué cada paso existe:**
- EXPLORE evita proponer algo que ya existe o que rompe algo existente
- PROPOSE evita implementar en la dirección equivocada
- SPEC crea el contrato antes del código — si el spec es ambiguo, el test lo será
- Tests primero (TDD estricto) fuerza que los criterios de aceptación sean ejecutables
- Mutation testing cierra el loophole de "tests que siempre pasan"
- Reviewer en sesión limpia evita el sesgo de quien implementó

---

## 7. Test-Driven Development (TDD) Estricto

No "escribir tests" — escribir tests en rojo primero, luego el código mínimo para ponerlos en verde.

**Disciplina en SiSaaS:**
- Test escrito ANTES del código de implementación (no como verificación posterior)
- El test falla al principio — si pasa antes del código, el test está mal
- Solo el código mínimo para hacer pasar el test (no adelantar features)
- Refactor después de verde, no antes

**Stack de testing:**
- **Vitest**: unit e integration tests (mismo runtime que Vite — rápido, compatible con TypeScript)
- **Playwright**: E2E tests (navegador real, headless o headed)
- **Lighthouse CI**: performance, SEO, accessibility como gate automatizado

**Test pyramid:** más unit tests (rápidos, baratos), menos integration, menos E2E (lentos, caros).

---

## 8. Gherkin — BDD (Behavior-Driven Development)

Lenguaje de especificación ejecutable en formato legible por humanos y máquinas.

**Sintaxis básica:**
```gherkin
Feature: User authentication
  Scenario: Successful login
    Given a registered user with email "juan@test.com"
    When they submit correct credentials
    Then they are redirected to the dashboard
    And a session cookie is set
```

**Por qué en SiSaaS:**
- Cierra la brecha entre "criterios de aceptación en lenguaje natural" y "tests ejecutables"
- Cada story de Phase 11 genera un archivo `.feature` (Gherkin) como parte del spec
- Los `.feature` files son la fuente de verdad de qué comportamiento se está implementando
- Revisable por el founder (no técnico) y ejecutable por el framework de testing

**Vinculación con EARS:** un criterio EARS se convierte directamente en un escenario Gherkin. "When a user submits an invalid email, the system must display an error" → Given/When/Then.

---

## 9. Mutation Testing

La verificación de que los tests realmente capturan bugs — no solo que los tests pasan.

**El problema que resuelve:** puedes tener 100% de cobertura y tests que siempre pasan porque están mal escritos. Mutation testing inyecta bugs artificialmente (mutantes) y verifica que los tests fallen.

**Mutantes típicos:**
- Cambiar `>` por `>=` en una condición
- Cambiar `true` por `false`
- Eliminar una línea de código
- Cambiar un operador aritmético

**Score objetivo:** ≥80% de mutantes detectados (killed). Si el score es bajo, los tests no están verificando lo que afirman verificar.

**Herramientas en SiSaaS:**
- **Stryker** (JavaScript/TypeScript)
- **mutmut** (Python)
- **go-mutesting** (Go)

**Gate en Phase 11:** mutation score ≥80% antes de que el reviewer apruebe la historia.

---

## 10. EARS — Easy Approach to Requirements Syntax

Estándar IEEE 2009 para escribir criterios de aceptación no ambiguos. Autor: Alistair Mavin.

**Los 5 patrones:**

| Patrón | Sintaxis | Cuándo usarlo |
|--------|----------|---------------|
| Ubiquitous | `The system must [behavior]` | Invariante siempre verdadero |
| Event-driven | `When [trigger], the system must [response]` | Respuesta a un evento |
| State-driven | `While [state], the system must [behavior]` | Comportamiento en estado continuo |
| Conditional | `If [precondition], when [trigger], the system must [response]` | Comportamiento condicional |
| Optional | `Where [feature included], the system must [behavior]` | Features opcionales |

**Por qué importa:** "El usuario puede iniciar sesión" no es un criterio — no es testeable, no especifica el comportamiento del sistema, no define qué pasa en los casos bordes. "When a user submits correct credentials, the system must redirect to the dashboard within 2 seconds" sí lo es.

**Traceabilidad directa:** cada criterio EARS mapea 1:1 a una aserción de test. Si el criterio es ambiguo, el test también lo será.

---

## 11. Phase-Gate Methodology

Metodología de gestión de producto donde el avance entre fases requiere cumplir criterios explícitos verificables — no opiniones.

**Principio:** el gate no es una conversación — es una checklist. Cada item es verificable en el documento generado.

**Ejemplo (Phase 2 — Market Intelligence):**
- [ ] Mínimo 5 competidores directos con nombre, URL, pricing model
- [ ] TAM/SAM/SOM estimado con metodología explícita
- [ ] Al menos 3 quejas reales de usuarios de competidores
- [ ] Conclusión: competir vs aliarse, qué adoptar, qué evitar

**19 gates en SiSaaS** (18 fases + el Transition Gate). Ninguno es subjetivo. Todos son binarios.

> Este número decía **18** hasta el 2026-08-10, contra una aritmética que en la misma línea
> daba 19. Lo encontró `scripts/check-doctrine-sync.js`, que existe justamente porque este
> documento describe al harness y nada verificaba que siguiera describiéndolo bien. Es el
> mismo modo de falla que el propio archivo documenta en otro lado: un artefacto que sigue
> afirmando algo que dejó de ser cierto, sin romperse.

**Tres nunca los puede firmar un agente**, en ningún modo: `definition`, `refinement` y `transition`. El CLI lo rechaza con exit 1. Ver §68.

> Eran `legal`, `viability` y `transition` hasta el 2026-08-10. El cambio, su razón y **la
> disidencia registrada** están en §68; el piso solo obliga en `gate_mode: auto`, y bajo
> `supervised` —el default— un humano firma todo igual.

**Transición de harness:** el gate más importante es el gate de transición (Phase 10 → Phase 11). Un hook físico bloquea Write/Edit sobre código hasta que `gates.transition_harness_2 === 'approved'`. No es un recordatorio — es un bloqueo técnico.

---

## 12. Jobs To Be Done (JTBD)

Framework de Clayton Christensen para entender la motivación real detrás de la compra/uso de un producto.

**La idea:** los usuarios no "compran" productos — "contratan" productos para hacer un trabajo. El trabajo existe independientemente de la solución.

**Formato estricto en SiSaaS:** "Quiero [acción] para poder [resultado]"

**Por qué el formato importa:** fuerza a separar el job (invariante) de la solución (variable). El job "quiero llegar a tiempo a mis reuniones" puede ser contratado por un despertador, una app de calendario, un chofer, o un producto nuevo. La solución es intercambiable; el job no.

**Aplicación en Phase 1:** el JTBD se documenta antes de cualquier decisión técnica. Toda la arquitectura posterior sirve al job — si una feature no sirve al job, es scope creep.

---

## 12b. ICP — Ideal Customer Profile

El ICP define exactamente quién es el cliente al que vale la pena adquirir. Complementa al JTBD pero no es lo mismo.

**La diferencia:**
- **JTBD** responde "¿qué trabajo quiere hacer el usuario?" — es sobre la necesidad
- **ICP** responde "¿quién tiene ese trabajo Y vale la pena atender?" — es sobre la persona

**Por qué el ICP no es solo "target audience":** el target audience es amplio y descriptivo ("mujeres 25-45 con hijos"). El ICP es específico y operacional — quien lee el ICP puede decir "este es nuestro cliente" o "este no es nuestro cliente" en 10 segundos.

**Formato del ICP en SiSaaS:**
```
Industria: [sector específico]
Tamaño: [empresa de N personas / individuo]
Rol: [quién toma la decisión de compra]
Pain point top: [el problema que siente físicamente]
Situación desencadenante: [qué evento lo hace buscar una solución ahora]
Alternativa actual: [qué usa hoy en lugar de tu producto]
Willingness to pay: [rango estimado por mes]
Deal-breaker (no compra si...): [condición que lo descarta]
```

**En SiSaaS:** definido en Phase 1 (Intake). Todo el market research de Phase 2 se filtra a través del ICP — no importan los competidores que no sirven a este perfil.

---

## 13. TAM / SAM / SOM

Marco estándar de estimación de mercado. Obligatorio en Phase 2.

- **TAM** (Total Addressable Market): el mercado total si el 100% del mundo usara el producto
- **SAM** (Serviceable Addressable Market): el segmento del TAM que es alcanzable con el modelo de negocio y canal actual
- **SOM** (Serviceable Obtainable Market): lo que realmente se puede capturar en 3-5 años

**Bottom-up vs top-down:**
- Top-down: parte de estadísticas de industria y aplica porcentajes (menos preciso, más rápido)
- Bottom-up: cuenta unidades × precio × penetración estimada (más defensible, más trabajo)

**En SiSaaS:** se requiere metodología explícita — no alcanza con "el mercado vale $10B". Si la fuente es una estimación del founder, se documenta como tal.

---

## 14. Lean Canvas

Modelo de negocio en 9 bloques, de Ash Maurya (adaptación del Business Model Canvas de Osterwalder). Más orientado a startups que el original.

**Los 9 bloques:**
1. Problema (top 3 problemas)
2. Segmentos de clientes (early adopters)
3. Propuesta de valor única (UVP)
4. Solución (top 3 features)
5. Canales
6. Estructura de ingresos
7. Estructura de costos
8. Métricas clave
9. Ventaja injusta

**Por qué Lean Canvas y no Business Model Canvas:** el Lean Canvas pone "Problema" donde el BMC pone "Key Partners" — refleja que en un startup, el problema no está validado y es lo primero que hay que entender.

**En SiSaaS:** generado en Phase 6 (Business Docs) como documento de síntesis estratégica.

---

## 15. Viability Scoring — 7 criterios ponderados

Sistema de puntuación para decidir objetivamente si un proyecto vale continuar.

**Criterios y pesos:**
| Criterio | Peso |
|----------|------|
| User Pain (problema real y frecuente) | 20% |
| Market Size (TAM/SAM/SOM suficientes) | 15% |
| Differentiation (ventaja defendible) | 15% |
| Technical Complexity (viable en tiempo razonable) | 15% |
| Business Model (ruta a ingresos clara) | 15% |
| Timing (el mercado está listo ahora) | 10% |
| Founder Fit (el founder puede ejecutar esto) | 10% |

**Decisión:**
- Score ≥75: proceder a Phase 11
- Score 50-74: pivotar (uno o más criterios necesitan trabajo)
- Score <50: descartar (el proyecto no tiene base suficiente)

**Por qué es cuantitativo:** elimina el sesgo de "ya invertimos mucho" (sunk cost fallacy) y la ilusión del fundador. El score obliga a documentar evidencia para cada criterio.

---

## 16. Seven Powers (Hamilton Helmer)

Framework de estrategia competitiva que define los 7 tipos de ventajas duraderas.

1. **Scale Economies**: costos unitarios caen con volumen
2. **Network Effects**: el producto vale más a medida que hay más usuarios
3. **Counter-Positioning**: el incumbente no puede copiar sin canibalizar su propio negocio
4. **Switching Costs**: cuesta demasiado irse al competidor
5. **Branding**: percepción de valor superior
6. **Cornered Resource**: acceso exclusivo a algo valioso (datos, talento, patentes)
7. **Process Power**: capacidad organizacional que no se puede copiar

**En SiSaaS:** analizado en Phase 3 (Definition). No es obligatorio tener los 7 — incluso uno fuerte es suficiente para una estrategia defensible.

---

## 17. Van Westendorp Price Sensitivity Meter

Método de research de precios por Johan van Westendorp. Cuatro preguntas:

1. ¿A qué precio sería tan barato que dudarías de su calidad?
2. ¿A qué precio empezaría a parecerte caro pero aún lo considerarías?
3. ¿A qué precio lo considerarías demasiado caro para comprarlo?
4. ¿A qué precio te parecería una ganga?

**La zona aceptable** está entre la respuesta 1 y la respuesta 3. El precio óptimo está donde se cruzan las curvas de "muy barato" y "demasiado caro".

**En SiSaaS:** referenciado en Phase 1 para documentar señales de willingness to pay.

---

## 18. Feature Tier Audit — Free / Premium / Pro

Metodología de clasificación de features para modelos freemium.

**Principio de diseño de tiers:**
- **Free**: suficiente valor para crear una cuenta y experimentar el producto — no suficiente para no necesitar más. El gancho de adquisición.
- **Premium**: el incentivo de upgrade — la feature que hace que los usuarios Free paguen. **Nunca poner la propuesta de valor core en Free.**
- **Pro**: el diferenciador para power users o equipos.

**La trampa del freemium:** poner demasiado en Free elimina el incentivo de upgrade. Poner demasiado poco en Free elimina el incentivo de probar. El arte está en el límite correcto.

**Aplicación:** Phase 5 (Backlog) + `ss-backlog` skill. Cada feature tiene exactamente un tier — no "depende del usuario".

---

## 19. Correction Cascade

Mecanismo para propagar una corrección hacia arriba y hacia abajo en la cadena de fases.

**El problema:** si en Phase 5 se descubre que el ICP definido en Phase 1 estaba mal, los documentos de Phase 2, 3, y 4 que dependen del ICP también están mal — pero no hay señal de esto.

**La solución en SiSaaS:** el comando `sisaas correct --phase 3 --what "..." --apply "4,5,6"` propaga la corrección a las fases especificadas. Cada fase afectada re-genera su documento con la corrección aplicada.

**Implementación:** `ss-leader` gestiona la cascada. El estado de la corrección queda en `state.json.corrections` con timestamp.

---

## 20. Degraded Mode — Principio de no-bloqueo

Un sistema que no puede operar sin todas sus herramientas es frágil. SiSaaS implementa degraded mode para que una herramienta faltante nunca bloquee el progreso.

**Jerarquía de herramientas por criticidad:**
- **Bloqueante** (sin ella la fase no puede completar): Tavily, GitHub
- **Degradable** (sin ella el output es menor pero existe): DataForSEO, Firecrawl, Supabase MCP
- **Opcional** (nice-to-have): n8n MCP, Playwright MCP

**Comportamiento en degraded mode:** el agente documenta qué herramienta falta y qué parte del output quedó incompleta — no finge que todo está bien, no se paraliza. El founder puede decidir si esperar o continuar con el output parcial.

---

## 21. Phase-Jump Mode — Onboarding a medio camino

Un founder no siempre empieza desde Phase 0. Si ya tiene arquitectura definida, puede saltar a Phase 4 directamente.

**El problema:** las fases saltadas producen documentos que fases posteriores necesitan como input. Sin `Idea Description.md`, Phase 4 no sabe qué está construyendo.

**La solución:** `ss-leader` en Phase-jump mode aplica el patrón "localizar o pedir contexto" — pide al founder los equivalentes de los documentos faltantes, los consolida como `Founder Context.md`, y setea `context_doc` en `state.json`. Las fases siguientes los consumen normalmente.

---

## 22. Patrón "Localizar o Pedir Contexto"

Comportamiento transversal documentado una sola vez en `ss-leader.md` e invocado por referencia desde tres puntos de entrada: `ss-discover`, `ss-audit`, y Phase-jump mode.

**Principio:** no preguntar de forma genérica "¿dónde está todo?" — preguntar de forma guiada y específica, en lenguaje accesible, indicando exactamente qué información hace falta para cada aspecto.

**Rutas concretas:**
- Pegar/copiar archivos directamente (más simple)
- Ruta de otra carpeta del equipo
- URL de un repo de GitHub
- Notion/Drive (vía MCP)
- Plataforma como Wix/Shopify/ERP → entrevista de capacidades
- "No hay nada" → levantamiento conversacional

**Resultado final siempre normalizado** al mismo nombre canónico de archivo (`Client Brief.md` / `Project Audit.md` / `Founder Context.md`) — `context_doc` es siempre un nombre simple, nunca una ruta externa que cada fase tenga que resolver.

---

## 23. project_source — new vs existing

Campo en `state.json` que determina el flujo de todo el harness.

**`new`**: el proyecto no existe — el founder define desde cero. Phase 1 hace discovery. `ss-discover` es opcional (pre-fase para clientes sin dirección). No se necesita `ss-audit`.

**`existing`**: algo ya existe — código, Wix, Shopify, ERP, plataforma cerrada, idea a medio construir. Flujo obligatorio: `ss-audit` → `ss-discover` → fases normales. Todas las fases 2-15 leen `Project Audit.md` como baseline y evalúan "estado actual + mejora propuesta" en vez de "definición desde cero".

**Por qué esta distinción es poderosa:** elimina el problema de "el cliente ya tiene algo pero el harness lo ignora". Con `existing`, todo el output del harness es incremental — no reescribe lo que ya funciona.

---

## 24. Model Context Protocol (MCP)

Protocolo estándar abierto (Anthropic, 2024) para conectar modelos de IA con herramientas y fuentes de datos externas.

**Arquitectura:**
- **MCP Server**: expone herramientas (functions) que el modelo puede llamar
- **MCP Client**: el modelo que usa las herramientas
- **Transport**: stdio (local) o HTTP/SSE (remoto)

**MCPs en SiSaaS:**
| MCP | Qué hace |
|-----|----------|
| Tavily | Búsqueda web en tiempo real — market research, competidores |
| Firecrawl | Scraping de sitios completos — pricing pages, features |
| DataForSEO | SERP data, keyword volumes, backlinks — Phase 2 y 13 |
| Context7 | Documentación actualizada de librerías (Next.js, Supabase, etc.) |
| GitHub | Operaciones de repo — commits, PRs, branches |
| Supabase | Queries directas a la DB del proyecto |
| Playwright | Automatización de navegador — E2E testing |
| Sequential Thinking | Razonamiento encadenado para problemas complejos |
| n8n | Orquestación de workflows de automatización |

**Por qué MCP y no function calling directo:** estandarización — un MCP server funciona con cualquier cliente MCP, no solo Claude. Reutilizable entre proyectos.

---

## 25. Skills — Claude Code Skills System

Sistema de instrucciones especializadas que extienden el comportamiento de Claude Code para tareas específicas.

**Anatomía de un skill:**
```
skill-name/
├── SKILL.md           (instrucciones + frontmatter YAML)
├── scripts/           (scripts reutilizables)
├── references/        (documentos de referencia)
└── assets/            (templates, iconos, etc.)
```

**Tres niveles de carga (Progressive Disclosure):**
1. Solo `name` + `description` (siempre en contexto — ~100 palabras)
2. `SKILL.md` completo (cuando el skill se activa)
3. Recursos bundled (solo cuando se necesitan)

**Frontmatter YAML clave:**
```yaml
name: ss-backlog
description: >
  [Texto de triggering — qué frases del usuario activan este skill]
model: sonnet
standalone: true
```

**Skills standalone vs fase-dependientes:** standalone funciona en cualquier proyecto sin `state.json`. Los agentes de fase solo corren dentro del harness.

---

## 26. Skill Creator — Loop de Evaluación Iterativa

Metodología para crear y mejorar skills con evidencia cuantitativa.

**El loop:**
1. Escribir draft del skill
2. Definir test cases (prompts realistas)
3. Snapshot del skill viejo
4. Lanzar subagentes en paralelo: `with_skill` + `old_skill` por cada test
5. Mientras corren: escribir assertions cuantitativas
6. Gradar cada run (assertions pass/fail con evidencia)
7. Agregar en benchmark (pass rate, tiempo, tokens)
8. Revisar outputs cualitativamente
9. Aplicar mejoras y repetir

**Workspace estructura:**
```
skill-workspace/
├── skill-snapshot/          (old skill antes de modificar)
└── iteration-1/
    ├── create-timetracker/
    │   ├── with_skill/outputs/ + grading.json + timing.json
    │   └── old_skill/outputs/ + grading.json + timing.json
    ├── benchmark.json
    └── benchmark.md
```

**Assertions:** verificables objetivamente. No "¿se ve bien?" sino "¿el output contiene un archivo `import-gap-report.md`?", "¿todas las stories MVP tienen criterios EARS?".

**Resultado del eval de ss-backlog:** 17/18 en primera iteración → 18/18 tras corregir que `refine-plan.md` no se escribía como artefacto.

---

## 27. Spec-Driven Development vs Vibe Coding

**Vibe coding**: el founder describe lo que quiere, el agente genera código, el founder acepta si "se ve bien". Rápido al principio, caótico a largo plazo.

**SDD**: el spec es el prompt. Antes de escribir código, existe un documento que describe exactamente qué debe hacer cada función, qué comportamiento se espera en cada caso, y cómo se verificará que funciona.

**La diferencia clave:** en vibe coding, el agente decide qué construir y cómo. En SDD, el agente propone, el founder aprueba el spec, y el agente implementa el spec aprobado. El founder mantiene control sin necesitar leer código.

---

## 28. Row Level Security (RLS)

Característica de PostgreSQL que aplica filtros a nivel de fila para cada usuario, a nivel de base de datos — no a nivel de aplicación.

**Por qué importa:** si la lógica de autorización está solo en la aplicación (middleware, API), un bug en el código puede filtrar datos de otros usuarios. Con RLS en la DB, incluso si la aplicación tiene un bug, la DB no devuelve datos que el usuario no puede ver.

**Regla en SiSaaS:** RLS obligatorio en TODAS las tablas. No hay excepciones. Gate de Phase 13 (Security) verifica esto explícitamente.

**Patrón típico:**
```sql
CREATE POLICY "Users can only see their own data"
ON profiles FOR SELECT
USING (auth.uid() = user_id);
```

---

## 29. RAG — Retrieval Augmented Generation

Patrón de arquitectura para agregar conocimiento externo a un LLM sin fine-tuning.

**El problema:** los LLMs tienen knowledge cutoff — no saben lo que pasó después de su entrenamiento. Tampoco saben datos privados de tu empresa/producto.

**La solución RAG:**
1. Indexar documentos como vectores (embeddings)
2. En cada query, buscar los fragmentos más relevantes (similarity search)
3. Inyectar esos fragmentos en el contexto del modelo junto con la pregunta
4. El modelo responde usando tanto su conocimiento base como los fragmentos recuperados

**Stack en SiSaaS:** `pgvector` (extensión PostgreSQL para vectores) + TSVECTOR (full-text search) + RRF (Reciprocal Rank Fusion) para hybrid search que combina ambos.

---

## 30. Hybrid Search con RRF (Reciprocal Rank Fusion)

Combina búsqueda semántica (vectores) con búsqueda por keywords (full-text) para mejorar la calidad del retrieval en RAG.

**Por qué:** búsqueda vectorial es buena para conceptos similares ("¿cuál es el horario de atención?" → encuentra "estamos abiertos de 9 a 18hs"). Full-text es buena para términos exactos y nombres propios ("MARA" → encuentra "MARA agent"). Combinadas son mejores que cualquiera sola.

**RRF formula:** `1 / (k + rank)` donde k es una constante (típicamente 60). Suma los scores de ambas búsquedas y re-rankea.

---

## 31. Prompt Caching

Característica de la API de Anthropic que guarda en caché el prefix del contexto para reutilizarlo en llamadas subsiguientes.

**Ahorro típico:** 78% en tokens cuando el sistema prompt y documentos de contexto grandes se cachean.

**Aplicación en SiSaaS:** los agentes de fase con documentos grandes (Architecture.md, etc.) se benefician automáticamente porque el prefix es invariante entre calls dentro de la misma sesión.

---

## 32. LLM-as-Judge

Patrón donde un LLM evalúa el output de otro LLM.

**En el skill-creator:** los subagentes de grading leen los outputs de los runs y evalúan cada assertion (passed/failed con evidencia). El LLM-as-judge reemplaza evaluación humana para assertions cuantitativas — verificable porque las assertions son objetivas.

**Limitación conocida:** el LLM-as-judge puede tener sesgo de posición (favorece el primer output) y sesgo de verbosidad (favorece outputs más largos). Se mitiga con assertions binarias y criterios explícitos.

---

## 33. Archetypes — Plantillas de producto

Los **13** arquetipos de producto en SiSaaS determinan qué stack, qué épicas, y qué skills se activan automáticamente.

> **No confundir arquetipo con `core`.** El arquetipo dice *qué tipo de software* lleva el proyecto; el `core` dice *qué es el proyecto* (software, hardware, modelo, investigación, negocio, concepto). Son ejes **ortogonales** — ver §62.

**Los 4 con comportamiento diferenciado (via `--mode`):**
- `ecommerce`: stack Next.js + Stripe + Supabase, épicas de catálogo/carrito/checkout
- `agency`: stack para white-label, estructura multi-tenant, cliente-facing portals
- `iot`: comunicación dispositivos, MQTT, edge computing, gestión de firmware
- `erp`: Odoo como base, módulos de extensión, integración con sistemas existentes

**Los 7 que usan el stack genérico:**
SaaS/Web App, Marketing Site, Mobile App, API/Backend, Internal Tool, Content Platform, + otros.

**Decisión de diseño en este proyecto:** agregar más arquetipos al flag `--mode` no aportaría valor real — los 4 implementados tienen épicas y stacks genuinamente distintos. Los demás son variaciones del set genérico.

---

## 34. Territory-First Launch Strategy

Estrategia de lanzamiento que prioriza densidad local antes de expansión geográfica.

**Principio:** para productos con network effects locales (vet apps, community platforms, marketplace), lanzar en un territorio pequeño y alcanzar densidad crítica antes de expandir. Nacional "desde el día 1" es más lento porque el valor por usuario es bajo si los vecinos no están.

**Densidad crítica:** el punto donde el producto tiene suficiente contenido/usuarios activos en una zona para ser útil sin que el founder lo "alimente" manualmente.

**Ejemplo Joove (proyecto en Obsidian):** 3 suburbs de Sydney antes de nacional. Primero Newtown, Marrickville, Surry Hills — donde la cultura de reutilización ya existe.

---

## 35. B2G — Business to Government

Modelo de negocio donde el cliente es una entidad gubernamental (municipalidad, estado, agencia federal).

**Particularidades:**
- Ciclos de venta largos (6-18 meses vs 1-30 días en B2C)
- Presupuestos anuales predefinidos — las decisiones de compra siguen el ciclo fiscal
- Requieren factura formal, contratos, compliance documental
- Más difícil de entrar, pero mucho más difícil de perder (switching costs altos)
- Regulación como moat: si cumplir la regulación te costó 12 meses, al siguiente competidor también le cuesta

**En SiSaaS:** Phase 7 (Legal) tiene sección específica para compliance B2G con checklists por jurisdicción.

---

## 36. CAC y Unit Economics

**CAC (Customer Acquisition Cost):** costo promedio de adquirir un cliente pagador.

**LTV (Lifetime Value):** ingresos totales que un cliente genera a lo largo de su relación con el producto.

**Regla:** LTV:CAC ≥ 3:1. Payback period ≤ 12 meses para SaaS saludable.

**CAC benchmarks en SiSaaS (por canal):**
| Canal | CAC | Lag |
|-------|-----|-----|
| WOM / referral orgánico | ~$0 | Variable |
| Grupos locales Facebook/Nextdoor | ~$2 | Semanas |
| SEO programático | ~$5 | 60-90 días |
| Referral program | ~$6 | Semanas |
| Instagram/TikTok UGC | ~$8 | Días |

**Gross margin objetivo:** >70% para SaaS de nicho, >90% para SaaS de alta escala. Los costos de IA (tokens) entran aquí como COGS variable.

---

## 37. Freemium — Principio de diseño del límite

El freemium no es gratis con publicidad — es una versión limitada del producto que sirve como canal de adquisición.

**La propuesta de valor core nunca va en Free.** Si el usuario puede obtener todo lo que necesita en Free, no hay incentivo de upgrade.

**Benchmark de conversión:** 2-5% de usuarios Free se convierten a pagos en SaaS B2C típico. Diseña el límite para que el 95-98% restante aún encuentre valor y recomiende el producto.

**Upgrade trigger:** el momento del upgrade es predecible — ocurre cuando el usuario alcanza el límite justo cuando más lo necesita. Ej: "Tenés 3 proyectos activos. Para crear uno nuevo, upgradeá a Premium." El timing es crucial.

---

## 37b. Product-Led Growth (PLG)

Estrategia de crecimiento donde el producto en sí es el principal canal de adquisición, retención, y expansión — no el equipo de ventas ni el marketing pago.

**El principio:** si el producto es lo suficientemente bueno, los usuarios lo adoptan solos, lo usan, invitan a otros, y se convierten en pagadores sin necesidad de un ciclo de ventas.

**PLG vs SLG (Sales-Led Growth):**
- SLG: demos, SDRs, AEs, contratos largos, ciclo de ventas de 3-6 meses
- PLG: el usuario prueba solo, ve el valor, paga con tarjeta — todo sin hablar con nadie

**Mecanismos de PLG en SiSaaS:**
- **Freemium**: la versión gratuita es el canal de adquisición (ya cubierto en sección 37)
- **Viral loops**: el producto invita naturalmente a otros — "Compartí este proyecto con tu equipo" crea nuevos usuarios
- **Bottom-up adoption**: un usuario en una empresa lo usa, le gusta, lo recomienda internamente — adopción orgánica sin pasar por IT
- **In-product upgrade prompts**: el momento del upgrade está dentro del producto (no en un email de ventas)

**El gate de PLG:** ¿puede un usuario llegar a su "aha moment" sin hablar con nadie? Si la respuesta es no, el producto no está listo para PLG.

**En SiSaaS:** el modelo de adquisición se documenta en Phase 6 (Business Docs) y Phase 8 (GTM). El diseño de freemium de Phase 5 debe estar subordinado a la estrategia PLG — qué features están en Free no es arbitrario, es lo que lleva al aha moment.

---

## 37c. Merchant of Record (MoR)

El Merchant of Record es la entidad legal que aparece en la factura del cliente y es responsable del cumplimiento fiscal en cada jurisdicción donde se realiza la venta.

**El problema sin MoR:** si vendés a un cliente en Alemania, debés registrarte para cobrar y remitir IVA en Alemania. Si también vendés en Francia, Italia, y España, necesitás registro en cada uno. Para un solo founder, esto es inviable.

**Con MoR (Polar.sh, Lemon Squeezy):** ellos son el vendor of record — cobran el IVA, lo remiten a cada gobierno, y manejan el compliance. Vos recibís el pago neto ya libre de impuestos. El costo es una comisión más alta (~5% vs ~2.9% de Stripe).

**Tradeoff:**
| | Stripe | Polar.sh / Lemon Squeezy |
|--|--------|--------------------------|
| Comisión | ~2.9% + $0.30 | ~5% + $0.50 |
| IVA global | Vos lo manejás | Ellos lo manejan |
| Ideal para | Empresas con equipo legal | Fundadores solos, global desde día 1 |
| Reembolsos | Vos los gestionás | Ellos los gestionán |

**En SiSaaS:** la decisión Stripe vs MoR se toma en Phase 6 (Business Model). La regla general: si el producto vende a consumidores o a empresas en múltiples países desde el principio → MoR. Si vende solo en un país o a empresas que manejan su propio IVA → Stripe directo.

---

## 38. Dependency Injection — Estado como máquina

Patrón de arquitectura donde `state.json` actúa como inyector de dependencias para todos los agentes.

Cada agente lee `state.json` al iniciar y tiene disponible todo el contexto del proyecto sin necesitar acceso al historial de conversación. Esto permite:
- Sesiones independientes (cada fase en su propia sesión)
- Upgrade sin pérdida de contexto
- Múltiples agentes accediendo al mismo estado sin conflicto

---

## 39. Correction Harness — Cross-phase propagation

**El problema** que resuelve: en un sistema de 18 fases con documentos interdependientes, una corrección en Phase 3 invalida parcialmente los documentos de Phase 4, 5, 6... pero no hay señal automática de esto.

**La solución:** el comando `sisaas correct` propaga la corrección explícitamente. El agente de cada fase afectada re-lee el documento corregido y actualiza su output.

**`--immaterial` (2026-08-28):** no toda corrección deja algo *equivocado*. Cuando una fase posterior refina un placeholder de una fase firmada — `architecture` recalculó el costo de la API de Claude en `definition` de A$1.50 a A$1.00; la contribución subió 1,4% y ninguna conclusión se movió — el registro sigue siendo obligatorio, pero des-firmar la fase corregida es un error: en el primer run `auto` real, `correct` dejó `definition` en `needs_revision`, un gate del piso humano que ningún agente puede volver a firmar, en el modo que el founder eligió justamente para no parar a mitad de corrida. `--immaterial` escribe la entrada en `correction_log` (marcada `immaterial: true`), no toca ningún gate y rechaza `--apply` — decir que nada quedó mal y nombrar qué quedó mal son contradictorios. Si se editó un documento firmado, el sello ya no cubre lo que hay en disco: `gate approve --phase <fase>` lo re-sella conservando la firma anterior en `gate_log`, y si la fase está en el piso humano ese re-sello es del founder, a más tardar en el siguiente gate humano.

**Analogía en ingeniería de software:** es equivalent a propagar un cambio de tipo en TypeScript — el compilador te dice qué otros archivos quedaron rotos. `sisaas correct` hace eso para documentos de producto.

**Lo que la cascada NO regula: cuándo introducir la corrección.** Propaga bien un cambio; no dice nada sobre el momento. Se filtraron doce correcciones en un solo día, durante un run activo, y cada una reabrió trabajo recién cerrado — `market` firmada por la mañana y reabierta por la corrección de India, `architecture` y `design` firmadas y reabiertas por la de paridad tres horas después. El run nunca llegó a un punto estable: cada pasada producía mejor trabajo y una razón nueva para rehacerlo.

**La distinción a aplicar:** una corrección que cambia el *scope* puede esperar a que el run llegue a un gate; una que vuelve *incorrecto* el trabajo en curso no puede. Doce en un día significa que la primera clase se trató como la segunda. Aplicadas en lote entre runs, el conjunto cuesta un re-run; filtradas de a una mitad de run, cuesta uno por corrección.

**Cómo lo detecta el comando** (`cli/src/commands/correct.ts`): una entrada de `gate_log` con fecha de hoy es un gate firmado dentro del run que sigue abierto — el único observable que el harness tiene para "esto se está filtrando a mitad de run". Avisa y **no bloquea**: el founder puede tener exactamente la corrección que no puede esperar, y un comando que rechaza el caso legítimo enseña a la gente a esquivarlo. Lo que sí hace es nombrar la distinción, que es la parte que nadie aplica solo.

---

## 40. Clean Architecture y Hexagonal Architecture

Estilos arquitectónicos para organizar el código de forma que el dominio de negocio sea independiente de la infraestructura.

**Hexagonal (Ports & Adapters):**
- El dominio de negocio está en el centro
- Los "ports" son interfaces — qué necesita el dominio (sin saber cómo)
- Los "adapters" son implementaciones concretas — base de datos, APIs, UI

**Por qué importa:** puedes cambiar de Supabase a PlanetScale, o de Stripe a Lemonsqueezy, sin tocar la lógica de negocio.

**`ss-clean-arch` skill:** genera la estructura de directorios, archivos base, y convenciones de imports para Clean Architecture en Next.js/FastAPI/Go. Incluye ui-tokens, shared hooks, domain layer.

---

## 41. CLI — Command Line Interface Design

El harness no es solo agentes — incluye un CLI (`sisaas`) que el founder usa para gestionar el ciclo de vida del proyecto.

**Comandos implementados:**
```bash
sisaas init <name> --core software|hardware|model|research|business|concept                    --mode ecommerce --source new|existing                    --rigor reduced|light|full --gate-mode supervised|assisted|auto                    --testing full|batched|unit-only
sisaas status [--html]
sisaas gate approve --phase N [--by-agent]   # 7, 9 y transition rechazan --by-agent
sisaas gate verify                            # revalida el witness manifest (§66)
sisaas trace [--story ID] [--reverse]         # matriz de trazabilidad RDD (§64)
sisaas doctor                                 # health check del entorno
sisaas upgrade                                # actualiza archivos del harness
sisaas phase skip 4b                          # "4b" = Phase 4.5
sisaas correct --phase 3 --what "..." --apply "4,5,6"
sisaas correct --phase definition --what "..." --immaterial   # registra sin des-firmar ningún gate
sisaas mode set semi                          # modo de Phase 11
sisaas retro / perf-baseline / doc-drift / check / skills / tools / keys
```

**Una trampa que costó un bug real:** `parseInt("4.5")` y `parseInt("04b")` devuelven ambos `4` y **colisionan silenciosamente con Phase 4**. Todo lo que convierte entre número de fase y gate key pasa por `phaseGateKey` / `gateKeyToPhase` / `parsePhaseArg` / `nextPhase`. Nunca `parseInt` sobre una fase.

**Decisiones de diseño:**
- `--source new|existing` separa ORIGEN del proyecto de ARQUETIPO del producto
- `--mode` es hint, no obligatorio — Phase 4 puede override
- `sisaas doctor` verifica MCPs, claves API, herramientas instaladas — el pre-flight check

---

## 41b. AGENTS.md (né CLAUDE.md) — El archivo de instrucciones del proyecto

`CLAUDE.md` es el archivo que Claude Code lee automáticamente al iniciar cualquier sesión en un directorio. Es el "rol harness" central — define cómo debe comportarse el agente en este proyecto específico.

**Qué va en CLAUDE.md:**
- El propósito del proyecto (qué es, qué hace)
- Convenciones de código (cómo nombrar, cómo estructurar)
- Comandos importantes (`npm run dev`, `npm run test`, etc.)
- Lo que el agente NUNCA debe hacer (ej: no commitear directamente a main)
- Qué herramientas usar para qué tareas
- Contexto del equipo o del proyecto que no está en el código

**Por qué existe:** sin CLAUDE.md, cada sesión empieza desde cero. El agente no sabe que los tests van primero, no sabe que los comentarios están prohibidos, no sabe que el proyecto usa TypeScript strict. CLAUDE.md es la memoria persistente de las convenciones del equipo.

**Jerarquía de CLAUDE.md:**
- `~/.claude/CLAUDE.md` (global — aplica a todos los proyectos)
- `./CLAUDE.md` (proyecto — aplica a este repo)
- `./src/CLAUDE.md` (subdirectorio — aplica a esa carpeta)

Claude lee todos los que encuentra en la jerarquía, con el más específico tomando precedencia.

**En SiSaaS:** `template/AGENTS.md` se copia al proyecto al hacer `sisaas init` — el archivo se llamaba `CLAUDE.md` cuando se escribió esta sección. Contiene las instrucciones del harness, la tabla de fases, y los comportamientos esperados del agente al operar dentro del sistema.

---

## 41c. `.claude/` — La anatomía física del harness

El directorio `.claude/` es donde vive toda la infraestructura de Claude Code para el proyecto.

```
.claude/
├── settings.json          # Configuración de Claude Code: hooks, permisos, modelo default
├── CLAUDE.md              # Instrucciones del proyecto (también puede estar en la raíz)
├── agents/                # Sub-agentes del harness — uno por fase, nombrados por fase
│   ├── ss-leader.md
│   ├── ss-preflight.md
│   ├── ss-intake.md
│   └── ... (ss-market … ss-growth; el orden vive en PHASE_ORDER, no en el listado)
└── hooks/                 # Scripts de hooks
    ├── check-transition-gate.js
    ├── check-spec-freeze.js
    ├── session-start.js
    ├── ss-learn-capture.js
    └── insaits-security-wrapper.js
```

**`settings.json`** es donde se registran los hooks:
```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [{ "type": "command", "command": "node .claude/hooks/check-transition-gate.js" }]
      }
    ]
  }
}
```

**Por qué `.claude/` está versionado en git:** los hooks, agents, y settings son parte del harness — son tan importantes como el código. Si un colaborador clona el repo sin `.claude/`, el harness no existe.

> **⚠️ Esta estructura cambió.** Desde la migración a plugin oficial (§69), `agents/` y `hooks/` viven en la **raíz del plugin**, no dentro de `template/.claude/`. Esa es ahora la **única copia editable**; la que aparece en cada proyecto generado es un destino **generado**, no una fuente. Editar la copia del proyecto es trabajo que se pierde en el próximo `sisaas init`.

---

## 41d. Conventional Commits

Estándar de formato para mensajes de commit que hace el historial de git legible y procesable por herramientas.

**Formato:**
```
<type>(<scope>): <description>

[optional body]
[optional footer]
```

**Tipos:**
| Tipo | Cuándo |
|------|--------|
| `feat` | Nueva funcionalidad (incrementa MINOR en semver) |
| `fix` | Corrección de bug (incrementa PATCH) |
| `docs` | Solo documentación |
| `refactor` | Cambio de código que no agrega feature ni corrige bug |
| `test` | Agrega o corrige tests |
| `chore` | Mantenimiento (build system, dependencias, CI) |
| `perf` | Mejora de performance |
| `style` | Formateo, espacios, comas (no afecta lógica) |

**Por qué importa más de lo que parece:**
1. **Legibilidad**: `feat: extend ss-backlog with import and refine modes` dice exactamente qué pasó y por qué importa, sin leer el diff
2. **Automatización**: herramientas como `semantic-release` generan CHANGELOG.md y calculan el número de versión automáticamente a partir de los tipos de commit
3. **Búsqueda**: `git log --grep="feat:"` filtra solo features nuevas

**Historial real de este proyecto** (todos siguen el estándar):
```
feat: extend ss-backlog with import and refine modes
docs: update README
feat: wire project_source/context_doc
fix: correct 3 errors in README
fix: skills list shows all 12 skills grouped by type
feat: add ss-clean-arch skill
feat: Gherkin specs + mutation testing in Phase 11
```

---

## 41e. Plan Mode — Planificación antes de implementación

Modo de Claude Code donde el agente elabora un plan de implementación estructurado y lo presenta al usuario para aprobación ANTES de ejecutar cualquier cambio.

**El flujo:**
1. Usuario describe la tarea
2. Claude entra en Plan Mode (`/plan` o según configuración)
3. Claude investiga el código, lee archivos relevantes, hace preguntas de clarificación
4. Produce un plan estructurado: qué archivos cambiar, en qué orden, qué implicancias tiene
5. Usuario aprueba, rechaza, o modifica el plan
6. Claude ejecuta exactamente el plan aprobado

**Por qué es un harness:**
Sin Plan Mode, el agente implementa de inmediato — puede tomar una dirección incorrecta y hacer cambios difíciles de revertir. Con Plan Mode, el founder aprueba la dirección antes de que se toque una sola línea.

**Analogía con SDD:** Plan Mode en Claude Code es el PROPOSE step de SDD — el agente propone, el humano aprueba, luego se implementa. La misma idea, a nivel de herramienta.

**Usado en este proyecto:** el plan de implementación de `project_source`/`context_doc` fue diseñado en Plan Mode antes de tocar los 16+ archivos — garantizando que todos los cambios fueran consistentes y que el founder pudiera ver el scope completo antes de aprobar.

---

## 42. Hook System — Claude Code Hooks

> **Esta sección es la plataforma: los cinco tipos de hook y qué significa cada exit
> code.** Qué hooks tiene SiSaaS, cómo se agrupan en procesos y por qué son el suelo
> de las guardas deterministas está en **§101**.

Sistema de shell scripts que Claude Code ejecuta automáticamente en respuesta a eventos del agente. Los hooks son la implementación técnica de los constraint harnesses — la diferencia entre "el agente debería..." y "el agente no puede...".

### Los 5 tipos de hooks de Claude Code

**1. PreToolUse**
Se ejecuta ANTES de que Claude use cualquier herramienta. Puede bloquear la herramienta (exit 2) o permitirla (exit 0).

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [{ "type": "command", "command": "node .claude/hooks/check-transition-gate.js" }]
      }
    ]
  }
}
```

El `matcher` es un regex que filtra qué herramientas activan el hook. `"Write|Edit"` activa el hook solo cuando Claude intenta escribir o editar archivos. `"Bash"` lo activaría en comandos de shell. `".*"` lo activaría en todo.

**2. PostToolUse**
Se ejecuta DESPUÉS de que Claude usa una herramienta. No puede deshacer la acción — sirve para logging, captura de eventos, y side effects.

Ejemplo en SiSaaS: `ss-learn-capture.js` captura correcciones del founder después de cada operación Write para el sistema de aprendizaje cross-project.

**3. PreCompact**
Se ejecuta antes de que Claude Code compacte el contexto (cuando la ventana de contexto se llena). Permite guardar estado importante antes de que el historial se comprima.

Ejemplo útil: guardar un snapshot del estado actual del proyecto antes de que el historial de la sesión se pierda en la compactación.

**4. Notification**
Se ejecuta cuando Claude Code envía una notificación al usuario (ej: tarea completada en background, alerta de gate). Permite interceptar o loggear notificaciones.

**5. Stop**
Se ejecuta cuando el agente está a punto de detenerse (terminar su respuesta). Permite ejecutar validaciones finales o persistir estado antes del fin de sesión.

### Códigos de exit y comportamiento

| Exit code | Comportamiento | Cuándo usar |
|-----------|----------------|-------------|
| `0` | Permite la acción, ignora stdout | Checks pasados, todo ok |
| `2` | **Bloquea la acción** — el stderr se devuelve a Claude como mensaje de error | Constraint harness — bloqueo físico |
| Otro non-zero | Error del hook — Claude lo ve como tool error pero puede reintentar | Error inesperado en el script |

**El exit 2 es el mecanismo de bloqueo más importante.** Claude recibe el stderr como contexto y lo ve como si la herramienta hubiera fallado. No puede ignorarlo — debe resolverlo antes de continuar.

Ejemplo de bloqueo real en SiSaaS:
```javascript
// check-transition-gate.js
const state = JSON.parse(fs.readFileSync('state.json'));
if (state.phase >= 11 && state.gates.transition_harness_2 !== 'approved') {
  process.stderr.write(
    'BLOCKED: Transition Gate not approved. Run /ss-leader and approve gate before writing code.'
  );
  process.exit(2);
}
process.exit(0);
```

Qué hooks corren en SiSaaS, cómo se reparten en procesos y por qué son el suelo de todo lo demás: **§101**.

---

## 42b. Patrones de Comunicación entre Agentes

Los agentes en SiSaaS no tienen una API entre sí — se comunican exclusivamente a través del sistema de archivos. Este es un diseño deliberado.

### File-Based Message Passing
Cada agente escribe su output en un archivo con nombre canónico. El siguiente agente lee ese archivo como input. No hay un bus de mensajes, no hay una base de datos compartida, no hay llamadas directas entre agentes.

```
ss-market     → Market Intelligence.md → ss-definition   (lo lee)
ss-definition → Definition.md          → ss-architecture (lo lee)
ss-architecture → Architecture.md      → ss-backlog      (lo lee)
```

**Por qué funciona:** los documentos son persistentes (sobreviven el fin de sesión), legibles por humanos (el founder puede revisarlos), y versionables con git (historial de cambios). Una API entre agentes no daría ninguna de estas propiedades.

### state.json como blackboard
El patrón "blackboard" en sistemas multi-agente: un espacio compartido de escritura/lectura donde todos los agentes depositan y consultan estado.

`state.json` es el blackboard de SiSaaS. Cualquier agente puede:
- Leer la fase actual
- Verificar el estado de cualquier gate
- Saber qué `context_doc` usar
- Registrar una corrección

### Paralelización — cuándo y cómo
Los agentes corren en paralelo cuando sus tareas son independientes (no se necesitan mutuamente como input).

**Ejemplos de paralelización en SiSaaS:**
- Skill-creator eval loop: `with_skill` y `old_skill` corren simultáneamente para cada test case
- Research en Phase 2: búsqueda de competidores + análisis de keywords pueden correr en paralelo
- Phase 13 security audit: múltiples revisiones de módulos distintos sin dependencia entre sí

**Cuando NO paralelizar:** cuando el output de un agente es el input del siguiente. `ss-spec-author` debe terminar antes de lanzar `ss-implementer` — el spec debe existir antes de que se pueda implementar.

### Foreground vs Background agents
- **Foreground**: el agente principal espera el resultado antes de continuar. Para tareas donde el siguiente paso depende del output.
- **Background**: el agente principal continúa trabajando mientras el subagente corre. Para tareas independientes que pueden tomar tiempo.

**La regla práctica en SiSaaS:** si necesito el output para decidir qué hacer, es foreground. Si solo necesito que la tarea esté hecha antes de finalizar la sesión, puede ser background.

---

## 43. Security-First — OWASP Top 10

Principio de que la seguridad no es una fase — es un constraint en cada fase.

**En SiSaaS:**
- Phase 0: environment variables en `.env.local` (nunca en código)
- Phase 4: Architecture.md incluye sección de seguridad explícita
- Phase 11: InsAIts scanner en cada Write/Edit desde Phase 11
- Phase 13: Security Audit — checklist OWASP, RLS verification, secrets scan

**OWASP Top 10 relevante para SaaS:**
1. Broken Access Control (→ RLS en todas las tablas)
2. Cryptographic Failures (→ HTTPS only, secrets management con Infisical/Doppler)
3. Injection (→ parameterized queries, Zod validation en boundaries)
4. Insecure Design (→ threat modeling en Phase 4)
5. Security Misconfiguration (→ CORS restrictivo, CSP headers)

---

## 44. Infisical / Doppler — Secrets Management

Gestión centralizada de variables de entorno y secretos — ningún secreto en el código, ningún secreto en los mensajes de commit.

**Principio:** un `.env.local` nunca debe estar en git. Una API key hardcodeada en código puede vivir en el historial de git para siempre incluso después de un `git rm`.

**En SiSaaS:**
- Infisical: self-hosted, gratuito, open-source
- Doppler: alternativa cloud, 3 usuarios / 3 proyectos gratis
- Validación de variables de entorno al startup con Zod (si falta una variable requerida, el proceso no arranca)

---

## 45. Programmatic SEO

Estrategia de SEO donde se generan cientos o miles de páginas usando templates + datos estructurados, en lugar de escribir cada página manualmente.

**Ejemplo:** una app de turnos de veterinaria → `turnos-veterinaria-newtown-sydney.html`, `turnos-veterinaria-surry-hills-sydney.html`, etc. — una página por combinación de ubicación × servicio.

**Cuándo aplicar:** cuando existe una estructura de datos repetible con variables (ubicación, categoría, nombre) y hay volumen de búsqueda en esas combinaciones.

**Stack:** Next.js App Router con `generateStaticParams` — genera las páginas en build time, cero costo de servidor en runtime.

---

## 46. Gherkin + Trazabilidad EARS → Test

La cadena de trazabilidad es el corazón de Phase 11:

```
Criterio EARS (Phase 5)
    → Escenario Gherkin (.feature file, Phase 11 SPEC)
        → Test automatizado (Phase 11 IMPLEMENT)
            → Mutation verification (Phase 11 MUTATE)
                → Independent review (Phase 11 VERIFY)
```

Si una historia no tiene criterio EARS, no puede tener Gherkin. Si no tiene Gherkin, el implementer no tiene spec. Si no hay spec, el gate PROPOSE no puede aprobarse. La cadena es obligatoria.

---

## 47. Supabase — PostgreSQL-as-a-Service

Plataforma open-source que provee PostgreSQL + Auth + Storage + Realtime + Edge Functions en un servicio integrado.

**Por qué Supabase y no otro:**
- PostgreSQL real (no un ORM simplificado) — todas las features de Postgres disponibles
- RLS nativa — seguridad a nivel de DB sin código adicional
- Realtime por WebSocket — ideal para apps colaborativas o live-updating
- Auth integrada (OAuth, email, magic link, phone)
- Storage con políticas de acceso (misma RLS que la DB)
- Open source — se puede self-host si el proveedor desaparece

**Extensiones clave en proyectos SiSaaS:**
- `pgvector` (embeddings para RAG)
- `postgis` (geospatial — búsqueda por radio)
- `pg_cron` (jobs programados dentro de Postgres)

---

## 48. Next.js App Router — Server Components

Paradigma de React donde los componentes se dividen en:

- **Server Components** (default): renderizan en el servidor, tienen acceso directo a la DB, no aumentan el bundle del cliente
- **Client Components** (`'use client'`): renderizan en el cliente, tienen acceso a state, eventos, browser APIs

**Beneficio en SiSaaS:** consultas de DB directamente en Server Components sin API intermediaria — menos código, menos latencia, menos superficie de ataque.

**Regla de diseño:** todo componente es Server Component por defecto. Solo agregar `'use client'` cuando se necesita interactividad.

---

## 49. TanStack Query — Server State Management

Librería para gestión del estado del servidor (datos que vienen de una API o DB).

**La separación clave:**
- **Server state** (TanStack Query): datos que viven en el servidor, necesitan fetch, tienen stale/fresh status, se sincronizan automáticamente
- **UI state** (Zustand, solo si es complejo): estado que solo existe en el cliente (modales abiertos, formularios en progreso)

**Por qué esta separación importa:** el 90% del estado en una app SaaS es server state. Usar Redux o Zustand para eso es overengineering — TanStack Query lo gestiona con cache, background refetch, optimistic updates, etc.

---

## 50. Zod — Runtime Type Validation

Librería de validación de esquemas TypeScript-first.

**Cuándo usar Zod en SiSaaS:**
1. Variables de entorno al startup (si falta una, el proceso no arranca con un error claro)
2. Input de usuario en forms y APIs (boundary del sistema)
3. Respuestas de APIs externas (no confíes en que el tercero siempre devuelve lo que documenta)

**Cuándo NO usar Zod:** para validar datos internos que ya fueron validados en el boundary — sobrevalidar es ruido.

---

## 51. Monorepo vs Multi-repo — Decisión de arquitectura multi-producto

**Decisión en SiSaaS (de Obsidian):**
- Un repo de GitHub por producto
- Una organización de GitHub para la holding company
- Un Supabase project por producto (nunca compartir DB)
- Un Cloudflare zone por dominio
- Un Firebase project por producto

**Por qué no monorepo:** el overhead de gestionar dependencias compartidas entre productos no es justificable para una startup de 1-2 devs. La independencia de deploy por producto es más valiosa.

---

## 52. ss-discover, ss-audit, ss-sdd — Los 3 skills autónomos más importantes

**`ss-discover`** — Discovery de negocio
- Entrevista estructurada de 15 preguntas
- Modo standalone: produce `Client Brief.md`
- Modo post-audit: enriquece `Project Audit.md` con sección "Dirección de negocio"
- Detecta el modo automáticamente verificando si `Project Audit.md` existe

**`ss-audit`** — Onboarding de proyecto existente
- Modo codebase: lee el código, clasifica qué existe, identifica deuda técnica
- Modo plataforma (Wix/ERP/Shopify): entrevista de capacidades e integraciones sin leer código
- Crea `state.json` con `project_source: 'existing'`
- Encadena a `ss-discover` al terminar

**`ss-sdd`** — Spec-Driven Development standalone
- Corre el ciclo SDD completo en cualquier proyecto
- Step 0: si existe `Project Audit.md`, usa su backlog de continuación como fuente de historias
- No requiere haber pasado por las 18 fases — funciona en cualquier codebase

---

## 53. Grants Track — Financiamiento No Dilutivo

El harness incluye un track paralelo de grants (subsidios) que corre desde Phase 3 en adelante, sin bloquear el progreso de las fases principales.

**Por qué desde Phase 3:** los grants requieren describir el problema, la innovación, el equipo, y el uso de fondos — exactamente lo que existe después de Phase 3 (Definition). No tiene sentido aplicar a grants antes de tener esto definido.

**Australia:** R&D Tax Incentive — hasta 43.5% de reembolso sobre gastos de I+D. Requiere un R&D Register (documentación de experimentos). El `R&D Register.md` template en SiSaaS captura esto.

**`ss-grants` skill:** busca grants relevantes por sector, geografía, y etapa del proyecto. Prioriza por probabilidad de éxito × monto × esfuerzo de aplicación.

---

## 54. Continuous Learning — `ss-learn`

Mecanismo para que el harness mejore con cada proyecto completado.

**Captura de eventos:** `ss-learn-capture.js` hook registra:
- Correcciones del founder (qué cambió y por qué)
- Qué gates fueron rechazados y cuántas iteraciones tomaron
- Qué features quedaron Post-MVP vs MVP (señal de scope creep recurrente)
- Qué stacks funcionaron bien vs qué problemas surgieron

**Análisis cross-project:**
- Después de 2+ proyectos completos: propone mejoras al harness
- Después de 5+ proyectos: propone adiciones al playbook basadas en patrones reales

**Principio:** el factory debe aprender. Cada producto construido hace que el siguiente sea más fácil de construir.

---

## 54b. Observabilidad — PostHog + Sentry

Dos herramientas distintas que juntas responden "¿qué está pasando en producción?".

### Sentry — Error Monitoring
Captura errores no manejados en runtime, con stack trace completo, contexto del usuario, y el breadcrumb de acciones que llevaron al error.

**Sin Sentry:** el usuario ve "algo salió mal", vos no sabés nada. **Con Sentry:** recibís una alerta con el error exacto, en qué línea ocurrió, el navegador/OS del usuario, y qué hizo antes de que fallara.

**En SiSaaS:** Sentry se integra en Phase 11 como parte del infrastructure epic. Gate de Phase 14 (Launch) verifica que Sentry esté activo en producción antes del go-live.

```typescript
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate: 0.1,  // 10% de requests para performance monitoring
});
```

### PostHog — Product Analytics + Feature Flags
Captura eventos de uso del producto (quién hace qué, cuándo, en qué path) y permite crear feature flags para rollouts graduales.

**La diferencia con Google Analytics:** GA te dice cuántas visitas tuvo una página. PostHog te dice cuántos usuarios completaron el onboarding, dónde abandonaron el checkout, y qué features usan más del 50% de los usuarios activos.

**Feature flags en PostHog:** lanzar una feature al 10% de usuarios, monitorear métricas, y hacer rollback sin deploy si algo falla. Esto es lo que hace que "ship fast" no sea irresponsable.

**Eventos clave a trackear desde día 1:**
- `user_signed_up`
- `onboarding_completed`
- `first_core_action` (la acción que define que el usuario "entendió" el producto)
- `upgrade_clicked`
- `payment_completed`
- `churned` (canceló suscripción)

**En SiSaaS:** ambas herramientas se configuran en Phase 11 como parte del infrastructure epic. PostHog también se usa para definir el "aha moment" — el evento que separa usuarios que retienen de los que churnan.

---

## 55. La filosofía detrás de SiSaaS

Del `SOUL.md`:

**"El código no es la parte difícil. Saber qué construir sí lo es."**

La mayoría de los founders comienzan a codear antes de validar. Pasan 3, 6, o 12 meses construyendo un producto — y solo entonces descubren que nadie lo quiere, que el pricing es incorrecto, o que la regulación lo hace inviable. Para entonces, han quemado runway, tiempo y energía que no se recupera.

**SiSaaS hace que eso sea estructuralmente imposible.** No por guidelines ni recordatorios — por un hook que bloquea físicamente cada operación Write y Edit hasta que el Transition Gate esté firmado.

**SiSaaS no compite con ECC, Cursor, o Copilot.** Esas herramientas hacen que un buen desarrollador sea mejor. SiSaaS asegura que el founder no malgaste 6 meses antes de necesitar un buen desarrollador. Son secuenciales: SiSaaS primero, luego todo lo demás.

**El founder siempre está en control.** Ningún gate se aprueba solo. Ninguna fase avanza sin sign-off humano explícito. El harness guía — el founder decide.

---


---

# §56 en adelante — cuerpos en [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md) (§56–§120) y [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md) (§121+), salvo §131

> Divididos el 2026-08-23 al acercarse este archivo al techo de lectura de 262.144
> bytes (le quedaban ~3 KB). Cada encabezado de abajo existe para que `grep "## N."`
> y las anclas del índice sigan resolviendo; el cuerpo vive en el otro archivo,
> mismo §, mismo título. Desde el 2026-10-05 (APLICADA pasó la alarma de 240.000 bytes),
> §121 en adelante vive en CATEDRA-CORRIDAS.md, y las secciones nuevas entran ahí — esta
> lista se extiende con ellas.

## 56. Guardas Deterministas — Freeze y Comandos Destructivos
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 57. Taste Memory — Pipeline de Mockups y ADRs de Diseño
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 58. Retro Metrics — `sisaas retro`
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 59. Doc Drift Detection — `sisaas doc-drift`
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 60. Session Continuity — `session-checkpoint.js`
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 61. Canary Checks y Visual QA — Verificación Post-Deploy y Pre-Release
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 62. Project Cores — qué ES el proyecto
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 63. Stage gates de producto físico — POC / EVT / DVT / PVT
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 64. RDD — Requirement-Driven Development y la matriz de trazabilidad
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 65. AI-native como gate de consideración — no como mandato
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 66. Guardas deterministas — de "el agente debería" a "el agente no puede"
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 67. Memoria — el problema es el consumo, no la capacidad
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 68. Rigor proporcional y modos de gate
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 69. Estructura de plugin y el patrón de deriva silenciosa
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 70. Harness Engineering como campo — y dónde está SiSaaS
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 71. Orquestador-Minion (Supervisor) y aislamiento por worktree
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 72. Phase 4.5 — Design System, y el bug de orden que la creó
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 73. Progressive Disclosure aplicada a agentes
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 74. Ingesta de material y detección de contexto (Phase 1)
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 75. Paralelismo — qué puede y qué no
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 76. Receipts — el witness manifest aplicado al código
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 77. Herencia de patrones — el harness como fuente de ingeniería, no solo de proceso
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 78. Human-in-the-loop — la taxonomía canónica y dónde cae SiSaaS
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 79. Contrato de MCPs — la deriva que no tenía verificación
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 80. La guarda imposible de satisfacer
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 81. Una regla que sobrevive a su razón
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 82. El escáner que faltaba en la fase de seguridad
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 83. Integridad de la señal — no corrompas lo que después vas a medir
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 84. Presupuesto de delegación — es un umbral, no un criterio
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 85. Ruteo de modelo — el más caro no es el mejor para todo
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 86. No cargues lo que el agente ya tiene
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 87. Trayectoria — observabilidad del camino, no del resultado
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 88. Un archivo, una responsabilidad
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 89. Una restricción permanente no es historia
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 90. Regla de costo — qué entra en el conjunto por defecto
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 91. El gate de consideración como forma reutilizable
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 94. Las fases se identifican por nombre, no por número
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 95. Mover un hecho a los datos no mueve la prosa que lo duplicaba
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 96. Auditar el pedido, no el entregable
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 97. Los checks que existen porque leer no alcanzaba
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 98. `check-gate-outputs` — un gate que firma la mitad de su evidencia
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 99. `check-shared-blocks` — once copias que tienen que cambiar juntas
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 100. `check-cli-smoke` — el único check que ejecuta el harness
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 101. Los hooks de SiSaaS — el inventario, y por qué los que bloquean corren aparte
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 102. El rigor baja dos niveles más — profundidad de fase y riesgo por historia
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 103. Un piso de gate humano solo se sostiene si su fase siempre corre
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 104. La cadena de entrega — el gate de CI es lo único que sobrevive a la fábrica
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 105. Límites de la plataforma y la revisión
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 106. Lo que no debe heredarse — la fábrica no viaja al producto
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 107. El patrón maestro traducido al producto
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 108. El informe de aprobación, y la razón del rechazo que se tiraba
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 109. TUI — evaluado y descartado
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 110. `check-mcp-contract` — dos direcciones, dos severidades
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 111. MCPs considerados y no adoptados
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 112. `sisaas facts` — los valores que viajan entre los documentos
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 113. `sisaas cost` — medir sin decidir es instrumentar, no aprender
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 114. Los evals no corren como gate de CI — la decisión y su disparador
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 115. `check-duplication` — el inverso de `check-shared-blocks`
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 116. La fuga de persona — una instrucción que se volvió un paso de `gate review`
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 117. Una sola copia ejecutable, y un sello de versión en vez de veinticuatro copias
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 118. Una cifra correcta en su origen y equivocada en su consumidor — el alcance
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 119. Un nivel que no construye, y la guarda que lo hace cierto
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 120. El piso humano se movió — la decisión, y el disenso registrado al lado
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

## 121. Harness 1 entrega un PLAN, y `viability` lo puntúa contra EVIDENCIA que solo existe ejecutándolo
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 122. El backlog se congela antes del score que diría si hay que congelarlo — y nadie corta una Etapa 0
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 123. Verificar ejecutando: dónde fallan de verdad los agentes, medido
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 124. Las tres guardas físicas se salteaban con un `cd` — y §120 afirmaba lo contrario
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 125. Un mecanismo que lee la fuente equivocada es indistinguible de no tener mecanismo
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 126. Una regla se enuncia en un lugar y se aplica en veinte — el agente obedece los veinte
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 127. Un gap que el harness podía cerrar no tenía dónde vivir, así que vivía en prosa honesta
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 128. Un regex que empezaba con un backspace, y otras cuatro formas de un chequeo que no chequea
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 129. Cambiar el relato no es cambiar el instrumento
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 130. Los chequeos existian, y estaban instalados donde no podian fallar
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)


---

## 131. La raíz del proyecto es de los entregables — la maquinaria se detecta, no se exhibe
→ [CATEDRA-APLICADA.md](CATEDRA-APLICADA.md)

**El principio.** Quien abre el proyecto tiene que poder distinguir el producto del motor sin
una guía. Hasta el 2026-08-26 no podía: ~85 archivos de maquinaria convivían en la raíz y en
`docs/` con los ~30 documentos que las fases producen, y el founder lo dijo exacto: *"no sé ni
para qué son"*. Layout v2: en la raíz queda lo que no puede moverse (`AGENTS.md`, `.github/`,
`init.sh`) más los productos del trabajo (`docs/`, `specs/`, `src/`); todo lo
que el harness necesita para operar vive en `.sisaas/`. **El layout se detecta, nunca se
declara** — `.sisaas/state.json` existiendo es lo que hace v2 a un proyecto — y cada resolutor
cae al camino v1, así que un proyecto sin migrar sigue entero. ⚠ Cómo se rompe: un resolutor
nuevo que olvide el fallback, o una ruta escrita a mano en un agente en vez de la resuelta.

---

## 132. Nueve gates firmadas sobre las preguntas que nadie hizo
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 133. El doble no tiene la fisica del original
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 134. La arquitectura tiene que decir que rechazo; el producto no
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 135. El estado mutable no vive dentro de un artefacto sellado
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 136. El default correcto no protege del override
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 137. El riesgo sale del diff, no de la predicción
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 138. Una corrección, no rondas
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 139. Sólo bloquea lo que el candidato causó
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 140. El candidato se congela antes de revisarse
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 141. Un test que ya existía y se pone rojo no se edita
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 142. Los secretos no se leen: se pregunta si están
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 143. Dos jueces ciegos, sólo donde el riesgo lo paga
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 144. Un guard atado al nombre de la herramienta tiene un bypass de una palabra
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 145. Un escape tipeado puede llegar al archivo como el carácter que nombra
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 146. Un mensaje sólo puede nombrar un comando si correrlo resuelve el bloqueo
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 147. Cuatro estados para el humano
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 148. El agente real, el razonamiento guionado
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 149. Un hook corre una vez, y la copia del proyecto manda
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 150. Calibrar contra lo que pasó: 104 rangos reales
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 151. Cero rechazos sin salida
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 152. El registro de una revisión no se reescribe sin que se note
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 153. La memoria se busca donde se escribió
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 154. Un almacén global se sanea al escribir — y si el saneador falla, se descarta
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 155. Un conflicto sin resolver no entra
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 156. Un contador esconde lo que hay que hacer
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 157. Qué hace bloqueante a un hallazgo — y la prosa que es contrato
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 158. Una actualización restaura todo lo que llegó a tocar
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 159. Repetir una captura no duplica lo aprendido
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 160. La vigencia se calcula al leer sin borrar la memoria vieja
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 161. Un test entregado no debe depender de un pasado fijo
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 162. La limpieza sólo visita temporales cuya identidad registró
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 163. Avisar de contexto no debe cobrar cada lectura
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 164. El contexto se reduce según el uso y su crecimiento se declara
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 165. Un hook pide un resumen pero no trunca el reporte en tránsito
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 166. Refutar antes de gastar la corrección
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 167. Comparar rutas reales y no sus escrituras
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 168. Seguir un nombre de secreto sin confundir un traslado con un volcado
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 169. El aislamiento de secretos exige activar el sandbox del sistema operativo
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 170. El cuerpo de un heredoc conserva su condición de dato
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 171. Un guard inspecciona el script que el comando ejecuta
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 172. La salida de un rechazo se demuestra ejecutándola
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 173. El mensaje de verificación debe pedir la evidencia que exige el sello
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 174. La exclusión cubre toda la decisión de captura
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 175. La recuperación de upgrade sobrevive al proceso que escribía
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 176. La forma del comando también importa en PowerShell
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 177. Resolver una lección añade evidencia sin reescribir su origen
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 178. Los nombres convergen al elegirlos; sugerir no es fusionar
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 179. La procedencia pertenece a cada observación
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 180. Una lección merece memoria si está verificada y cuesta reconstruirla
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 181. Delegar exige una razón nombrada, no contar archivos
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 182. Un resultado parcial lleva una causa diagnosticada
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 183. La interfaz es por harness: ver y decidir en un panel, conversar donde ya se conversa
→ [CATEDRA-CORRIDAS.md](CATEDRA-CORRIDAS.md)

## 184. El fundador puede bajar la exigencia de las guardas

→ [CATEDRA-CORRIDAS.md, §184](CATEDRA-CORRIDAS.md#184-el-fundador-puede-bajar-la-exigencia-de-las-guardas). Prueba: `scripts/check-guard-mode.js`.

## 185. Achicar antes de agregar: lo que se adoptó del análisis externo y lo que no

→ [CATEDRA-CORRIDAS.md, §185](CATEDRA-CORRIDAS.md#185-achicar-antes-de-agregar-lo-que-se-adoptó-del-análisis-externo-y-lo-que-no). Pruebas: `scripts/check-upgrade-preserves-edits.js`, `scripts/check-receipts-ledger.js`, `cli/test/`.

## 186. El enlace de apoyo va al pie del panel

→ [CATEDRA-CORRIDAS.md, §186](CATEDRA-CORRIDAS.md#186-el-enlace-de-apoyo-va-al-pie-del-panel). Pruebas: `cli/test/panel-support.test.ts`, `scripts/check-support-link.js`.

## 187. Lo que nadie ejecuta sigue afirmando: archivos de fase huérfanos y un Stage 0 que nadie esperaba

→ [CATEDRA-CORRIDAS.md, §187](CATEDRA-CORRIDAS.md#187-lo-que-nadie-ejecuta-sigue-afirmando-archivos-de-fase-huérfanos-y-un-stage-0-que-nadie-esperaba). Prueba: `scripts/check-phase-knowledge.js`.
