# Feature Implementation Spec: El usuario plantea un Dilema y se guarda como Borrador

## Source Feature

- `id`: dilemma-draft-capture
- `area`: intake
- `depends_on`: [`design-theme-tokens`, `i18n-es-en`, `local-db-schema`] (todas `accepted`, HEAD df9b56f)
- `status`: not_started (al planificar, 2026-11-26)
- `source`: `feature_list.json` (verificación: "Test de componente: crear Dilema con 2 Opciones + statu quo y recuperarlo tras recargar", "Captura en ES"; nota: referencia visual `1_decision_intake.png`, sin dictado por voz)

## Goal

Primera feature que crea datos de dominio desde la UI. En la pestaña Intake el usuario pulsa "Plantear un Dilema", escribe el texto del Dilema (con plantillas de arquetipo opcionales), añade sus Opciones y ve siempre la Opción de statu quo ("No actuar / mantener la situación actual"). Al pulsar "Guardar borrador" el Dilema queda en SQLite con estado `draft` junto a sus Opciones. Intake lista los Borradores; al reabrir la app (incluso tras un force-stop) siguen ahí y se pueden abrir y editar. Todo queda en el dispositivo.

## Decisiones (las marcadas con Qn dependen de una pregunta abierta; se implementa la recomendación salvo que el usuario decida otra cosa)

- **Qué introduce el usuario**: texto del Dilema (obligatorio), arquetipo (opcional, uno o ninguno) y de 0 a 5 Opciones propias (texto libre). La Opción de statu quo la crea el sistema.
- **Statu quo (Q2, Q3)**: se crea **automáticamente** en la misma transacción que el Dilema, `is_status_quo = 1`, `hidden = 0`, `position = 0`, `description` = `t('intake.statusQuoOption')` en el **idioma del Dilema** (`i18n.getFixedT(language)`), guardada como dato (no se re-traduce al cambiar el idioma de la UI, igual que el resto del contenido). En esta feature **no es editable, ni ocultable, ni borrable**; en el editor se muestra al final de la lista con el chip neutro `STATU QUO`, sin botón de quitar.
- **Opciones propias**: `position` 1..n en el orden del formulario. Las filas vacías (tras `trim`) se descartan al guardar; no se guardan Opciones vacías.
- **Límites (Q7)**: texto del Dilema 1–2000 caracteres tras `trim`; descripción de Opción 1–200 tras `trim`; máximo 5 Opciones propias (6 con statu quo); sin duplicados (comparación `trim` + minúsculas, incluido el texto del statu quo). `maxLength` en los `TextInput` y la misma validación en el servicio (fuente de verdad: `DRAFT_LIMITS`). Contador `{{count}}/{{max}}` bajo el texto del Dilema.
- **Mínimo de Opciones (Q5)**: un Borrador se puede guardar con **0 Opciones propias** (el LLM las propondrá en `llm-facts-prefill`; `domain-model.md`: "el LLM propone Opciones"). El mínimo "1 Opción + statu quo" lo exigirá `facts-manual-form` antes de confirmar Hechos. El formulario nuevo muestra 2 filas de Opción vacías para invitar a escribirlas.
- **Arquetipos (Q1)**: lista cerrada de códigos en `src/intake/archetypes.ts`: `career`, `money`, `housing`, `relationships`, `learning`. Se guardan en `dilemma.archetype` (TEXT existente). Chips seleccionables (radio, uno o ninguno; pulsar el seleccionado lo deselecciona). Al elegir uno **con el texto vacío**, se inserta su plantilla inicial (`intake.archetypes.<code>.template`, idioma activo) para que el usuario la complete; con texto ya escrito solo se etiqueta, nunca se sobrescribe. El arquetipo no influye en el Motor.
- **Ciclo de vida (Q4)**: **guardado explícito** con el botón primario anclado abajo "Guardar borrador". No hay filas vacías en la base: el Dilema se crea al primer guardado válido. Guardar un Borrador nuevo o editado vuelve a Intake (`router.back()`), donde aparece primero. Si el usuario sale del editor con cambios sin guardar (back/gesto/header), `usePreventRemove` (exportado por `expo-router`) muestra `Alert` "¿Salir sin guardar?" con "Seguir editando" / "Salir" (no usar el término de dominio "Descartar"). El botón de guardar se deshabilita mientras guarda (evita dos `withTransaction` simultáneas).
- **Varios Borradores**: sí. Intake lista todos los Dilemas `draft` por `updated_at` desc (luego `id` desc). Cada fila: texto (2 líneas), chip `BORRADOR` y "{{count}} Opciones + statu quo". Estado vacío con una frase. Esta feature no lista `evaluated` (no existen aún).
- **Edición**: solo de Dilemas `draft`. Guardar actualiza `text`, `archetype` y `updated_at` (Clock) **con `WHERE status = 'draft'`**, borra las Opciones propias y las re-inserta en orden (los ids de las Opciones propias cambian; nada las referencia en `draft`; Q8). El statu quo conserva id. `language` y `created_at` no cambian. Si el id no existe o no es `draft`, el editor muestra un estado "Este Dilema ya no está disponible" con botón para volver; no edita.
- **Idioma del Dilema**: `i18n.resolvedLanguage` (`es`/`en`) en el momento de la creación.
- **Migración**: **ninguna**. El esquema v1 ya tiene `dilemma.text/archetype/language/status/updated_at` y `option.position/description/is_status_quo/hidden` con `option_one_status_quo`.
- **Privacidad**: el contenido solo va a `antifragile.db`. Prohibido en `console.*`, AsyncStorage, red, parámetros de ruta (solo el `id` numérico) y mensajes de error (`DraftValidationError`/`DraftNotEditableError` llevan códigos, nunca el texto).

