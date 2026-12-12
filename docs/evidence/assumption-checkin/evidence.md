# Evidencia: assumption-checkin

El usuario actualiza sus Supuestos y la Validez se recalcula. Estado: `accepted`. Spec: `docs/specs/assumption-checkin.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-12 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Capturas del emulador en esta misma carpeta.

## Verificación pedida

- Tabla de tests de la regla de Validez (docs/domain-model.md)
- Test: Validez nunca es editable directamente

## Evidencia registrada

- 2026-12-12 implementer (sesión 032): ./init.sh exit 0 — feature list, typecheck, lint y npm test 82 suites / 1591 tests (base 80 / 1535: +2 suites, +56 tests).
- Tabla de Validez: src/tracking/__tests__/checkin.test.ts (escenario 1: la Validez derivada de lo guardado por saveCheckin sigue la tabla de docs/domain-model.md) y src/__tests__/assumption-checkin.test.tsx (escenario 1 en vivo con deriveValidity, incluido Secundario Roto -> AGING); validity.test.ts sin cambios.
- Validez nunca editable: checkin.test.ts (PRAGMA table_info de todas las tablas sin 'validity'; fuentes de src/db/ sin 'validity'; un campo validity extra en saveCheckin se ignora) y assumption-checkin.test.tsx (chip checkin-validity sin rol ni onPress; solo radios de estado, Guardar y Volver).
- Servicio y repositorio: isAllowedTransition 3x3 (Roto terminal); saveCheckin escenarios 2-7 (una transacción BEGIN IMMEDIATE/COMMIT, mismo changed_at, ROLLBACK en state_conflict, invalid_input/invalid_transition/empty/not_in_progress/not_found sin escribir); assumptionRepository.changeState con estado anterior, Decisión en curso y sin Resultado Real en el WHERE (repositories.test.ts +8).
- Escudo: CheckinView con claves exactas, sin centinelas de Criterio/L_max/Pre-mortem/Contención/Barbell, sin 73 ni %; deleteAllData cubre assumption_change (seedUserData + deleteAllData.test.ts + delete-all-data.test.tsx).
- Negative checks N1-N8 (+N2b, N3b, N5b) aplicados, vistos fallar (5/2/3/6/2/2/1/1/1/1/2 fallos) y revertidos; md5 y git status idénticos tras revertir.
- Emulador Android Expo Go (Medium_Phone_API_36.1, Metro 8083) EN y ES: tarjeta -> Check-in; Secundario Debilitado -> AGING -> guardar -> Activas AGING; Clave Roto -> STALE + aviso -> guardar -> nota Stale coral -> Activas STALE; reabrir: Roto bloqueado. Capturas y detalle en docs/evidence/assumption-checkin/evidence.md. iOS sin verificar.
- 2026-12-12 validator (independiente): accept — ./init.sh exit 0 (82 suites / 1591 tests); negativas N1, N2, N3, N4 y N6 re-ejecutadas (5/2/3/6/1 fallos) y revertidas con árbol idéntico; transiciones D1 (Roto terminal) en servicio y UI, escritura guardada D4 en una transacción, CheckinView con claves exactas, Validez derivada y no persistida ni editable, sin red ni migración, deleteAllData cubre assumption_change, i18n ES/EN; capturas ES revisadas, emulador no re-ejecutado; D1 y D3 para revisión humana en la PR.

## Detalle del implementer (sesión 032)

# Evidencia — assumption-checkin

Spec: `docs/specs/assumption-checkin.md` (D1–D9). Rama `feature/assumption-checkin`, base `12ebad4`. Fecha: 2026-12-12 (implementer, sesión 032).

### Gate

- `./init.sh` exit 0: feature list OK, `npm run typecheck` OK, `npm run lint` OK (`--max-warnings=0`), `npm test` **82 suites / 1591 tests** (base 80 / 1535: +2 suites, +56 tests).
- Rutas tipadas regeneradas arrancando Metro (`npx expo start --port 8083`, detenido después) para que `tsc` acepte `/checkin/[id]`.

### Tests nuevos o ampliados

- `src/tracking/__tests__/checkin.test.ts` (nuevo, 35): tabla 3×3 de `isAllowedTransition`; `loadCheckin` (claves exactas de `CheckinView` y de cada Supuesto, orden por `position`, centinelas ausentes, sin `73` ni `%`, D2 con `reviewed`/`archived`/`reverted`/`pending_review` con Resultado Real, `not_found`, sin escrituras); `saveCheckin` escenarios 1–7 (tabla de Validez derivada de lo guardado, Decay con fila `intact→broken` `checkin` y `changed_at` del reloj, varios cambios con un solo `BEGIN IMMEDIATE`/`COMMIT` y mismo `changed_at`, Roto terminal, `empty`, `not_in_progress`/`not_found`, `invalid_input` por Supuesto ajeno, `state_conflict` con `ROLLBACK` y nada escrito, validación previa sin abrir transacción, errores sin contenido, campo `validity` extra ignorado); escenario 8 (`PRAGMA table_info` de todas las tablas sin `validity`; fuentes de `src/db/` sin `validity`).
- `src/db/__tests__/repositories.test.ts` (+8): `changeState` escribe estado, `updated_at` e historial; admite `pending_review`; `false` sin escribir con estado anterior distinto, Supuesto de otra Decisión, Decisión `reviewed`/`archived`/`reverted` o con Resultado Real; la lista de funciones del repositorio de Supuestos incluye `changeState`.
- `src/__tests__/assumption-checkin.test.tsx` (nuevo, 13, `renderRouter`, base real, `fetch` vigilado): escenario 2 completo desde Activas (tarjeta → Check-in → Clave Roto → STALE en vivo → guardar → `Check-in guardado.` + nota Stale coral → Supuesto bloqueado → volver → tarjeta STALE), escenario 1 en vivo (incluido Secundario Roto → AGING), 3, 4, 5, 6 (×5), 8/9 (chip de Validez sin rol ni `onPress`, 6 radios, sin centinelas, `%` ni `73`), error de guardado por código sin consola, error de carga sin consola, 10 (EN).
- `src/__tests__/active-decisions.test.tsx`: la tarjeta es un botón con `activas.card.a11yCheckin` y navega a `/checkin/<id>`; sin otros controles.
- `src/privacy/testing/seedUserData.ts`, `src/privacy/__tests__/deleteAllData.test.ts`, `src/__tests__/delete-all-data.test.tsx`: se siembra una fila `assumption_change` con `changeState` y se exige no vacía antes y vacía después del borrado.

### Negative checks (aplicados, vistos fallar y revertidos)

| # | Rotura | Resultado |
|---|--------|-----------|
| N1 | `isAllowedTransition` permite salir de `broken` | 5 fallos en `checkin.test.ts` + `assumption-checkin.test.tsx` |
| N2a | `AND state = ?` neutralizado en `changeState` | 2 fallos en `repositories.test.ts` + `checkin.test.ts` |
| N2b | condición de estado de la Decisión quitada | 3 fallos (repositorio `reviewed`/`archived`/`reverted`) |
| N3 | historial insertado antes de comprobar `changes` | 6 fallos (todas las guardas "no escribe nada" del repositorio) |
| N3b | `saveCheckin` sin `withTransaction` | 2 fallos (escenario 3 `BEGIN/COMMIT`, escenario 7 ROLLBACK) |
| N4 | `successCriterion` en `CheckinView` y renderizado | 2 fallos (claves exactas del DTO, centinelas en la pantalla) |
| N5a | `decisionRepository.setValidity` | 1 fallo (fuentes de `src/db/` sin `validity`) |
| N5b | chip de Validez envuelto en `Pressable` `button` | 1 fallo (escenarios 8 y 9) |
| N6 | Validez de la pantalla con lógica propia (solo Clave) | 1 fallo (escenario 1: Secundario Roto → AGING) |
| N7 | literal `<Text>Marca cada Supuesto</Text>` en `CheckinScreen` | 1 fallo (`no-hardcoded-ui-strings`) |
| N8 | color literal `#FF0000` en la nota Stale | 2 fallos (`no-hardcoded-colors`, color coral del escenario 2) |

