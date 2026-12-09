# Evidencia: dilemma-discard

El usuario descarta o borra un Dilema. Estado: `accepted`. Spec: `docs/specs/dilemma-discard.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-08 al aceptar la feature. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Las capturas están en esta misma carpeta.

## Verificación pedida

- Test de máquina de estados: Borrador/Evaluado → Descartado; Comprometido no puede descartarse

## Evidencia registrada

- 2026-12-08 implementer: ./init.sh exit 0 (33 features; typecheck, lint, 34 suites / 723 tests; antes 32 / 692).
- Máquina de estados (verificación de la lista): `npx jest src/intake/__tests__/discard.test.ts src/db/__tests__/repositories.test.ts` -> 52 tests en verde; describe 'máquina de estados del Dilema: descarte' cubre draft->discarded, evaluated->discarded, committed (con y sin Decisión), discarded e id inexistente -> DilemmaNotDiscardableError sin cambios; 'borrado' cubre cascada a option/option_facts sin tocar otros Dilemas y draft/evaluated/committed/inexistente -> DilemmaNotDeletableError.
- Flujo renderRouter: `src/__tests__/dilemma-discard.test.tsx` 10 tests (escenarios 1, 2, 5, 6, 6 bis, 8, 9 EN, privacidad console/AsyncStorage/fetch, editor nuevo sin descartar, carrera -> no disponible); `dilemma-draft.test.tsx` y `facts-form.test.tsx` siguen en verde.
- Negativas (aplicadas, ejecutadas y revertidas; `git diff` idéntico antes/después): N1 sin `AND status IN (...)` en discard -> 6 fallos; N2 solo `'draft'` -> 2 fallos (evaluated); N3 sin `AND status = 'discarded'` en deleteDiscarded -> 7 fallos; N4 descartar sin Alert -> 6 fallos de flujo; N5 sin recargar DiscardedList tras borrar -> 3 fallos; N6a console.log(text) en listDiscarded -> 2 fallos de privacidad; N6b fetch en DiscardedList -> 10 fallos; N7a literal 'Descartar Dilema' -> falla no-hardcoded-ui-strings; N7b sin `discarded.chip` en en.ts -> falla catalogs y tsc TS2741.
- Smoke Android (Medium_Phone_API_36.1 + Expo Go, `npx expo start --android --port 8083`): Borrador propio 'Prueba descarte 1424…' -> tarjeta 'Descartar Dilema' -> Alert -> Intake con 'Descartados' y chip DESCARTADO -> 'Borrar' (nombre accesible 'Borrar Dilema descartado: …') -> Alert -> sección desaparece; el Borrador preexistente del emulador no se tocó. EN: segundo Borrador propio -> Alert 'Discard this Dilemma?' -> 'Discarded'/DISCARDED/Delete -> 'Delete this Dilemma?' -> borrado; idioma restaurado a Español. Metro y emulador detenidos. Capturas en docs/evidence/dilemma-discard/ (6). iOS no verificado (sin macOS).
- Validación independiente (validator, 2026-12-08): ACCEPT. ./init.sh exit 0, 34 suites/723 tests; negativas N1 (6), N3 (7), N4 (6), N5 (3) re-ejecutadas y revertidas con árbol idéntico; SQL parametrizado con estado en WHERE (D5); committed no descartable ni borrable (trigger dilemma_status_final + tests); sin console/fetch/AsyncStorage ni contenido en errores; cascada de Opciones y Hechos comprobada; capturas ES/EN revisadas; iOS no verificado.