## Non-Goals

- LLM, proxy, prefill o extracción de Opciones (`llm-proxy-extraction`, `llm-facts-prefill`); detección de crisis (`crisis-signal-interruption`).
- Formulario de Hechos, evaluación o transición `draft → evaluated` (`facts-manual-form`, `evaluation-screen`).
- Descartar o borrar Dilemas (`dilemma-discard`): sin botón de borrar ni de descartar.
- Ocultar/editar el statu quo, reordenar Opciones, dictado por voz, autosave, búsqueda o filtros.
- Cambios de esquema o de triggers en `src/db/migrations.ts`.

## Job Story

Cuando tengo una decisión abierta que me ronda la cabeza,
quiero escribirla con mis alternativas y guardarla aunque aún no esté completa,
para retomarla más tarde sin perder nada y sin que salga de mi móvil.

## Acceptance Scenarios

1. **Crear con 2 Opciones**: Given Intake sin Borradores (ves el estado vacío). When pulsas "Plantear un Dilema", escribes el texto, eliges arquetipo `career`, rellenas 2 Opciones y pulsas "Guardar borrador". Then vuelves a Intake y ves el Borrador con "2 Opciones + statu quo"; en la base hay 1 `dilemma` (`draft`, `archetype='career'`, `language='es'`) y 3 `option` (statu quo `position 0`, propias 1 y 2), con fechas del Clock.
2. **Statu quo siempre visible**: Given el editor de un Dilema nuevo. Then la fila "No actuar / mantener la situación actual" aparece al final con chip `STATU QUO` y sin botón de quitar, aunque no haya Opciones propias.
3. **Persistencia tras reiniciar**: Given un Borrador guardado. When la app se cierra (force-stop) y se reabre. Then Intake lo lista y al abrirlo el editor muestra texto, arquetipo, las 2 Opciones y el statu quo.
4. **Editar**: Given un Borrador. When cambias el texto, quitas una Opción, añades otra y guardas. Then se guarda lo nuevo, `updated_at` avanza, el statu quo conserva id y el Borrador sube al primer puesto de Intake.
5. **Validación**: Given el editor. When guardas con el texto vacío o solo espacios, o con dos Opciones iguales. Then aparece un error inline accesible (`accessibilityLiveRegion="polite"`) y no se escribe nada en la base.
6. **Límite de Opciones**: Given 5 Opciones propias. Then "Añadir Opción" está deshabilitado (`accessibilityState.disabled`).
7. **Plantilla de arquetipo**: con el texto vacío, elegir `money` inserta su plantilla; con texto escrito, elegir otro arquetipo no cambia el texto.
8. **Salir sin guardar**: Given cambios sin guardar. When pulsas atrás. Then aparece "¿Salir sin guardar?"; "Seguir editando" se queda, "Salir" vuelve sin escribir en la base.
9. **No editable**: Given un Dilema `discarded` (sembrado por test). When abres `/dilema/<id>`. Then ves "Este Dilema ya no está disponible" y `saveDraft` con ese id lanza `DraftNotEditableError` sin cambios.
10. **Gate**: sin aviso aceptado, `/dilema/nuevo` redirige a `/onboarding`.
11. **Bilingüe**: con la UI en inglés todos los textos del editor e Intake salen en inglés; el texto del usuario y el statu quo ya guardado no se traducen.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `feature_list.json`, `CONTEXT.md`, `docs/build-brief.md` (rebanada paso 1), `docs/domain-model.md` (Dilema, Opción, statu quo, estados, casos límite), `docs/technical-discovery.md`, `docs/risks-and-open-questions.md`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `DESIGN.md`, `docs/design/source/stitch/1_decision_intake.png`.
- `app/_layout.tsx` (Stack + `Stack.Protected`), `app/(tabs)/index.tsx` (placeholder con `TODO(dilemma-draft-capture)`), `src/components/PlaceholderScreen.tsx`, `LanguageSelector.tsx` (patrón radio accesible), `ui/{Card,Chip,PrimaryButton}.tsx`.
- `src/db/migrations.ts`, `records.ts`, `dilemmaRepository.ts`, `optionRepository.ts`, `transaction.ts`, `index.ts`, `__tests__/persistence.test.ts`; `jest.setup.ts`; `src/__tests__/navigation.test.tsx`, `startup-database.test.tsx`; `src/i18n/locales/es.ts`, `__tests__/no-hardcoded-ui-strings.test.ts`.
- `node_modules/expo-router/build/exports.d.ts`: exporta `usePreventRemove` y `useFocusEffect`.