Tras revertir: `md5sum -c` de los 98 ficheros de `src/` y `app/` tomados antes de las roturas, idéntico, y `git status --porcelain` igual al de antes.

### Emulador Android (Expo Go, `Medium_Phone_API_36.1`, Metro en 8083)

Con la Decisión ficticia que ya había en el Expo Go ("Pruebo un curso de ceramica?", Canica, Clave "Tengo libres los martes", Secundario "El taller sigue abierto"):

1. EN: Active → la tarjeta (`Open the Assumption Check-in for Apuntarme`) abre el Check-in, FRESH, botón deshabilitado con la pista. Secundario Weakened → AGING (`checkin-edit-en.png`) → Save → "Check-in saved." → Back to Active: tarjeta AGING (`activas-aging-en.png`).
2. ES (Ajustes → Español): nuevo Check-in, Clave Roto → STALE y aviso "Roto es definitivo…" (`checkin-edit-es.png`) → Guardar → "Check-in guardado." + nota Stale en coral, Clave bloqueado con "Este Supuesto está Roto…" (`checkin-stale-saved-es.png`) → Volver a Activas: tarjeta STALE, filtro Stale (1) (`activas-stale-es.png`).
3. Reabrir: Clave con los tres segmentos deshabilitados; pulsar "Intacto" no cambia nada y "Guardar Check-in" sigue deshabilitado (`checkin-broken-locked-es.png`).

Metro y el emulador se detuvieron al terminar. El idioma de la app en el Expo Go queda en Español y la Decisión de prueba queda STALE. iOS no verificable (sin macOS).
