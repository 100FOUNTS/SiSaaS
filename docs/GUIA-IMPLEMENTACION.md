# Guía de implementación — el CÓMO

> **Este archivo fue reescrito el 2026-08-22.** La versión anterior (476 líneas, congelada
> desde el 2026-06-13) era huérfana — cero referencias entrantes en todo el repo — y enseñaba
> una respuesta artesanal de 4 pasos a la pregunta "¿cuánto harness necesita mi proyecto?",
> improvisada dos meses antes de que el harness respondiera esa misma pregunta con mecanismos
> reales. Un documento cuyo rol es "el CÓMO" ofreciendo la tercera versión divergente de la
> doctrina propia es peor que ninguno. Lo que sigue apunta a las respuestas vigentes, en vez
> de duplicarlas.

## ¿Cuánto harness necesita mi proyecto?

Esa pregunta ya no se responde a mano. Tiene tres mecanismos, según la escala:

| Escala | Mecanismo | Dónde |
|---|---|---|
| Un proyecto entero | **`rigor`** — `reduced` (8 fases) · `light` (12 fases, profundidad reducida) · `full` (default) | `sisaas init --rigor …`, CATEDRA §68 y §119 |
| Una historia | **`risk: low\|normal`** — `low` salta mutation y fusiona la spec | `specs/feature_list.json`, CATEDRA §102 |
| Una tarea suelta, con o sin proyecto | **`/ss-harness-apply`** — clasifica en tiers 0–3 y aplica spec/EARS/Gherkin/TDD proporcional | la skill, standalone |
| La arquitectura de cualquier solución | **`/ss-solution-design`** — 16 módulos (M-1, M0–M14), cada capacidad Full/Lite/N.A. | la skill, standalone |

La regla de fondo: **el rigor se declara y se registra, nunca se improvisa por fase.** Un
`reduced` no puede cruzar a build (`check-transition-gate.js` lo rechaza antes de leer el
gate); saltear a propósito y registrarlo es honesto, aprobar sin leer no.

## ¿Cómo arranco?

- **Proyecto nuevo:** `/ss-new <nombre>` (o `sisaas init`). El resumen de init muestra los
  ejes compuestos (core, rigor, gate_mode, testing) antes de escribir nada.
- **Codebase o plataforma existente:** `sisaas init <n> --dir . --in-place` → `/ss-audit` →
  `/ss-discover`.
- **Fase siguiente:** `/ss-run` — lee `state.json` y aplica el gate que corresponde.
- **Cambiar un eje después de init:** `sisaas axis set <eje> <valor> --reason "…"` — nunca
  editar `state.json` a mano: los ejes derivados quedarían incoherentes.

## ¿Dónde está el resto del CÓMO?

- **La teoría y cada regla con su porqué:** `docs/CATEDRA.md` (usar el índice temático).
- **Los módulos y su mapa:** `docs/ARQUITECTURA.md`.
- **El protocolo de cada fase:** su agente, `agents/ss-<fase>.md`. Lo que cada fase debe entregar está en
  `template/.sisaas/CHECKPOINTS.md`. `template/.sisaas/process/phases/` guarda solo las secciones de
  referencia que un agente manda a leer.
- **Las instrucciones por proyecto (`AGENTS.md`):** las genera la fase `architecture`; el
  primitivo se documenta en CATEDRA §41b.
- **Re-runs y correcciones:** `docs/process/rerun-protocol.md` (en el template) y
  `sisaas correct`.