### Existing Patterns To Follow

- Repositorios `create<X>Repository(db, clock)`, SQL con `?`, fechas de `clock.now().getTime()`; `withTransaction`; `getDatabase()` tras `initDatabase()`.
- Tests de pantalla: `await renderRouter('./app', …)`, `saveDisclaimerAcceptance(0)`, `AsyncStorage.clear()`, `i18n.changeLanguage('es')` y `resetDatabaseForTests()` en `beforeEach`; `jest.mocked(openExpoSqliteDatabase)` para cambiar la base.
- Radios/selección con forma además de color (`LanguageSelector`: indicador `primary`), 44 pt, `accessibilityRole`.

### Current Gaps

- Sin funciones de actualización de Dilema ni de borrado de Opciones por Dilema; sin `src/intake/`; Intake es un placeholder y `navigation.test.tsx` asserta ese placeholder ("PRÓXIMAMENTE" y botón en `/`).
- Sin primitiva de input de texto ni de botón ghost (el token `buttonGhost` existe en `@/theme`).

## Technical Approach

1. **Repositorios** (`src/db/`, sin migración):
   - `dilemmaRepository.updateDraftContent(id, { text, archetype }): Promise<boolean>` — `UPDATE dilemma SET text = ?, archetype = ?, updated_at = ? WHERE id = ? AND status = 'draft'`; `true` si `changes > 0`.
   - `dilemmaRepository.listByStatus(status): Promise<DilemmaRecord[]>` — `ORDER BY updated_at DESC, id DESC`.
   - `optionRepository.deleteUserOptionsByDilemma(dilemmaId): Promise<number>` — `DELETE FROM option WHERE dilemma_id = ? AND is_status_quo = 0`.
   - Ninguna toca el statu quo, el estado ni Dilemas no `draft`.
