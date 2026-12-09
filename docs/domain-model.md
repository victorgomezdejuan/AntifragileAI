# Domain Model

Vocabulario según `CONTEXT.md`. Todo el dominio vive en el dispositivo de un único usuario anónimo; no hay roles, compartición ni control de acceso más allá del propio dispositivo.

## Conceptos principales

| Entidad | Atributos esenciales |
| --- | --- |
| **Dilema** | texto, arquetipo (opcional), idioma, estado, fechas |
| **Opción** | descripción, es_statu_quo (bool) |
| **Hechos Extraídos** | por Opción: reversibilidad (sí/parcial/no), coste de reversión, riesgo de Ruina (bool + ámbito: salud/finanzas/reputación/relaciones/legal), L_max (texto + magnitud opcional), Upside (texto + abierto/acotado), afectados ≠ decisor (bool: las consecuencias recaen sobre otros y el decisor no las asume en medida comparable; que la Opción "afecte" a otros no basta si el decisor comparte el riesgo), consejo de terceros sin riesgo (bool), se apoya en novedad sin historial (bool) y existe práctica longeva equivalente (bool), sin antigüedad numérica, complejidad añadida vs sustracción; Supuestos candidatos; confirmado_por_usuario |
| **Evaluación** | clase (Ventana/Canica), perfil de asimetría (convexo/lineal/cóncavo) por Opción, Señales Heurísticas[], Avisos[], explicaciones redactadas, versión del motor |
| **Decisión** | Opción elegida, Criterio de Éxito, Confianza Inicial (0–100), Barbell (parte segura / apuesta convexa, opcional), Pre-mortem y Plan de Contención (obligatorios si Ventana), L_max, fecha de compromiso, estado de ciclo, Validez (derivada) |
| **Supuesto** | texto, peso (Clave/Secundario), estado (Intacto/Debilitado/Roto), historial de cambios |
| **Revisión a Ciegas** | día programado (30), fecha de registro, Resultado Real (texto), Cumplimiento (cumplido=1 / parcial=0,5 / no cumplido=0), shocks imprevistos[], revelada (bool) |
| **Índice de Sobreconfianza** | valor derivado, n de revisiones, provisional (n < 5) |

## Relaciones

- Dilema 1 — 1..n Opción (siempre incluye una Opción de statu quo, creada por el sistema con el Dilema). En el MVP es siempre visible y no es ocultable ni editable (`dilemma-draft-capture`, Q2); ocultarla queda diferido a `facts-manual-form`/`evaluation-screen` (columna `option.hidden` ya prevista).
- Dilema 1 — 0..1 Hechos Extraídos confirmados — 0..1 Evaluación vigente (re-evaluar sustituye la anterior mientras el Dilema no esté comprometido).
- Dilema comprometido 1 — 1 Decisión.
- Decisión 1 — 2..4 Supuestos (≥ 1 Clave).
- Decisión 1 — 1 Revisión a Ciegas (MVP).
- Decisión 0..1 → Dilema de Reevaluación (vínculo "reemplaza a").
- Índice de Sobreconfianza = agregado de todas las Revisiones a Ciegas reveladas.

## Motor Heurístico (reglas iniciales)

Determinista, versionado y sin LLM. Entrada: Hechos Extraídos confirmados. Posición inicial; los umbrales finos se afinan en implementación.

