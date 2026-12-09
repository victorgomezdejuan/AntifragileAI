# Feature Implementation Spec: El usuario descarta o borra un Dilema

## Source Feature

- `id`: dilemma-discard
- `area`: intake
- `depends_on`: [`dilemma-draft-capture`] (`accepted`; HEAD 9f394d2)
- `status`: not_started (al planificar, 2026-12-08; issue GitHub #11, rama `feature/dilemma-discard`, worktree propio)
- `source`: `feature_list.json` (verificación: "Test de máquina de estados: Borrador/Evaluado → Descartado; Comprometido no puede descartarse")

## Goal

El usuario puede **descartar** un Dilema que está en Borrador (`draft`) o Evaluado (`evaluated`): pasa al estado terminal `discarded`, sale de la lista de Borradores y ya no se puede editar. Después puede **borrarlo**: se elimina de `antifragile.db` junto con sus Opciones y Hechos y desaparece de Intake. Un Dilema Comprometido (`committed`) nunca puede descartarse ni borrarse por esta vía. Todo es local y offline.

## Decisiones (sesión no interactiva: se toma la opción recomendada y se registra el motivo)

Cada decisión la debe registrar también el implementer en `docs/risks-and-open-questions.md`, sección "Decided", con el formato de las entradas existentes (`dilemma-discard`, fecha, "decisión del planner en sesión no interactiva siguiendo la opción recomendada").

- **D1 — Sin migración**: el esquema v1 ya admite `status = 'discarded'` (CHECK) y el trigger `dilemma_status_final` hace terminales `committed` y `discarded`; las FK `ON DELETE CASCADE` (`option`, `option_facts`, `decision`) y `PRAGMA foreign_keys = ON` cubren el borrado. **Motivo**: no tocar `src/db/migrations.ts` (fichero compartido con features paralelas) ni el número de versión. Descartada: columna `discarded_at` (no la pide nada; `updated_at` basta para ordenar).
- **D2 — Dos pasos, como dice `docs/domain-model.md`** ("`Descartado` (terminal, borrable)"): descartar no borra; borrar solo se ofrece para Dilemas `discarded`. No hay "restaurar" (el trigger lo impide y el dominio lo define terminal). **Motivo**: fidelidad a la máquina de estados y a la verificación de la feature. Descartadas: borrar directamente desde el Borrador (salta el estado) y "papelera" restaurable (contradice el dominio).
- **D3 — Dónde se descarta**: en el editor de un Borrador existente (`/dilema/[id]`), tarjeta al final del formulario con `GhostButton` "Descartar Dilema" y confirmación `Alert` ("Cancelar" / "Descartar", estilo `destructive`). Si hay cambios sin guardar, el cuerpo del diálogo avisa de que se pierden y, tras descartar, se sale sin el diálogo "¿Salir sin guardar?". Los Dilemas `evaluated` aún no tienen pantalla (la crea `evaluation-screen`): el **servicio** los acepta y se prueba; el punto de entrada en la UI para `evaluated` queda como obligación de `evaluation-screen` (registrar en `PROGRESS.md`).
- **D4 — Dónde se borra**: Intake añade, debajo de "Borradores", una sección "Descartados" (componente nuevo `DiscardedList`) que **solo se renderiza si hay al menos uno**; cada fila muestra el texto (2 líneas), chip neutro `DESCARTADO` y un `GhostButton` "Borrar" con confirmación `Alert` ("Cancelar" / "Borrar", `destructive`). La fila no navega (un descartado no es editable). Tras borrar, la lista se recarga: el Dilema desaparece de Intake. **Motivo**: es el único sitio de la app donde viven los Dilemas no comprometidos; no crea rutas nuevas ni toca `DraftList` (menos conflictos con `evaluation-screen`, que ampliará la lista de Intake). Descartada: pantalla/ruta "Descartados" aparte (más superficie, otra ruta protegida).
- **D5 — Reglas de escritura en la cláusula `WHERE`** (igual que `updateDraftContent`): descartar = `UPDATE dilemma SET status = 'discarded', updated_at = ? WHERE id = ? AND status IN ('draft', 'evaluated')`; borrar = `DELETE FROM dilemma WHERE id = ? AND status = 'discarded'`. Si no cambia ninguna fila, el servicio lanza un error con código e id y no toca nada. Cada operación es una sola sentencia (atómica, cascada incluida): **sin `withTransaction`** (evita el riesgo abierto de transacciones concurrentes). `facts_confirmed_at` no se toca.
- **D6 — Errores**: `DilemmaNotDiscardableError` (`code = 'dilemma_not_discardable'`, `dilemmaId`) y `DilemmaNotDeletableError` (`code = 'dilemma_not_deletable'`, `dilemmaId`) en `src/intake/errors.ts`; sin contenido. Descartar uno ya `discarded`, `committed` o inexistente lanza el primero; borrar uno no `discarded` o inexistente, el segundo.
- **D7 — Sin coral**: los botones son `GhostButton` neutros; el énfasis destructivo lo da el `Alert` nativo. **Motivo**: `CONSTRAINTS.md` reserva el coral; aunque permite "acciones irreversibles", no hay primitiva destructiva en `src/components/ui` y crearla excede el alcance.
- **D8 — Accesibilidad del botón "Borrar"**: varias filas tendrían el mismo nombre accesible; se añade a `GhostButton` una prop **opcional** `accessibilityLabel` (cambio compatible) y cada fila usa `intake.discarded.deleteLabel` ("Borrar Dilema descartado: {{preview}}").

## Non-Goals

- Pantalla de Evaluación o cualquier UI para Dilemas `evaluated` (`evaluation-screen`); pasar a `evaluated`.
- Borrar Decisiones o Dilemas `committed` (feature futura; riesgo "Borrar una Decisión…" sigue abierto); borrar todos los datos (`delete-all-data`).
- Restaurar un descartado, papelera, deshacer, borrado múltiple, migraciones nuevas, cambios en `src/engine/`.

## Job Story

Cuando un Dilema que planteé ya no me importa o lo resolví por otra vía,
quiero descartarlo y, si quiero, borrarlo de mi dispositivo,
para que Intake solo muestre lo que sigo pensando y no quede rastro de lo que no quiero guardar.

## Users And Permissions

- Usuario con el aviso aceptado: descarta sus Borradores (UI) y Evaluados (servicio); borra solo descartados. Sin aviso aceptado no llega a Intake (gate existente).

## Acceptance Scenarios

1. **Descartar un Borrador (máquina de estados)**: Given un Borrador guardado. When en su editor pulsa "Descartar Dilema" y confirma "Descartar". Then vuelve a Intake; el Dilema no está en "Borradores" y aparece en "Descartados" con chip `DESCARTADO`; en la base `status = 'discarded'`, `updated_at` del Clock, texto, Opciones y `option_facts` intactos.
2. **Cancelar**: When pulsa "Descartar Dilema" y elige "Cancelar". Then sigue en el editor y la base no cambia.
3. **Evaluado → Descartado** (servicio): Given un Dilema sembrado `evaluated`. When `discardDilemma`. Then pasa a `discarded`.
4. **Comprometido no puede descartarse**: Given un Dilema `committed` (con o sin Decisión sembrada). When `discardDilemma`. Then `DilemmaNotDiscardableError` y estado, texto, Opciones y Decisión sin cambios. Igual para un `discarded` (no se re-descarta) y un id inexistente.
5. **Descartar con cambios sin guardar**: Given el editor con texto modificado sin guardar. When descarta y confirma. Then un único `Alert` (el de descartar; nunca "¿Salir sin guardar?"), vuelve a Intake y el texto sin guardar no se persiste.
6. **Borrar un descartado**: Given un descartado con Hechos confirmados. When en Intake pulsa "Borrar" en su fila y confirma "Borrar". Then la fila desaparece y, si era el único, la sección "Descartados" ya no se muestra; en la base 0 filas de ese Dilema en `dilemma`, `option` y `option_facts`; los demás Dilemas siguen intactos. "Cancelar" no borra nada.
7. **Solo se borran descartados**: `deleteDiscardedDilemma` sobre `draft`, `evaluated`, `committed` o inexistente → `DilemmaNotDeletableError` sin borrar nada.
8. **No editable tras descartar**: `/dilema/<id>` y `/hechos/<id>` de un descartado muestran el estado "no disponible" (comportamiento existente; se comprueba en el flujo).
9. **Bilingüe y privacidad**: en EN todos los textos nuevos salen en inglés y el texto del Dilema no se traduce; en todo el flujo `fetch` no se llama y ningún `console.*` ni mensaje de error contiene texto del Dilema u Opciones.

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `CONTEXT.md` (Dilema "puede … descartarse"), `docs/domain-model.md` (estados del Dilema, casos límite "Borrado"), `docs/risks-and-open-questions.md` (Q6 "Intake lista solo Borradores… `dilemma-discard` la ampliará"), `docs/architecture/modules.md` (intake), `DESIGN.md` (coral), `docs/specs/facts-manual-form.md`, `.claude/skills/feature-spec/references/spec-template.md`. Mockups de Stitch: ninguno muestra descartar/borrar (grep).
- `src/db/migrations.ts` (CHECK de `status`, `dilemma_status_final`, cascadas, `option_facts_sealed_*` solo en `committed`), `src/db/dilemmaRepository.ts` (`delete` sin filtro de estado, `listByStatus`), `src/db/connection.ts` (`foreign_keys = ON`), `src/db/records.ts`, `src/db/transaction.ts`.
- `src/intake/drafts.ts`, `errors.ts`, `index.ts`, `components/DilemmaDraftEditor.tsx` (`usePreventRemove`, `leaving`/`disablePrevention`, estado `unavailable`), `components/DraftList.tsx` (`useFocusEffect`), `src/components/ui/GhostButton.tsx`, `app/(tabs)/index.tsx`, `app/dilema/[id].tsx`, `src/i18n/locales/es.ts` (bloque `intake`).
- Tests: `src/__tests__/dilemma-draft.test.tsx` (escenario 8 `Alert` espiado, escenario 9 descartado no editable), `src/db/__tests__/repositories.test.ts` (l. 222: lista exacta de funciones de `repos.dilemmas`), `sealed-immutability.test.ts` (l. 63–78), `src/intake/__tests__/drafts.test.ts` (privacidad `console.*`).

### Existing Patterns To Follow

- Servicio sin React `(db, clock, …)` con errores de código + id; repositorio con estado en el `WHERE` y retorno `boolean` por `changes`; componentes en `src/intake/components/` con `getDatabase()` + `systemClock` y recarga con `useFocusEffect`; errores de carga silenciosos (sin registrar).
- Tests de flujo: `renderRouter('./app', { initialUrl: '/' })`, `saveDisclaimerAcceptance(0)`, `resetDatabaseForTests()`, sembrar con `createDraft`/`confirmFacts`/`createDilemmaRepository(...).create({ status })`, `jest.spyOn(Alert, 'alert')` y pulsar `buttons[i].onPress`, spies restaurados uno a uno.

### Current Gaps

- No hay servicio ni UI para descartar o borrar; `listDrafts` ya excluye descartados; `repos.dilemmas.delete` borra cualquier estado (no se usa desde la UI y no se toca).

## Technical Approach

1. **Repositorio** (`dilemmaRepository.ts`): `discard(id): Promise<boolean>` y `deleteDiscarded(id): Promise<boolean>` con las sentencias de D5 (parámetros `?`, `updated_at` de `clock.now().getTime()`).
2. **Servicio** `src/intake/discard.ts` (sin React): `discardDilemma(db, clock, id)` (lanza `DilemmaNotDiscardableError` si `false`), `deleteDiscardedDilemma(db, clock, id)` (lanza `DilemmaNotDeletableError` si `false`), `listDiscarded(db): Promise<DiscardedSummary[]>` (`{ id, text, updatedAt }`, vía `listByStatus('discarded')`, `updated_at` desc). Reexportar en `src/intake/index.ts`.
3. **Editor**: si `!isNew`, tarjeta final (`testID="draft-discard"`) con `GhostButton` "Descartar Dilema" (`testID="discard-dilemma"`, deshabilitado mientras guarda o descarta). Al confirmar: `discardDilemma`; si va bien, `setLeaving(true)`, `disablePrevention()`, `goBack()`; `DilemmaNotDiscardableError` → `setStatus('unavailable')`; otro error → mensaje `intake.discard.failed` en el área de error del footer.
4. **Intake**: `DiscardedList` (`testID="discarded-list"`, filas `discarded-row-<id>`, botón `discarded-delete-<id>`) renderizado en `app/(tabs)/index.tsx` tras `DraftList`; devuelve `null` mientras carga o sin descartados. Tras borrar, recarga; error → texto `intake.discarded.failed` con `accessibilityRole="alert"`. Estilos de fila iguales a `DraftList` con tokens de `@/theme`.
5. **`GhostButton`**: prop opcional `accessibilityLabel` (D8).

## Expected File Changes

- `src/db/dilemmaRepository.ts` — modify (`discard`, `deleteDiscarded`).
- `src/intake/discard.ts` — create; `src/intake/errors.ts`, `src/intake/index.ts` — modify.
- `src/intake/components/DiscardedList.tsx` — create; `src/intake/components/DilemmaDraftEditor.tsx` — modify; `src/components/ui/GhostButton.tsx` — modify (prop opcional).
- `app/(tabs)/index.tsx` — modify (una línea + import).
- `src/i18n/locales/es.ts`, `en.ts` — modify: **un solo bloque contiguo** al final de `intake` (tras `factsConfirmedChip`).
- Tests: `src/intake/__tests__/discard.test.ts` (create), `src/__tests__/dilemma-discard.test.tsx` (create), `src/db/__tests__/repositories.test.ts` (añadir `discard`/`deleteDiscarded` a la lista exacta de l. 222 y tests de repositorio).
- Docs: ver "Durable Documentation Impact". **No** tocar `src/db/migrations.ts`, `DraftList.tsx`, `src/engine/`.

## Visual Design Impact

- UI: sí. Fuente: `DESIGN.md` (Card, ghost button, chip neutro, 44 pt, sin coral; D7). Sin mockup específico; no hace falta artefacto nuevo.
- Estados: editor con tarjeta "Descartar Dilema"; diálogos de descartar y borrar; Intake con y sin sección "Descartados"; error de borrado/descartado.

## i18n Impact (ES / EN, bloque `intake`)

- `discard.action`: "Descartar Dilema" / "Discard Dilemma"
- `discard.confirmTitle`: "¿Descartar este Dilema?" / "Discard this Dilemma?"
- `discard.confirmBody`: "Dejará de estar entre tus Borradores y no podrás volver a editarlo. Los cambios sin guardar se perderán. Después podrás borrarlo desde Intake." / "It will leave your Drafts and you won't be able to edit it again. Unsaved changes will be lost. You can delete it later from Intake."
- `discard.cancel`: "Cancelar" / "Cancel"; `discard.confirm`: "Descartar" / "Discard"
- `discard.failed`: "No se pudo descartar el Dilema. Inténtalo de nuevo." / "The Dilemma could not be discarded. Try again."
- `discarded.label`: "Descartados" / "Discarded"; `discarded.chip`: "DESCARTADO" / "DISCARDED"
- `discarded.delete`: "Borrar" / "Delete"; `discarded.deleteLabel`: "Borrar Dilema descartado: {{preview}}" / "Delete discarded Dilemma: {{preview}}"
- `discarded.confirmTitle`: "¿Borrar este Dilema?" / "Delete this Dilemma?"
- `discarded.confirmBody`: "Se borrará de este dispositivo con sus Opciones y Hechos. No se puede deshacer." / "It will be deleted from this device with its Options and Facts. This cannot be undone."
- `discarded.failed`: "No se pudo borrar el Dilema. Inténtalo de nuevo." / "The Dilemma could not be deleted. Try again."
- El "Cancelar" del diálogo de borrar reutiliza `discard.cancel`.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update mínimo — línea de `src/intake/` ("… descarte y borrado de Dilemas (`discard.ts`)") y línea de estado.
- `CONSTRAINTS.md`: update — nueva regla: "**MUST** descartar solo con `status IN ('draft', 'evaluated')` en el `WHERE` del propio `UPDATE` (`dilemmaRepository.discard`) y borrar desde la UI solo Dilemas `discarded` con `status = 'discarded'` en el `WHERE` del `DELETE` (`deleteDiscarded`); **MUST NOT** ofrecer en la UI el borrado de Dilemas en otro estado. Motivo: Comprometido es terminal y su Razonamiento Sellado no se pierde por un borrado accidental; descartar primero es la máquina de estados del dominio."
- `AGENTS.md`: not needed (no cambia el flujo de agentes).
- `docs/architecture/modules.md`: update (intake: `discard.ts`, `DiscardedList`, tarjeta del editor; Intake en `app/(tabs)/index.tsx`).
- `docs/domain-model.md`: update breve en "Estados → Dilema": descartar desde el editor (Borrador) o la Evaluación (Evaluado, cuando exista); borrar solo descartados, borrado físico con cascada; sin restaurar.
- `docs/risks-and-open-questions.md`: D1–D8 en "Decided"; anotar en Q6 que Intake ya lista Descartados.
- `PROGRESS.md`: entrada de sesión breve; en "Obligaciones de features futuras" añadir a `evaluation-screen`: "ofrecer 'Descartar Dilema' para Dilemas `evaluated` usando `discardDilemma`". `feature_list.json`: solo esta entrada.

## Product Rules Impact

- Motor determinista / LLM no clasifica: no aplica (no toca `src/engine/`).
- Ventana sin Pre-mortem/Plan/L_max: no aplica.
- Razonamiento Sellado inmutable: **aplica** — `committed` no se descarta ni se borra (WHERE + trigger `dilemma_status_final`); escenarios 4 y 7.
- Sin probabilidades inventadas: no aplica (no hay cifras).
- Contenido del Dilema en el dispositivo: **aplica** — sin red, sin `console.*`, errores solo con código e id, rutas solo con id; el borrado elimina realmente el contenido local. Tests de privacidad y `fetch` en `discard.test.ts` y el flujo.
- Crisis: no aplica.
- i18n ES/EN: **aplica** — claves de la sección anterior; guardas `catalogs`, `no-hardcoded-ui-strings`, typecheck.
- `CONSTRAINTS.md` afectadas: `Clock` (`updated_at`), SQL con `?`, migraciones publicadas intactas (sin v3), triggers de sellado no relajados, sin contenido fuera de `antifragile.db`, estado en el `WHERE` (regla análoga a `updateDraftContent`), tokens de `@/theme`/sin literales de color/coral reservado, `await` con `renderRouter`/`fireEvent`, tests fuera de `app/`, ninguna ruta nueva.

## Implementation Plan

1. Repositorio + errores + servicio + `discard.test.ts` (máquina de estados en rojo → verde).
2. i18n (bloque contiguo ES/EN) y `GhostButton.accessibilityLabel`.
3. Tarjeta de descartar en el editor; `DiscardedList` en Intake.
4. `dilemma-discard.test.tsx`; ajustar `repositories.test.ts`.
5. Negativas, smoke en emulador, docs, `PROGRESS.md`, `feature_list.json`.

## Implementation Tasks

- [ ] `discard`/`deleteDiscarded` en `dilemmaRepository.ts` y su test de repositorio; actualizar la lista exacta de funciones.
- [ ] `DilemmaNotDiscardableError`/`DilemmaNotDeletableError`; `src/intake/discard.ts`; exports.
- [ ] `src/intake/__tests__/discard.test.ts` con `describe('máquina de estados del Dilema: descarte')`: `draft`→`discarded`, `evaluated`→`discarded`, `committed` (con Decisión sembrada) / `discarded` / inexistente → error sin cambios; borrar con cascada (`option`, `option_facts`) sin tocar otros Dilemas; borrar no-descartados → error; `listDiscarded` orden; `console.*` espiado sin contenido.
- [ ] Claves i18n ES/EN; prop opcional en `GhostButton`.
- [ ] Tarjeta y diálogo en `DilemmaDraftEditor`; `DiscardedList`; montarla en `app/(tabs)/index.tsx`.
- [ ] `src/__tests__/dilemma-discard.test.tsx`: escenarios 1, 2, 5, 6, 8, 9 (EN incluido; `global.fetch = jest.fn()` y `expect(fetch).not.toHaveBeenCalled()`).
- [ ] Docs y registros de "Durable Documentation Impact".

## Verification Plan

- Gate: `./init.sh` → exit 0 (lista + typecheck + lint + todas las suites; los 692 tests previos verdes salvo el ajuste explícito de `repositories.test.ts`).
- Unidad: `npx jest src/intake/__tests__/discard.test.ts src/db/__tests__/repositories.test.ts` (cubre la verificación de la lista: Borrador/Evaluado → Descartado; Comprometido no puede descartarse).
- Flujo: `npx jest src/__tests__/dilemma-discard.test.tsx src/__tests__/dilemma-draft.test.tsx src/__tests__/facts-form.test.tsx`.
- Smoke en emulador Android + Expo Go (iOS no verificable): `npx expo start --android --port 8083`. El emulador puede estar compartido: **no** borrar datos de la app (`pm clear`, desinstalar) ni Dilemas que no haya creado la prueba. Crear un Borrador propio con texto "Prueba descarte <hora>" y 1 Opción → abrirlo → "Descartar Dilema" → captura del diálogo → confirmar → captura de Intake con "Descartados" → "Borrar" → captura del diálogo → confirmar → captura sin el Dilema. Cambiar a EN en Ajustes, repetir rápido con otro Borrador propio hasta la sección "Descartados" (captura) y borrarlo; volver al idioma previo. Detener Metro al terminar (Ctrl+C / matar el proceso del puerto 8083).

### Negative Checks

Aplicar, ejecutar, ver fallar (anotar nº de tests) y revertir; árbol idéntico al final.

1. En `discard`, quitar `AND status IN ('draft', 'evaluated')` → fallan los tests de `committed` (error SQLite en lugar de `DilemmaNotDiscardableError`) y de re-descartar `discarded`.
2. Dejar solo `status = 'draft'` en `discard` → falla `evaluated → discarded`.
3. Quitar `AND status = 'discarded'` de `deleteDiscarded` → falla "borrar no-descartados".
4. Llamar a `discardDilemma` sin `Alert` de confirmación en el editor → fallan los escenarios 1/2 del flujo.
5. No recargar `DiscardedList` tras borrar → falla el escenario 6.
6. `console.log(text)` en `listDiscarded` o `fetch('https://example.com')` en `DiscardedList` → fallan privacidad / `fetch`.
7. Literal `'Descartar Dilema'` en el editor → falla `no-hardcoded-ui-strings`; borrar `discarded.chip` de `en.ts` → fallan `catalogs` y typecheck.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests) y resultado de cada negativa.
- Capturas en `docs/evidence/dilemma-discard/`: `editor-discard-card-es.png`, `discard-confirm-es.png`, `intake-discarded-es.png`, `delete-confirm-es.png`, `intake-after-delete-es.png`, `intake-discarded-en.png`.
- `feature_list.json` (evidencia de esta entrada) y sesión en `PROGRESS.md`.

