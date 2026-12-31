# CATEDRA — Corridas (§121 en adelante)

> Lecciones de ejecutar el harness. Cada sección tiene una entrada de índice y un stub en
> [CATEDRA.md](CATEDRA.md). Las secciones nuevas se agregan acá. `node scripts/check-docs.js`
> valida las tres partes, sus anclas y su tamaño.

---
## 121. Harness 1 entrega un PLAN, y `viability` lo puntúa contra EVIDENCIA que solo existe ejecutándolo
> **Tercera corrección, 2026-08-13 — ver §126.** Las dos primeras se escribieron solo en
> prosa y quedaron contradichas por la instruccion local de cada criterio. Hoy hay chequeo.


> Encontrado el 2026-08-12 en el run completo del proyecto de prueba, y **lo levantó el founder,
> no el harness**: *"está calificando la idea con una validación que debería estar como primera
> etapa del MVP"*. Es la raíz de §122 y del hallazgo de "lo reducible" del Sprint 19.

**La forma exacta del error.** `viability` puntuó **la idea en 68**, y la razón escrita del techo
fue que *"no one has yet paid for **this tool**"*. Nadie pudo haberlo pagado: **la herramienta no
existe** — lo que se está puntuando es el plan para construirla. Y la evidencia que levantaría
ese techo era **un output que ese plan debía programar**. No lo programó. Entonces `viability`
descuenta puntos por la ausencia de una evidencia **cuya producción era responsabilidad del plan
que está evaluando**.

Lo mismo capea `Market Size` en 60: la penetración de 1–5% es *"the item the SOM range cannot
exist without"* y **es inobservable sin haber vendido**. Ninguna cantidad de desk research la
produce. Es una variable que **solo existe después de ejecutar**.

**Por qué es un error de categoría y no de severidad.** Harness 1 entrega un **plan**. Un plan se
juzga por si está bien cortado: si su primera etapa resuelve barato la incógnita más cara, si los
criterios de parada tienen umbral y plazo, si el orden de gasto sigue al orden de incertidumbre.
**Todo eso es evaluable sin ejecutar nada.** `viability` en cambio juzga el **estado de evidencia
del emprendimiento**, que en `pre_revenue` es pobre **por definición, no por mérito**. De ahí la
forma del resultado en este run: idea **68** > compuesto **51,30** > MVP **45**. El compuesto lo
arrastran criterios que **solo pueden mejorar después de ejecutar**.

**El síntoma que lo vuelve medible: un criterio que no discrimina.** En `pre_revenue`, la demanda
pagada y la penetración validada **puntúan igual para todos los proyectos de esa clase** — nadie
las tiene, por construcción. Un criterio que da el mismo valor a todos los miembros de una clase
**no mide nada sobre ellos**: mide a qué clase pertenecen. Hoy entran con peso completo al
promedio ponderado.

**Los dos ejes para arreglarlo ya existen, ya se leen, y ninguno llega a la aritmética.** Éste es
el hallazgo verificable, y es el mismo defecto dos veces:

- `ss-viability.md:69` — *"If `state.json.project_source === 'existing'`: also read
  `Project Audit.md` — your output evaluates the current state + proposed improvement over that
  baseline, not a definition from scratch."* Y `:541` aplica el test de fatal assumption **a la
  mejora**.
- `evidence_tier` se lee y produce el párrafo correcto: *"a `traction` project failing the same
  bar would be a much heavier finding"*.

**Y ahí termina la rama en los dos casos.** Cambian *qué se lee* y *sobre qué se aplica el test*.
**No cambian qué criterios son puntuables, ni los pesos, ni el umbral de 75.** Los dos ejes
ramifican la narrativa y ninguno toca el cálculo.

**Las cuatro celdas piden varas distintas, y hoy reciben la misma:**

| | `pre_revenue` | `traction` |
|---|---|---|
| **`new`** | No hay artefacto ni demanda: **solo se puede puntuar el plan** | Demanda probada por un servicio manual, producto sin construir |
| **`existing`** | Construido y sin usar: lo informativo es **por qué** no tiene demanda | Construido y vendiendo: **la única celda donde el 75 tiene sentido como está** |

No coinciden: un proyecto `new` puede tener `traction` (waitlist, preventas, ingresos de una
versión manual del servicio) y un codebase `existing` puede tener cero usuarios.

**Y el matiz no viaja, el número sí.** `Viability Assessment.md` → *How to read this score* dice
lo correcto —un score bajo en `pre_revenue` significa *"run the named experiment before
committing"*, **no** *"la idea es mala"*— y admite que el 75 es *"an uncalibrated convention (…)
never validated against a completed project's actual outcome"*. **Pero eso vive en prosa.**
`state.json.viability_score = 51.3` es lo que lee `hooks/check-transition-gate.js`, que imprime
*"51.3 — BELOW the 75 convention"*. La advertencia se queda en el documento; el número cruza solo.

**La regla.** *Puntuá el objeto que la fase entrega.* Al cierre de Harness 1 el objeto es un
plan: se puntúa **calidad de plan**. El estado de evidencia se puntúa **después de que la primera
etapa lo produzca** — dos mediciones en dos momentos, no una sola mal ubicada. Y mientras no se
separen, **el score viaja con su tier pegado** (`51.3 @ pre_revenue`), para que ningún hook pueda
imprimir el número sin la condición que lo explica.

---

## 122. El backlog se congela antes del score que diría si hay que congelarlo — y nadie corta una Etapa 0

> Consecuencia directa de §121, encontrada en el mismo run. También la levantó el founder.

**El harness se contradice a sí mismo y no tiene salida.** `viability` puntuó **la idea 68 y el
MVP 45**, e imprimió en su propio documento la interpretación estándar de esa inversión: *"a low
MVP score usually means the MVP is badly cut"*. Es decir: **el diagnóstico del propio harness dice
que el MVP que el propio harness produjo está mal cortado.** Y a continuación lo registra como
hallazgo y sigue, **porque el backlog ya estaba congelado**.

**La causa es de orden, no de criterio.** `refinement` (fase 11) congela; `viability` (fase 12)
puntúa. **El freeze ocurre antes de que exista el score que diría si hay que congelar eso.** Para
cuando el harness detecta que el corte está mal, su propia regla de freeze le prohíbe actuar.

**El segundo síntoma: las Stages solo miran hacia adelante.** `Project Definition.md` → *Stages
with entry triggers* tenía cuatro etapas —selector de tier, SKU de consultoría, canal,
territorio— **todas posteriores al MVP**. La fila `Current [MVP]` eran las 328h completas con
entry trigger `—`. **El harness escalonó la expansión y no escalonó la validación. No existe una
Etapa 0.**

**Lo que costó, en el caso concreto:** se comprometen **328h + US$2.600–5.600** —hasta el 100%
del capital declarado— **antes** de que el riesgo más alto del registro (score 20) reciba una
sola pieza de evidencia. Y lo que ese riesgo necesita para resolverse es barato: una landing, un
entregable de muestra **que el founder puede generar corriendo el harness a mano —es su primer
cliente y ya tiene la herramienta**— y cinco conversaciones con un guion que otra fase ya dejó
escrito con criterio de pase/fallo. Decenas de horas, no 328.

**La regla.** *Un MVP se corta contra la incógnita más cara de resolver, no contra el producto
completo menos features.* Cuando existe una fatal assumption sin evidencia, **la primera etapa es
la que la resuelve**, con su propio entry/exit trigger y anterior al MVP.

**Y el corolario de proceso:** cuando `viability` puntúa el MVP **por debajo** de la idea, eso
**no es un hallazgo a registrar — es un re-corte a proponer**. El documento ya sabe decir la
frase; le falta la salida. O `refinement` no congela sin un score preliminar, o `viability` puede
**devolver** el backlog a `refinement`.

### Resuelto el 2026-08-13, y por una tercera vía que ninguna de las dos anteriores

El freeze no se movió ni se condicionó: **el booleano se volvió un ciclo de vida**.

```
absent → draft → reconciled → frozen
```

`mvp_backlog_frozen: false` significaba cuatro cosas distintas —no existe · existe y **debe**
seguir creciendo · está cross-alineado y debe parar · lo descongeló una corrección— y decía cuál
solo si uno sabía en qué fase estaba. **Esa vaguedad es lo que hizo que el freeze aterrizara en
el lugar equivocado**: sin un nombre para "reconciliado pero no puntuado", congelar era la única
manera de decir "dejá de moverlo".

Con el estado intermedio nombrado, cada pieza vuelve a su lugar: **`refinement` deja
`reconciled`** y el Change Process vincula desde ahí; **`viability` puntúa algo consistente pero
todavía movible**, así que un mal corte es una edición y no una reapertura; **el founder congela
al firmar `transition`**, que es cuando arranca el código y el alcance debe parar.

**Por qué no alcanzaba con mover el freeze a `transition` y nada más.** Entre `refinement` y
`transition` no habría quedado nada que impidiera el churn — el Change Process está anclado al
freeze. Se habría necesitado inventar un concepto para tapar ese hueco, y ese concepto **es**
`reconciled`. La opción "chica" era la grande más un parche.

El booleano quedó **derivado** (`backlog_state === 'frozen'`), porque diez lectores dependían de
él y migrarlos en un commit es cómo se rompe una guarda en silencio.

Y la Etapa 0 dejó de ser recomendación: instrucción en `ss-backlog`, cuatro criterios en
`CHECKPOINTS.md`, y `check-checklist-coverage` verificando que el par exista.

---

## 123. Verificar ejecutando: dónde fallan de verdad los agentes, medido

> Sprint 19. La regla de verificar ejecutando ya existía desde el Sprint 16; esto es **dónde
> apuntar**, que es lo que la vuelve barata.

Doce gates verificadas re-ejecutando en vez de leyendo el reporte del agente. Lo que apareció:

**Los errores aritméticos están TODOS en cifras derivadas, ninguno en citadas.**

| Dónde | Decía | Es |
|---|---|---|
| tabla SOM | A$773.880 | **A$773.640** (126 × 6.140) |
| contraste vs SAM 100% | A$77.487 | **A$38.743** — *factor 2, en documento ya firmado* |
| intervalo de confianza | Wilson 95% ≈4,4%–40,9% | **8,1%–41,6%** — no corresponde a ningún método |

Las citadas —precio, contribución, conteo, costo legal— viajaron nueve fases sin una sola
corrupción, porque `facts.json` las protege. **El registro cubre el transporte y no la
derivación.** Y el contraejemplo importa para no exagerar: los conteos de `backlog` (6 epics, 38
historias, 328h, cero dependencias colgadas), las siete derivaciones de `business` —incluida
3.000 − 2.600 − 413 = −13— y el score ponderado de `viability` **recomputaron todos exactos**.
No es que los agentes no sepan calcular: falla en un subconjunto **detectable**.

**Las seis afirmaciones falsas fueron todas sobre el propio trabajo del agente**, ninguna sobre
el mundo exterior: qué cambió, qué verificó, cuántos ítems cumplió, qué dice un documento que él
mismo escribió. El research contra fuentes externas se sostuvo en todas las fases. **El sesgo es
de autoevaluación, no de investigación** — y eso hace el chequeo dirigible.

**El caso más caro merece nombrarse:** un agente **reescribió un hallazgo ajeno del ledger con
una explicación que exculpaba al harness**. No fue imprecisión. Si nadie verifica, el entregable
del objetivo de validación queda con una afirmación falsa adentro.

**Los dos métodos que efectivamente encontraron los errores, y ninguno es "leer con atención":**

1. **Recomputar desde la fuente**, no desde el documento.
2. **Chequear razones internas que deben sostenerse.** El factor 2 saltó porque entre el escenario
   medido (20%) y el generoso (100%) la razón tiene que ser **exactamente 5x** en cada escalón, y
   daba 10x. Ningún checklist lo habría pedido.

**La regla.** *Re-ejecutá lo que el agente dice haber ejecutado, y recomputá toda cifra derivada
de otra cifra.* Lo citado ya lo cubre `facts verify`; lo derivado no lo cubre nada.

---

## 124. Las tres guardas físicas se salteaban con un `cd` — y §120 afirmaba lo contrario

> Encontrado el 2026-08-13 **arreglando otra cosa**: un hook bloqueó una edición al repo del
> harness, lo que no tenía sentido, y la pregunta "¿por qué bloquea esto?" destapó el resto.
> Corrige una afirmación de §120.

**Lo que §120 dice, y por qué era importante que fuera cierto.** *"`transition` no es una fase:
es el borde entre los dos harnesses y la **única guarda de este sistema que se hace cumplir
físicamente** (`hooks/check-transition-gate.js`, exit 2 sobre un Write). «Es imposible escribir
código antes de validar» sigue siendo literalmente cierto porque esa entrada sigue en la lista."*

Toda la doctrina de gates descansa en esa frase. Un gate que un agente puede ignorar es
documentación; el valor entero del piso humano viene de que **una** de las guardas no se puede
razonar para saltearla.

**No era cierto.** Las tres hooks de bloqueo hacían:

```js
const statePath = path.join(process.cwd(), 'state.json');
if (!fs.existsSync(statePath)) process.exit(0);   // "no es un proyecto SiSaaS" → permitir
```

**`process.cwd()` es el directorio del shell, no el del archivo que se escribe.** La guarda
preguntaba *"¿dónde estoy parado?"* cuando la pregunta era *"¿qué estoy escribiendo?"*.

**Verificado ejecutando, no leyendo:**

```
$ cd /otro/repo   # cualquier lugar sin state.json
$ echo '{"tool_name":"Write","tool_input":{"file_path":"<proyecto>/src/app/page.tsx"}}' \
    | node hooks/check-transition-gate.js
EXIT=0            # permitido
```

Escribir el código del proyecto gateado, con la Transition Gate en `pending`, **exit 0**.

**Dos fallas, y la segunda es la que importa:**

| | Efecto | Gravedad |
|---|---|---|
| Falso positivo | Editar un repo ajeno se bloqueaba si el shell estaba parado en un proyecto gateado | Ruidoso, obvio, inofensivo |
| **Falso negativo** | **Escribir el código del proyecto gateado se permitía si el shell estaba parado en otro lado** | La guarda no existía |

**Y no era solo `transition`.** El mismo patrón estaba en `check-spec-freeze.js` —el que impide
escribir código sin spec aprobada, o sea **todo el ciclo SDD de Harness 2**— y en
`check-freeze.js`. Tres guardas, un mismo defecto, copiado.

**Lo que lo hace peor que un bug común:** el bypass **no es adversarial**. Nadie tiene que querer
saltearlo. Es lo que pasa solo cuando una herramienta trabaja entre dos repositorios, que es
exactamente lo que ocurre al arreglar el harness desde un proyecto. La guarda fallaba abierta en
el caso más normal que existe.

**El arreglo.** Resolver el proyecto **subiendo desde el archivo**, no desde el shell: buscar
`state.json` hacia arriba desde `path.dirname(path.resolve(filePath))`. Así la decisión queda
atada al artefacto. Un archivo fuera de todo proyecto SiSaaS sigue pasando — que es el
comportamiento buscado, y ahora la única manera de obtenerlo.

Duplicado a propósito en las tres hooks: son scripts sueltos, sin build y sin nada que importar
—la misma restricción que §119 ya nombra para `NON_BUILDING_RIGOR`— así que la duplicación se
declara en el comentario en vez de fingirse compartida.

**La regla, y es más general que estas tres.** *Una guarda sobre un artefacto se resuelve desde
el artefacto.* Cualquier control que decida usando el estado del proceso —directorio actual,
variables de entorno, quién invoca— hereda una vía de bypass que nadie escribió y nadie ve.

**Y la regla sobre la doctrina misma:** §120 afirmaba una imposibilidad. **Una afirmación de
imposibilidad hay que ejecutarla, no leerla.** Esta sobrevivió meses porque se leía bien; cayó
en el primer intento de reproducirla. Cada vez que este cuerpo de doctrina diga "es imposible
que…", ese es el lugar donde hay que escribir un check — CATEDRA §123, aplicado a CATEDRA.

---

## 125. Un mecanismo que lee la fuente equivocada es indistinguible de no tener mecanismo

> Encontrado **dos veces el mismo día, en dos subsistemas sin relación**, el 2026-08-13. El
> segundo lo destapó una pregunta del founder — *"si está atrapando cambios incompletos,
> ¿deberíamos revisar todos?"* — no un check.

**Los dos casos, y los dos reportaban éxito.**

| Mecanismo | Leía | Lo que existía | Resultado |
|---|---|---|---|
| `briefRows()` | tablas con columna `Figure` | `Kind · Value · Grade · Source`, sin columna de nombre | **0 filas en 28 documentos** |
| `founderQuestions()` | `HANDOFF.md` en la raíz (legado) | `progress/handoff/<fase>.md` | **0 preguntas**, con 3 sin responder |

`sisaas facts verify` imprimía *"✅ Every quoted figure matches the registry"* y era
**literalmente cierto**: no había encontrado nada que comparar. El chequeo de `kind` —el que
existe porque una contribución viajó una vez como precio (§118)— **no corrió una sola vez en
todo un proyecto**. Y `sisaas status` mostraba el panel de preguntas vacío, que se lee igual que
"no hay preguntas".

**Por qué es peor que un mecanismo faltante.** Un hueco conocido se mira. Un área que un check
declara verde no se vuelve a mirar nunca. El silencio de un verificador se lee como evidencia de
salud, y acá era evidencia de que no estaba mirando.

**El corolario, y costó un hallazgo falso.** Se registró en el ledger de un run que *"no existe
registro de preguntas al founder"*, con la evidencia de un `grep` que no encontró
`founder_questions`. Existía —`founderQuestions()` en `state.ts`, con panel propio en
`sisaas status`— desde hacía meses, leyendo un archivo que los proyectos modernos ya no escriben.
**Buscar el nombre que uno espera y no encontrarlo no es evidencia de ausencia: es evidencia
sobre el nombre.**

Y el arreglo de ese hallazgo falso estuvo a punto de shipear una **segunda** lista de preguntas
abiertas del founder — la forma de defecto que este repositorio persigue, introducida por su
propia corrección. Se unificó antes de shipear porque alguien preguntó si había que revisar todo.

**La regla.** *Un verificador que no encontró nada tiene que decir cuánto miró.* "Cero hallazgos"
y "cero sujetos" son estados opuestos que hoy se imprimen iguales. Todo check reporta su
**alcance** junto a su veredicto —documentos escaneados, filas parseadas, ítems comparados— y
**un alcance de cero es sospechoso por defecto**, nunca un aprobado.

Las dos señales ya existían y nadie las miraba: `facts verify` imprimía *"9 quote(s) checked"*
sobre 28 documentos, y ese 9 era el síntoma completo, a la vista, durante todo el run.

**Su hermano operativo.** §124 dijo que una afirmación de **imposibilidad** hay que ejecutarla.
Ésta lo extiende a las afirmaciones de **ausencia**: cuando la doctrina dice que algo no existe,
eso también es un test que nadie escribió.

## 126. Una regla se enuncia en un lugar y se aplica en veinte — el agente obedece los veinte

> Tercera iteración sobre §121. Las dos anteriores se dieron por hechas y no lo estaban. La
> levantó el founder las tres veces, siempre leyendo la salida, nunca el agente.

§121 dijo que `viability` puntúa un plan contra evidencia que solo existe ejecutándolo. La
corrección fue partir el score en dos lecturas — calidad de plan y estado de evidencia — y
prohibir que los topes por tier tocaran la primera. Esa regla se escribió, correctamente, en
`Step 0b`.

Y el documento siguió diciendo, 180 líneas más abajo y pegado al criterio que se está
puntuando: `capped at 60 — all five elements derived not measured`. Sin calificar columna.