1. **Reversibilidad**: Ventana si (reversibilidad = no) o (riesgo de Ruina = sí) o (coste de reversión alto); si no, Canica. Ante duda (parcial sin dato de coste) → Ventana. Error conservador por diseño.
   - Concreción (`engine-reversibility-rule`, motor `0.1.0`): una Opción es **Canica solo con hechos positivos declarados**: reversibilidad sí/parcial (`yes`/`partial`) **y** riesgo de Ruina = no (`false`) **y** coste de reversión bajo/medio (`low`/`medium`). Cualquier hecho desconocido (`null`: reversibilidad, Ruina o coste, también "sí" sin coste) → **Ventana por duda** ("ante la duda, Ventana"). Si la reversibilidad es `no`, el coste de reversión no aplica.
   - Códigos de motivo: firmes `irreversible`, `ruin_risk`, `reversal_cost_high`; de duda `reversibility_unknown`, `ruin_risk_unknown`, `reversal_cost_unknown`; de Canica `reversible`/`partially_reversible`, `reversal_cost_low`/`reversal_cost_medium`, `no_ruin_risk`. `byDoubt` = Ventana sin ningún motivo firme.
   - Agregación: el Dilema es Ventana si **alguna** Opción evaluada es Ventana (incluido el statu quo: no actuar también puede ser irreversible); se conserva además la clase de cada Opción (el gate de compromiso podrá usar la de la Opción elegida). El ámbito de Ruina es informativo y no cambia la clase.
   - Claves de enumeración: reversibilidad `yes`/`partial`/`no`; coste y magnitud `low`/`medium`/`high`; ámbitos de Ruina `health`/`finances`/`reputation`/`relationships`/`legal`. Hechos no confirmados o con valores fuera de estos conjuntos se rechazan (`EngineInputError`), nunca se evalúan.
2. **Asimetría**: cóncavo si L_max no acotada o riesgo de Ruina; convexo si L_max acotada y Upside abierto; lineal en otro caso. Toda Opción cóncava genera Aviso.
   - Concreción (`engine-asymmetry-profile`, motor `0.2.0`): hechos usados solo riesgo de Ruina (`ruinRisk`), L_max acotada o no (`lMax.boundedness`) y forma del Upside (`upside.shape`); no usa la magnitud de L_max (R3) ni textos ni la regla 1. Ante hechos desconocidos (`null`), el perfil es **el peor compatible** con los hechos declarados (orden cóncavo < lineal < convexo); `byDoubt` = alguna forma de completar los desconocidos daría un perfil mejor.
   - Resumen: Ruina `true`/`null` o L_max `unbounded`/`null` → **cóncavo** (el Upside no influye); Ruina `false` + L_max `bounded` + Upside `open` → **convexo**; + Upside `bounded` → **lineal**; + Upside `null` → **lineal por duda** (nunca convexo). Convexo solo con los tres hechos positivos declarados (3 de 27 combinaciones no son cóncavas).
   - Códigos de motivo (orden canónico Ruina, L_max, Upside): cóncavo firme `ruin_risk`, `l_max_unbounded`; cóncavo por duda `ruin_risk_unknown`, `l_max_unknown`; base de lineal/convexo `no_ruin_risk`, `l_max_bounded`; Upside `upside_open`/`upside_bounded`/`upside_unknown`.
   - Aviso `concave_profile` (con `optionId` y `byDoubt`) por cada Opción cóncava evaluada, incluido el statu quo. No hay perfil agregado del Dilema: el perfil es por Opción.
   - Claves de enumeración: L_max `bounded`/`unbounded`; Upside `open`/`bounded`. Valores fuera de estos conjuntos → `EngineInputError`.