2. **Servicio** `src/intake/drafts.ts` (sin React): `DRAFT_LIMITS = { textMax: 2000, optionMax: 200, userOptionsMax: 5 }`; `normalizeDraftInput` (trim, descarta Opciones vacías); `validateDraftInput(input, statusQuoLabel)` pura → códigos `text_required | text_too_long | option_too_long | too_many_options | duplicate_option | invalid_archetype`; `createDraft(db, clock, { text, archetype, options, language, statusQuoLabel }) → id` (transacción: Dilema + statu quo + propias); `saveDraft(db, clock, id, { text, archetype, options })` (transacción: `updateDraftContent` → si `false`, `DraftNotEditableError`; borrar propias; insertar 1..n); `loadDraft(db, id) → { dilemma, statusQuo, options } | null` (null si no existe o no es `draft`); `listDrafts(db) → { id, text, archetype, userOptionCount, updatedAt }[]`. Errores en `src/intake/errors.ts` con `code`, sin contenido. `archetypes.ts`: `ARCHETYPES` y `isArchetype`.
3. **UI** (`src/intake/components/`): `DilemmaDraftEditor` (props `dilemmaId?: number`; carga con `loadDraft`; `KeyboardAvoidingView` + `ScrollView` `keyboardShouldPersistTaps="handled"`; tarjeta de texto multilínea con etiqueta, placeholder y contador; `ArchetypeChips` (radiogroup horizontal con scroll, píldoras de 44 pt de alto, `accessibilityRole="radio"` + `accessibilityState.checked`; seleccionado = borde `primary` más indicador de forma (punto relleno, como `LanguageSelector`), nunca solo color); lista `OptionRow` (input + botón "Quitar Opción {{n}}", 44 pt) más fila de statu quo; botón ghost "Añadir Opción"; error inline; `PrimaryButton` "Guardar borrador" fijo abajo; `usePreventRemove(dirty && !saving, …)` con `Alert`). `DraftList` para Intake (filas `Pressable` con `accessibilityRole="button"` y etiqueta "Abrir borrador: {{preview}}"; refresco con `useFocusEffect`). Inputs de texto en `src/components/ui/TextField.tsx` (fondo `surfaceContainerLow`, borde `outlineVariant`, radio 8, `bodyLg`, `onSurface`, placeholder `onSurfaceVariant`); `GhostButton` en `src/components/ui/` con el token `buttonGhost`.
4. **Rutas**: `app/dilema/nuevo.tsx` y `app/dilema/[id].tsx` (finas: renderizan `DilemmaDraftEditor`; `[id]` parsea entero, si no es válido → estado no disponible). Declaradas en `app/_layout.tsx` **dentro** de `Stack.Protected guard={accepted}` con títulos `t('intake.newTitle')` / `t('intake.editTitle')`. `app/(tabs)/index.tsx` pasa a: tarjeta con título, prosa breve, botón "Plantear un Dilema" → `router.push('/dilema/nuevo')`, y `DraftList`. Se elimina `primaryAction` de `PlaceholderScreen` (sin otros usos) y la clave `placeholder.intakePrimaryAction` (pasa a `intake.newDilemma`).
5. **i18n**: claves `intake.*` en `es.ts` y `en.ts` (título de sección, prosa, `newDilemma`, `newTitle`, `editTitle`, `dilemmaLabel`, `dilemmaPlaceholder`, `charCount`, `archetypesLabel`, `archetypes.<code>.{label,template}`, `optionsLabel`, `optionPlaceholder`, `addOption`, `removeOption`, `statusQuoOption`, `statusQuoChip`, `draftChip`, `optionCount`, `emptyDrafts`, `openDraft`, `save`, `errors.<code>`, `leave.{title,body,stay,leave}`, `unavailable.{title,back}`). Statu quo ES "No actuar / mantener la situación actual", EN "Do nothing / keep things as they are".

## Expected File Changes

- `src/db/dilemmaRepository.ts`, `src/db/optionRepository.ts` — modificar (3 funciones).
- `src/intake/{archetypes,drafts,errors,index}.ts` — crear. `src/intake/components/{DilemmaDraftEditor,ArchetypeChips,OptionRow,DraftList}.tsx` — crear.
- `src/components/ui/{TextField,GhostButton}.tsx` + `index.ts` — crear/modificar.
- `app/dilema/nuevo.tsx`, `app/dilema/[id].tsx` — crear. `app/_layout.tsx`, `app/(tabs)/index.tsx`, `src/components/PlaceholderScreen.tsx` — modificar.
- `src/i18n/locales/es.ts`, `en.ts` — modificar.
- Tests: `src/db/__tests__/repositories.test.ts` (ampliar), `src/intake/__tests__/drafts.test.ts`, `src/intake/__tests__/archetypes.test.ts`, `src/__tests__/dilemma-draft.test.tsx` (crear), `src/__tests__/navigation.test.tsx` (ajustar: las aserciones de placeholder de `/` pasan a `/activas`; Intake se comprueba por su nueva tarjeta y botón — cambio explícito, no relajación).
- `docs/evidence/dilemma-draft-capture/*.png`, `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/risks-and-open-questions.md`, `feature_list.json`, `PROGRESS.md`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (tokens vinculantes) y `1_decision_intake.png` (solo la tarjeta "Articulate the Fork" + "Archetype accelerators"; nada de dictado, clasificación, "% Conf", sesión ni semilla).
- Tarjetas `Card`; título `headlineMd`; etiquetas de sección `labelLg` `onSurfaceVariant`; chips `BORRADOR`/`STATU QUO` tono `neutral` (nunca coral ni ámbar); contador `labelMd` mono. Esmeralda solo en el botón primario y el indicador de selección. Sin colores literales, sin `fontWeight` con Inter.
- Estados: vacío de Intake, lista, editor nuevo, editor cargado, error de validación, 5 Opciones (añadir deshabilitado), guardando, no disponible, diálogo de salida. Sin truncados de ancho fijo (ES ~30 % más largo); probar `font_scale` 1.3.
- Nuevo artefacto de diseño: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: actualizar — `src/intake/`, rutas `dilema/nuevo` y `dilema/[id]`, nuevas funciones de repositorio, primitivas `TextField`/`GhostButton`, Intake ya no es placeholder.
- `CONSTRAINTS.md`: actualizar — MUST NOT registrar ni enviar contenido de Dilemas/Opciones (`console.*`, AsyncStorage, parámetros de ruta salvo id, mensajes de error) fuera de `antifragile.db` hasta que exista el cliente del proxy; MUST editar texto/Opciones solo con `status = 'draft'` en la cláusula `WHERE`.
- `AGENTS.md`: no necesario (no cambia el flujo).
- `docs/risks-and-open-questions.md`: registrar en Decided las respuestas a Q1–Q8.
- `docs/domain-model.md`: actualizar solo si el usuario resuelve Q2 distinto (statu quo no ocultable en MVP) — añadir nota.