## Validator Checklist

- [ ] Sin migración nueva, sin cambios en `src/engine/` ni en `DraftList.tsx`; ningún borrado de Dilemas no descartados desde la UI.
- [ ] Estado en el `WHERE` de ambas sentencias; `updated_at` del Clock; SQL parametrizado; errores con código e id.
- [ ] Escenarios 1–9 cubiertos; test de máquina de estados nombrado; flujo `renderRouter` nuevo.
- [ ] Sin contenido en logs/red/errores; ES/EN; tokens; 44 pt; sin coral.
- [ ] Negativas ejecutadas y revertidas; capturas presentes; decisiones D1–D8 en `docs/risks-and-open-questions.md`; `CONSTRAINTS.md`, `modules.md`, `domain-model.md`, `PROGRESS.md` y `feature_list.json` (solo esta entrada) actualizados.

## Riesgos

- Conflictos de merge con features paralelas en `es.ts`/`en.ts`, `PROGRESS.md`, `modules.md` y `app/(tabs)/index.tsx`: mitigado con bloques contiguos y cambios mínimos; `evaluation-screen` tocará Intake/`DraftList` (aquí no se toca).
- Dilemas `evaluated` sin entrada de UI para descartar hasta `evaluation-screen` (obligación registrada).
- `repos.dilemmas.delete` sigue borrando cualquier estado (lo usará `delete-all-data`); la regla nueva de `CONSTRAINTS.md` limita su uso desde la UI.