3. **Barbell**: Señal si la Opción elegida es "intermedia" (L_max acotada pero no pequeña, Upside acotado); sugiere partirla en núcleo seguro + apuesta pequeña convexa (~90/10).
   - Concreción (`engine-barbell-signal`, motor `0.3.0`): hechos usados solo L_max acotada o no (`lMax.boundedness`), magnitud de L_max (`lMax.magnitude`) y forma del Upside (`upside.shape`); no usa el riesgo de Ruina, la reversibilidad, el coste, los textos ni las reglas 1–2 (la Señal puede coexistir con Ventana y perfil cóncavo; la presentación la decide `evaluation-screen`). "No pequeña" = magnitud `medium` o `high` (relativa a la situación del usuario: `low` = se absorbe sin consecuencias relevantes, `medium` = duele pero se recupera, `high` = importante pero acotada y recuperable).
   - Resumen: Señal firme solo con L_max `bounded` + magnitud `medium`/`high` + Upside `bounded`. Un Upside **abierto** hace la Opción convexa (R2) y **no** recibe Señal (se mantiene la letra de la regla). L_max `unbounded` o magnitud `low` tampoco. Ante hechos desconocidos (`null`) la Señal se emite si **alguna** forma de completarlos la dispararía (nunca se pierde un aviso de prudencia por duda; `null` nunca se trata como `low` ni como `open`); `byDoubt` = Señal sin los tres hechos firmes declarados. Si un hecho declarado la excluye, no hay Señal aunque haya `null`. 12 de 36 combinaciones tienen Señal (2 firmes + 10 por duda).
   - Códigos de motivo (orden canónico L_max, magnitud, Upside): con Señal, exactamente tres: `l_max_bounded`/`l_max_unknown`, `l_max_magnitude_medium`/`_high`/`_unknown`, `upside_bounded`/`upside_unknown`; sin Señal, solo los hechos declarados que la excluyen: `l_max_unbounded`, `l_max_magnitude_low` (nunca junto a `l_max_unbounded`: la magnitud de una pérdida no acotada no se lee) y `upside_open`.
   - Señal `barbell` (con `optionId` y `byDoubt`) por cada Opción con Señal, incluido el statu quo (mantener el empleo + apuesta lateral es un Barbell legítimo). Sin agregación al Dilema: "la Opción elegida" la resuelve `decision-barbell-structure` leyendo la Señal de esa Opción. Barbell a nivel de decisión, nunca de cartera: el Motor no emite cifras de reparto; el "~90/10" es texto de plantilla de la UI.
   - Claves de enumeración: magnitud `low`/`medium`/`high` (validada por R3 aunque L_max sea `unbounded`; R1 y R2 no la validan). Valores fuera de estos conjuntos → `EngineInputError`.
4. **Via Negativa**: Señal si la Opción añade complejidad/compromisos y existe una alternativa por sustracción (o el statu quo con una eliminación); pregunta "¿qué puedes quitar primero?".
   - Concreción (`engine-via-negativa-signal`, motor `0.4.0`): hechos usados solo, y de la propia Opción, `addsComplexity` (la Opción añade complejidad, compromisos, dependencias o puntos únicos de fallo respecto a la situación actual) y `subtractiveAlternativeExists` (existe una vía por sustracción: quitar un gasto, dependencia, compromiso o punto único de fallo que persigue el mismo objetivo o reduce la vulnerabilidad antes de o en lugar de la Opción). No usa `isStatusQuo`, otras Opciones, textos, `candidateAssumptions` ni las reglas 1–3 (la Señal puede coexistir con Ventana, perfil cóncavo y Barbell; la presentación la decide `evaluation-screen`).
   - Statu quo (decisión del usuario): la mera presencia de la Opción de statu quo **no** cuenta como alternativa sustractiva. "El statu quo con una eliminación" (p. ej. mantener el empleo y reducir gastos fijos) es una alternativa sustractiva que se declara como `subtractiveAlternativeExists = true` en la Opción que añade complejidad. El statu quo se evalúa como cualquier Opción, sin caso especial.
   - Resumen: Señal firme solo con ambos hechos a `true`. Un hecho declarado `false` la excluye (aunque el otro sea `null`). Ante hechos desconocidos (`null`) la Señal se emite si **alguna** forma de completarlos la dispararía (nunca `null` como `false`); `byDoubt` = Señal sin los dos hechos firmes declarados. 4 de 9 combinaciones tienen Señal (1 firme + 3 por duda).
   - Códigos de motivo (orden canónico complejidad, alternativa): con Señal, exactamente dos: `adds_complexity`/`adds_complexity_unknown` y `subtractive_alternative`/`subtractive_alternative_unknown`; sin Señal, solo los hechos declarados que la excluyen: `no_added_complexity`, `no_subtractive_alternative`.
   - Señal `via_negativa` (con `optionId` y `byDoubt`) por cada Opción con Señal, incluido el statu quo si sus propios hechos la disparan. Sin agregación al Dilema ni referencia a otra Opción. El Motor **no** genera, elige ni redacta la alternativa sustractiva ni la pregunta: la alternativa la declara el usuario o la redacta el LLM; "¿qué puedes quitar primero?" es texto de plantilla de la UI.
   - Claves de enumeración: ambos hechos `true`/`false`/`null`. Otros valores (también `undefined`, `'true'`, `0`/`1`) → `EngineInputError` (`invalid_fact_value: <campo>`); R1–R3 no los validan.