## Implementation Plan

1. Repositorios + tests. 2. `src/intake` servicio, arquetipos, errores + tests. 3. Primitivas `TextField`/`GhostButton`. 4. Catálogos ES/EN. 5. Editor, chips, lista. 6. Rutas y `_layout`; Intake. 7. Tests de pantalla y ajuste de `navigation.test.tsx`. 8. `./init.sh`, negativas, emulador. 9. Docs, evidencia, `feature_list.json`, `PROGRESS.md`.

## Implementation Tasks

- [ ] Añadir `updateDraftContent`, `listByStatus`, `deleteUserOptionsByDilemma` con tests (incluido que `updateDraftContent` devuelve `false` en `discarded`/`committed`).
- [ ] Implementar `src/intake/` con validación pura y transacciones.
- [ ] Crear `TextField`, `GhostButton`, `ArchetypeChips`, `OptionRow`, `DraftList`, `DilemmaDraftEditor`.
- [ ] Añadir claves ES/EN; pasar las guardas de literales y colores.
- [ ] Crear rutas dentro del grupo protegido; reescribir Intake; quitar `primaryAction`.
- [ ] Tests de integración y ajuste de navegación; negativas; emulador; docs.

## Verification Plan

- `./init.sh` → exit 0 (typecheck, lint, todas las suites; las 543 pruebas previas siguen verdes salvo los ajustes explícitos de `navigation.test.tsx`).
- `src/intake/__tests__/drafts.test.ts` (node:sqlite `:memory:` + `runMigrations`, `createFixedClock`): crear con 2 Opciones → 3 filas, statu quo `position 0` con el texto del idioma del Dilema (ES y EN), fechas del Clock; `saveDraft` con `advanceBy` → `updated_at` nuevo, `created_at` y `language` iguales, statu quo con mismo id, propias reemplazadas en orden; cada código de validación sin escritura; `DraftNotEditableError` en `discarded` sin cambios; `listDrafts` excluye no-`draft` y ordena; `console.*` espiado: ninguna llamada con el texto.
- `src/__tests__/dilemma-draft.test.tsx` (`renderRouter`): escenarios 1, 2, 4–8, 10, 11; **persistencia tras reinicio** (escenario 3): `jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(<fichero en os.tmpdir()>))`, crear por UI, `unmount`, `await getDatabase().close()`, `resetDatabaseForTests()`, volver a `renderRouter` → migraciones reales `v1 -> v1`, el Borrador listado y el editor con texto, arquetipo, 2 Opciones y statu quo; borrar el directorio temporal en `afterEach`.
- Negativas (aplicar, ver fallar, revertir; registrar):
  1. Quitar la inserción del statu quo en `createDraft` → fallan drafts y pantalla.
  2. Quitar `AND status = 'draft'` de `updateDraftContent` → falla el test de `discarded`.
  3. Añadir `console.log(input.text)` en `saveDraft` → falla el test de privacidad.
  4. Declarar `dilema/nuevo` fuera de `Stack.Protected` → falla el escenario 10.
  5. Literal `'Guardar borrador'` en el editor → falla `no-hardcoded-ui-strings`.