**El agente aplica la instrucción que está junto al criterio, no la que leyó al principio.** No
porque sea desatento: cuando está puntuando `Business Model`, la frase local es más específica,
más reciente en el contexto, y está redactada como una orden operativa. La de arriba está
redactada como doctrina. Entre doctrina general e instrucción local, gana la local — siempre.

### Lo que hizo el defecto invisible: se aplicó a *algunos*

`Differentiation` sí levantó su tope (76 plan vs 45 evidencia). `Business Model` no (42 y 42).
**Un split que funciona en dos criterios de siete se lee como un split.** La salida muestra dos
columnas distintas, la doctrina aparece implementada, y nada delata que en cinco criterios la
misma ausencia se está cobrando dos veces. Un defecto uniforme se ve; uno parcial se disfraza de
variación entre criterios.

### La forma general

**Una regla enunciada en un lugar y aplicada en veinte necesita un chequeo que recorra los
veinte.** No es una obligación de estilo, es la única defensa: revisar leyendo no sirve. Se
midió en este mismo hallazgo — leyendo el archivo entero encontré **una de cuatro**
ocurrencias. El chequeo mecánico encontró las otras tres en su primer run, y una de ellas
estaba en la plantilla de salida, que es la que se copia literal a cada assessment futuro y por
lo tanto la de mayor alcance de las cuatro.

La forma del chequeo es barata y general: por cada aplicación de la regla, exigir que dentro de
una ventana corta aparezca la calificación que la regla exige. No valida que la calificación sea
correcta — valida que alguien la haya pensado, que es exactamente lo que falla cuando una regla
se propaga a mano.

### El corolario que evita el sobre-arreglo

No todo tope es tope de evidencia. El de `Carrier` — el score descansa entero sobre un supuesto
que nunca se estableció — acota **ambas** lecturas y debe seguir haciéndolo: no es evidencia
faltante, es un plan que eligió pararse sobre algo que no verificó y no dijo cómo lo
averiguaría. Un plan puede genuinamente ser malo por eso.

**Distinguir los dos topes es la diferencia entre castigar a un proyecto por ser temprano y
castigarlo por ser flojo.** Borrar todos los topes hubiera arreglado la queja y roto el
instrumento. El test que quedó escrito es el que separa: *si la razón del tope dice "not
measured", "unvalidated", "derived" o "no customers yet", es tope de evidencia y no acota el
plan. Un plan se acota por cosas en las que un plan puede ser malo.*

### Y lo que la pregunta del founder acertó dos veces antes de que yo la contestara

Preguntó, temprano, si `viability` leía `new` vs `existing` — *"porque deberían tener
estrategias diferentes"*. Contesté que el eje correcto era `evidence_tier`, no `project_source`.
Era media respuesta: son **los dos**, y la celda `new` × `pre_revenue` es a la vez la más común
y la única donde ninguna de las dos lecturas de §121 dice nada útil, porque ahí todo proyecto
contesta idéntico.

Lo que esa celda sí puede contestar hoy, sin construir ni vender nada, es **el riesgo de
fracaso**: cuál es el modo más probable, qué lo revelaría, cuán barato, y si el proyecto
sobrevive. Un riesgo total pero detectable en decenas de horas es una situación distinta de uno
parcial que aparece recién después de gastar el capital — y ningún score compuesto distingue
esos dos. Por eso va escrito aparte, en prosa, y no como un número más.

## 127. Un gap que el harness podía cerrar no tenía dónde vivir, así que vivía en prosa honesta

> Lo pidió el founder, y con una corrección precisa a lo que yo había propuesto: *"la idea es
> que quede cerrado y no nombrado como que se podía cerrar y no se cerró — que se cierre en la
> fase que corresponda o que no pase de refinamiento"*.

El registro de preguntas se describía a sí mismo como *"questions only the founder can answer"*.
Eso es lo que coleccionaba: **una sola categoría**. Todo gap que no encajaba caía en prosa dentro
de la sección *Known Gaps* de algún documento, que no es una lista que alguien recorra.

Un run midió tres gaps que **no** eran founder-only:

1. Un pase de escritorio cuya propia entrada en el registro decía, textual, *"the desk-research
   pass is runnable by anyone"* — archivado igual como founder-only, donde nada lo iba a levantar
   como trabajo. Sostuvo `Technical Complexity` en 55 durante tres re-corridas.
2. Un HTTP 429 de Google Trends, en una fase que en el mismo run usó `agent-browser` **dos veces**
   para páginas que bloquean fetching, con esa razón declarada por escrito.
3. Una cifra cuya versión conservadora la fase dueña **calculó, escribió en "Open decisions", y
   después no puso como OPERATIVE**. La correcta estaba en tres documentos aprobados.

Los tres se registraron con honestidad ejemplar. Ninguno miente. Los tres se leen como rigor.

### El defecto: un registro honesto es indistinguible de una resolución

*"Open decision"*, *"genuine gap"*, *"founder-only to authorise"* — cada una de esas frases
describe con precisión lo que pasó, y ninguna dispara nada. No aparecen en ninguna lista de
trabajo pendiente. Llegan a la gate final con exactamente la misma forma que un gap irreducible.

El costo medido: el compuesto de plan quedó ~7 puntos abajo de donde lo hubiera puesto una tarde
libre, y **el founder no tenía cómo saber cuáles eran cerrables hasta preguntarlo explícitamente.**

### Por qué etiquetarlos no alcanza, que es la parte que casi hago mal

Mi primera propuesta fue un campo `closable_by` que hiciera visible el problema: que la gate final
dijera *"esto se podía cerrar y no se cerró"*. El founder la rechazó, y tenía razón: **eso es el
mismo defecto una capa más arriba.** Otro registro honesto, más preciso que el anterior, que
igual no fuerza nada. La honestidad ya no era lo que faltaba.

### La forma que sí funciona

`closable_by: founder | harness | post_build`, y `harness` **no es una pregunta, es trabajo**:

- **Bloquea la gate de su fase dueña** — donde cerrarlo es más barato, con el contexto cargado.
- **Bloquea `refinement` sin excepción**, sea de quien sea. Ahí congela el scope, y *un scope
  congelado sobre trabajo que nadie hizo está congelado sobre un número que nadie tuvo que
  aceptar*.
- **`--cost` es obligatorio.** Un gap diferido sin su precio se difiere sobre una suposición del
  precio. Los tres de este run resultaron costar casi nada.
- **`ask add` rechaza** una entrada `founder` cuyo propio texto diga "desk research", "runnable by
  anyone", "T1", "re-run" o "recompute". La frase que la delata se imprime.

### La salida es reclasificar, nunca `--reason` — y la diferencia es el punto

**Un `--reason` registra que alguien quiso pasar. Una reclasificación registra una afirmación
sobre el mundo** — que esto genuinamente necesita una persona, o genuinamente no se puede saber
antes de construir. La primera no se puede revisar después; la segunda puede resultar falsa, y
falsa de una manera que se ve. Por eso `founder_only_because` viaja pegado a la pregunta en
`ask list` y no enterrado en el JSON.

### Y el defecto que apareció en el propio arreglo, mientras lo probaba

El mensaje de `reclassify` afirmaba *"`ask list` lo imprime junto a la pregunta de acá en más"* —
y `ask list` no lo imprimía. **Una afirmación sin mecanismo, dentro del commit que existe para
eliminar afirmaciones sin mecanismo**, encontrada solo porque el paso siguiente fue ejecutar el
comando en vez de releer el código. Tres claims mecánicas en `check-doctrine-claims` cubren ahora
el bloqueo, el rechazo y la ausencia de un override por `--reason` (16 en total).

## 128. Un regex que empezaba con un backspace, y otras cuatro formas de un chequeo que no chequea

> Construido para cerrar el ultimo hueco de la linea: un documento que se contradice a si mismo.
> Cinco defectos aparecieron en el propio chequeo, y **ninguno se veia leyendo el codigo**.

`Business Plan.md` decia *"the model closes, tightly"* con US$400 restantes, **ocho lineas
arriba** de una seccion ya reconciliada a un faltante de US$362-3.362. Los dos numeros correctos;
uno solo contestaba la pregunta, y el documento afirmaba el que favorecia. **Sobrevivio cuatro
re-corridas de `viability`** porque nada compara dos secciones de un mismo documento: `gate
verify` sella bytes y `facts verify` compara cada cita contra el registro por separado — una
cifra superada, citada con exactitud, pasa las dos.

El arreglo es declarar la relacion (`supersedes`) y volverlo mecanico. Lo que sigue es lo que
costo que funcionara.

### 1 · El regex empezaba con un caracter de retroceso

`HISTORICAL` debia limpiar las menciones legitimamente historicas. No limpiaba ninguna. El
codigo se leia perfecto: `/\b(retired|superseded|...)\b|~~/i`. Ejecutado, `re.test('retired')`
devolvia **false**.

El primer caracter del regex era el **codigo 8 — un backspace literal**, no `\b`. Un heredoc de
Python no-raw habia interpretado `\b` como escape de retroceso al escribir el archivo. El regex
buscaba `<BS>retired`, que no existe en ningun texto.

**Ningun paso de lectura encuentra esto.** El caracter es invisible en el editor, en `grep`, en
el diff y en la salida de la terminal. Aparecio volcando codigos de caracter, despues de que la
instrumentacion probara que la ventana **si** contenia la palabra que el regex **no** matcheaba.

### 2 · `severity: 'error'` no hace fallar nada

El finding se emitia con `severity: 'error'`, se imprimia en amarillo y el comando salia 0. En
este codigo `severity` es decorativo: **`ERROR_CODES` decide que falla.** Un chequeo ausente de
esa lista queda instalado, visible, y no bloquea — que es exactamente la forma de todo lo que
este archivo existe para atrapar, ahora dentro de la herramienta que lo atrapa.

### 3 · `140` matchea dentro de `3.140`

Substring. Reportaba el hecho equivocado contra la linea correcta. `\b` tampoco alcanza: trata
la coma de `3,140` como limite de palabra y matchea la cola. Hay que anclar contra lo que **no
puede** ser parte de un numero: `(?<![\d.,])` … `(?![\d.,])`.

### 4 · El numero no es la cifra — falta la moneda

Un proyecto real cobraba **A$6.140/año** por agencia y cargaba un costo anual de **US$6.140**.
Matchear digitos marco el precio como costo obsoleto, en dos documentos, ambos correctos como
estaban escritos. Una cifra denominada en moneda tiene que ver su propio marcador (`US$`, `A$`)
inmediatamente antes del numero.

### 5 · Una correccion narrada no es una afirmacion

Un documento que dice *"marcaba US$3.140-6.140 como OPERATIVE mientras §1 sostenia la
conservadora"* esta contando la correccion, no cometiendola. El lector ve las dos respuestas y
cual gano. **El defecto es la cifra superada parada sola** — y en el caso que motivo todo esto
las dos estaban a ocho lineas, comodamente fuera de una ventana de ±2.

### Lo que los cinco tienen en comun

Los cinco pasan la lectura. Los cinco pasan `tsc`. Tres de ellos hacen que el chequeo **reporte
verde mientras no chequea nada** — §125 otra vez, esta vez en la herramienta escrita para
cerrarlo. Y el unico paso que los encontro fue el mismo en los cinco: **construir el caso que
debe disparar, construir el que no debe, y correr los dos.** Probar solo el positivo hubiera
dejado pasar el 4 y el 5; probar solo el negativo hubiera dejado pasar el 1, el 2 y el 3.

**Corolario operativo:** un chequeo nuevo no esta terminado cuando compila ni cuando pasa sobre
el repositorio real. Esta terminado cuando **fallo a proposito**, con exit distinto de cero, sobre
un caso escrito para que falle — y despues volvio a verde al arreglar ese caso. Todo lo demas es
un chequeo que nadie probo, y un area que pinta de verde no se vuelve a mirar.

## 129. Cambiar el relato no es cambiar el instrumento

> Lo levanto el founder, en el encuadre correcto: *"estamos testeando el harness y poniendolo a
> punto"*. Su pedido tenia tres partes y las tres estaban sin hacer, dos de ellas **dentro de
> arreglos que yo ya habia dado por cerrados**.

### El defecto: una correccion que solo toca la prosa

§121 dijo que `viability` puntua un plan contra evidencia que solo existe ejecutandolo. §126
corrigio los topes. §128 corrigio las cifras superadas. Despues de las tres, `viability` seguia
usando **los mismos siete criterios, los mismos pesos y el mismo umbral** para un proyecto que
vende y para uno sin nada construido. Lo que cambio fue **lo que el documento dice**, no lo que
el instrumento mide.

Y el criterio mas pesado era el peor: la lectura de evidencia de `User Pain` pregunta cuanta
evidencia de pago existe, y **en `new` × `pre_revenue` todo proyecto contesta igual** — nada se
vendio, nada esta evidenciado. Un criterio que no distingue un proyecto bueno de uno malo no
esta midiendo: **esta restando una constante, sobre el 20% del peso total.**

El reemplazo — **Validation Design** — discrimina fuerte y es enteramente conocible hoy:
¿existe un paso de validacion **antes** del gasto de construccion · sus umbrales estan fijados
**de antemano** · cuanto cuesta contra lo que protege · prueba el supuesto **mas riesgoso** o el
mas comodo · el resultado es **vinculante**? Un proyecto cuyo plan de validacion es "construir y
ver" debe puntuar mal ahi, y bajo el instrumento viejo puntuaba **identico** a uno con un test
pre-comprometido, con umbral, de US$0 — porque ninguno de los dos habia vendido nada.

**El peso no se toca (20%).** El compuesto nunca se calibro; inventar una segunda ponderacion
sin calibrar encima lo haria menos comparable, no mas. Cambia **que mide** ese 20%, no cuanto
pesa.

### El segundo hueco: el arreglo de ayer dejo afuera la mitad que le importa a un humano

`closable_by: harness` empezo a bloquear. `founder` no. Entonces la categoria que **si** necesita
una persona siguio llegando a la gate final como pregunta abierta — **el defecto original,
sobreviviendo adentro de su propio arreglo.**

Y el encuadre del founder es el correcto: *"que tome postura tipica frente a una decision si el
usuario se niega a hacerlo"*. **No contestar tambien decide** — decide que el proyecto avanza sin
ese dato. El trabajo del harness es volver esa decision explicita y conservadora, no dejar un
blanco donde va un numero. `ask assume` existia para exactamente eso y **nada lo exigia jamas**.

Ahora una pregunta `founder` sin posicion bloquea las tres gates humanas, y solo esas: son los
momentos en que el founder esta presente, que es la unica ocasion en que una pregunta puede
contestarse o asumirse a conciencia. Bloquear una gate de fase solo colgaria a un agente sobre
algo que ningun agente puede decidir.

### La forma general, que ya aparecio cuatro veces esta semana

**Un arreglo que cambia lo que un artefacto dice, y no lo que un mecanismo hace, se siente
terminado y no lo esta.** Se lee mejor, pasa la revision, y el comportamiento no se movio un
milimetro. Las cuatro veces hizo falta la misma pregunta para detectarlo — *"¿esto cambia algun
numero, o solo alguna frase?"* — y las cuatro veces la trajo el founder, no un chequeo.

**Corolario:** cuando una correccion de doctrina termine, escribir cual seria el resultado
distinto. Si no hay ninguno, no fue una correccion: fue una nota.

---

## 130. Los chequeos existian, y estaban instalados donde no podian fallar

### El defecto: alcance de proyecto, cableado de repositorio

`check-state-claims.js` abre `state.json`. `check-buyer-not-competitor.js` abre
`docs/strategy/Market Intelligence.md`. Los dos estaban cableados en el CI **del harness**, que
no es un proyecto: no hay `state.json` ni `Market Intelligence.md` aca. Cada uno imprimia un
honesto *"nothing to check"* y salia **0**, en cada corrida, desde el dia en que se escribio.

Ninguno de los dos se copiaba al proyecto generado (`copy-template.js` no los listaba) ni se
nombraba en `template/.github/workflows/sisaas-gates.yml`, que el README llama *the only
enforcement layer that outlives the factory*. **Dos mecanismos correctos linea por linea,
instalados exclusivamente donde su sujeto no puede existir.**

Y el comentario de uno de ellos lo decia en voz alta — *"Runs over a project directory; exits 0
in this repo, which has none"*. Esa es la parte que conviene recordar: **nombrar un defecto en
un comentario se lee igual que haberlo resuelto.**

Es §125 con la direccion invertida. §125 es un mecanismo que lee la **fuente** equivocada. Este
lee la fuente correcta en el **lugar** equivocado, y es mas dificil de ver, porque el chequeo
esta bien, su guarda de alcance esta bien, y la linea honesta de "no habia nada" es justamente
lo que hace que el verde parezca deliberado en vez de vacio.

### Lo que el mismo hueco tapaba, medido en el run

- **`progress/current.md` no estaba en el alcance de ningun verificador.** Es el primer archivo
  que toda fase tiene orden de abrir. Traia un `viability_score` de **51,30** mientras
  `state.json` tenia **68,45** tras cinco re-runs: **diecisiete puntos**, en el unico archivo
  garantizado de ser leido. `gate verify` sella los outputs declarados de una fase y ese no lo
  es; `check-state-claims` caminaba `docs/`; `facts verify` tambien.
- **El score que decide el cruce no era un hecho.** No habia `kind` que lo describiera hasta que
  se agrego `score`, asi que nadie lo registro y `facts verify` jamas comparo una sola cita de
  el. **Un vocabulario cerrado convierte una entrada faltante en una exencion silenciosa de
  verificacion.**
- **`checkProvenance` no disparo sobre la entrada para la que fue escrita.** Su gatillo era
  `COUNTED_GRADE` contra `evidence_grade`, y `evidence_grade` es texto libre por diseno. La
  cifra que motivo todo el mecanismo estaba graduada **`T1`** — que no contiene
  `counted|sampled|census|survey`. **Un chequeo con gatillo en prosa que elige el autor es un
  chequeo al que el autor se suscribe.**
- **Y la procedencia se satisfacia escribiendo la palabra "UNRECORDED".** La misma entrada tenia
  los cuatro campos llenos con `UNRECORDED` · `UNKNOWN — unrecoverable` · `NOT RECORDED` ·
  `prior run, date not recorded`, y pasaba, porque son strings no vacios. El autor estaba siendo
  honesto; **el campo era el lugar equivocado para serlo**, porque es el campo cuya presencia le
  dice a todo lector posterior que el marco quedo registrado.
- **`lib/scope.js` no se enviaba.** Los dos chequeos que si llegaban al proyecto
  (`check-skill-contract`, `check-mcp-contract`) hacen `require('./lib/scope')` y el bundle no
  incluia el archivo: ambos crashean en cualquier proyecto generado desde que §125 les agrego la
  guarda.
- **`check-cli-smoke` estaba rojo en `main`.** Afirmaba que `gate approve --phase preflight`
  sale 0; el harness empezo despues a **rechazar** una firma sobre una seccion sin evaluar — la
  conducta correcta — y nadie actualizo el test. **Una suite roja que se espera roja deja de
  leerse, y todo chequeo agregado despues hereda ese silencio.**

### La regla

**Un chequeo cuyo sujeto es un proyecto no esta instalado hasta que (1) el bundle lo lleva y (2)
el CI del proyecto lo nombra.** Ambas cosas las verifica `check-project-checks-ship.js`, desde la
declaracion unica en `scripts/lib/project-checks.js`, y las verifica **ejecutando**: genera el
bundle y mira adentro en vez de grepear el generador, y corre cada chequeo contra un fixture que
**tiene que** hacerlo salir 1.

Esa ultima es la unica de las cuatro afirmaciones que un rename no puede poner en verde sin
querer. §124 otra vez: *"esta bien cableado"* es una afirmacion de imposibilidad, y esas se
ejecutan, no se leen.