5. **Lindy**: Señal si la Opción se apoya en una novedad sin historial frente a una práctica longeva equivalente.
   - Concreción (`engine-lindy-signal`, motor `0.5.0`): hechos usados solo, y de la propia Opción, `reliesOnUntestedNovelty` (el resultado de la Opción depende de algo nuevo —herramienta, método, proveedor, idea, producto— sin historial de supervivencia en usos comparables) y `longStandingAlternativeExists` (existe una práctica longeva equivalente: persigue el mismo objetivo y ha sobrevivido largo tiempo en uso, y la Opción la desplaza o podría sustituirla). Ambos son cualitativos: no hay campo de antigüedad, años ni fecha. No usa `isStatusQuo`, otras Opciones, textos, `candidateAssumptions` ni las reglas 1–4 (la Señal puede coexistir con cualquier otra salida; la presentación la decide `evaluation-screen`).
   - Statu quo: la mera presencia de la Opción de statu quo **no** cuenta como práctica longeva equivalente para otra Opción; la práctica longeva se declara en la Opción que se apoya en la novedad. El statu quo se evalúa como cualquier Opción, sin caso especial.
   - Resumen (decisión del usuario): Señal firme solo con ambos hechos a `true`; una novedad **sin** equivalente longevo declarado (`longStandingAlternativeExists = false`) no recibe Señal. Un hecho declarado `false` la excluye (aunque el otro sea `null`). Ante hechos desconocidos (`null`) la Señal se emite si **alguna** forma de completarlos la dispararía (nunca `null` como `false`); `byDoubt` = Señal sin los dos hechos firmes declarados. 4 de 9 combinaciones tienen Señal (1 firme + 3 por duda).
   - Códigos de motivo (orden canónico novedad, práctica longeva): con Señal, exactamente dos: `relies_on_novelty`/`relies_on_novelty_unknown` y `long_standing_alternative`/`long_standing_alternative_unknown`; sin Señal, solo los hechos declarados que la excluyen: `no_novelty_reliance`, `no_long_standing_alternative`.
   - Señal `lindy` (con `optionId` y `byDoubt`) por cada Opción con Señal, incluido el statu quo si sus propios hechos la disparan. Sin agregación al Dilema ni referencia a otra Opción. El Motor **no** calcula ni emite edades, años o duraciones, ni nombra o redacta la práctica longeva: la declara el usuario o la redacta el LLM, y el texto de la Señal es plantilla i18n de la UI.
   - Claves de enumeración: ambos hechos `true`/`false`/`null`. Otros valores (también `undefined`, `'true'`, `0`/`1`) → `EngineInputError` (`invalid_fact_value: <campo>`); R1–R4 no los validan.
6. **Skin in the Game**: Señal si las consecuencias recaen en otros sin que el decisor las asuma en grado comparable, o si la Opción se basa en consejo de quien no asume consecuencias.
   - Concreción (`engine-skin-in-the-game-warning`, motor `0.6.0`): es una **Señal Heurística** (como R3–R5), no un Aviso; en el Motor "Aviso" queda reservado a condiciones de riesgo de daño (Aviso cóncavo de R2). Hechos usados solo, y de la propia Opción, `affectsOthers` (las consecuencias de la Opción recaen sobre otras personas y el decisor **no** las asume en medida comparable: decide por otros o recomienda sin arriesgar nada; si el decisor comparte el riesgo, o nadie más se ve afectado, es `false`) y `reliesOnAdviceWithoutSkin` (la Opción se basa en consejo o recomendación de alguien que no asume consecuencias si sale mal). No usa `isStatusQuo`, otras Opciones, textos, `candidateAssumptions` ni las reglas 1–5 (la Señal puede coexistir con cualquier otra salida; la presentación la decide `evaluation-screen`).
   - Statu quo: sin caso especial (no actuar también puede imponer consecuencias a otros); se evalúa con sus propios hechos.
   - Resumen: Señal firme si **alguno** de los dos hechos es `true` (regla "o"), aunque el otro sea `null`. Ante hechos desconocidos (`null`) la Señal se emite si alguna forma de completarlos la dispararía, es decir, salvo que ambos estén declarados `false` (nunca `null` como `false`); `byDoubt` = Señal sin ningún hecho `true`. 8 de 9 combinaciones tienen Señal (5 firmes + 3 por duda); solo `false`/`false` no la tiene.
   - Códigos de motivo (orden canónico afectados, consejo): con Señal, uno por cada hecho no declarado `false`: `affects_others`/`affects_others_unknown` y `advice_without_skin`/`advice_without_skin_unknown`; sin Señal, exactamente `no_others_affected` y `no_advice_without_skin`.
   - Señal `skin_in_the_game` (con `optionId` y `byDoubt`) por cada Opción con Señal, incluido el statu quo si sus propios hechos la disparan. Sin agregación al Dilema ni referencia a otra Opción. El Motor **no** nombra ni redacta a los afectados ni al asesor: los declara el usuario o los redacta el LLM, y el texto de la Señal es plantilla i18n de la UI.
   - Claves de enumeración: ambos hechos `true`/`false`/`null`. Otros valores (también `undefined`, `'true'`, `0`/`1`) → `EngineInputError` (`invalid_fact_value: <campo>`, `affectsOthers` antes que `reliesOnAdviceWithoutSkin`); R1–R5 no los validan.

