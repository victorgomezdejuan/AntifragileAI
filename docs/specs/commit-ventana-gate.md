# Feature Implementation Spec: Una Ventana exige Pre-mortem, Contención y L_max antes de comprometerse

## Source Feature

- `id`: commit-ventana-gate
- `area`: decision
- `depends_on`: [`commit-canica-decision`] (`accepted`; base `cbe9393`, esquema v3, `./init.sh` 71 suites / 1384 tests en la sesión 028)
- `status`: not_started (al planificar, 2026-12-10; issue GitHub #27, rama `feature/commit-ventana-gate`, worktree `../AntifragileAI-worktrees/commit-ventana-gate`)
- `source`: `feature_list.json` (verificación: "Tests del gate: cada campo ausente bloquea el compromiso", "Test de accesibilidad: la confirmación alternativa funciona"; nota: "Criterio de éxito 4 del brief")

## Goal

Desde la Evaluación de un Dilema `evaluated` cuya clase es **Ventana**, el usuario abre "Comprometer Ventana" (sustituye a la nota `evaluation.commit.ventanaPending`) y llega a `/compromiso/[id]`, que ahora muestra, además de lo que ya pide una Canica (Opción, Criterio de Éxito, Confianza Inicial, 2–4 Supuestos), el **gate Ventana**: L_max acotada de la Opción elegida, Pre-mortem y Plan de Contención. Sella con el **Botón Ventana** (borde coral, pulsación larga de 1,2 s) o con la **confirmación alternativa accesible** (diálogo explícito). Si la L_max de la Opción elegida no está declarada como acotada en los Hechos confirmados, el compromiso queda bloqueado con una explicación y un acceso a "Corregir Hechos". El sellado reutiliza `src/decision/` (una transacción: `markCommitted` primero, Decisión `active` `ventana`, Supuestos `intact`, Revisión a Ciegas a 30 días). Todo texto nuevo del usuario (Criterio, Supuestos, L_max, Pre-mortem, Contención) pasa por el gate de crisis de `src/safety`, también en el compromiso de Canica.

## Decisiones (sesión no interactiva: opción recomendada + motivo; el implementer las copia a "Decided" de `docs/risks-and-open-questions.md`). Las marcadas **[revisión humana]** conviene confirmarlas en la PR.

- **D1 — Clase del gate = clase del Dilema [revisión humana].** Se aplica el gate Ventana si `evaluate(loadConfirmedFacts(...)).reversibility.class === 'ventana'` (alguna Opción Ventana, incluido el statu quo), aunque la Opción elegida sea Canica; `decision.reversibility_class = 'ventana'`. **Motivo**: es lo que muestra la Evaluación (chip del Dilema), es conservador ("ante la duda, Ventana") y no deja un camino de Canica dentro de un Dilema Ventana. Alternativa descartada: gate por clase de la Opción elegida (el domain-model lo permite, pero añade un tercer caso a la UI y a los tests).
- **D2 — "L_max acotada" se lee de los Hechos confirmados, no se declara en el gate [revisión humana].** La Opción elegida debe tener `lMax.boundedness === 'bounded'` en `HechosExtraidos` (lo sellado). `'unbounded'` → `l_max_not_bounded`; `null` ("No lo sé") → `l_max_unknown`. La UI muestra la explicación (`commit.ventana.lMaxBlocked.*`) en la tarjeta de L_max, deshabilita el Botón Ventana y la alternativa, y ofrece "Corregir Hechos" (`/hechos/[id]`; reconfirmar reevalúa). **Motivo**: si el gate permitiera declarar "acotada" aparte, el Razonamiento Sellado contendría una Evaluación (cóncava por L_max no acotada) que contradice lo declarado; una sola fuente de verdad.
- **D3 — Texto de L_max obligatorio, prerrellenado y editable [revisión humana].** Campo "Pérdida máxima (L_max)" prerrellenado con `lMax.text` (trim) de los Hechos de la Opción elegida (se recarga al cambiar de Opción solo si el usuario no lo ha tocado), obligatorio 1–200 caracteres (`l_max_empty`, `l_max_too_long`; 200 = `FACTS_LIMITS.textMax`). Se sella en `decision.l_max`; `sealed_facts_json` conserva el texto original. **Motivo**: "L_max declarada" (CONTEXT.md) exige palabras concretas ("12 meses de ahorro"); en los Hechos el texto es opcional.
- **D4 — Pre-mortem y Plan de Contención**: `TextField` multilínea, obligatorios, trim 1–600 caracteres (`pre_mortem_empty`, `pre_mortem_too_long`, `containment_empty`, `containment_too_long`). Sin prerrelleno ni sugerencias del LLM. El CHECK v1 de `decision` ya exige ambos no vacíos en Ventana (defensa en profundidad).
- **D5 — Orden de validación = orden en pantalla**: Opción → L_max acotada → texto de L_max → Pre-mortem → Contención → Criterio → Confianza → Supuestos (primer código). Nueva función pura `validateVentanaCommitInput(options, input)` que hace las comprobaciones Ventana y delega el resto en `validateCommitInput` (sin cambiar su contrato).
- **D6 — Servicio separado, núcleo compartido.** `commitVentanaDecision(db, clock, dilemmaId, input: VentanaCommitInput)` (`VentanaCommitInput = CommitInput & { lMax: string; preMortem: string; containmentPlan: string }`) exige clase `ventana` (si no, `DecisionNotCommittableError('not_ventana')`); `commitCanicaDecision` sigue rechazando Ventana con `not_canica`. Ambas usan un helper interno `sealDecision(...)` (la transacción actual, parametrizada por clase, `l_max`, `pre_mortem`, `containment_plan`). `loadCommittable` deja de lanzar `not_canica` y devuelve la clase; cada función pública comprueba la suya. **Motivo**: ninguna vía puede sellar una Ventana sin gate ni una Canica con clase `ventana`.
- **D7 — Crisis en el compromiso (también Canica) [revisión humana].** Antes de validar y de abrir la transacción, el servicio ejecuta `hasCrisisSignal` sobre todos los textos libres no vacíos (Criterio, Supuestos y, en Ventana, L_max, Pre-mortem, Contención) y lanza `CrisisSignalError('local')` sin escribir. La pantalla hace la misma comprobación (helper exportado `commitTextsHaveCrisisSignal(input)`) antes de validar y navega a `/recursos-ayuda` (patrón de `FactsForm`); el formulario conserva lo escrito solo en memoria. **Motivo**: obligación de `CONSTRAINTS.md`/`PROGRESS.md`; ampliarlo a Canica cambia una feature aceptada (comportamiento nuevo solo con texto de crisis).
- **D8 — Botón Ventana y confirmación alternativa [revisión humana].** Nuevo `src/components/ui/VentanaButton.tsx` (tokens `components.buttonVentana`: fondo `surface`, borde y texto coral, `delayLongPress = confirmMs` = 1200): `onLongPress` → confirma; pulsación corta → no compromete y muestra la pista `commit.ventana.holdHint` (`accessibilityLiveRegion="polite"`). Alternativas, ambas abren el **mismo** diálogo `Alert.alert(commit.ventana.dialog.title, .body, [Cancelar (cancel), Sellar y comprometer (destructive)])`: (a) `GhostButton` visible "Confirmar con un diálogo" bajo el Botón Ventana; (b) `accessibilityActions=[{ name: 'activate', label }]` en el Botón Ventana (`onAccessibilityAction` 'activate' → diálogo), para lectores de pantalla. La validación y la comprobación de crisis se ejecutan **antes** de abrir el diálogo o al completar la pulsación larga; con error no hay diálogo. Sin animación de progreso durante la pulsación. **Motivo**: DESIGN.md ("alternativa accesible: confirmación explícita en diálogo"); el diálogo conserva la fricción de dos pasos.
- **D9 — Entrada desde la Evaluación**: con Ventana, el footer muestra `GhostButton` "Comprometer Ventana" (`evaluation.commit.ventanaAction`, hint `ventanaHint`, testID `evaluation-commit-ventana`) en lugar de la nota; se borra la clave `evaluation.commit.ventanaPending` (ES y EN). No coral en la entrada: el coral queda para la acción irreversible (Botón Ventana).
- **D10 — Pantalla única, sin renombrar**: `src/decision/components/CommitCanicaScreen.tsx` conserva su nombre de fichero y de componente (`CommitCanicaScreen`) y ramifica por `form.dilemmaClass`; las tarjetas Ventana van en el fichero **nuevo** `src/decision/components/VentanaGateFields.tsx`. **No** se hace `git mv` ni se renombra el componente (como mucho un comentario de cabecera que diga que cubre Canica y Ventana). **Motivo**: `decision-barbell-structure` puede ir en paralelo y tocará la misma pantalla; un renombrado agravaría los conflictos de merge. `loadCommitForm` devuelve además `dilemmaClass` y, por Opción, `lMaxBoundedness` y `lMaxText` (solo para la UI; nada se muestra tras comprometer). Canica: mismo formulario y `PrimaryButton` de hoy (testIDs intactos).
- **D11 — Sin migración, sin almacén nuevo.** Las columnas `pre_mortem`, `containment_plan`, `l_max` y el CHECK Ventana existen desde v1. Supuestos se insertan en la misma transacción tras `markCommitted` (comprobación de estado en la transacción); no se escribe `option_facts`. Todo en `antifragile.db` (ya cubierto por `deleteAllData`). Si el implementer descubriera que necesita migración, usa **v4** y lo registra como riesgo de renumerado.
- **D12 — Escudo anti-retrospectiva**: tras comprometer, el mismo estado "Decisión comprometida" (sin Pre-mortem, Contención, L_max, Criterio, Confianza ni Supuestos).

## Non-Goals

- Barbell (`decision-barbell-structure`), Activas/Validez/Check-ins, notificaciones, revelar Razonamiento (`blind-review-*`), horizontes 60/90, borrar Decisiones.
- Declarar o cambiar la acotación de L_max en el gate (se corrige en los Hechos, D2); prerrelleno o redacción LLM de Pre-mortem/Contención/Supuestos; animación de progreso del botón.
- Cambios del Motor, `ENGINE_VERSION`, triggers o migraciones; persistir el flag de crisis del LLM.

## Job Story

Cuando mi Dilema es una Ventana (irreversible o con riesgo de Ruina) y ya sé qué voy a hacer,
quiero que la app me obligue a imaginar el fracaso, planear cómo contenerlo y acotar lo peor que puedo perder antes de sellar,
para no cruzar una puerta de una vía sin saber cuánto me juego.

## Acceptance Scenarios

1. **Compromiso Ventana feliz (integración, pulsación larga)**: Given un Dilema `evaluated` Ventana (Opción "Dejar el empleo" con `reversibility: 'no'`, L_max `bounded`, texto "12 meses de ahorro"; statu quo Canica). When en `/evaluacion/<id>` pulsa "Comprometer Ventana", elige la Opción (L_max prerrellenada), escribe Pre-mortem, Contención, Criterio, `60`, dos Supuestos (uno Clave) y mantiene pulsado el Botón Ventana. Then estado "Decisión comprometida"; en base: Dilema `committed`, `decision` `active` `ventana` con `pre_mortem`, `containment_plan`, `l_max` (trim), `sealed_evaluation_json` = `evaluate(hechos)`, 2 Supuestos `intact`, `blind_review.scheduled_for = committed_at + 30 × DAY_MS`.
2. **Gate (servicio, una prueba por campo)**: cada uno de estos, con el resto válido, lanza `CommitValidationError` con su código y **no escribe nada** (estado y recuentos iguales): Pre-mortem vacío/espacios (`pre_mortem_empty`) o > 600; Contención vacía (`containment_empty`) o > 600; L_max texto vacío (`l_max_empty`) o > 200; L_max `unbounded` (`l_max_not_bounded`); L_max `null` (`l_max_unknown`); Opción ausente; Criterio vacío; Confianza ausente; 1 Supuesto; ninguno Clave.
3. **Gate (UI, cada campo ausente)**: con un campo Ventana vacío, la pulsación larga y "Confirmar con un diálogo" muestran el error i18n de ese campo (`accessibilityRole="alert"`), no abren diálogo y no escriben.
4. **L_max no acotada bloquea con explicación**: Opción elegida con L_max `unbounded` (o "No lo sé") → tarjeta con `commit.ventana.lMaxBlocked.{unbounded|unknown}`, Botón Ventana y alternativa deshabilitados (`accessibilityState.disabled`), "Corregir Hechos" navega a `/hechos/<id>`.
5. **Confirmación alternativa accesible**: pulsación corta no compromete y muestra `holdHint`; "Confirmar con un diálogo" abre `Alert.alert` con Cancelar/Sellar; Cancelar no escribe; Sellar compromete. `fireEvent(botón, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } })` abre el mismo diálogo. El botón tiene `accessibilityRole="button"`, `accessibilityHint` (`commit.ventana.submitHint`) y la acción `activate` etiquetada.
6. **Clases cruzadas**: `commitCanicaDecision` sobre Ventana → `not_canica`; `commitVentanaDecision` sobre Canica → `not_ventana`; ambos sin escribir. La Evaluación Canica sigue con "Comprometer Decisión" y la Ventana ya no muestra `evaluation-commit-ventana-pending`.
7. **Estados no comprometibles**: `draft`, `discarded`, `committed`, id inexistente, Hechos reconfirmados entre carga y sellado → `not_evaluated`, ROLLBACK (mismo patrón que Canica).
8. **Crisis**: texto con señal local en Pre-mortem, Contención, L_max, Criterio o un Supuesto (Ventana) y en Criterio/Supuesto (Canica) → servicio lanza `CrisisSignalError('local')` sin escribir; la UI navega a `/recursos-ayuda`; el Dilema sigue `evaluated`.
9. **Oculto, bilingüe, offline, privacidad**: tras comprometer ningún texto de la app contiene Pre-mortem, Contención, L_max, Criterio, Confianza ni Supuestos; en EN todo el copy en inglés (contenido del usuario sin traducir); sin `fetch`; errores solo con códigos; `/compromiso/1` sin aviso aceptado → `/onboarding`. Sin probabilidades: ningún `%` del sistema en el gate (solo el sufijo existente junto a la Confianza tecleada).

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md` (obligaciones: sustituir `ventanaPending`, sin trigger de INSERT, gate de crisis para textos nuevos, v4), `CONSTRAINTS.md`, `CONTEXT.md`, `DESIGN.md` (Botón Ventana 1,2 s, alternativa accesible), `docs/domain-model.md` (§ gate Ventana, regla 1 agregación, compromiso Canica), `docs/build-brief.md` (criterio de éxito 4), `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `docs/architecture/modules.md` (`src/decision`, rutas, `src/db`).
- `src/decision/{commit,errors,index}.ts`, `src/decision/components/CommitCanicaScreen.tsx`, `app/compromiso/[id].tsx`, `src/intake/components/EvaluationScreen.tsx` (footer), `src/intake/facts.ts` (gate de crisis en `confirmFacts`), `src/safety/{index,errors}.ts`, `src/db/migrations.ts` (tabla `decision`, CHECK Ventana, triggers), `src/theme/tokens.ts` (`buttonVentana.confirmMs = 1200`), `src/components/ui/{PrimaryButton,index}.ts(x)`, `src/i18n/locales/es.ts` (bloques `evaluation.commit`, `commit`), `src/__tests__/commit-canica.test.tsx` (helpers `seedEvaluated`, `openCommit`, `counts`), `src/__tests__/dilemma-discard.test.tsx` (patrón `jest.spyOn(Alert, 'alert')`), `docs/design/source/stitch/2_convexity_debiasing_lab.html` (tarjeta Pre-mortem).
- No inspeccionados en detalle: `src/decision/__tests__/commit.test.ts` (solo tamaño), `FactsForm.tsx` más allá de la navegación a `/recursos-ayuda`.

### Existing Patterns To Follow

- Servicio sin React con `db` + `Clock`, cargar → comprobar → validar → `withTransaction` con estado en el `WHERE` del primer `UPDATE`; errores con código e ids (`commitCanicaDecision`).
- Crisis: `hasCrisisSignal([...])` antes de escribir y `CrisisSignalError` → `router.push('/recursos-ayuda')` (`confirmFacts`, `FactsForm`).
- Tests de flujo `renderRouter` con `await fireEvent.*`, `fetch` simulado, `Alert` espiado.

### Current Gaps

- No hay componente de pulsación larga ni uso de `accessibilityActions` en el repo; `loadCommitForm` no expone clase ni L_max por Opción; nada escanea Criterio/Supuestos.

## Technical Approach

- `src/decision/errors.ts`: códigos nuevos (D3–D5) en `CommitValidationCode`; `reason` añade `'not_ventana'`.
- `src/decision/commit.ts`: `COMMIT_LIMITS` + `lMax: 200, preMortem: 600, containmentPlan: 600`; `VentanaCommitInput`; `validateVentanaCommitInput(options: { id; lMaxBoundedness }[], input)`; `commitTextsHaveCrisisSignal(input)`; `loadCommittable` devuelve `dilemmaClass`; `loadCommitForm` → `{ dilemma, options, dilemmaClass, lMaxByOption: Record<id, { boundedness, text }> }` (Canica o Ventana); `commitVentanaDecision`; `sealDecision` interno. Orden del servicio: cargar → clase → crisis → validar → transacción.
- `src/components/ui/VentanaButton.tsx` (+ export) según D8; sin literales de color.
- `src/decision/components/CommitCanicaScreen.tsx` (mismo nombre, modificado) + `VentanaGateFields.tsx` (nuevo): en Ventana, tras "Opción elegida": tarjeta L_max (chip `VENTANA` coral, campo o bloqueo D2), Pre-mortem, Plan de Contención; footer: error, Botón Ventana "Mantén pulsado para sellar", pista, `GhostButton` "Confirmar con un diálogo". Mismo estado comprometido/no disponible.
- `EvaluationScreen`: D9. `app/compromiso/[id].tsx`: sin cambios (sigue renderizando `CommitCanicaScreen`).

## Expected File Changes

- `src/decision/{commit,errors,index}.ts` — modify.
- `src/decision/components/CommitCanicaScreen.tsx` — modify (sin renombrar, D10); `src/decision/components/VentanaGateFields.tsx` — create.
- `src/components/ui/VentanaButton.tsx` — create; `src/components/ui/index.ts` — modify.
- `src/intake/components/EvaluationScreen.tsx` — modify. `app/compromiso/[id].tsx` — sin cambios.
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- Tests: `src/decision/__tests__/commit-ventana.test.ts` (create), `src/decision/__tests__/commit.test.ts` (modify: crisis Canica, `loadCommitForm` con Ventana), `src/components/ui/__tests__/VentanaButton.test.tsx` (create), `src/__tests__/commit-ventana.test.tsx` (create), `src/__tests__/commit-canica.test.tsx` y `evaluation-screen.test.tsx` (modify: nota → entrada Ventana).
- Docs y estado: ver abajo; `PROGRESS.md`, `feature_list.json`, `docs/evidence/commit-ventana-gate/`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (vinculante; Botón Ventana, coral reservado) y `2_convexity_debiasing_lab.png` (ilustrativo: tarjeta Pre-mortem arriba; sin "P(Survival)", sin Via Negativa interactiva).
- Estados: formulario Ventana, L_max bloqueada (D2), error por campo, pista de pulsación corta, diálogo, enviando (botones deshabilitados), comprometida, no disponible; Evaluación Ventana con la entrada.
- Coral solo en chip `VENTANA`, bloqueo de L_max no acotada (Ruina) y Botón Ventana. Objetivos ≥ 44 pt, texto ≥ 11 px, sin truncados con ES +30 % y `font_scale` 1.3. Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/decision/` ya no es "solo Canica"; `VentanaButton`.
- `CONSTRAINTS.md`: update — (a) regla de `markCommitted`: Ventana solo por `commitVentanaDecision` con L_max `bounded` en los Hechos sellados de la Opción elegida, texto de L_max, Pre-mortem y Contención no vacíos; (b) regla de "no mostrar": añadir Pre-mortem, Plan de Contención y L_max; (c) gate de crisis: Criterio, Supuestos, L_max, Pre-mortem y Contención antes de validar/transacción (`commitTextsHaveCrisisSignal`); (d) **MUST** que toda confirmación por pulsación larga tenga la alternativa de diálogo (visible y `accessibilityActions`).
- `AGENTS.md`: not needed.
- `docs/architecture/modules.md` (rutas, `src/decision`, `components/ui`), `docs/domain-model.md` (§ gate Ventana concretado: D1–D3, crisis), `docs/risks-and-open-questions.md` (D1–D12 en Decided; las marcadas para revisión humana): update. `docs/build-brief.md`: not needed.

## Product Rules Impact

- Motor determinista; el LLM no clasifica: **aplica** — clase y acotación salen de `evaluate()`/Hechos confirmados; nada del LLM. Tests: `not_ventana`/`not_canica`, `l_max_not_bounded`.
- Ninguna Ventana sin Pre-mortem/Contención/L_max acotada: **aplica (núcleo)** — D2–D6; un test por campo en servicio y UI; CHECK v1 como respaldo.
- Razonamiento Sellado inmutable y oculto: **aplica** — mismo sellado y triggers; escenario 9.
- Sin probabilidades inventadas: **aplica** — el gate no muestra cifras del sistema; la Confianza sigue vacía por defecto. Test: sin `%` en textos del gate salvo el sufijo de Confianza.
- Contenido en el dispositivo: **aplica** — sin red ni logs; test de `fetch` y de mensajes de error.
- Crisis: **aplica** — D7; escenario 8.
- i18n ES/EN: **aplica** — nuevas claves: `evaluation.commit.{ventanaAction,ventanaHint}` (se borra `ventanaPending`); `commit.ventana.{chip,intro,lMax.{label,hint,a11y},lMaxBlocked.{title,unbounded,unknown,correctFacts},preMortem.{label,placeholder,hint},containment.{label,placeholder,hint},submit,submitHint,holdHint,dialogAction,dialogActionHint,a11yActivate,dialog.{title,body,cancel,confirm}}`; `commit.errors.*` para los 8 códigos nuevos.
- `CONSTRAINTS.md` tocadas: `Clock`, SQL `?`, triggers/CHECK de sellado (sin relajar), migraciones (ninguna, D11), `ENGINE_VERSION` (sin cambio), compromiso (`markCommitted`, sellado, ocultación), `withTransaction` sin anidar, gate de crisis y `src/safety` sin `@/db`, rutas en `Stack.Protected` (ya), i18n/literales, colores de `@/theme` y coral, contenido fuera de logs/rutas/errores, `deleteAllData` (sin almacén nuevo), `await` en tests, tests fuera de `app/`.

## Implementation Plan

1. Servicio: errores, límites, validación Ventana, crisis, `loadCommitForm` ampliado, `sealDecision`, `commitVentanaDecision` + tests unitarios.
2. `VentanaButton` + test de componente.
3. i18n; `CommitCanicaScreen` ampliada (sin renombrar) + `VentanaGateFields`; entrada en `EvaluationScreen`.
4. Tests `renderRouter`; actualizar los existentes; negativas; emulador; docs y evidencia.

## Implementation Tasks

- [ ] `errors.ts`/`commit.ts`/`index.ts` (D2–D7, D10); `commit-ventana.test.ts` (escenarios 1–2, 6–8 de servicio, atomicidad con doble de `db.run`) y crisis Canica en `commit.test.ts`.
- [ ] `VentanaButton.tsx` y `VentanaButton.test.tsx`: `delayLongPress === components.buttonVentana.confirmMs`; `longPress` llama `onConfirm`; `press` no; acción `activate` llama `onAlternative`; deshabilitado no llama nada.
- [ ] i18n ES/EN (EN: Commit Window, Maximum loss (L_max), Pre-mortem, Containment plan, Hold to seal, Confirm with a dialog).
- [ ] Ampliar `CommitCanicaScreen.tsx` en sitio (sin `git mv`), crear `VentanaGateFields.tsx`, `EvaluationScreen` (D9).
- [ ] `src/__tests__/commit-ventana.test.tsx`: escenarios 1, 3, 4, 5, 8, 9 (EN y onboarding); actualizar `commit-canica.test.tsx` y `evaluation-screen.test.tsx`.
- [ ] Regenerar rutas tipadas solo si cambian (no hay rutas nuevas); `./init.sh`.
- [ ] Docs duraderas, `PROGRESS.md` (cerrar la obligación de `ventanaPending` y la de crisis para Criterio/Supuestos), `feature_list.json`, evidencia.

## Verification Plan

- `npx jest src/decision src/components/ui src/__tests__/commit-ventana.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/evaluation-screen.test.tsx` en verde.
- Gate estándar: `./init.sh` (check de `feature_list.json` + typecheck + lint + test); guardas `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `safety-boundaries`, `llm-boundaries` intactas.
- Flujo: `src/__tests__/commit-ventana.test.tsx` (`renderRouter` sobre `./app`).
- Emulador Android compartido + Expo Go, Metro en **puerto 8084** (`npx expo start --android --port 8084`), ES y EN. **Prohibido** `adb shell pm clear` u otro borrado de datos de Expo Go: si aparece `DatabaseVersionError`, se documenta como bloqueo del recorrido (no de la feature) y se entrega con los tests. Datos ficticios, sin contenido personal; nada de contenido en logs. Pasos: Dilema Ventana con L_max acotada → Evaluación con "Comprometer Ventana" → error con Pre-mortem vacío → pulsación corta (pista) → diálogo alternativo → comprometida; Dilema Ventana con L_max no acotada → bloqueo + "Corregir Hechos"; TalkBack opcional (acción "Activar"). Capturas `docs/evidence/commit-ventana-gate/{es,en}-0{1-5}-*.png`. iOS no verificado. Sin `.env` reales ni API keys.

### Negative Checks

1. Quitar la comprobación de Pre-mortem en `validateVentanaCommitInput` → fallan los tests `pre_mortem_empty` (servicio y UI); el CHECK SQL no debe ser lo que los haga pasar (el test comprueba el código del error).
2. Igual con Contención → `containment_empty`.
3. Aceptar `boundedness !== 'unbounded'` (deja pasar `null`) → falla `l_max_unknown`.
4. Quitar la comprobación de acotación → fallan `l_max_not_bounded` y el bloqueo UI.
5. Quitar la exigencia de clase en `commitVentanaDecision` → falla `not_ventana`.
6. Cambiar `onLongPress` por `onPress` en `VentanaButton` → fallan los tests de pulsación corta.
7. Quitar `accessibilityActions`/`onAccessibilityAction` → falla el test de accesibilidad `activate`.
8. Quitar la llamada a `commitTextsHaveCrisisSignal` del servicio → fallan los tests de crisis.
9. Mostrar el Pre-mortem en el estado comprometido → falla el test de "oculto".

Registrar nº de fallos por negativa y confirmar árbol idéntico tras revertir (`git diff --stat`).

## Riesgos

- Conflictos de merge con `decision-barbell-structure` (en paralelo; tocará `src/decision/commit.ts` y `CommitCanicaScreen.tsx`). Mitigación: sin renombrar el fichero ni el componente (D10), lo específico de Ventana en el fichero nuevo `VentanaGateFields.tsx` y cambios mínimos y localizados en `CommitCanicaScreen.tsx`; quien se mergee segunda resuelve el conflicto.
- D7 cambia el comportamiento de `commit-canica-decision` (aceptada) con texto de crisis; sus tests se amplían.
- Pulsación larga y `accessibilityAction` con RNTL v14 sin precedente en el repo; TalkBack en dispositivo es manual y opcional.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), comandos focalizados, tabla de negativas, capturas ES/EN o bloqueo documentado del emulador; en `docs/evidence/commit-ventana-gate/evidence.md` al aceptar.