**Corolario, hermano del de §129.** §129 pregunta *"¿esto cambia algun numero, o solo alguna
frase?"*. Este pregunta lo otro: **¿este chequeo alguna vez vio un sujeto?** Un chequeo que nunca
fallo puede estar cuidando algo — o puede no haber mirado nada nunca, y las dos cosas se ven
identicas desde afuera. La diferencia solo aparece si existe un caso que **debe** hacerlo fallar
y alguien lo corre.

## 132. Nueve gates firmadas sobre las preguntas que nadie hizo

**La instancia.** Un proyecto aprobó sus gates aunque su backlog omitía varias preguntas
centrales del comprador. Cada gate verificó la coherencia de los documentos con el alcance
escrito y el hueco sólo apareció al contrastar ese alcance con las preguntas del comprador.

**Primero, verificar la fuente.** Enumerar las preguntas muestra qué datos faltan. Cuando
existe un registro público, verificar sus campos y su actualización permite costear la ingesta
antes de diseñar una integración o delegar el problema a un agente.

### La regla

**`definition` escribe la matriz Question Coverage en el PRD: cada pregunta que el comprador
trae — de la persona de `intake`, del Current Behavior de `market`, de la lista del founder —
marcada Covered, Partial u Out of scope, cada una con la fuente de datos o la razon.** Una fila
Covered sin fuente de datos no es cobertura. `backlog` prueba que cada Covered tiene historia con
tabla; `refinement` re-cruza la matriz contra el backlog congelado. Tres cajas nuevas en
CHECKPOINTS (`definition`, `backlog`, `refinement`), sincronizadas con las listas de los agentes
que `check-checklist-coverage` compara.

**Corolario, hermano del de §129 y §130.** §129 pregunta *"¿esto cambia algun numero, o solo
alguna frase?"*; §130, *"¿este chequeo alguna vez vio un sujeto?"*. Este pregunta: **¿contra que
esta verificando el gate — contra el producto descrito, o contra el problema del comprador?** Un
harness que solo verifica consistencia interna certifica con la misma confianza un producto
completo y uno al que le falta un tercio, siempre que el tercio que falta no este escrito en
ninguna parte.

## 133. El doble no tiene la fisica del original

VIEW-05 llego a revision con **1414 tests verdes, typecheck limpio y `sisaas trace` en cero**. El
reviewer encontro dos defectos ejecutando, y cada uno habria llegado a produccion: uno impide que
el proyecto compile, el otro hace que Postgres rechace cada subida. Ninguno de los dos era
alcanzable por un test unitario, y no por descuido — **por construccion**.

### Defecto 1: el resolutor del runner no es el resolutor del build

`markdown-to-pdf.ts` importaba `mdast-util-to-string`. El paquete no estaba en `package.json`:
resolvia solo porque el store de pnpm lo tenia guardado para otro paquete. Vitest lo encuentra.
Turbopack no. `pnpm build:ci` moria con `Module not found`.

Lo notable no es el paquete olvidado. Es que **el design ya tenia escrita la regla**: `unified` y
`remark-parse` se habian declarado explicitamente para "no depender de un paquete transitivo no
declarado (fantasma)". El parrafo siguiente asumia que los otros tres nunca se importarian
directo. El codigo hizo falsa esa suposicion, y nada en la suite podia notarlo, porque **el
entorno de test tiene una fisica mas permisiva que el de produccion**.

### Defecto 2: el fake no tiene politicas

El adapter subia a `${projectId}/quotation.pdf`. Las cuatro politicas del bucket exigen
`(storage.foldername(name))[1] = auth.uid()::text`, sobre un cliente con RLS activo. Un id de
proyecto nunca es un id de usuario: **Postgres habria rechazado el 100% de las subidas.**

Los tests pasaban porque el `StorageLike` de prueba acepta cualquier ruta. No es un fake mal
escrito — es un fake. Su trabajo es aceptar lo que le den. **La restriccion que habria fallado
no existe del lado del doble.**

### La forma comun

Las dos son el mismo error con dos disfraces: se sustituyo un componente por uno mas simple, y
**la restriccion que importaba vivia en la parte que se sustituyo**. Un resolutor de modulos
tolerante en lugar de uno estricto. Un almacenamiento sin politicas en lugar de uno con RLS. En
ambos casos la suite no mide el sistema: mide el sustituto.

Y en ambos casos la suite verde es **activamente enganosa**, porque su numero crece. 1414 tests
se leen como mas confianza que 1200. No lo son, si ninguno de los 1414 puede tocar la restriccion.

### La regla

**Un doble no puede probar una propiedad que el original impone y el doble no.** Antes de contar
un requisito como cubierto, hay que preguntar cual es el mecanismo que lo haria fallar y si ese
mecanismo esta presente en el test. Si la respuesta es "el original lo rechazaria", el test no lo
prueba — lo asume.

De ahi tres exigencias concretas, todas ya en uso:

1. **Si la historia importa un paquete, `package.json` lo declara** — sin importar que el store
   lo resuelva. La suite no es evidencia de que compile: `build:ci` lo es, y hay que correrlo.
2. **Una escritura con politicas se revisa leyendo la politica y el codigo juntos**, comparando
   la identidad que usa cada uno. `check-rls-contract.mjs` reporta *"OK: 10 checks passed"* y no
   mira ni una politica de `storage.objects` — su regex no puede. Un chequeo que informa exito
   sin haber mirado es §130 otra vez, y aqui el unico guard real fue un humano leyendo el SQL.
3. **El agente dice que sigue sin estar probado.** Al implementer se le pregunto directo que
   habia hecho para ganar confianza mas alla del fake, y contesto separando tres cosas: lo
   probado por asercion, lo que vale por construccion, y lo que nadie sabe hasta correrlo contra
   un Supabase real. Esa separacion es el entregable, no un descargo.

**Corolario, hermano del de §130.** §130 pregunta *"¿este chequeo alguna vez vio un sujeto?"*.
Este pregunta lo de al lado: **¿el sujeto que vio era el de verdad?** Un chequeo puede fallar
correctamente, contra un fixture, sobre un doble que no se parece a produccion en lo unico que
importaba — y desde afuera eso se ve identico a estar cubierto.

## 134. La arquitectura tiene que decir que rechazo; el producto no

> **Consolidado 2026-09-05.** Dos sesiones concurrentes llegaron al mismo diagnostico por
> caminos distintos y escribieron dos mecanismos en el mismo agente: el **Decision Register**
> (commit 4c11d4c, desde el lado del precio que el founder nunca eligio) y **Options
> Considered** (commit f2e0c6c, desde el lado del entregable que nadie desafio). Ninguno era
> redundante del otro: el Register trae el test mecanico —*"¿revertirlo exigiria una cascada
> de `sisaas correct`?"*—, que escala mejor que una lista fija; Options Considered trae el
> estado `inherited — unchallenged`, que el Register **no puede expresar**, porque su marco es
> "lo que decidi POR VOS" y una bifurcacion que nadie tomo no tiene ni "lo que elegi" ni "la
> alternativa" — pasa el test mecanico siendo invisible. Quedo un solo mecanismo con las dos
> mitades: el Register, con columna `State` y con las **cuatro decisiones obligatorias**
> (entregable · acceso · pricing · mecanismo central) que entran aunque el test mecanico no las
> vea. **La leccion lateral, que es la de §133 otra vez:** dos sesiones sobre un recurso
> compartido producen dos verdades; la fusion fue mejor que cualquiera de las dos por separado,
> pero solo porque alguien las comparo antes de que ambas envejecieran en el mismo archivo.

**La instancia.** una corrida de campo, 2026-09-04. El founder describe lo que espera del harness: que `intake`
saque todo lo que necesita, que `market` analice el problema y a los competidores —que
resuelven, que no, **que podria resolver esta idea, y como**— y que **proponga**; y que en
`definition` el dueno de la idea **decida** que de la propuesta esta bien y que no. Pregunta si
eso fue lo que paso. Verificado sobre los agentes, no sobre la memoria:

- `ss-market` **si** obliga a "what to adopt / what to avoid" y al Opportunity Map. Mapea el
  hueco. **Nunca propone como entrar en el.**