## Estados y ciclos de vida

### Dilema
`Borrador` → `Evaluado` (tras confirmar Hechos y ejecutar el Motor) → `Comprometido` (crea la Decisión, terminal) | `Descartado` (terminal, borrable).
Editar el texto o los Hechos de un Dilema `Evaluado` lo devuelve a `Borrador`. Desde `evaluation-screen`, corregir los Hechos de un `Evaluado` ("Corregir Hechos") y reconfirmarlos ocurre en una sola transacción: el `Borrador` intermedio no es observable y el Dilema sigue `Evaluado` con la nueva Evaluación. Salir del formulario sin confirmar no cambia nada. Editar el texto u Opciones de un `Evaluado` aún no está disponible en la UI (el editor solo abre Borradores).
Descartar (`dilemma-discard`): un `Borrador` se descarta desde su editor y un `Evaluado` desde su Evaluación (`/evaluacion/<id>`, botón "Descartar Dilema"); `Comprometido` nunca. Descartado es terminal (sin restaurar) y deja de ser editable. Solo un `Descartado` se puede borrar (desde Intake): borrado físico del Dilema con sus Opciones y Hechos en cascada.

Evaluación (`evaluation-screen`): confirmar los Hechos ejecuta el Motor (`evaluate`: composición de R1–R6 con sus salidas íntegras y `ENGINE_VERSION`) **antes** de escribir y, en la misma transacción que guarda los Hechos, pasa el Dilema a `evaluated` (`draft` o `evaluated` → `evaluated`; nunca desde `committed`/`discarded`). La Evaluación no se persiste: es una función pura de los Hechos confirmados y se recalcula al mostrarla; la copia sellada la guarda la Decisión al comprometer. Prioridad de presentación: (1) clase del Dilema con su explicación y la nota "para cambiarla, corrige los Hechos"; (2) Avisos cóncavos, uno por Opción cóncava en el orden de las Opciones, antes de cualquier Señal; (3) una tarjeta por Opción (propias por posición, statu quo al final) con clase + motivos de R1, Perfil de Asimetría + motivos de R2 y sus Señales, firmes primero y por duda después, cada grupo en orden R3 → R6. Clase Ventana, Aviso cóncavo y cada Señal tienen texto distinto cuando son por duda (pide declarar el hecho en vez de afirmar la conclusión). Sin cifras ni probabilidades.

Hechos de un Borrador (`facts-manual-form`): se guardan por Opción (`option_facts`, ligados al id estable de la Opción; quitar una Opción borra sus Hechos y renombrarla los conserva) y se confirman todos a la vez con "Confirmar Hechos" (`dilemma.facts_confirmed_at`); desde `evaluation-screen` confirmar también ejecuta el Motor y pasa el Dilema a `evaluated` (ver Evaluación abajo). Editar el Borrador anula la confirmación pero conserva las respuestas para prerrellenar el formulario. Cada pregunta que lee el Motor es obligatoria y admite "No lo sé" (→ `null`); las condicionales solo se piden cuando pueden cambiar la salida (coste de reversión si reversibilidad sí/parcial; magnitud de L_max si acotada o "No lo sé"; alternativa sustractiva si añade complejidad o "No lo sé"; práctica longeva si depende de novedad o "No lo sé"; ámbitos de Ruina, opcionales, si hay riesgo de Ruina); las no aplicables se guardan `null`. Los textos de L_max y Upside son opcionales (máx. 200).