- Emulador Android + Expo Go (`npx expo start`), ES: Intake vacío → crear Borrador con arquetipo y 2 Opciones → Intake con el Borrador → `adb shell am force-stop host.exp.exponent` → relanzar → Borrador listado → abrirlo con contenido intacto; editor en EN; `font_scale` 1.3; diálogo de salida.
- E2E: no hay harness persistente; la integración con `renderRouter` + SQLite en fichero cubre el flujo; el reinicio real se prueba en emulador.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultado de las 5 negativas.
- Capturas en `docs/evidence/dilemma-draft-capture/`: `intake-empty-es.png`, `editor-filled-es.png`, `intake-list-es.png`, `after-force-stop-es.png`, `editor-reopened-es.png`, `editor-en.png`, `font-scale-1.3.png`, `leave-dialog-es.png`.
- `feature_list.json` → `dilemma-draft-capture.evidence`; sesión en `PROGRESS.md`.

## Validator Checklist

- [ ] Sin LLM, Hechos, evaluación, descarte ni migración; sin cambios en triggers.
- [ ] Statu quo creado automáticamente, visible, no editable ni borrable en la UI.
- [ ] Límites y validación iguales en UI y servicio; nada se escribe si la validación falla.
- [ ] Edición solo de `draft` (cláusula `WHERE`); fechas del Clock; SQL parametrizado.
- [ ] Sin contenido en logs, AsyncStorage, rutas ni errores.
- [ ] Rutas nuevas dentro del grupo protegido; textos ES/EN; 44 pt; roles y estados accesibles; tokens.
- [ ] Persistencia probada con migraciones reales tras cerrar y reabrir, y en emulador tras force-stop.
- [ ] `navigation.test.tsx` ajustado explícitamente, sin relajar otras aserciones.
- [ ] Docs, evidencia, `feature_list.json` y `PROGRESS.md` actualizados.

## Open Questions (con recomendación)

- **Q1 Arquetipos**: ningún documento define la lista ni qué hace una "plantilla". Recomendado: 5 códigos (`career`, `money`, `housing`, `relationships`, `learning`) con plantilla insertada solo si el texto está vacío. Alternativas: solo etiqueta; lista distinta.
- **Q2 Ocultar el statu quo**: `domain-model.md` dice "que el usuario puede ocultar"; `feature_list.json` dice "aparece siempre". Recomendado: no ocultable en esta feature (`hidden = 0`); ocultar, si se quiere, en `facts-manual-form`/`evaluation-screen`.
- **Q3 Texto del statu quo**: fijo vs editable (p. ej. "seguir en mi empleo"). Recomendado: fijo, localizado al idioma del Dilema y guardado.
- **Q4 Autosave vs guardado explícito**: el feature solo exige persistir. Recomendado: explícito + diálogo al salir con cambios. Alternativa: autosave con debounce (más robusto ante cierres, más complejo de testear).
- **Q5 Mínimo de Opciones**: `domain-model.md` "mínimo una Opción + statu quo", verificación "2 Opciones + statu quo", y el LLM propone Opciones. Recomendado: el Borrador admite 0 propias; el mínimo 1 + statu quo lo exige `facts-manual-form`.
- **Q6 Qué lista Intake**: recomendado solo `draft` ahora; `evaluation-screen`/`dilemma-discard` amplían.
- **Q7 Límites numéricos** (2000/200/5): sin fuente en los docs; recomendado estos valores (coste del proxy y legibilidad).
- **Q8 Ids de Opciones al editar**: recomendado reemplazar las propias (ids nuevos); ninguna tabla las referencia en `draft`. Revisar si `facts-manual-form` guarda Hechos por id antes del sellado.

## Riesgos

- Contenido sensible persistido antes de la detección de crisis (`crisis-signal-interruption` lo cubrirá al pedir análisis); queda solo en el dispositivo.
- `withTransaction` sin mutex: mitigado deshabilitando el guardado en curso; un segundo guardado concurrente desde otra pantalla no existe aún.
- `usePreventRemove` + gesto atrás de Android en Expo Go: verificar en emulador; si no intercepta, registrar en `PROGRESS.md` y usar `navigation.addListener('beforeRemove')`.
- La guarda de literales es heurística por línea: revisar a mano textos JSX multilínea del editor.