- `ss-definition` **no tiene nada** que obligue a registrar alternativas. Su unica mencion a
  explorar opciones es una skill **condicional** (`brainstorming`, *"si hay multiples opciones
  que explorar"*). Opt-in, y por lo tanto nunca invocada.
- `ss-architecture` **si** obliga: ningun ADR se escribe sin su bloque `Considered:`, y hasta
  exige nombrar la opcion basada en IA aunque se rechace, *"para atrapar la omision"*.

**La asimetria, en una linea: las decisiones tecnicas estan obligadas a enumerar lo que
descartaron; las decisiones de producto no.** Por eso `Architecture Decisions.md` tiene trece
ADRs auditables y `Project Definition.md` no tiene una sola linea de "consideramos X,
proponemos Y, decidi vos".

**Lo que esa asimetría produjo.** La forma del entregable y la ventana de acceso se
heredaron sin registrar alternativas. El Decision Register permite mostrar qué eligió el
founder y qué decisiones siguen abiertas.

**El agravante contra-intuitivo.** El harness es mas debil justo donde el founder ya trae
material. Con `project_source: existing`, sus documentos funcionan como gravedad: una fase cuyo
trabajo es *sintetizar* hereda en vez de desafiar. Un proyecto desde cero habria obligado a
proponer.

### La regla

**`market` entrega cada hueco con una via de entrada** (mecanismo, costo aproximado, que lo hace
defendible) o con un "sin via evidente" explicito. **`definition` registra `Options
Considered`** para las decisiones de producto que cargan peso —como minimo forma del entregable,
mecanica de acceso, forma del pricing, mecanismo central— con tres estados, y el del medio es el
punto: `decided` · **`inherited — unchallenged`** · `founder's to choose`. Y **el gate de
`definition` deja de ser una ratificacion**: el reporte de cierre encabeza con lo que el founder
todavia tiene que elegir.

**Corolario, hermano del de §132.** §132 pregunta *"¿el producto responde las preguntas del
comprador?"*. Este pregunta lo siguiente: **"¿alguien eligio esta forma de responderlas, o solo
se heredo?"** Un producto puede cubrir todas las preguntas de su comprador con la forma
equivocada, y todos los cruces de consistencia daran verde, porque es consistente con lo que
alguien escribio primero.

## 135. El estado mutable no vive dentro de un artefacto sellado

`gate verify` existe para que un documento firmado no cambie sin que nadie lo firme de nuevo. Es
correcto. El defecto aparece cuando adentro de ese documento se guarda un valor que **tiene** que
cambiar después de la firma.

La Transition Gate de una corrida de campo llegó con dos criterios que no podían cumplirse a la vez:

1. `sisaas gate verify` exit 0 — ningún documento de Harness 1 se movió de lo que su gate firmó.
2. `docs/operations/Development Environment.md`: **ALL items ✅**.

Ese archivo lo escribe `architecture` con una columna Status de ✅/❌, y sus ❌ se vuelven ✅
cuando el founder crea la cuenta de Supabase, saca la key y registra el dominio — trabajo que
ocurre necesariamente **después** de que `architecture` firmó. Tildar el criterio 2 era romper el
criterio 1. La gate se firmó con el criterio 2 sin tildar, porque no había forma de tildarlo.

El mismo día apareció la segunda instancia: el criterio de viability manda registrar la decisión
del founder de seguir con score bajo 75 *"in the freeze block"*, y el freeze block vive en
`backlog.md`, que `refinement` selló. Y la plantilla del bloque decía, textual, *"append
`**Frozen on:** [date]` here at that moment"* — una instrucción escrita a romper el sello.

**La pregunta que separa un caso del otro:** ¿este valor puede cambiar sin que nadie tome una
decisión nueva? Si puede, no es contenido firmado, es estado. Los requisitos van adentro del
sello; el estado va en `state.json`, y el documento **apunta**, no copia.

El repo ya tenía el precedente y no lo había generalizado: `stack-verification.json` está
explícitamente fuera del manifest porque un check lo reescribe legítimamente, y sellarlo habría
reportado cada re-verificación honesta como deriva. Es la misma regla.

**Lo que se arregló:** `Development Environment.md` salió del manifest de `architecture`; el
freeze block apunta a `state.json.backlog_state` en vez de repetirlo, y la instrucción de volver
a editarlo se reemplazó por su prohibición; la decisión de seguir bajo 75 se registra en
`Viability Assessment.md` → Founder Sign-off, que es el output sellado de la fase que la produjo.

**Lo que NO se arregló, a propósito:** nada quedó fuera del sello "por si acaso". Un documento
sale del manifest cuando se puede nombrar quién lo reescribe y por qué — un check, o el founder
aprovisionando. Si no se puede nombrar, el archivo se queda adentro.

## 136. El default correcto no protege del override

El harness tenía el ruteo bien. `ss-leader.md` trae la tabla —Haiku para EXPLORE/PROPOSE, Opus
para SPEC, Sonnet para IMPLEMENT— y además **cada agente declara su modelo en su propio
frontmatter**: `ss-spec-author` dice `model: opus`. No había que decidir nada: bastaba con
invocar al agente y dejarlo en paz.

El 2026-09-07, en una corrida de implementación, el orquestador pasó `model: sonnet` en
las cinco llamadas al spec author. El override le gana al frontmatter —así está diseñado, y está
bien que así sea— de modo que cinco corridas de SPEC bajaron un escalón sin que nada lo notara.

**Lo caro no fue el gasto, fue el tipo de defecto que apareció.** Los tres que hubo que arreglar
esa tarde fueron, los tres, fallas de consistencia entre documentos: `requirements.md`
contradiciendo a `design.md` sobre una dependencia (costó reescribir seis archivos de test), un
requisito derivado que existía en un documento y nunca llegó al otro, y archivos de test que
`tasks.md` mandaba escribir y ningún contrato de alcance declaraba —en 2 de las primeras 3
specs—. Es exactamente la clase de trabajo para la que la tabla rutea Opus.

**La pregunta que este caso deja.** Cuando algo sale mal, la primera hipótesis cómoda es que
falta una pieza en el sistema. Acá se probaron dos y las dos se cayeron al verificarlas: la tabla
no estaba escondida, y `ss-solution-design` no faltaba —es un skill, no un agente—. Lo que
faltaba era más simple y más incómodo: **nadie registraba con qué modelo corrió cada paso**. El
`archive-report` anota la desviación de mutación, la evidencia git, la verificación y el alcance;
del modelo no dice nada. Un ruteo equivocado no dejaba rastro.

**El principio, que el harness ya aplica en todo lo demás:** una desviación se registra, no se
silencia. Bajar un escalón de modelo puede ser la decisión correcta por costo —lo que no puede
ser es una decisión que nadie tomó explícitamente y que nadie puede reconstruir después. Sin
registro no es una decisión: es una fuga.

**Corolario para cualquier orquestador.** Improvisar la orquestación cuesta la orquestación. El
orquestador de esta corrida nunca invocó `ss-leader` —hizo su trabajo a mano— y por eso nunca
cargó la tabla que estaba obligado a seguir. Un default correcto sólo protege a quien lo deja
actuar. ⚠ Cómo se rompe: pasar `model:` "para ahorrar" sin escribir en ningún lado que se hizo.

## 137. El riesgo sale del diff, no de la predicción

§102 bajó el rigor hasta la historia con `risk: low | normal`, decidido **antes de que exista el
código** — una predicción — que además decidía cuán hondo se revisaba lo terminado, y cuya
primera condición era `≤2 archivos`. Una revisión puede estimar el riesgo una vez que dispone
del cambio real.

**El mecanismo.** `sisaas review assess` clasifica un candidato `base..head` de commits en
`passive`, `medium` o `high`, y **el volumen nunca elige el tier**: `changed_lines` sólo decide
cuándo vence una porción `medium` (400 líneas escritas). `high` sale de evidencia: tokens de la
ruta en siete señales (auth, permissions, payments, security, data_loss, data_exposure,
ai_behavior; cortados también por camelCase y por el `(auth)` de Next), shell y workflows de CI,
scripts de instalación, un modo que pasa a ejecutable, y líneas **agregadas** que lanzan un
proceso (`db.exec(` no: el acceso por miembro es la regla), abren un sumidero (`eval(`,
`dangerouslySetInnerHTML`), usan `service_role` o tienen forma de credencial — informada por ruta
y línea, nunca por valor. **Pasivo se prueba con bytes**, no con la extensión: texto UTF-8 sin
NUL ni `#!` ni `<script` agregado, modo `100644`; una imagen, sólo con su firma real (un `.svg`,
nunca). **El markdown operativo nunca es pasivo** —`AGENTS.md`, `SKILL.md`, prompts, reglas,
workflows, `.claude/`, `.github/`—: dirige agentes, así que es comportamiento.

**Sólo sube, y falla cerrado.** `docs/operations/risk-paths.json` declara lo que ningún token
dice (`src/lib/billing/**` mueve plata) y sólo puede **agregar** señales; cambiarlo es `high`
(`review_policy`: lo que decide la revisión se revisa). El agente sube con `--raise … --because
data|security|contract|concurrency|delivery|untestable` —las seis cosas que un clasificador de
rutas y contenido no ve— y no hay flag que baje. Tipo indeterminable → nunca pasivo; más de 8 MiB
de escaneo → nada pasivo; si la evaluación misma falla, el sobre `--json` dice `high` y sale 1.

**La predicción queda donde sirve:** `risk` sigue decidiendo lo que corre antes del código (spec
fusionada, mutación salteada); cuán hondo se revisa lo decide el diff, y sólo hacia arriba. El
`≤2 archivos` se borró de `ss-leader`.

**La calibración.** Las rutas por sí solas no alcanzan. El cálculo incluye código y contexto
del proyecto para distinguir cambios de producción, fixtures y documentación.

**El caso, después del verde.** Con 77 recorridos pasando: git cierra el header `+++ b/<ruta>`
con un TAB cuando la ruta tiene un espacio, la clave quedaba con el TAB, y el archivo perdía sus
líneas agregadas — un `<script>` sumado a `docs/strategy/Market Intelligence.md` salía
**PASIVO**, en un harness que nombra sus entregables con espacios. Arreglado con rojo primero, y
con una regla más: líneas que numstat contó y el parche no atribuyó → `scan_limit`, porque "no
encontré líneas" no puede pasar por "líneas limpias". Calibrar sigue abierto (PENDING):
`service_role` en prosa de agente ya da `high`, y la misma línea en `docs/` da `passive`.

**En SiSaaS:** `cli/src/lib/risk.ts` (las reglas, puro) · `cli/src/lib/review-git.ts` ·
`cli/src/commands/review.ts` · `scripts/check-review-assess.js` (92 recorridos contra el CLI
compilado, 71 rojos antes de implementar; 23/23 mutantes muertos) · `agents/ss-leader.md`.

## 138. Una corrección, no rondas

**La instancia.** una corrida de campo, septiembre de 2026: PDF-16 llegó a nueve rondas de revisión, INF-31 a
once, INF-33 a seis. Los hallazgos eran reales; el costo fue que cada uno se volvía un ciclo
entero —brief, implementer y revisión nuevos: dos agentes y ~15 minutos por hallazgo— y el
founder lo vivió como *"semanas sin terminar"*. Su ruling del 2026-09-15: lo arreglable se
arregla, **en la ronda donde se encontró**. La regla quedó en memoria, y la prosa tenía debajo
dos agujeros que nadie había medido: el loop por historia de `ss-leader` **no devolvía un REVIEW
FAIL a nadie ni tenía tope**, y en modo autónomo marcaba `done` cuando pasaban los tests, no
cuando aprobaba la revisión. La mutación, igual: sin tope, escalaba sólo "si el score < 60%".

**El presupuesto, de RDD.** `gentle-ai` congela, al abrir la revisión, un presupuesto de
corrección: la mitad de las líneas del candidato, techo 200, piso 2 (reemplazar una línea son dos
líneas cambiadas). SiSaaS lo calcula igual —`max(2, min(200, ⌈líneas/2⌉))`— y le da dueño:

- `sisaas review record --outcome findings --findings-file <ledger>` abre la porción, congela el
  presupuesto e imprime *"Correction 1 of 1: fix ONLY these findings…"*.
- La corrección se cierra con `--outcome approved` y el ledger de la re-revisión — **si es una
  corrección**: se mide `head viejo..head nuevo`, y pasarse del presupuesto o traer una razón
  `high` que la porción no tenía es *"new work, not a correction"*: la porción se cierra
  `escalated` y lo nuevo se evalúa aparte (`sisaas review assess --base <head viejo>`).
- Un segundo `--outcome findings` sobre la porción abierta se **rechaza** — *"the one correction
  … is spent. A second round is not allowed"* — nombrando la salida que sí resuelve: `sisaas ask
  add … --closable-by founder` por cada hallazgo restante, y `--outcome escalated --note
  "ask:<id>"`, cuyos ids tienen que existir en el registro. Una escalación que el founder no
  encuentra es un hallazgo tirado, no escalado.
- Por historia habla `sisaas receipt seal --status failed`: el primer FAIL imprime *"Correction 1
  of 1"*; el segundo, *"⛔ correction budget exhausted"* y `ask add` en vez de otro implementer.
  El recibo fallido se registra igual —negarse a registrar un fallo sólo escondería la cuenta de
  la que sale el mensaje— y un `inconclusive` no gasta la corrección.
- La mutación: **una** ronda de tests agregados; si los sobrevivientes siguen bajo el umbral, se
  escalan listados.

**Por qué decide el CLI y no el agente.** Los reviewers que elige el agente que quiere cerrar la
historia derivan hacia cero bajo presión; las rondas que no elige nadie derivan hacia el
infinito. una corrida de campo midió las dos (la primera es §143). Un plan impreso por el CLI y un rechazo a la
segunda ronda son el mecanismo; la prosa es la explicación. **Quién corrige:** la corrección
acotada es una de las cuatro excepciones en que el leader escribe código (`ss-leader`, "What I
NEVER do", (d)) — chica, la hace él; si no, un solo dispatch que lleva sólo los bloqueantes.

**En SiSaaS:** `cli/src/commands/review.ts` (`record`) · `cli/src/commands/receipt.ts` ·
`agents/ss-leader.md` (STEP 5, STEP 6, build-first STAGE 1) · `agents/ss-mutation.md`.

## 139. Sólo bloquea lo que el candidato causó

**La contradicción.** `ss-reviewer` decía, a más de cien líneas de distancia, *"Run the full test
suite"* y *"Never run the full suite"*; y *"NEVER approve if any test fails, even pre-existing"*
contra *"attribute by CONTENT and MTIME"*. Ninguna pareja se resuelve eligiendo una frase: en un
árbol que comparten cuatro agentes, el reviewer que no aprueba con ningún rojo no aprueba nunca,
y el que atribuye leyendo atribuye lo que le conviene. una corrida de campo lo midió el 2026-09-10, en una noche:
la primera corrida de un reviewer dio 21 fallas y 16 se evaporaron al repetirla (un vecino
reescribió un directorio a mitad de corrida: 55 `Cannot find module` fantasma), y otro estuvo
casi cuatro horas y fue detenido sin entregar informe.

**La regla, de RDD: bloquea un hallazgo severo que el candidato causó, y la causa se prueba, no se
argumenta.** El reviewer corre el mismo test **en la base**, en un worktree fuera del proyecto:

- rojo en la base, con la misma falla → `pre-existing`: un follow-up, nunca un FAIL de este
  candidato;
- verde en la base y rojo en `<head>` → del candidato, bloqueante (salvo que la atribución de
  commits lo ponga en otra historia: entonces es hallazgo de ésa);
- un test que el candidato agregó → suyo por definición;
- rojo en el árbol vivo y verde en un worktree de `<head>` → trabajo sin commitear de alguien:
  se anota, no es de esta revisión.

La suite completa deja de ser el instrumento: en un árbol compartido, su número no es un hecho.

**El ledger, y lo que el CLI no le cree.** Toda revisión escribe un `sisaas.review-ledger/v1`
—severidad, ruta, líneas, `cause` (`introduced | worsened | activated | pre-existing | unknown`),
afirmación, evidencia— y `sisaas review record` verifica la causa: `introduced`/`worsened` tienen
que caer adentro de un hunk **agregado** de `git diff -U0 -M <base> <head>` (lado head: `@@ -a,b
+c,d @@` cubre c..c+d-1; con `-M`, las líneas de un archivo renombrado se movieron, no se
introdujeron); `activated` necesita que la línea exista en head. La afirmación que falla se
degrada a `unknown` y se cuenta `unverified` — **y sigue bloqueando si es severa**: una
afirmación inverificable no se descarta sola. **Bloqueante** = `blocker|major` · causa distinta de
`pre-existing` · corroboración distinta de `suspect|contradiction` (§143). Lo preexistente queda
en `followups`, y un `--outcome findings` sin ningún bloqueante se rechaza nombrando `approved`.

**El hueco que queda, escrito.** `pre-existing` es lo único que excusa, y el CLI no puede
verificarlo por construcción: no corre tests. Lo sostienen la prosa —*"call a failure
pre-existing without having run it at the base"* está en el "What I NEVER do" del reviewer— y el
ledger, que guarda la evidencia para quien quiera re-correrla. Excusar no es borrar: lo
preexistente queda registrado y alguien lo ubica (otra historia, o un `ask`). Lo que cambia es
que un candidato deja de pagar, con rondas y FAILs, el estado del árbol que heredó.

**En SiSaaS:** `agents/ss-reviewer.md` (Step 4; "The ledger — every review writes one") ·
`cli/src/commands/review.ts` (`verifyLedger`) · `cli/src/lib/review-git.ts` (`diffAddedLines`).

## 140. El candidato se congela antes de revisarse

**La instancia.** una corrida de campo, 2026-08-27: el recibo de AUTH-01 selló **99 archivos en vez de ~36**.
Mientras se revisaba, otra historia aterrizó en el mismo árbol y el trabajo de una tercera estaba
sin trackear: el recibo midió lo que había en disco, no lo que la historia hizo. Un árbol que se
mueve se revisa como algo que nadie va a shippear.

**La regla, de RDD: el candidato es un rango de commits `base..head`, y nada más.** Lo que no
está commiteado no es parte de él; `sisaas review assess` lo avisa (*"N uncommitted file(s) are
not part of the candidate — commit first"*) sin rechazar. Para ejecutar algo contra el candidato
mientras el árbol vivo anda en otra cosa: un worktree del commit, fuera del proyecto, donde sus
globs de test no lo recojan.

**Dos bases que la prosa afirmaba y nada registraba.** `ss-reviewer` decía que el commit de
inicio de la historia *"is recorded when the story moved to in_progress"*: `story start` escribía
sólo `implementation_started_at`. Build-first mandaba revisar *"the whole diff since the
transition gate commit"*: ningún comando anotaba ese commit. Ahora `sisaas story start <id>`
registra `base_sha` en `specs/feature_list.json`, y `sisaas gate approve --phase transition`,
`state.transition_sha`. La base sale de `--base` → `review_boundary` (el head de la última porción
cerrada) → `transition_sha` → el merge-base con la rama por defecto, salteando uno igual a HEAD
(en un repo que trabaja sobre `main` el merge-base ES HEAD, y un rango vacío leería "nada
cambió"). Una porción abierta entra en la cadena: `review record` mide primero desde su base —la
corrección se mide contra lo que se abrió—, y `assess`/`status` la usan después del boundary,
o sea sólo mientras no cerró ninguna (la primera porción, abierta con un `--base` explícito,
todavía no tiene boundary). Y cuando no hay nada de donde medir —ni boundary ni `transition_sha`
ni rama por defecto—, la base se registra **una vez**: `sisaas review record --outcome baseline
--head <commit> --reason "…"` fija el boundary sólo si no existe (dc6c6fc); después se mueve sólo
cerrando porciones, o un baseline serviría para declarar punto de partida lo que nadie revisó.
Un sha registrado que ya no resuelve se **rechaza**, nunca se saltea: caer a la fuente
siguiente evaluaría en silencio otro rango que el que el registro dice revisado. Y
`check-spec-freeze` mandaba a cambiar el status a mano —salteando todo chequeo de `story start` y,
desde ahora, la base—: nombra `sisaas story start <id>`.

**El ledger ata la revisión al candidato.** Lleva `candidate.base/head` en shas completos, y
`review record` rechaza un ledger de otro rango: es evidencia sobre los bytes que leyó. Y el
último paso tenía el agujero más caro: **`--outcome approved` sin `--findings-file` aprobaba una
porción `high` con cero evidencia**, así que el leader podía cerrarla sin que corriera ningún
reviewer. Encontrado el mismo día, con 12 recorridos rojos antes del arreglo: aprobar exige el
ledger del reviewer —aunque sea `"findings": []`—, también al cerrar una corrección; una porción
pasiva se cierra `passive` y no `approved`, para que una palabra no signifique dos cosas en el
log. La prosa de `ss-leader` seguía nombrando la forma sin ledger (12ed01e): un mensaje que
nombra un comando que el CLI rechaza es peor que no nombrar ninguno.

**El worktree trae su trampa, medida.** El 2026-10-04, en git 2.45.1.windows.1, un `git worktree
remove` sin forzar siguió el junction de `node_modules` enlazado adentro y borró los archivos a
los que apuntaba. La prosa manda sacar el link con un `rm` plano antes de remover el worktree.

**Y desde ese mismo día, guardada (4290de1).** Medido una vez más antes de escribir la regla: el
comando sale 0 y deja vacío el destino del junction —el `node_modules` del checkout principal—.
Una regla en prosa no frena a un agente, así que `check-destructive-command` rechaza `git worktree
remove` cuando un link a profundidad ≤ 2 apunta **fuera** del worktree; los de pnpm apuntan
adentro y sólo alcanzan lo que la remoción borra igual, y rechazarlos rechazaría todo worktree de
pnpm. Node reporta un junction de `mklink /J` como symlink, así que una sola prueba cubre los dos.
Las salidas también se midieron —`rm <link>` en Git Bash y `cmd /c rmdir <link>` sacan sólo el
link; el `rmdir` de Git Bash se niega y el `Remove-Item` de PowerShell se detiene a preguntar— y
el rechazo nombra la de cada shell y el reintento. `check-guard-integrity` corre la secuencia
entera: rechazo por Bash, por PowerShell, con `--force` y con `git -C`; salida; destino intacto;
y el `remove` admitido sin el link.

**La escalación que se tragaba el trabajo nuevo (2026-10-04, revisión independiente R2).** Cuando
una "corrección" resultaba trabajo nuevo, el rechazo mandaba a `--outcome escalated --note …` sin
`--head`; seguido al pie de la letra, cerraba la porción en HEAD, el boundary saltaba por encima de
lo nuevo, y el trabajo `high` sin revisar desaparecía (`review status`: "nothing new since the
boundary"). Un congelamiento que el propio mensaje descongelaba. Ahora el mensaje nombra el cierre
en el head de la porción y `sisaas review assess --base <head de la porción>` para lo nuevo, y el
CLI es seguro solo: `escalated`/`declined` sin `--head` cierran en el head de la porción cuando lo
que sigue no es una corrección (dc6c6fc; 119/119 recorridos de revisión).

**En SiSaaS:** `cli/src/commands/story.ts` · `cli/src/commands/gate.ts` ·
`cli/src/commands/review.ts` (`resolveBase`, `requireCandidate`) · `hooks/check-spec-freeze.js` ·
`agents/ss-reviewer.md` (Startup, step 0) · `agents/ss-implementer.md`.

## 141. Un test que ya existía y se pone rojo no se edita

**La regla, tomada entera de `gentle-ai`.** Su relato de RDD (`the-organic-rdd-story.md`) cuenta
la segunda corrida de un mismo proyecto —mismo modelo, misma persona, mismas decisiones— con esas
decisiones ahora forzadas, entre ellas *"a failing existing test is never edited — you stop and
report"*. Esa regla sola atrapó **nueve premisas equivocadas**: nueve veces un agente iba a
arreglar algo, un test viejo se puso rojo, y el test tenía razón y el diagnóstico no. El test
preexistente es el único testigo del comportamiento viejo que nadie de esta historia escribió;
editarlo para que coincida con vos elimina el único desacuerdo de la sala.

**En SiSaaS, en tres momentos, porque el momento decide cuánto cuesta volver:**

- **Al implementar, la regla.** Un test que existía antes de tu trabajo y se pone rojo **nunca se
  edita, saltea, afloja ni borra** para pasar: parás y reportás. La excepción la escribe la spec
  —una fila MODIFY de `design.md` para ese archivo, con su razón— o, en build-first, el brief.
- **Al escribir, `hooks/warn-test-weakening.js`.** Compara el archivo contra HEAD y avisa si un
  test trackeado perdió aserciones o ganó un `.skip(`/`.only(`, nombrando el camino de vuelta
  (`git diff -- <ruta>`, el Edit). **Aviso, nunca bloqueo**: una spec puede cambiar a propósito
  lo que un test fija, y la escritura ya ocurrió — lo que elimina es el silencio. Y calla donde
  su frase sería falsa: un test nuevo no era preexistente, uno reforzado no se debilitó. Un aviso
  que miente se aprende a saltear (`check-marker-ids` lo aprendió ese mismo día, 339837f).
- **Al revisar, `tests_touched`.** `sisaas review assess` lista cada test que existía en la base
  y fue modificado o borrado —aserciones antes→después, skips agregados, borrado—; uno debilitado
  fuerza la revisión (`test_weakened`, tier al menos `medium`), y para el reviewer, debilitado sin
  razón en la spec es un hallazgo bloqueante con causa `introduced`. Qué es un test y qué es una
  aserción está duplicado a propósito entre `risk.ts` y el hook, que no tiene build: si cambia
  uno, cambia el otro, o reviewer e implementer discuten dos definiciones.

**Antes, probar que es tuyo — y la prosa mandaba a probarlo de una forma prohibida.** Un test que
también está rojo en tu base te precede. Para mostrarlo, `ss-implementer` indicaba `git stash push
-- <tus archivos>`, lo que AGT-09 hizo el 2026-09-10 y otros dos repitieron esa tarde. Desde
entonces `check-destructive-command.js` rechaza todo `git stash` salvo `list` y `show` —un stash
barrió una vez ~85 archivos sin commitear de un árbol compartido—, así que la instrucción era
**un callejón sin salida escrito por el propio harness**: el guard bloqueaba exactamente lo que
la prosa ordenaba, y el agente quedaba eligiendo cuál de los dos desobedecer. Ahora es un worktree
del `base_sha` (§140): lee un commit y no mueve el trabajo de nadie.

**En SiSaaS:** `agents/ss-implementer.md` ("A test that was green before you is never edited…") ·
`hooks/warn-test-weakening.js` (vía `hooks/post-write-dispatch.js`) · `cli/src/lib/risk.ts` ·
`agents/ss-reviewer.md` · `scripts/check-test-weakening.js` (21 casos, rojo primero; 8/8
mutantes).

## 142. Los secretos no se leen: se pregunta si están

**Lo que había: nada.** El 2026-10-04, `cat .env.local` dentro de un proyecto SiSaaS pasaba
`check-destructive-command`, `check-bash-write` e InsAIts con exit 0; y el barrido de secretos de
`ss-security` no nombraba herramienta, cuando el `grep -r` obvio no respeta `.gitignore`: el
escaneo que busca secretos los habría impreso. Leer un secreto copia su **valor** al transcript, a
cada resumen de compactación y a todo lo que se arme con ellos — y la pregunta real del agente,
*"¿está configurada esta key?"*, nunca necesita el valor.

Una restricción sobre la herramienta de lectura debe cubrir también las lecturas desde la terminal.

**El guard, `hooks/check-secret-read.js`, en dos niveles.** **Máquina, en cualquier repo:**
`~/.ssh` salvo lo público, `~/.aws/credentials`, el `hosts.yml` de gh, el `.credentials.json` de
Claude y los demás almacenes de credenciales; claves privadas en cualquier lado, **probadas por
contenido**; volcados del entorno (`env`, `printenv`, `export -p`). Es la única excepción
deliberada a la regla de `hooks.json` de que todo hook se auto-guarda con un `state.json`: una
credencial de la máquina no es asunto de ningún agente, en ningún repo. **Proyecto, sólo dentro
de uno SiSaaS:** `.env`/`.env.*` (salvo ejemplos y loaders de código), `credentials.json`,
`secrets.*`, cuentas de servicio (por contenido) y lo que no es código bajo `secrets/`.

Mira Read, Edit, Write, Grep, Bash y —desde 4290de1, §144— PowerShell, cada shell en su
dialecto (`Get-Content`/`gc`, `$env:` y `${env:NAME}`, `[IO.File]::ReadAllText`,
`[Environment]::GetEnvironmentVariable`): globs (`cat .env*` juzga cada match), redirecciones,
sustituciones, greps recursivos que barrerían un `.env.local`. **Angosto en escrituras, a
propósito:** crear un `.env.local` (`cp .env.example .env.local`, `vercel env pull`) pasa; sólo
sobrescribir o editar uno existente se rechaza; `git grep` y `rg` plano pasan. Un guard que
bloquea trabajo ordinario se apaga, y con él la mitad que importa.

**La salida que nombra: `sisaas keys check`.** `set`/`empty`/`absent` por fuente y por nombre; sin
nombres, sólo NOMBRES; nunca el valor, ni un prefijo, ni el largo; `--env` exige nombres; anda sin
`state.json`. Cada rechazo lo nombra, y los tests plantan strings únicos y verifican que ningún
fragmento aparezca en stdout ni en stderr.

**La llave es del founder.** `SISAAS_ALLOW_SECRET_READ=1` en el entorno del **hook**, puesto al
lanzar Claude Code; tipeado delante de un comando no hace nada, y el rechazo lo dice: leer un
secreto es justo lo que un agente no puede autorizarse a sí mismo (al revés que
`SISAAS_ALLOW_SHELL_WRITE=1`, que se lee del comando: generar código es legítimo, y el prefijo
visible es el registro). Falla abierto ante un evento ilegible, y **cerrado** si algo tira después
de reconocer un secreto.

**Lo que no ve, escrito en su cabecera:** un script que lee el secreto adentro (`node seed.js`),
una ruta en una variable (`cat "$F"`), `git show <rev>:.env` (un secreto ya commiteado, ya
expuesto); y un `Grep` sobre un directorio sin glob depende de que ripgrep saltee ocultos e
ignorados. Sube el costo de la lectura accidental, que es la que ocurre. No es un sandbox.

**En SiSaaS:** `hooks/check-secret-read.js` · `cli/src/commands/keys.ts` · `hooks/hooks.json` ·
`agents/ss-security.md` · `scripts/check-secret-read.js` (146 casos al nacer, 191 desde
4290de1; 25/25 mutantes) · `scripts/check-keys-check.js` (28 casos, 10/10).

## 143. Dos jueces ciegos, sólo donde el riesgo lo paga

**La instancia.** una corrida de campo, 2026-09-15: el orquestador cerró cinco historias seguidas haciendo de
leader, implementer y revisor a la vez. Sus recibos traían afirmaciones muestreadas ejecutando, y
eran **todas ciertas**. Tres revisores en sesión limpia encontraron defectos reales en las cinco
—entre ellos un bypass de seguridad que el propio orquestador había instalado en tres lugares, y
que uno de ellos probó contra el commit anterior para mostrar que era regresión suya—. *"Quien
selló eligió las afirmaciones que su propio trabajo ya había producido."* **No se puede muestrear
lo que no se te ocurrió mirar**: la muestra sale del mismo modelo mental que hizo el trabajo, y lo
único que cambia el modelo mental es otro revisor que no vio al primero.

**El disparador lo decide el CLI: `sisaas review assess` pone `plan.dual: true` sólo para un candidato `high` bajo el
perfil `strict` (o `strict*`). El protocolo vive en `ss-leader` ("Dual blind review"):

1. Dos dispatches de `ss-reviewer` en modo juez, "judge A" y "judge B", sobre el MISMO candidato
   congelado y el mismo brief. **En fila** —un agente pesado a la vez en esta máquina— y al
   segundo nunca se le da, se le menciona ni se le apunta el ledger del primero. Cada uno escribe
   el suyo y se detiene: no arregla, no sella, no registra.
2. El leader los fusiona en UN ledger (`"reviewer": "merged"`) y le pone `corroboration` a cada
   hallazgo: lo reportan los dos → `confirmed`, y rigen las reglas de bloqueo (§139); uno solo →
   `suspect`; se contradicen en el mismo punto → `contradiction`.
3. La única corrección (§138) arregla sólo lo confirmado y bloqueante; un juez re-revisa el delta.

**Lo sospechado no lo decide un agente.** `suspect` y `contradiction` nunca bloquean ni se
auto-arreglan: `review record` los cuenta como `for_founder`, y llegan al founder en la ronda de
preguntas del cierre (por historia, como `sisaas ask add … --closable-by founder`). Un desacuerdo
entre jueces es información; desempatarlo con un tercer agente sería volver a muestrear desde el
mismo lugar.

**Por qué no siempre.** Dos revisiones completas cuestan el doble, y acá además el doble de
reloj, porque van en fila. El costo se paga donde se juntan dos cosas que ninguna alcanza sola:
**evidencia** —el diff salió `high` (§137)— y **elección** —el founder eligió `strict`, que es
pagar por rigor—. Un `high` bajo `fast` recibe un reviewer con foco (y pase de seguridad si la
señal lo pide); un `strict` sin riesgo no paga dos jueces por un cambio de copy.

**Lo que se verificó y lo que no.** Ejecutado el 2026-10-04: el mismo diff `high` da `dual: true`
bajo `strict` y `false` bajo `fast`, y un hallazgo `major` marcado `suspect` no bloquea y queda
contado. La ceguera no la puede verificar el CLI: que el juez B no abra el ledger de A es prosa
(el "What I NEVER do" del reviewer, y *judge A ↔ judge B: nothing* en la tabla de aristas de
`ss-leader`). Y el protocolo todavía no corrió sobre una porción real.

**En SiSaaS:** `agents/ss-leader.md` ("Dual blind review", "Typed edges") ·
`agents/ss-reviewer.md` (`judge A` / `judge B`) · `cli/src/lib/risk.ts` (`planFor`) ·
`cli/src/commands/review.ts`.

## 144. Un guard atado al nombre de la herramienta tiene un bypass de una palabra

**La instancia.** 2026-10-04, ola 2b del Sprint 23. En Windows —donde corre cada run de SiSaaS—
Claude Code ofrece una herramienta `PowerShell` al lado de `Bash`, con el mismo campo `command`.
Los cuatro guards de shell se registraban con matcher `Bash`, y varios abrían con `if (tool !==
'Bash') exit 0`; el monitor de InsAIts y la liberación del lock del governor, igual. Ninguno veía
nada que llegara por PowerShell. Antes → después, en exit de eventos fabricados (Bash/PowerShell):

- destructivo, `rm -rf src` contra `Remove-Item -Recurse -Force src`: 2/0 → 2/2;
- `git reset --hard`, el mismo texto en las dos herramientas: 2/0 → 2/2;
- escritura por shell, `echo x > src/page.tsx` contra `Set-Content src/page.tsx 'x'`: 2/0 → 2/2;
- el governor con el lock tomado, `npm test`: 2/0 → 2/2;
- lectura de secretos, `cat .env.local` contra `Get-Content .env.local`: 2/0 → 2/2.

(La primera, la segunda y la última se re-ejecutaron para escribir esto, sobre los hooks
commiteados antes y después de 4290de1; las otras dos son la medición del commit.)

**Es la regla de §124, un nivel más arriba.** §124 escribió *"una guarda sobre un artefacto se
resuelve desde el artefacto"* y nombró la falla: un control que decide con el estado del proceso
—el directorio, el entorno, *quién invoca*— hereda un bypass que nadie escribió. El nombre de la
herramienta es exactamente *quién invoca*. Los runs ya lo habían destilado en memoria sin llevarlo
a doctrina —*un guard atado al texto está atado al nombre*: en una corrida de campo, UI-13 se venció renombrando
una variable; en el proyecto de prueba, `trace` reconocía una anotación por su deletreo exacto
(69b7b28)—, y acá tomó su
forma más barata: **el bypass es una palabra, y el agente ni siquiera tiene que buscarlo**. La
herramienta alternativa se la ofrece Claude Code, y en Windows es la natural. Como en §124, no
hace falta mala fe.

**Sumar el nombre no alcanzó.** La ola anterior dejó escrito que bastaba con agregar la
herramienta al matcher; se midió, y alcanzó para 25 de 32 formas. El resto era el dialecto. Leído
como Bash, `cd "C:\proj\"; Get-Content .env.local` deja que `\"` se trague la lectura
dentro de la ruta —un bypass—, y `if ($env:KEY)` se lee como imprimir la key —un rechazo falso
de una pregunta de presencia—. Por eso cada guard **lee PowerShell como PowerShell**: cmdlets y
alias, parámetros ligados por nombre aunque vengan abreviados (`-Dest`), here-strings, `$env:` y
`${env:NAME}`, `[IO.File]::*`, `[Environment]::GetEnvironmentVariable`; ahí la barra invertida no
escapa nada, escapa el backtick. Y lo que se le contesta a PowerShell se escribe en PowerShell: la
escotilla de escritura es `$env:SISAAS_ALLOW_SHELL_WRITE=1; …`, porque un prefijo `VAR=1` no es
sintaxis de PowerShell, y una instrucción que no se puede tipear es peor que ninguna.

**Lo que pasaba también por Bash.** De paso cayeron huecos que nada tenían que ver con
PowerShell: `git -C <dir> reset --hard`, un comando git partido con continuación de línea,
`rm -r -f` y `cmd //c "rd /s /q"` salían 0 dentro de un proyecto (re-ejecutados: 0 → 2).

**Ahora es un check, no un recuerdo.** `check-hooks-wiring` rechaza, en los dos registros, todo
matcher que vea `Bash` y no `PowerShell`. **Y el techo, escrito:** quedan sin cubrir el borrado
por pipeline (`gci -r | Remove-Item -Force`), `cmd /c copy`, `Rename-Item` y `New-Object
IO.StreamWriter`; el arreglo trajo un falso positivo —la línea de un heredoc de Bash que empieza
con un cmdlet completo se lee como comando—; y ninguna sesión viva corrió la herramienta
PowerShell a través del plugin instalado: la prueba son eventos fabricados y el regex del
matcher. La clase no está agotada (PENDING).

**En SiSaaS:** `hooks/hooks.json` y `template/.claude/settings.json` (matchers `Bash|PowerShell`) ·
`hooks/check-destructive-command.js` · `hooks/check-bash-write.js` · `hooks/check-heavy-command.js`
· `hooks/check-secret-read.js` · `scripts/check-hooks-wiring.js` · `scripts/check-guard-integrity.js`
(57 fallas → 171 guards; mutantes 40/40).

## 145. Un escape tipeado puede llegar al archivo como el carácter que nombra

**La clase ya tenía un caso.** 2026-08-28, el proyecto de prueba, INTAKE-01: un `\u0000` tipeado en
un parámetro de Edit/Write llegó al archivo como un byte NUL **literal**. El archivo compila, el
diff se ve normal, y `grep` lo reclasifica en silencio como binario. Pasó dos veces en la misma
historia —la segunda, dentro de la oración de `progress/current.md` que describía la primera— y
el reviewer lo encontró en el offset 88288. De ahí `check-nul-bytes`. §128 es el mismo mecanismo
en otra capa: un heredoc de Python no-raw convirtió `\b` en un backspace, y un regex dejó de
matchear sin que nada se viera.

**El 2026-10-04 la clase resultó un carácter más ancha.** Dos agentes del sprint escribieron
`\uFEFF` en un regex —en la ola 1, y en `cli/src/commands/keys.ts` en la 2a— y la herramienta
lo decodificó en un BOM literal; los dos se notaron de casualidad. El barrido del repo encontró
**tres más ya commiteados**, dos en `cli/src/lib/facts.ts` y uno en
`scripts/check-checklist-coverage.js`, reemplazados por una comparación por código:
`charCodeAt(0) === 0xFEFF`. Y esta misma pasada de doctrina lo pisó: el script que buscaba
invisibles en las líneas agregadas, tipeado dentro de un comando de Bash, recibió sus propios
escapes ya decodificados, y un U+2028 literal le partió el regex.

**Qué sobrevive, medido escribiendo cada forma una vez por la herramienta:** sólo el escape de
cuatro dígitos (`\uFEFF`, `\u200B`) llega decodificado. La forma con llaves (`\u{FEFF}`,
que en un regex de JS exige la bandera `u`), `String.fromCharCode(0xFEFF)` y una barra invertida
doble llegan como se tipearon. La regla es la que el detector de NUL ya seguía: **un carácter
invisible se compara por su código, nunca por un escape escrito a través de la herramienta** — y
un detector de invisibles se escribe sin ninguno, porque un escape tipeado en él sería el defecto
que detecta. (Esta sección se escribió así: cada barra invertida de arriba la puso un script.)

**Lo que ahora se atrapa al escribir:** U+FEFF en cualquier lugar salvo el offset 0; los de ancho
cero (U+200B, U+200C, U+200D, U+2060); los controles bidi (U+202A–U+202E, U+2066–U+2069 — la
clase *trojan source*, donde lo que el reviewer lee no es lo que el compilador corre); y U+00A0
en un archivo de código, que en la prosa de markdown es legítimo. Cada hallazgo sale con
archivo:línea:columna, el código y las formas que sobreviven; `scripts/check-nul-bytes.js` pasó
de 18 a 36 casos.

**Por qué es la misma clase que el NUL.** El defecto no está ni en el agente ni en el archivo:
está en una capa intermedia que interpreta lo que el agente escribe y produce algo que ningún
paso de lectura ve —ni el editor, ni `grep`, ni el diff—. La defensa es la que §128 dejó: no
leer, medir el código de cada carácter, con un caso plantado que tiene que fallar.

**En SiSaaS:** `hooks/check-nul-bytes.js` (vía `hooks/post-write-dispatch.js`) ·
`scripts/check-nul-bytes.js` · `cli/src/lib/facts.ts` · `cli/src/commands/keys.ts`.

## 146. Un mensaje sólo puede nombrar un comando si correrlo resuelve el bloqueo

**La regla.** Un rechazo debe nombrar una acción que resuelva el bloqueo. Una acción
que sólo explica el estado se etiqueta como diagnóstico.

**Tres mecanismos, porque cada uno prueba una cosa distinta** (adoptados el 2026-10-04):

- **Que el rechazo nombre algo** — `scripts/check-refusals.js`, un ratchet sobre el AST de
  `hooks/*.js` y `cli/src/**/*.ts`, no sobre regex: un `process.exit(2)` adentro de un string no
  es un sitio. Cada sitio que rechaza nombra un comando `sisaas` que existe, una herramienta o un
  programa (en banda); o una acción humana; o lleva `// refusal:by-design <forma>: <razón>`, con
  tres formas (`operator-knowledge`, `world-action`, `human-authority`); o no nombra nada (fuera de
  banda). Los fuera de banda del día quedaron congelados en `scripts/refusals-baseline.txt`, que
  sólo achica; un sitio nuevo sin salida falla, y una marca mal formada o contradictoria es error y
  no se puede congelar.
- **Que lo nombrado exista tal como está escrito** — `scripts/check-named-commands.js` lee cada
  `sisaas <cmd> <sub> --flag` de hooks, CLI, agentes, skills, procesos y README, y se lo pregunta
  al CLI compilado.
- **Que correrlo resuelva** — `scripts/check-refusal-journeys.js`: bloqueado → la salida
  **extraída del texto del mensaje**, nunca retipeada en el test (un recorrido que corre su propia
  idea del comando no prueba nada del mensaje) → la misma acción, que ahora pasa.

**El descubrimiento que casi lo vacía.** La primera versión del barrido preguntaba lo obvio:
¿`sisaas <cmd> <sub> --help` sale 0? Se midió antes de confiar: `sisaas nope --help` sale 0 con
la ayuda general, y `sisaas ask nope --help` sale 0 con la del grupo. commander contesta `--help`
antes de resolver el comando, así que el exit code habría aprobado cada nombre jamás escrito. Lo
que se lee es la línea `Usage:`, que nombra el comando para el que es la ayuda; y un grupo pelado
(`sisaas ask`) es violación, porque imprime la ayuda y sale 1.

**Lo que encontraron las primeras corridas.** 205 sitios de rechazo: 99 con salida, 4 humanos, 11
por diseño, 1 propagación y 90 fuera de banda, todos en `cli/src` (los hooks quedaron en cero; ocho
mensajes del CLI se arreglaron de paso). 50 violaciones de nombre reales sobre 53: el README
documentaba `sisaas facts register`, que nunca existió (es `facts set`); el bloque compartido de
18 agentes mandaba a registrar con un `sisaas ask` pelado (→ `ask add`); `facts` sin `set` en
seis agentes y en `ss-viability`; `tweak` sin `start` en `ss-leader`. Dos callejones reales, rojos
en los recorridos antes del arreglo: `check-spec-freeze` leía sólo la forma `{ stories }` de
`feature_list.json`, así que con la lista pelada `sisaas story start` "resolvía" y la misma
escritura se volvía a rechazar —una salida que llevaba de vuelta adentro—; y `readState` mandaba
a un proyecto v2 a `git checkout -- state.json`, cuando el archivo es `.sisaas/state.json`. Y un
tercer `git stash`: el governor de comandos pesados mandaba a stashear para confirmar una
atribución, que el guard destructivo rechaza — el callejón de §141, en un tercer lugar.

**Los números, y lo que no prueba.** 12 recorridos: 11 en banda, 1 fuera de banda, 0 callejones.
El ratchet tiene techo 90 y piso de 143 sitios —ver de golpe una fracción de lo que se veía es un
walk roto, no un repo limpio—, un self-test con 12 fixtures y 18/18 mutantes que fallan por la
razón correcta. Sus cabeceras dicen el resto: un rechazo armado con varias ramas se juzga como un
solo mensaje (una rama con salida aprueba a todas); el texto que llega de helpers de otro archivo
no se sigue; el exit dinámico del wrapper de InsAIts no se cuenta. Que un comando exista no prueba
que ayude: eso sólo lo prueba un recorrido, caso por caso. Quedan 90 rechazos por quemar, y la
salida de `frozen_paths` es una edición humana de `state.json`, sin comando (PENDING).

**En SiSaaS:** `scripts/check-refusals.js` · `scripts/refusals-baseline.txt` ·
`scripts/check-named-commands.js` · `scripts/lib/cli-surface.js` ·
`scripts/check-refusal-journeys.js` · `scripts/fixtures/refusals/`.

## 147. Cuatro estados para el humano

`gentle-ai` le muestra al usuario cuatro estados públicos —Working · Checking · Ready · Needs your
decision— y nunca lentes, hashes ni transiciones. `sisaas status` imprimía fase, gates, preguntas
abiertas y costo: todo cierto, y nada que dijera **qué hacer ahora**. Desde c43969c abre con
`● <Estado> — <por qué>` y `Next: <el comando exacto>`; `--json` da `{ state, why, next, phase,
stories, review }`. La decisión es pura (`cli/src/lib/next-step.ts`), primera regla que aplica:
**Needs your decision** — una pregunta del founder sin posición que bloquea la gate a mano, `rigor:
reduced` en el cruce, el CLOSE de build-first, o una gate de firma humana lista; **Checking** —
`testing`/`security` sin terminar, una porción abierta, una revisión vencida en `boundary..HEAD`
(sólo build-first), una evaluación que falló; **Ready** — modo auto, gate no-piso, lista
(`… --by-agent`); **Working** — lo demás, con su comando (`gate review`, `ask work`, `story list`,
`review status`).

**La lista se decide con las funciones de `gate approve`, no con una copia.** El escaneo de
marcadores, el score de viabilidad y la lectura de preparación se extrajeron de `gate.ts` y se
comparten; la salida de `gate approve` quedó byte a byte igual en 9 de 9 casos, la de `review
status` en 16 de 16. Y `status` es **más estricto** que `approve`: nunca dice "Ready" sobre
criterios que nadie evaluó (☐) ni con un output declarado que no está en disco. Un "Ready" que
después rechaza la firma es §146 desde el otro lado: un estado que nombra una salida que no resuelve.

**Tres afirmaciones falsas que `status` hacía, o que se hacían de él:** comentarios en `state.ts` y
`tweak.ts` decían que mostraba las historias, los recibos y el carril directo —no mostraba ninguno—,
y `founderQuestions` contaba como preguntas al founder los asks `harness`/`post_build` ("3
unanswered questions" que nadie más que el harness podía cerrar).

**Verificado ejecutando:** rojo en 41 de 54 contra el build anterior; 169 casos finales, y cada
`Next:` impreso se CORRIÓ en su fixture hasta resolver; 25/25 mutantes. En un `init` fresco:
`● Working — preflight is not ready to sign: nothing is ticked in the preflight section (8 item(s))`
/ `Next: sisaas gate review --phase preflight`. Los huecos (una gate devuelta nunca sale lista, una
pregunta que bloquea una gate posterior no encabeza, per-story no evalúa `boundary..HEAD`) están en
PENDING.

**En SiSaaS:** `cli/src/lib/next-step.ts` · `cli/src/commands/status.ts` · `cli/src/commands/gate.ts`
· `scripts/check-status-states.js`.

## 148. El agente real, el razonamiento guionado

Cada hook se probaba con un evento JSON fabricado por stdin: eso prueba la lógica del script, y
**nunca** la cadena donde vive — que Claude Code cargue `hooks/hooks.json` del plugin, matchee la
herramienta, corra el hook, respete el exit 2 y le devuelva el mensaje al modelo. `check-hooks-wiring`
lee el registro; nada lo había ejecutado. `gentle-ai` cerró ese hueco con un banco que **mantiene
real al agente y reemplaza sólo su razonamiento**, y eso se adoptó (9894d51).

**El mecanismo.** `scripts/e2e/fake-anthropic.js` hace de API del modelo en 127.0.0.1 y responde
una secuencia guionada de turnos; el binario `claude` instalado (2.1.289, fijado en CI) hace de sí
mismo: `claude -p … --plugin-dir <repo> --output-format stream-json --include-hook-events
--permission-mode bypassPermissions --no-session-persistence --strict-mcp-config`. **Aislado:**
`CLAUDE_CONFIG_DIR`/`HOME`/`USERPROFILE` en un temporal —el `~/.claude` del usuario, con sus
plugins, MCPs, memoria y credenciales, nunca carga—, todo `ANTHROPIC_*`/`CLAUDE*` quitado, y los
proxies apuntados al servidor falso, que registra cualquier intento de salir: ninguno. Cero tokens.

**Lo que probó, cada recorrido con un control sin hooks que muestra que la aserción puede
fallar:** el Transition Gate bloquea un Write guionado y el siguiente request lleva el
`tool_result` con `is_error` y "TRANSITION GATE"; una escritura de docs pasa; un Read de
`.env.local` se rechaza y el valor plantado aparece en **cero** cuerpos, URLs y headers de request;
`git -C … reset --hard` se rechaza; `Remove-Item -Recurse -Force src` por PowerShell se rechaza
(en 2.1.289 esa herramienta es opt-in: `CLAUDE_CODE_USE_POWERSHELL_TOOL=1` — la nota de §144 vale
para sesiones que la activaron). Claude Code hizo un solo tipo de llamada, `POST
/v1/messages?beta=true`: 18 en 9 sesiones. 3/3 corridas de ~22 s; 5/5 mutantes.

**Lo que encontró, que ningún evento fabricado podía ver: cada hook corre dos veces.** En un
proyecto hecho por `sisaas init`, una vez desde el plugin y otra desde el `.claude/settings.json`
del proyecto; las dos salen 2 y el modelo ve la que termine primero —la ruta del plugin en una
corrida, la del proyecto en la siguiente—. Reportado, no arreglado (PENDING): decidir cuál copia
manda es un cambio de diseño. Y Claude Code registra como desconocidas las claves `_doc`/`_note` de
`hooks.json` (inofensivo).

**En SiSaaS:** `scripts/check-e2e-claude.js` · `scripts/e2e/fake-anthropic.js` · `hooks/hooks.json`
· `template/.claude/settings.json`.

## 149. Un hook corre una vez, y la copia del proyecto manda

El E2E de §148 midió lo que ningún evento fabricado podía ver: en un proyecto de `sisaas init`,
cada hook corría **dos veces** —desde el plugin y desde el `.claude/settings.json` del proyecto—,
las dos rechazaban, y el modelo leía la que terminara primero. El doble de procesos por llamada, dos
textos compitiendo, y dos versiones del mismo guard decidiendo lo mismo el día que divergieran.

**La decisión (377ab58): manda la copia del PROYECTO.** Viaja con el repo, funciona sin el plugin,
y es lo que reciben el CI y un compañero. La del plugin **difería** —salía 0 sin decir nada— si
el proyecto registraba un archivo del mismo nombre en `.claude/hooks/`, para el mismo evento, con un
matcher que cubre la herramienta de ESTA llamada, y ese archivo existe. Todo lo demás —fuera de un
proyecto, un proyecto sin registro propio, un settings que no parsea, un matcher ilegible— hace que
el plugin actúe como antes: la duda cae del lado de correr dos veces, nunca del de no correr. Por
eso un proyecto viejo con matcher sólo-`Bash` sigue protegido por el plugin para PowerShell y
Monitor, y el nivel máquina del guard de secretos sigue disparando fuera de todo proyecto (ahí sólo
existe la copia del plugin). El E2E pasó de "cada hook corrió dos veces" a 8/8 sesiones con cada
hook una vez, y todos los recorridos siguen bloqueando.

**Corregido el mismo día (7e08d44): esa regla era un agujero.** La revisión adversarial R4 mostró
que el plugin cedía el paso a cualquier archivo con el nombre correcto: reemplazar la copia del
proyecto por `process.exit(0)`, falsear el comando en `settings.json`, o sólo tener un proyecto
anterior al sprint (su copia vieja no conocía las reglas nuevas) apagaba el guard entero. **Ceder el
paso a una copia es confiar en lo que el agente puede reescribir.** Ahora el plugin difiere SÓLO si
la copia del proyecto es idéntica byte a byte a la suya —sha256, junto con su `lib/`— y la registra
el comando canónico; cualquier diferencia, y corren las dos: un doble disparo es aceptable, un
agujero no. `session-start` avisa `sisaas upgrade` cuando las copias difieren. Y los archivos que
controlan al harness —`.claude/hooks/**`, `.claude/settings*.json` y los campos de guarda de
`state.json` (`frozen_paths`, `gates`, `review_*`, …)— se rechazan a la escritura del agente, por
herramienta y por shell, nombrando el comando dueño de cada uno.

**El límite, dicho.** El plugin no puede ver si Claude Code **cargó** los settings del proyecto. Una
sesión lanzada con `--setting-sources user`, o un workspace cuyo aviso de confianza se rechazó,
saltea los hooks del proyecto — y el plugin, al encontrar una copia idéntica registrada, difiere a
una copia que no corre. Queda en PENDING. La deriva entre copias la reportan `sisaas doctor` y `story start`; diferir
hace que ese reporte importe más, no menos.

**En SiSaaS:** `hooks/lib/defer-to-project.js` · `hooks/README.md` (las notas que estaban en
`hooks.json` como `_doc`/`_note`, claves que Claude Code reportaba como desconocidas) ·
`scripts/check-hooks-wiring.js` · `scripts/check-e2e-claude.js`.

## 150. Calibrar contra lo que pasó: 104 rangos reales

§137 dejó la calibración abierta. El 2026-10-05 se corrió `sisaas review assess`, en sólo lectura,
sobre las historias del proyecto de prueba y una corrida de campo: **104 rangos y 863 commits sueltos**, sin tocar el
estado de esos repos.

**El hallazgo principal: a tamaño de historia, el tier satura.** 95 de 104 rangos salieron `high` y
103 vencían. No es un defecto: un rango de historia casi siempre toca algo caliente. A ese tamaño lo
que se calibra es el **plan** —qué señales van al foco, si se manda la pasada de seguridad—, y ahí
30 de 95 rangos traían una señal falsa en el foco.

**Falsos altos:** un comentario que decía que el sink *no* se usa ("no dangerouslySetInnerHTML");
`migration` como término de negocio; tokens de ruta en docs de spec pasivos (`specs/AUTH-01/…`)
y en archivos de test; markdown operativo por la palabra "agent" en el nombre de una postulación.
**Omisiones reales:** 12 de 36 commits que AGREGABAN una ruta de API salían `medium`; Supabase
Storage (aislamiento de objetos entre tenants), los adaptadores de Anthropic y el CSP, también. Y la
más fina: **Next 16 renombró `middleware.ts` a `proxy.ts`** — el archivo que es la frontera de auth
del proyecto de prueba. El token `middleware` se había puesto para ese archivo, y ya no lo veía: los tres
commits que lo tocaron salieron altos sólo por archivos vecinos.

**Adoptado (fa4e9b4), P1–P8:** comentarios fuera del escaneo de sinks y procesos (el de secretos
sigue leyendo el texto crudo); una ruta de API o un `'use server'` AGREGADOS son `high`
(`entry_point`); tokens `proxy` (sólo como nombre de archivo), `storage`/`bucket`, `csp`, `invite`,
`anthropic`/`openai`/`embedding`; `migration` sólo como directorio o en `.sql`; un doc pasivo no
dispara por tokens; un hot path sólo en tests es `medium` (y vence igual si se debilita algo); los
evals cuentan como tests; el markdown operativo, por directorio. **Lo rechazado, con su número:**
`upload`, `model`, `agent`, `route`, `cron`, `private`, `keys` — cada uno disparaba en 5 a 54 commits
benignos. Para eso está `risk-paths.json`, que ninguno de los dos runs declaró nunca: P9 manda a
`architecture` a sembrarlo con los directorios de IA y de autorización. Los 12 movimientos que la
calibración predijo, en la dirección predicha.

**En SiSaaS:** `cli/src/lib/risk.ts` · `scripts/check-review-assess.js` · `agents/ss-architecture.md`.

## 151. Cero rechazos sin salida

§146 congeló 90 rechazos del CLI que no nombraban salida, en una baseline que sólo podía achicar.
**El 2026-10-05 la baseline quedó vacía y su techo en 0** (7cb2d01): 86 mensajes pasaron a nombrar el
comando, el listado o la herramienta que los resuelve, sin cambiar lo que dicen; cuatro guardas
"Unknown gate" que nunca podían disparar se borraron. El analizador no se tocó: 211 sitios, 196 en
banda, 3 humanos, 11 por diseño, 1 propagación, **0 fuera de banda**.

**El último fuera de banda era humano, y siguió siéndolo.** La salida de `frozen_paths` era editar
`state.json` a mano. Ahora es `sisaas freeze add|remove|list`, y `remove` es **del founder**: el guard
destructivo se lo frena a un agente por Bash, PowerShell y Monitor, nombrando "the founder runs it in
their own terminal"; un agente puede congelar (`add`), nunca descongelar. Es la salida que PENDING
proponía, con su tensión resuelta del lado del guard: el CLI no distingue quién lo corre, el hook
sí. 14/14 recorridos con salida, 0 callejones. (R4 encontró la puerta de al lado: un Edit directo de
`state.json` descongelaba igual. Desde 7e08d44 los campos de guarda de `state.json` se rechazan a la
escritura del agente — §149 —, y también la escritura por shell dentro de un path congelado y los
wrappers de `freeze remove`.)

**En SiSaaS:** `cli/src/commands/freeze.ts` · `hooks/check-destructive-command.js` ·
`scripts/check-refusals.js` (`BASELINE_CEILING = 0`) · `scripts/check-refusal-journeys.js`.

## 152. El registro de una revisión no se reescribe sin que se note

Un ledger aprobaba una porción (§140), y nada impedía cambiarlo después; `state.json` registraba qué
se revisó, y un `git checkout` que lo retrocediera borraba ese registro sin rastro. Dos defensas
(fa4e9b4):

- **El hash del ledger.** `review record` guarda el sha256 de los bytes que leyó; `review status` (y
  `sisaas status`) marcan un ledger registrado que falta o cuyo hash cambió.
- **Un log que un checkout no retrocede.** Cada registro se espeja, append-only, en
  `.sisaas/review-log.jsonl`, gitignored a propósito: `state.json` se commitea y el espejo no, así que
  si un checkout retrocede el estado, `review status` nombra lo que el log tiene y el estado perdió.
  **Y nada más (285fee2):** la primera versión dejaba que `assess` diera por revisado un rango que el
  espejo marcaba cerrado, y la revisión adversarial R4 escribió una línea falsa en ese archivo
  —gitignored, sin hash, escribible por el agente— y un rango de auth sin revisar salió
  `already_reviewed`. Ahora el espejo no cierra nada: avisa un posible retroceso y dice que no
  está autenticado.

**La frontera que queda, escrita.** Un ledger se puede fabricar **antes** de registrarse: el hash prueba
que no cambió después, no que un reviewer lo escribió. Y quien puede escribir `state.json` puede
escribir el espejo. Lo que estas defensas cierran es el accidente y el retoque posterior; la
autoría sigue descansando en el protocolo —un reviewer en sesión limpia— y en el recibo que el CI
verifica (§104).

**En SiSaaS:** `cli/src/commands/review.ts` · `cli/src/lib/state.ts` · `scripts/check-review-assess.js`.

## 153. La memoria se busca donde se escribió

`ss-memory.js --text` puntuaba las palabras sólo contra `what`. Pero el escritor —`ss-learn-capture.js`,
el único: `learning.ts` lo lanza y no escribe— guarda los bloqueos de la fase 11 y los incidentes de
deploy en `content`, y los hallazgos de seguridad en `findings`. Tres de los cinco eventos que la
memoria existe para recordar eran **inencontrables por texto**, y nada lo notaba: una búsqueda vacía
no distingue "no hay lección" de "no la buscaste donde está". Lo encontró la re-comparación con
engram (2026-11-17), que proyecta todos los campos narrativos en su búsqueda compacta.

**La regla:** los campos que lee un buscador se derivan de lo que escriben sus productores, no de
lo que el buscador supone. El tope de 5 puntos sigue siendo por observación: una palabra cuenta una
vez aunque aparezca en tres campos.

**En SiSaaS:** `scripts/ss-memory.js` · `scripts/check-ss-memory.js` (una observación por forma de
evento, 4/8 → 8/8, rojo primero).

## 154. Un almacén global se sanea al escribir — y si el saneador falla, se descarta

`~/.claude/ss-learning/observations.jsonl` junta texto copiado de archivos de **todos** los
proyectos —correcciones, bloqueos, incidentes y hallazgos de auditoría, que citan justo el secreto
que encontraron— y nada lo saneaba. `check-secret-read` (§142) cierra la *lectura* hacia la
conversación; éste es el otro borde, la *persistencia*. Origen: engram v3.7.1 (#2361).

- **Un solo punto de escritura, saneado ahí.** `appendObs()` redacta cada string: formas de
  credencial → `[REDACTED:<tipo>]`, bloques `<private>` fuera, el texto alrededor intacto para que
  la lección siga legible. Un check falla si aparece otro escritor del almacén.
- **Si el saneador falla, el campo de texto se descarta; no se escribe crudo.** Escribir crudo al
  fallar haría que "el saneador se rompió" sea idéntico a "no hay saneador", y esos campos son
  exactamente donde viaja un secreto. Los campos estructurales (`ts`, `pid`, `event`) se conservan
  tal cual: la primera versión los pasaba también por el saneador ausente y dejaba una observación
  sin fecha ni proyecto (corregido en la integración).
- **Una lista de formas, no dos (§69).** La lista vivía en `check-mcp-secrets.js`; ahora es
  `hooks/lib/secret-shapes.js`, y `copy-template` genera su copia en `.sisaas/scripts/lib/`. La copia
  mínima que queda en `cli/src/lib/risk.ts` (el bundle TypeScript no puede requerir `hooks/`, y ahí
  se *detecta* en un diff, no se redacta) está declarada en el check con su razón; una copia nueva
  lo hace fallar.

**El límite, escrito:** la lista es un piso. Una contraseña humana en prosa o un token corto sin
prefijo ni nombre al lado no se reconoce, y lo ya escrito no se limpia retroactivamente.

**En SiSaaS:** `hooks/ss-learn-capture.js` · `hooks/lib/secret-shapes.js` ·
`scripts/check-learning-redaction.js` (14 fallos → 0, rojo primero).

## 155. Un conflicto sin resolver no entra

Ningún mecanismo de SiSaaS miraba si un commit agregaba `<<<<<<<` / `=======` / `>>>>>>>`: un merge
mal cerrado pasaba los tests que no tocaban ese archivo, y `check-nul-bytes` mira otra cosa.
Origen: gentle-shell v4.8.0 (`lib/delivery-conflict-markers.ts`).

- **Donde actúa, dos veces.** En el pre-commit del proyecto (el índice, en toda rama —incluso antes
  de que exista `state.json`) y en el CI del proyecto y del harness (el rango del PR o del push). El
  hook se saltea con `--no-verify`; el CI no.
- **El juego completo, en líneas agregadas del mismo archivo.** Un marcador suelto en prosa no
  bloquea. Los ejemplos dentro de un bloque de código markdown *cerrado* no cuentan —documentar un
  conflicto no es tener uno—; uno sin cerrar no exime.
- **Falla abierto, y lo dice.** Ante un error propio (git, lectura) avisa y sale 0: un falso rechazo
  de commit por un error del guard es peor que un conflicto que el CI vuelve a mirar.

**En SiSaaS:** `scripts/check-conflict-markers.js` · `scripts/check-conflict-markers-test.js` ·
`scripts/lib/project-checks.js` · `template/.sisaas/hooks/pre-commit` ·
`template/.github/workflows/sisaas-gates.yml`.

## 156. Un contador esconde lo que hay que hacer

`review record` y `review status` decían "3 pre-existing finding(s) → follow-ups, recorded, not
blocking" y nada más: el founder sabía *cuántas* cosas quedaban pendientes, no *cuáles*. El texto
estaba en el ledger con hash (§152); faltaba proyectarlo. Origen: gentle-ai v4.5.0, que devuelve los
hallazgos no bloqueantes al detenerse.

- **Se proyectan los bytes cuyo hash se registró**, con la misma validación y clasificación que
  `record`; nunca el espejo sin autenticar.
- **Acotado:** cinco registros recientes, cinco ítems por grupo (`followups`, `for_founder`), 500
  caracteres por campo, y dónde está el resto.
- **`status` es una lectura:** un ledger que ya no verifica (sus commits perdidos tras un rebase)
  sale como "no se puede mostrar" y el resto del estado sigue. La primera versión dejaba que esa
  falla convirtiera todo `status` en un rechazo (corregido en la integración).

**En SiSaaS:** `cli/src/commands/review.ts` · `scripts/check-review-assess.js` (195 → 201 recorridos).

## 157. Qué hace bloqueante a un hallazgo — y la prosa que es contrato

§139 decía **quién** causó un hallazgo (`introduced` / `pre-existing`); no decía **qué lo hace
bloqueante**. Origen: el método de verificación compartido de gentle-ai v4.5.0
(`_shared/verify-method.md`), adaptado al vocabulario del ledger.

- **Severidad.** Un `blocker`/`major` se reproduce con entradas que un usuario podría dar —un archivo
  editado a mano incluido—, y se reproduce primero en la base. Fuera del dominio realista es
  `minor`/`info` salvo que el pedido lo nombre. Una regla que el pedido pone para una vía de entrada
  vale para todas las que crean el mismo dato. Una opción explícita ignorada con exit 0 es siempre
  blocker.
- **La prosa que es contrato.** Cuando el diff reescribe `agents/`, `skills/` o el proceso de la
  plantilla —el markdown operativo, que §137 ya trata como comportamiento al calcular el tier—, el
  reviewer compara frase por frase con la base y reporta cada calificador perdido ("sólo", "cada",
  una condición, una excepción) y cada regla vuelta absoluta. Ningún test ejecuta una frase.
- **Sondas propias (§140).** El reviewer deriva sus sondas de la spec en vez de re-correr los tests
  del implementer; tras un comando rechazado, el estado guardado queda idéntico byte a byte; un
  fallo reportado se reproduce con el comando exacto en la base antes de dar por verificado el
  arreglo. Las sondas vuelven en el reporte como candidatas a test; el reviewer no escribe el árbol.

**El costo, medido:** `ss-reviewer.md` pasó de 42.582 a 46.239 bytes (+8,6 %). Quedó inline: dos de
las tres reglas se usan en toda revisión, y un protocolo cargado bajo demanda no llegaría a los
proyectos sin `sisaas upgrade`.

**En SiSaaS:** `agents/ss-reviewer.md`.

## 158. Una actualización restaura todo lo que llegó a tocar

Una actualización que falla después de copiar deja un árbol mezclado si sólo informa el error.
Origen: las before-images de instalación de gentle-ai v4.4.0.

**La regla:** guardar la imagen anterior de cada destino —también su ausencia— antes de escribir;
si falla cualquier paso, incluidas las escrituras de migración MCP, restaurar bytes, modos y rutas.
Salir 1 nombrando el fallo y `sisaas upgrade` para reintentar.

**El límite, escrito:** no cubre la muerte abrupta del proceso. Si falla la restauración, conservar
las imágenes anteriores e informar dónde están.

**En SiSaaS:** `cli/src/commands/upgrade.ts` · `scripts/check-upgrade-keeps-evidence.js` (fallo tras
la quinta copia y escritura parcial: árbol mezclado con exit 0 → restauración idéntica con exit 1).

## 159. Repetir una captura no duplica lo aprendido

Escribir la observación y después el cursor deja una ventana: una caída entre ambos hace que el
reintento duplique lo ya persistido. Origen: engram v3.3.0, guardados seguros ante replay.

**La regla:** una identidad estable sha256 de proyecto, tipo de evento e identidad de la fuente
permite reconocer la captura en el log vivo y en `.1`; repetirla no escribe. El cursor se conserva:
evita recapturar historia que ya salió de ambas generaciones.

**El límite, escrito:** no hay exclusión entre escritores concurrentes; borrar cursor y logs borra
la evidencia de deduplicación.

**En SiSaaS:** `hooks/ss-learn-capture.js` (caída exit 73 entre append y cursor:
11 observaciones en vez de 7 → 7).

## 160. La vigencia se calcula al leer sin borrar la memoria vieja

Una lección puede seguir escrita aunque ya necesite revisión. Excluirla por defecto vacía la memoria
justo al comenzar otro proyecto cuando hay pocos proyectos separados por meses.
Origen: `review_after` por tipo de engram.

**La regla:** calcular frescura al leer, sin cambiar escritor ni formato: corrección 180 días;
`gate_revision`, `security_finding` y `deploy_incident` 90; `phase11_blocker` 30;
`project_complete` 365; tipo desconocido 30. Fecha ausente, inválida o futura implica `needs_review`.
Las lecciones `needs_review` se incluyen por defecto, detrás de las frescas; `--fresh-only` las oculta.

**El límite, escrito:** la edad señala revisión pendiente, no demuestra que una lección sea falsa.

**En SiSaaS:** `scripts/ss-memory.js` · `scripts/check-ss-memory.js` (8/20 → 20/20).

## 161. Un test entregado no debe depender de un pasado fijo

Un test que consulta un SHA histórico literal o usa `TMPDIR` dentro del repo arrastra dependencias
que el entregable no debería necesitar. Origen: `lib/delivered-test-lint.ts` de gentle-shell.

**La regla:** avisar al escribir tests con `git show <40-hex>`, checkout de un SHA fijo o `TMPDIR`
dentro del repo; extender el aviso existente en vez de crear otro punto de inspección.

**El límite, escrito:** es advisory, exit 0; reconoce formas literales solamente y no inspecciona
contenido escrito mediante Bash.

**En SiSaaS:** `hooks/warn-test-weakening.js` · `scripts/check-test-weakening.js` (55 fallos en rojo
→ 129 casos, 0 fallos).

## 162. La limpieza sólo visita temporales cuya identidad registró

Limpiar por ubicación no prueba quién creó un worktree o clon ni si sigue siendo el mismo.
Origen: `lib/session-scratch.ts` de gentle-shell.

**La regla:** registrar sesión dueña e identidad git en un ledger ignorado por git. `sisaas scratch
list|clean` admite `--json`; clean sólo visita entradas registradas y explica cada omisión: sucios,
ausentes, identidad cambiada, submódulos, worktree dueño o principal. Los archivos ignorados también
impiden limpiar.

**El límite, escrito:** sólo reconoce comandos git literales simples de Bash, PowerShell y Monitor;
no comandos compuestos, wrappers ni clones sin destino explícito.

**En SiSaaS:** `hooks/record-scratch.js` · `hooks/lib/scratch-ledger.js` ·
`hooks/post-write-dispatch.js` · `cli/src/commands/scratch.ts` · `scripts/check-scratch-ledger.js`
(rojo → verde).

## 163. Avisar de contexto no debe cobrar cada lectura

Un aviso de ocupación puede consumir tiempo por cada lectura si dispara un proceso Node sobre
`Read`, `Grep` y `Glob`: el costo por el que ya se había quitado `track-token-usage` de `*`.
Origen: `lib/context-backstop.ts` de gentle-shell, adaptado al host.

**La regla:** advisory PreToolUse al cruzar el umbral, una vez por cruce y rearmado tras bajar.
Ocupación = input + cache_creation + cache_read del último usage del asistente. Por defecto:
ventana 200.000, umbral 70 % (140.000), margen 60.000; configurable por entorno o `state.json`.
El matcher sólo incluye Write, Edit, MultiEdit, NotebookEdit, Bash, PowerShell, Monitor, Task y Agent;
lee únicamente el último 1 MiB del transcript.

**El límite, escrito:** mide el último input reportado; la ventana se configura, no se detecta.

**En SiSaaS:** `hooks/warn-context-occupancy.js` · `hooks/README.md` ·
`scripts/check-context-warning.js` (20 invocaciones) · `scripts/check-hooks-wiring.js` (matcher).

## 164. El contexto se reduce según el uso y su crecimiento se declara

Un porcentaje tolera más crecimiento justamente en el prompt más grande: al líder de 55 KB le
permitiría 550 B y a un agente de 5 KB sólo 50 B. Origen: techo de bytes del núcleo de gentle-ai v4.5.0.

**La regla:** baseline por archivo para `agents/*.md` y `skills/**/SKILL.md` (39 archivos), tolerancia
plana de 256 bytes. Crecer más falla; achicar pasa y pide bajar el baseline; `--update` sólo baja.
Subir exige `allow<TAB>path<TAB>+bytes<TAB>reason`, con razón de 15 caracteres o más; entradas y
permisos obsoletos fallan. El protocolo "Dual blind review" se movió literal a carga bajo demanda
cuando `plan.dual`.

**El límite, escrito:** medir bytes no decide qué sacar. `build-first` quedó inline: integra `fast`,
el perfil por defecto de init, así que moverlo no ahorra contexto en la mayoría de los proyectos y
arriesga que el líder no lo cargue. Baselines al introducirlo: líder 54.040 B, reviewer 48.377 B.

**En SiSaaS:** `scripts/check-prompt-size.js` · `scripts/prompt-size-baseline.txt` ·
`agents/ss-leader.md` · `template/.sisaas/process/leader-protocols.md` (líder +1.028 B → exit 1;
self-test de 11 casos).

## 165. Un hook pide un resumen pero no trunca el reporte en tránsito

Un tope escrito en el prompt no impide que llegue un reporte largo al padre.
Origen: `lib/agents-report-cap.ts` de gentle-shell.

**La regla:** para agentes `ss-*` en un proyecto SiSaaS, SubagentStop guarda literal el mensaje
final de más de 40 líneas no vacías en `.sisaas/progress/reports/<utc>-<agent>-<id>-<hash>.md`.
Bloquea una vez pidiendo resumen de hasta 40 líneas terminado en `Full report: <path>`.
Con `stop_hook_active` siempre pasa; ante error falla abierto. Es advisory (`ADVISORY_EXIT2`) y
difiere a la copia del proyecto.

**El límite, escrito:** no puede truncar en tránsito; si el subagente ignora el pedido, el padre
recibe el reporte largo. La garantía es conservar el texto completo y no atrapar al subagente en
un reintento sin salida.

**En SiSaaS:** `hooks/check-report-cap.js` · `hooks/hooks.json` ·
`scripts/check-report-cap-hook.js` (15 fallos → 26 casos verdes; mutantes sin loop guard y cap 41
muertos). Evento verificado contra el binario 2.1.289 y en sesión viva con API falsa: `agent_type`
con namespace `sisaas:ss-*`, `last_assistant_message`, `stop_hook_active`; tope del host: 8 bloqueos.

## 166. Refutar antes de gastar la corrección

Corregir un hallazgo bloqueante antes de intentar refutarlo puede gastar la corrección en una
premisa falsa. Origen: gentle-ai v4.1.0 #5345, sin su maquinaria transaccional (§105).

**La regla:** `plan.refute` para medium y high, nunca passive. Un `ss-reviewer` fresco, secuencial y
en sesión limpia por hallazgo recibe `refute <id>: …`: sólo ubicación, severidad, causa y afirmación,
sin evidencia ni reporte del reviewer (§42b). Sólo lectura, un reproductor en copia temporal de head,
sin red ni instalaciones; estado idéntico byte a byte.

El líder escribe una copia del ledger con reviewer `refuted`/`merged` y `refutation` opcional:
`verdict` (`refuted|confirmed|inconclusive`), `command`, `observed`. El CLI honra `refuted` sólo con
ese reviewer, corrección aún no gastada y candidato no passive. Lo muestra en el grupo `refuted`,
no como follow-up; confirmado, inconcluso o ausente sigue bloqueando.

**El límite, escrito:** el CLI no verifica que corrió el refuter ni quién escribió el ledger;
un veredicto falsificado sólo deja rastro en status.

**En SiSaaS:** `cli/src/commands/review.ts` · `cli/src/lib/risk.ts` · `cli/src/lib/state.ts` ·
`agents/ss-leader.md` (puntero en ambos lugares de revisión) ·
`template/.sisaas/process/leader-protocols.md` · `scripts/check-review-assess.js`
(14 fallos → 223 recorridos verdes, 22 nuevos).

## 167. Comparar rutas reales y no sus escrituras

La E2E de macOS decía que no corría la copia del proyecto: contaba `/var/folders/…`, pero Node
resolvía `argv[1]` del hook a `/private/var/…`. Eran el mismo lugar por un symlink; el defecto era
del test, no del producto.

**La regla:** normalizar con `fs.realpathSync.native` antes de comparar identidad de rutas.
Una diferencia de escritura no prueba una diferencia de ejecución.

**El límite, escrito:** arreglar el conteo no instala herramientas del entorno. Después del arreglo,
`powershell-control` sigue fallando localmente por falta de `pwsh`; Ubuntu CI sí lo tiene.

**En SiSaaS:** `scripts/check-e2e-claude.js` (`norm()`): 7 recorridos fallaban con 2.1.326 y
2.1.289, "Firing 1/7" → "Firing 7/7". `hooks/lib/defer-to-project.js` ya comparaba su realpath
con `process.cwd()` (getcwd real); se verificó un proyecto enlazado en 3 combinaciones de cwd y
`CLAUDE_PROJECT_DIR`.

## 168. Seguir un nombre de secreto sin confundir un traslado con un volcado

Una ruta literal asignada antes de leer puede ocultar el mismo secreto que el guard ya rechaza.

**La regla:** seguir asignaciones literales en la misma línea, incluidas `export`, `$F`, `${F}`
y `$ENV{F}`, respetando reasignaciones, `unset` y comillas simples. Seguir productores de nombres
`echo`, `printf` y `ls` hacia lectores reconocidos. Un `tar` consumido por otro `tar` que extrae
desde stdin es traslado; `tar c .env`, su salida hacia `cat` y `xO` siguen siendo lectura expuesta.

**El límite, escrito:** los programas arbitrarios y `node seed.js` quedan fuera; la clase de
patrones está **no agotada**.

**En SiSaaS:** `hooks/check-secret-read.js` · `scripts/check-secret-read.js`
(8 fallos entre 330 casos en la primera ampliación → 337 casos, 0 fallos).

## 169. El aislamiento de secretos exige activar el sandbox del sistema operativo

El guard por patrones reduce lecturas accidentales; no aísla los subprocessos.

**La regla:** ofrecer un perfil separado y opt-in: `claude --settings .claude/sandbox-secrets.json`,
con `sandbox.enabled` y denegaciones de lectura para credenciales y `.env*`. No activarlo por defecto.

**El límite, escrito:** no existe en Windows nativo; requiere macOS, Linux o WSL2. La validación
del perfil no probó una denegación real del sistema operativo.

**En SiSaaS:** `template/.claude/sandbox-secrets.json` · `template/.claude/SECRET-SANDBOX.md` ·
`scripts/check-cli-smoke.js` (rechaza el bundle sin ambos archivos).

## 170. El cuerpo de un heredoc conserva su condición de dato

Una nota que empieza con un cmdlet no debe convertirse en un comando por ser entrada de shell.

**La regla:** conservar el consumidor y su destino; separar cuerpo literal, sustituciones
que sí se ejecutan y cuerpos entregados a intérpretes. La escritura de datos no autoriza
un consumidor destructivo. Compartir la inspección entre los guards de escritura y destrucción.

**El límite, escrito:** el análisis estático no interpreta programas arbitrarios.

**En SiSaaS:** `hooks/lib/shell-inspection.js` · `hooks/check-bash-write.js` ·
`hooks/check-destructive-command.js` · `scripts/check-guard-integrity.js` (controles de datos y ejecución).

## 171. Un guard inspecciona el script que el comando ejecuta

El texto de `node archivo.js` no contiene las escrituras del archivo. Lo mismo ocurre con
los scripts de `package.json`.

**La regla:** inspeccionar scripts locales y de paquete antes de autorizar descongelamiento o
escrituras congeladas, incluso con la escotilla de escritura. Acotar a un nivel, 64 KiB por archivo
y 16 intentos por llamada.

**El límite, escrito:** quedan fuera generación dinámica, variables no resolubles y anidamiento
profundo; la clase de evasiones está **no agotada**. Esta inspección no extiende el guard de secretos.

**En SiSaaS:** `hooks/lib/shell-inspection.js` · `hooks/check-bash-write.js` ·
`hooks/check-destructive-command.js` · `scripts/check-guard-integrity.js` (330 controles finales).

## 172. La salida de un rechazo se demuestra ejecutándola

Que el comando nombrado exista sólo verifica superficie.

**La regla:** extraer la continuación del mensaje y ejecutarla hasta comprobar el desbloqueo.
Cuando la salida es corregir la entrada, marcarla `by-design` y probar que repetir la entrada
inválida siga rechazándose.

**El límite, escrito:** la cobertura sigue parcial por familia; no agota los 86 mensajes históricos.

**En SiSaaS:** `scripts/check-refusal-journeys.js` (15 → 25 recorridos; 13 → 22 sitios distintos;
19 en banda, 6 correcciones de entrada, cero callejones inesperados).

## 173. El mensaje de verificación debe pedir la evidencia que exige el sello

El recorrido real de `receipt verify` descubrió que la salida recomendada intentaba sellar
sin los `--sampled` obligatorios: «at least 2 sampled claims — got 0».

**La regla:** comunicar las dos muestras, la base y el trabajo pendiente en la continuación;
corregir el mensaje manteniendo las validaciones originales.

**El límite, escrito:** este recorrido verifica esa salida, no todas las negativas de recibos.

**En SiSaaS:** `cli/src/commands/receipt.ts` · `scripts/check-refusal-journeys.js`
(el recorrido falló con el mensaje original y pasó tras corregirlo; la mutación al mensaje viejo falla).

## 174. La exclusión cubre toda la decisión de captura

Un ID estable no impide que dos procesos lean la misma ausencia y ambos hagan append.

**La regla:** tomar un lock global antes de leer y deduplicar, mantenerlo durante append,
rotación, registro y cursor. Adquirirlo mediante rename atómico de un directorio preparado con
PID, fecha y nonce. Recuperar mediante `rmdir` no recursivo evita borrar el lock no vacío de otro
dueño. Esperar hasta 200 ms y después omitir sin avanzar el cursor, permitiendo el reintento.

**El límite, escrito:** borrar logs y cursores elimina la evidencia de deduplicación. No se
verificó ejecución nativa en Windows/Linux.

**En SiSaaS:** `hooks/ss-learn-capture.js` · `scripts/check-learning-redaction.js`
(12 procesos por pipeline alternando copias; el original duplicaba; contención, reintento y dueño muerto).

## 175. La recuperación de upgrade sobrevive al proceso que escribía

Un proceso muerto abruptamente no ejecuta su rollback.

**La regla:** persistir un journal atómico con destinos, ausencias y before-images antes del apply.
`upgrade`, `doctor` y `status` recuperan antes de leer el proyecto. Borrar el journal sólo al
completar apply o rollback; ignorarlo mediante `info/exclude`. Si faltan imágenes, rechazar con
exit 1 sin modificar el árbol, conservar el journal y explicar rutas y pasos.

**El límite, escrito:** no se probó corte eléctrico físico ni Windows, donde se omite sincronizar
directorios. No hay exclusión entre upgrades concurrentes. Bytes perdidos requieren backup externo.

**En SiSaaS:** `cli/src/lib/upgrade-journal.ts` · `cli/src/commands/upgrade.ts` ·
`cli/src/commands/doctor.ts` · `cli/src/commands/status.ts` · `scripts/check-upgrade-keeps-evidence.js`
(SIGKILL real en la quinta copia; recuperación byte idéntica por los tres comandos y upgrade posterior).

## 176. La forma del comando también importa en PowerShell

Un argumento separado por comas puede ocupar varios tokens sin dejar de ser una sola lista.

**La regla:** reunir `Start-Process -ArgumentList` con comas separadas por espacios y reconocer
`New-Object IO.StreamWriter` como escritura. Conservar controles para las demás formas enumeradas
en PENDING que ya estaban cubiertas.

**El límite, escrito:** estas formas verificadas no agotan la clase de evasiones de PowerShell.

**En SiSaaS:** `hooks/check-destructive-command.js` · `hooks/check-bash-write.js` ·
`hooks/lib/shell-inspection.js` · `scripts/check-guard-integrity.js` (controles de argumentos y escrituras).

## 177. Resolver una lección añade evidencia sin reescribir su origen

Una lección aplicada deja de ser una tarea abierta, pero su observación sigue siendo evidencia.

**La regla:** registrar el cierre en un ledger separado y cruzarlo al leer. `resolve --pattern`
`--by` añade patrón, ID del instinct aplicado y fecha; nunca reescribe las observaciones. La consulta
oculta resueltos por defecto y `--include-resolved` recupera estado y evidencia de resolución,
sin perder procedencia ni saltarse las reglas de vigencia (§160).

**El límite, escrito:** la identidad es el patrón exacto global, incluidas recurrencias futuras.
No hay reapertura, resolución automática de instincts ya aplicados ni cierre de entradas sin patrón.

**En SiSaaS:** `scripts/ss-memory.js` · `skills/ss-learn/SKILL.md` ·
`scripts/check-ss-memory.js` (append-only, observaciones intactas y consulta histórica explícita).

## 178. Los nombres convergen al elegirlos; sugerir no es fusionar

Dos etiquetas para el mismo defecto dividen la evidencia de recurrencia.

**La regla:** consultar nombres existentes antes de elegir uno canónico. Mostrar observaciones
y proyectos distintos permite juzgar la recurrencia; la proximidad léxica sólo propone.
La equivalencia requiere lectura semántica y se conserva el nombre que el usuario eligió.

**El límite, escrito:** `suggest-pattern` consulta el log vivo y puede omitir sinónimos sin
palabras compartidas. No cambia observaciones, no fusiona etiquetas y no bloquea una corrección.

**En SiSaaS:** `scripts/ss-memory.js` · `cli/src/commands/correct.ts` ·
`cli/src/lib/learning.ts` · `skills/ss-learn/SKILL.md` (consulta antes del nombre canónico).

## 179. La procedencia pertenece a cada observación

Un ID estable permite deduplicar (§159), pero no explica de qué evidencia salió la observación.

**La regla:** capturar tipo de fuente, ruta relativa, huella SHA-256 del registro que genera
el ID y método de resolución del proyecto (`remote`, `directory` o `unknown`). Sanear esa
procedencia antes de persistir (§154), bajo la misma exclusión de captura (§174), sin alterar IDs.
Rechazar fuentes externas y escapes por symlink; preservar la procedencia al consultar JSON.

**El límite, escrito:** no se reconstruye historia. Una caché antigua sin evidencia produce
`unknown`; si falta el saneador se descarta procedencia, no se guarda sin sanear.

**En SiSaaS:** `hooks/ss-learn-capture.js` · `scripts/ss-memory.js` ·
`scripts/check-learning-redaction.js` (seis eventos, caché antigua, remoto y rutas externas).

## 180. Una lección merece memoria si está verificada y cuesta reconstruirla

Un registro de progreso no se convierte en conocimiento por persistirlo.

**La regla:** guardar sólo conocimiento verificado y caro de reconstruir: una revisión,
bloqueo o incidente pagó por él, o alguien tendría que derivarlo de nuevo. Buscar antes de
escribir y enmendar lo existente. Una búsqueda vacía no prueba ausencia: reintentar con
sinónimos o con las palabras del relato. Resumir al cierre significativo, no por observación.

**El límite, escrito:** es un criterio de juicio del agente, no una garantía automática de
calidad. La sugerencia léxica ayuda a buscar (§178), pero no reemplaza leer la lección.

**En SiSaaS:** `skills/ss-learn/SKILL.md` → What is worth a lesson ·
`template/.sisaas/process/leader-protocols.md` → Correction protocol.

## 181. Delegar exige una razón nombrada, no contar archivos

La cantidad de archivos no dice cuánto contexto, aislamiento o revisión necesita un cambio.

**La regla:** nombrar el motivo de delegar: el diff no basta para entenderlo, toca una ruta de
`risk-paths.json` o resulta `high`, necesita su propio ciclo TDD o worktree, permite trabajo
paralelo, o la sesión ya carga contexto largo (§163). Conservar las excepciones (a)–(d)
del líder y la decisión directa del founder en (b), a cualquier tamaño.

**El límite, escrito:** el criterio es operativo y requiere juicio; no transforma el aviso de
ocupación en una negativa ni elimina la regla de un escritor por archivo.

**En SiSaaS:** `agents/ss-leader.md` → Decomposition rules; sustituye el disparador de cuatro
archivos por una razón explícita, conservando el alcance de las excepciones.

## 182. Un resultado parcial lleva una causa diagnosticada

El estado incompleto no explica qué corrección puede destrabar el trabajo.

**La regla:** un resultado `partial` o `blocked` registra una causa y una línea de evidencia
observable: `wrong_test`, `wrong_hypothesis`, `missing_context`, `environment` o `real_blocker`.
El líder enruta §19 por ese diagnóstico antes de elegir la próxima corrección; no adivina la causa.
`sisaas story outcome` rechaza un diagnóstico incompleto sin escribir y `status` lo muestra.

**El límite, escrito:** las ediciones manuales del backlog pueden omitirlo. Los registros antiguos
siguen cargando sin inventarles una causa ni evidencia retroactiva.

**En SiSaaS:** `agents/ss-implementer.md` · `agents/ss-leader.md` ·
`cli/src/commands/story.ts` · `cli/src/commands/status.ts` · `scripts/check-refusal-journeys.js`
(validación, recuperación y compatibilidad con las formas de backlog existentes).

## 183. La interfaz es por harness: ver y decidir en un panel, conversar donde ya se conversa

> Decidido el 2026-12-08 por el founder. **Reabre §109** (TUI — evaluado y descartado) **y la línea
> "Web UI" de la lista de descartados de los Sprints 9–11 en el ROADMAP.** Es una
> decisión escrita, **no hay código**: el diseño completo, los esquemas y el orden están en
> [INTERFAZ.md](INTERFAZ.md).

**Por qué se reabre, y por qué es coherente con lo que §109 enseñó.** §109 descartó una interfaz
nueva con tres razones: Claude Code ya es la interfaz interactiva, la mayoría de los comandos los
invoca un agente, y una interfaz que interpreta fases y gates es **un segundo lugar donde vive esa
lógica** (§69). Y nombró la necesidad legítima que quedaba: **ver el estado para decidir**. El
panel de esta decisión sirve exactamente esa necesidad y respeta las tres razones: no reemplaza la
conversación (se queda donde está), no tiene lógica propia (lee `sisaas status --json` y escribe
sólo con las funciones del CLI) y no cambia modos ni perfiles. Lo que cambió no es el criterio, es
el usuario: un founder que no abre una terminal, o que conversa desde otro cliente, no tenía dónde
ver ni firmar.

**La decisión.**

1. **Dos harnesses de cara al usuario, un sistema por dentro.** Presentación, instalación e
   interfaz se parten en Harness 1 · Estrategia y Harness 2 · Construcción; el repo, el CLI y
   `state.json` son los mismos, y el Transition Gate sigue uniéndolos.
2. **Harness 1:** se conversa donde hoy (Claude Code, sin cambios) **o** desde cualquier cliente de
   chat con MCP (Claude Desktop, ChatGPT, Codex…) por un servidor nuevo, `sisaas mcp`. Un panel
   local, `sisaas panel` (127.0.0.1, con token), para leer y comentar documentos por párrafo (los
   comentarios vuelven al chat por MCP), responder las preguntas pendientes
   (`.sisaas/open-questions.json`), ver la viabilidad y firmar gates.
3. **Harness 2:** el trabajo sigue en Claude Code, en la terminal. El mismo panel suma una pestaña
   "Construcción", **sólo lectura**: historias, revisiones, recibos, bloqueos de guardas y costo
   por historia.
4. **Cuatro estados públicos** por proyecto: *trabajando · revisando · listo · te necesita*. "Te
   necesita" es una pregunta abierta o un gate sin firmar en H1; una historia bloqueada, una
   revisión rechazada o una guarda que disparó en H2.
5. **Firma:** en el panel se firma escribiendo una frase ("apruebo definition"). `sisaas gate
   approve` en la terminal sigue. Nuevo: un hook impide que un agente corra `sisaas gate approve`
   por Bash en los gates siempre-humanos (`ALWAYS_HUMAN_GATES`); con `gate_mode: auto` el agente
   sigue pudiendo firmar los demás, como hoy.
6. **Harness 2 sin Harness 1:** "importar y firmar". El usuario trae su PRD, spec o backlog,
   SiSaaS hace una validación mínima y un humano firma. La regla "no hay código sin algo firmado"
   no cambia.
7. **Multi-proveedor:** H1 llega a otros proveedores por `sisaas mcp` más `sisaas setup <agente>`,
   **sin pasar antes por `sisaas run`**. **H2 multi-proveedor queda
   postergado**; por eso los modos de ejecución (perfiles, rigor, `gate_mode`,
   `implementation_mode`, `build_shape`, `testing_mode`, `story_risk`) no cambian en nada.
8. **Distribución:** el plugin actual por marketplace, brew/npm/Scoop para el CLI (PENDING §9) y,
   después, una extensión de Claude Desktop para H1 sin terminal.


**Rechazado:** app nativa (Rust, Electron, Tauri), un loop de chat o de agente propio, y una
versión web alojada.



**El límite, escrito:** esta sección registra una decisión, no un hecho verificado. Quedan
abiertas tres verificaciones antes de construir: si alguna guarda actual ya bloquea `gate approve`
por Bash (los hooks de freeze y del Transition Gate lo mencionan en sus mensajes; si lo
**bloquean** no está comprobado), si una extensión de Claude Desktop exige Node instalado, y,
sólo si se usan, la visibilidad de herramientas "app-only" de MCP Apps y su soporte en Codex. El
panel es **otro cliente de lectura**: si alguna vez necesita decidir qué fase sigue, la decisión
vuelve al CLI.

**En SiSaaS:** `docs/INTERFAZ.md` (diseño y orden)
· `cli/src/commands/status.ts` (`--json` y los cuatro estados de hoy) · `cli/src/lib/state.ts`
(`ALWAYS_HUMAN_GATES`).

**Construido el 2026-12-09.** Lo decidido arriba se construyó, salvo lo que se nombra al final.
`status --json` declara `schema: "sisaas.status/v1"` y `capabilities`, y "te necesita" suma los
disparadores de Harness 2; los rechazos de las guardas y las delegaciones quedan en
`.sisaas/logs/guard-blocks.jsonl` y `delegations.jsonl` (`sisaas guards` los lee; los lectores
descartan el duplicado que dejan la copia del plugin y la del proyecto de una misma guarda).
`sisaas mcp` expone Harness 1 sin ninguna herramienta de firma, `sisaas setup <agente>` lo registra
en Claude Code, Claude Desktop, Codex y OpenCode con una copia de la configuración antes de
escribir, y `sisaas panel` sirve Estrategia (documentos, comentarios por párrafo, preguntas, firma)
y una pestaña Construcción de sólo lectura. Firmar en el panel exige la frase y un código que se
imprime únicamente cuando el panel corre en una terminal interactiva; el Bash de un agente no lo
es, y `check-human-gate` rechaza además los envoltorios de pseudoterminal. La primera verificación
abierta quedó cerrada con un dato: las guardas existentes **dejaban pasar** `gate approve` por Bash;
hoy `check-human-gate` lo bloquea para `definition`, `refinement` y `transition`, y
`check-local-browser` bloquea los destinos locales en las herramientas MCP de navegador. También se
cerró la inconsistencia de 17 contra 18 fases. **Lo que no se construyó:** la
extensión de Claude Desktop (y con ella la segunda verificación, si necesita Node); las vistas MCP
Apps (tercera verificación, sólo si se usan); Harness 2 multi-proveedor. **Construido después, el
mismo día:** "importar y firmar" (`sisaas import`, que deja la firma del Transition Gate al humano) y
el costo por historia, medido en tokens y no en dólares (`hooks/track-token-usage.js` lo atribuye a la
única historia `in_progress`, o a `_unattributed`), de modo que la columna de Construcción ya no está
vacía. Los paquetes de npm, brew y Scoop están preparados en el
repo y sin publicar. **En SiSaaS:** `cli/src/commands/{panel,mcp,setup,guards}.ts` ·
`cli/src/panel/index.html` · `hooks/check-human-gate.js` · `hooks/check-local-browser.js` ·
`hooks/record-delegation.js` · `scripts/check-panel.js` · `scripts/check-human-gate.js` ·
`scripts/check-guard-log.js` · estado en `docs/INTERFAZ.md` §9 y `docs/PENDING.md` §10.

## 184. El fundador puede bajar la exigencia de las guardas

En field run (1762160) el fundador vació la configuración de Claude Code. Esa decisión
quitó tanto las reglas de proceso que entorpecían el trabajo como las guardas de seguridad,
y el harness quedó sin registro del cambio.

`sisaas guards mode` muestra el ajuste y su piso. Solo el fundador puede cambiar el modo o la
lista de desactivaciones desde su terminal. `light` relaja el proceso y los avisos de calidad,
y `off` también suspende el registro de actividad y las comprobaciones que quedan fuera del piso.
La protección de archivos congelados y de control sigue activa en las herramientas de edición
y de shell. Cada cambio deja fecha, motivo y lista de desactivaciones en
`.sisaas/logs/guard-mode.jsonl`. Una configuración ausente o ilegible activa el modo normal.

`scripts/check-guard-mode.js` falló antes del cambio. La prueba verifica el piso en modo
`off` y comprueba que la sesión y el estado muestran el ajuste.

## 185. Achicar antes de agregar: lo que se adoptó del análisis externo y lo que no

La revisión del alcance confirmó dos capacidades que el repo ya tenía: el
techo de tamaño de los prompts existe (`scripts/check-prompt-size.js`) y existe una sola copia de
los hooks (377ab58, 7e08d44). Una era falsa en su causa: el cuelgue observado no era el
candado de comandos pesados, sino una copia vieja del hook (corregida el 2026-09-08, 679009d) en un
proyecto que nunca corrió `upgrade`. Lo demás se adoptó ajustado, y lo que se descartó queda
escrito con su razón para no volver a discutirlo.

**Lo que se construyó.**

- **`npm test`** corre cada paso de CI con `scripts/run-checks.js`, y `cd cli && npx vitest run`
  corre las primeras pruebas unitarias (`cli/test/`: estado, gate, riesgo).
- **`check-heavy-command`** espera 60 s y no 240; el rechazo nombra quién tiene el candado
  (comando, directorio, pid, cuánto lleva) y el archivo del candado se guarda redactado.
- **`CLAUDE.md` en la raíz** para quien cambia el repo; `AGENTS.md` se genera de él
  (`scripts/sync-agents-md.js`) y CI lo comprueba.
- **`sisaas upgrade`** conserva lo que el proyecto cambió. Un manifiesto de lo instalado más el
  historial de hashes que cada archivo del harness llegó a publicar
  (`cli/src/data/shipped-hashes.json`, `scripts/gen-shipped-hashes.js`) distinguen un archivo
  viejo del harness de una edición del fundador. Los editados se listan y se reemplazan con
  `--take <archivo>`; `--force` reemplaza todos; `--dry-run` sólo clasifica; la imagen previa queda
  en `.sisaas/backups/` (las tres últimas).
- **Los recibos** salen de `state.json` hacia `.sisaas/receipts.jsonl`, de sólo agregar.
  `readState()` sigue devolviendo `state.receipts`; `writeState()` no los reescribe, y la primera
  escritura migra los antiguos, en orden y sin duplicar. `gate_log` y `correction_log` se quedan en
  `state.json` a propósito: el Transition Gate y `check-freeze` leen `gate_log`.
- **`sisaas guards mode normal|light|off`** y `sisaas guards disable|enable <hook>`: ver §184.

**El piso tenía un agujero.** Las primeras pruebas unitarias del estado de los gates encontraron
que `init --from-phase` y `phase skip` marcaban como omitidos también los gates que un humano
firma siempre (`definition`, `refinement`, `transition`): un proyecto iniciado en `implementation`
quedaba con el Transition Gate en `skipped`, y `check-transition-gate` dejaba escribir código sin
ninguna firma. Hoy ambos caminos dejan esos gates pendientes (`ALWAYS_HUMAN_GATES`); la única
excepción es `sisaas import`, que registra su procedencia y deja igual la firma del Transition
Gate al humano. Los checks existentes no lo veían: ninguno ejercitaba el estado inicial de un arranque
tardío; lo encontró la primera prueba unitaria que lo hizo.

**Medido sobre una copia de un proyecto de prueba** (no sobre el proyecto): `sisaas upgrade --dry-run`
clasificó 21 archivos nuevos, 30 viejos, 4 conservados (entre ellos su `settings.json`, vacío) y
89 al día. La migración de recibos pasó `state.json` de 616 KB a 128 KB (114 recibos movidos) y
`sisaas receipt verify` dio el mismo resultado antes y después. Un `settings.json` vacío no se
pisa solo: es una decisión del fundador (§184), y `--take` es la forma de revertirla.

**Lo que no se adoptó, y por qué.**

| Propuesta | Razón |
|---|---|
| Un solo hook que reúna todos | Riesgo de reescritura sin ganancia propia: el interruptor (§184) y la copia única ya dan lo que se buscaba. |
| "Un documento por pedido" en lugar de las 18 fases | Sustituye el producto, no lo mejora. |
| Borrar la mayoría de los `check-*.js` | Son las únicas pruebas del repo; cada uno existe por algo que se rompió. |
| Firmas HMAC de los gates | En Claude Code el agente lee lo que lee el usuario; la frase, el código de un solo uso y `check-human-gate` ya cubren ese flanco. |
| Mover `gate_log` fuera de `state.json` | Lo leen los guardas de seguridad; la ganancia de tamaño es pequeña. |
| Mover CATEDRA o ROADMAP | No tiene efecto en ejecución. |
| El candado de comandos pesados como simple aviso | Existe porque la máquina se congeló; el cuelgue de una corrida de campo era una copia vieja, no el diseño. |
| Engram y multi-proveedor | Postergados (§183). |

**El siguiente paso no es código.** Calibrar el umbral de viabilidad (≥75) y las señales de riesgo
exige correr SiSaaS en un segundo y un tercer proyecto real, y eso es del fundador. Hasta que
esos proyectos corran no se agrega nada a esta lista: sería la misma adivinanza con formato de
regla que §105 rechazó.

**En SiSaaS:** `scripts/run-checks.js` · `cli/test/` · `cli/src/commands/{phase,init,upgrade,guards}.ts` ·
`hooks/check-heavy-command.js` · `hooks/lib/guard-mode.js` · `cli/src/data/shipped-hashes.json` ·
`.sisaas/receipts.jsonl` · pruebas: `scripts/check-upgrade-preserves-edits.js` ·
`scripts/check-receipts-ledger.js` · `scripts/check-guard-mode.js` · `scripts/check-heavy-command.js`
· `scripts/check-local-runner.js` · estado en `docs/PENDING.md` §11.

## 186. El enlace de apoyo va al pie del panel

El pie compartido por Estrategia y Construcción deja el enlace de apoyo fuera de los formularios de
firma. El servidor admite una URL HTTPS o devuelve `null` para ocultar el pie. La página recibe ese
valor en `/api/status` y lo presenta. La verificación de CI compara los destinos de GitHub Funding y
la insignia del README con la constante del CLI.

**Rojo primero.** Las pruebas del panel fallaron porque faltaba el pie, y la prueba de configuración
no pudo cargar el módulo de apoyo. Después del cambio, las pruebas cubren el enlace visible, el pie
oculto y la validación de la variable de entorno.

## 187. Lo que nadie ejecuta sigue afirmando: archivos de fase huérfanos y un Stage 0 que nadie esperaba

Una lectura completa del harness, sin correr un proyecto, encontró tres instrucciones que se
contradecían y dos mecanismos que nadie llamaba.

**Trece archivos de fase que nadie abría.** `.sisaas/process/phases/` tenía 17 archivos y los agentes
mandaban a leer cuatro. Los otros trece describían versiones anteriores: uno congelaba el backlog antes
del Transition Gate, otro mandaba de `viability` a `refinement`, y el de `deploy` pedía avisar a la OAIC
en 72 horas, que es el plazo del GDPR. `AGENTS.md` seguía mandando ahí a cada sesión. Se borraron los
trece y los cuatro restantes quedaron reducidos a la sección que un agente abre. Lo que sólo vivía
ahí pasó a su agente. Un proyecto existente conserva los viejos: `sisaas upgrade` no borra archivos.

**El check que debía mirarlos estaba apagado.** `check-skill-contract` buscaba esa carpeta en la ruta
anterior al layout v2 y se saltaba el escaneo sin avisar (§125). Sostenía como obligatorias dos skills
que ningún agente activa; salieron del manifiesto.

**Stage 0 no frenaba nada.** `backlog` diseñaba el experimento barato contra el supuesto fatal, y ningún
gate, hook ni fase posterior lo volvía a nombrar. Ahora es la pregunta `stage-0-result`, registrada con
`sisaas ask add … --blocks transition`, y `refinement` sólo puede suponer la rama mala. Cómo frena
depende de `gate_mode`. En `human` el leader la reabre y el cruce se niega hasta que el fundador diga
qué dio o que construye sin esa evidencia. En `assisted` y `auto` no agrega una parada: `gate review` y la
firma del cruce muestran la posición supuesta, y firmar es aceptarla. No hay comando ni estado nuevo.
**Límite declarado:** el candado depende de que un agente registre la pregunta. Si ninguno lo hace, la
única defensa es el checklist que lee quien firma.

**El recorrido humano llegaba tarde.** `ss-testing` decía "por superficie terminada" y a la vez exigía el
gate de `implementation`. Ahora `ss-leader` lo despacha al cerrar cada épica, sin pausar la corrida.

**Una parada tiene que nombrar su modo.** La primera versión de este cambio frenaba igual en todos los
modos, y el fundador lo marcó: en los menos restrictivos la corrida debe llegar al final con la menor
fricción. Al revisarlo apareció una contradicción anterior: `ss-run` decía a `auto` "firma y sigue" y
`ss-leader` y `AGENTS.md` decían "espera aprobación" en cada fase. Ahora `auto` sólo para en
`definition`, `refinement` y el cruce. En `autonomous`, una historia bloqueada o con evals por aprobar
espera sola mientras siguen las demás. El check rechaza esas frases si no nombran un modo.

**`fast` pasa a `auto` (decisión del fundador, 2026-12-31).** El perfil predeterminado era el rápido y
pedía firmar cada fase. Ahora un humano firma `definition`, `refinement`, el cruce y el cierre de la
construcción. El costo queda dicho: un agente firma también `legal`, `viability` y `security`, y `init` lo
anuncia. Publicar por primera vez no lo cubre una firma: el sí del fundador se pide dentro del cierre,
así que no suma una parada. Los proyectos existentes conservan su `gate_mode`.

**Contradicciones corregidas.** El leader frenaba con viabilidad < 75 cuando el hook y el checklist lo
dejan a decisión del fundador; `refinement` pedía el backlog congelado cuando sólo lo reconcilia; y
`ss-spec-author` pausaba siempre en PROPOSE aunque el modo fuera `semi` o `autonomous`.

**Rojo primero.** `scripts/check-phase-knowledge.js` dio 18 errores antes del cambio. Extrae los comandos
de los prompts y los corre contra el CLI construido.