### Decisión (ciclo)
`Activa` → `Pendiente de revisión` (día 30, notificación) → `Revisada` → `Archivada` (manual).
Desde `Activa` o `Pendiente de revisión` también: `Revertida` (el usuario la deshizo; la Revisión a Ciegas sigue disponible y lo registra).
Al comprometer, el Razonamiento Sellado queda inmutable. Solo cambian los estados de Supuestos y el ciclo.

### Gate de compromiso
- Canica: requiere Criterio de Éxito, Confianza Inicial y 2–4 Supuestos (≥1 Clave).
- Ventana: lo anterior + Pre-mortem + Plan de Contención + L_max acotada declarada + confirmación por pulsación larga. Si el usuario no puede acotar L_max, el compromiso se bloquea con explicación (no se compromete una Ruina sin acotar).

Compromiso de una Canica (`commit-canica-decision`): solo desde un Dilema `Evaluado` cuya Evaluación, **recalculada** con el Motor al comprometer, es Canica (todas sus Opciones Canica); una Ventana no se compromete por esta vía hasta `commit-ventana-gate` (su Evaluación muestra una nota y ningún botón). El usuario elige una Opción (también el statu quo), escribe el Criterio de Éxito (1–300 caracteres), su Confianza Inicial (entero 0–100 que teclea él, sin valor por defecto) y 2–4 Supuestos (1–200 caracteres, peso Clave/Secundario, ≥ 1 Clave). En una sola transacción: el Dilema pasa a `Comprometido` (solo si sigue `Evaluado` con la misma confirmación de Hechos leída), se crea la Decisión `Activa` y se sellan los Hechos confirmados y la Evaluación íntegra con su `ENGINE_VERSION` (JSON), L_max = texto de pérdida máxima de la Opción elegida (puede estar vacío; en Canica no se exige acotarla), los Supuestos `Intacto` en su orden y la Revisión a Ciegas `Programada` para `committed_at + 30 días` (ms fijos desde el Reloj). Desde ese momento nada del Razonamiento Sellado se edita ni se muestra hasta registrar el Resultado Real (lo revelará `blind-review-reveal`); la pantalla posterior solo confirma el sellado.

### Supuesto
`Intacto` ⇄ `Debilitado` → `Roto`. Cambia solo vía Check-in (o edición manual desde la Decisión). Check-in periódico por notificación local (posición inicial: cada 14 días por Decisión `Activa`).

### Validez (derivada, nunca editable)
- `Stale`: algún Supuesto Clave `Roto` → Alerta de Reevaluación.
- `Aging`: algún Supuesto `Debilitado`, o algún Secundario `Roto`.
- `Fresh`: todos `Intacto`.

### Reevaluación (desde Stale)
El usuario elige: **mantener** (registra justificación; la Decisión sigue Stale con aviso atenuado), **revertir** (→ `Revertida`) o **reabrir** (crea un Dilema nuevo vinculado; la Decisión original sigue su ciclo hasta revisión).

### Revisión a Ciegas
`Programada` (desde el compromiso, con `scheduled_for` fijo) → `Disponible` (día 30) → `Registrada` (Resultado Real guardado, irreversible) → `Revelada` (se muestra el Razonamiento Sellado lado a lado y se recalcula I_s).
No se puede revelar sin registrar. No se puede editar el Resultado Real tras revelar.

### Índice de Sobreconfianza
I_s = media(Confianza Inicial / 100) − media(Cumplimiento), sobre Revisiones reveladas. Se muestra con n y como "provisional" si n < 5. Brier score como detalle opcional.

## Escenarios importantes