## Validator Checklist

- [ ] Ventana solo con L_max `bounded` (Hechos), texto de L_max, Pre-mortem y Contención; cada ausencia probada en servicio y UI sin escrituras.
- [ ] Pulsación larga 1,2 s desde el token; pulsación corta no compromete; diálogo alternativo visible y por `accessibilityActions`, con Cancelar sin efecto.
- [ ] Transacción única reutilizada; clases cruzadas rechazadas; sin migración; triggers intactos.
- [ ] Crisis antes de validar/transaccionar en ambos servicios y en la UI.
- [ ] Nada sellado visible; ES/EN; sin `fetch`; nota `ventanaPending` eliminada; coral solo donde toca.
- [ ] Negativas ejecutadas y revertidas; guardas intactas; docs, `PROGRESS.md`, `feature_list.json` actualizados; sin trabajo de Barbell ni de otras features.

## Notas de implementación (sesión 029)

- I1 — Negativa 4: quitar la comprobación de acotación en `validateVentanaCommitInput` hace fallar los tests de servicio (`l_max_not_bounded`, `l_max_unknown`, orden D5), pero **no** el bloqueo de la UI: la pantalla deshabilita el Botón Ventana y la alternativa leyendo `lMaxByOption` (Hechos), independiente del validador. Es defensa en profundidad, no un hueco.
- I2 — Crisis en la pantalla: `router.push('/recursos-ayuda')` sin `dismissTo('/')` (a diferencia de `FactsForm`), para que "Atrás" vuelva al formulario con lo escrito en memoria, como pide D7.
- I3 — La duración real de la pulsación larga se prueba con `userEvent.longPress` (600 ms no confirma, 1300 ms sí) porque el `delayLongPress` no llega al elemento host en RNTL v14.
- I4 — El título de la pila sigue siendo `commit.title` ("Comprometer Decisión") también en Ventana; el chip `VENTANA` y la intro `commit.ventana.intro` identifican el gate.