1. **Canica rápida**: "¿Pruebo un curso online de 20 € de cerámica?" → Canica, convexa, enfoque Experimento; compromiso en < 2 minutos.
2. **Ventana con gate**: "¿Dejo mi empleo para emprender?" → Ventana; si el usuario declara que emprender añade compromisos y que existe una alternativa por sustracción, el Motor emite la Señal Via Negativa (solo el código; la alternativa, p. ej. "reducir gastos fijos primero", la declara el usuario o la redacta el LLM, y la UI la muestra junto a la pregunta "¿qué puedes quitar primero?"); compromiso bloqueado hasta completar Pre-mortem, Contención y L_max (p. ej. "12 meses de ahorro"). Si el usuario declara el Upside de emprender como **abierto**, la Opción es convexa y **no** recibe Señal Barbell (regla 3 literal); la Señal (p. ej. mantener ingreso + proyecto lateral) solo aparecería si declara el Upside como **acotado** con L_max acotada de magnitud media o alta (o lo deja sin declarar).
3. **Decay**: Supuesto Clave "mi pareja apoya la mudanza" pasa a Roto en un Check-in → Stale → Alerta de Reevaluación.
4. **Revisión a ciegas**: día 30, el usuario registra "no cumplido" antes de ver que puso 85% de confianza; I_s sube.
5. **Skin in the Game**: "¿Recomiendo a mi hermano invertir en X?" → Señal de asimetría decisor/afectado: si el usuario declara que la Opción "recomendarle invertir" impone consecuencias a su hermano que él no asume (`affectsOthers = true`), el Motor emite la Señal de Skin in the Game firme para esa Opción (solo el código; el Motor no nombra al afectado, que lo declara el usuario o lo redacta el LLM, y la UI muestra el texto de plantilla).
6. **Lindy**: "¿Gestiono mis ahorros con una app recién lanzada o con un fondo indexado clásico?" → si el usuario declara que la Opción de la app se apoya en una novedad sin historial y que existe una práctica longeva equivalente, el Motor emite la Señal Lindy para esa Opción (solo el código; la práctica longeva, p. ej. "el fondo indexado clásico", la declara el usuario o la redacta el LLM, y la UI muestra el texto de plantilla, sin antigüedades). Si declara que no hay práctica longeva equivalente, no hay Señal.

## Casos límite

- **Señal de crisis** (autolesión, violencia, emergencia médica) en cualquier texto: se interrumpe el flujo, no se evalúa y se muestran recursos de ayuda del idioma/país; no se guarda la conversación con el LLM.
- **Prefill por el LLM** (`llm-facts-prefill`): a petición del usuario ("Pedir análisis"), las respuestas extraídas solo prerrellenan **en memoria** las Opciones en blanco del formulario de Hechos; nada se guarda ni se evalúa hasta "Confirmar Hechos". Las Opciones que proponga el LLM se añaden al Borrador solo si el usuario las selecciona.
- **Dilema sin Opciones claras**: el LLM propone Opciones; mínimo una Opción + statu quo para confirmar Hechos y evaluar (lo exige `facts-manual-form`). Un Borrador sí puede guardarse con 0 Opciones propias (solo el statu quo), para que el LLM las proponga después (`dilemma-draft-capture`, máximo 5 propias).
- **Sin conexión**: el usuario rellena los Hechos manualmente en el formulario estructurado (`facts-manual-form`, `/hechos/<id>`): sin red, sin LLM ni proxy; el Motor funciona offline; solo faltan las explicaciones redactadas.
- **LLM devuelve datos inválidos**: se descartan y se pide al usuario completar el formulario; nunca se evalúa con Hechos no confirmados.
- **Revisión tardía**: la Revisión sigue disponible indefinidamente; se registra la fecha real.
- **Notificaciones denegadas**: el dashboard muestra Check-ins y Revisiones pendientes en la app.
- **Borrado**: el usuario puede borrar Dilemas, Decisiones o todos sus datos; el borrado de una Decisión revelada la saca del cálculo de I_s.
- **Cambio de idioma**: los textos del usuario se conservan en su idioma original; la UI cambia.
- **Cambio de reloj del dispositivo**: los plazos se calculan con fechas almacenadas; manipular el reloj no altera el Razonamiento Sellado.
