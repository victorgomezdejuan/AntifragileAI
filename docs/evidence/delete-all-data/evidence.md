# Evidencia: delete-all-data

El usuario borra todos sus datos desde ajustes. Estado: `accepted`. Spec: `docs/specs/delete-all-data.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-08 al aceptar la feature. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Las capturas están en esta misma carpeta.

## Verificación pedida

- Test: tras borrar, la base está vacía y no quedan notificaciones programadas

## Evidencia registrada

- 2026-12-08 implementer: ./init.sh exit 0 (check de feature_list.json + typecheck + lint + 36 suites / 709 tests en verde), también con .expo/types regenerado por Metro (ruta /borrar-datos tipada).
- Tests nuevos: src/db/__tests__/wipe-database.test.ts (3: fichero real node:sqlite; orden close -> delete -> open; base nueva vacía en user_version 2 y el texto sembrado ya no está en el fichero; espera init en curso; si el borrado falla relanza y la base reabierta conserva los datos, y reintentar borra), src/notifications/__tests__/registry.test.ts (2), src/privacy/__tests__/deleteAllData.test.ts (6: escenario 1 a nivel de servicio con tablas recorridas desde sqlite_master, clave ajena third.party intacta, idioma system y aviso no aceptado; idempotencia; escenario 4; escenario 5 para notifications y storage; privacidad del error y del log), src/__tests__/delete-all-data.test.tsx (6, renderRouter con fichero real: escenarios 1+2, 3, 4, 5 x2, 6). Cubre la verificación exigida: tras borrar, la base está vacía y no quedan notificaciones programadas.
- Negativas (aplicar, ver fallar, revertir; md5 de los 4 ficheros tocados idéntico al final): N1 sin cancelAll -> servicio 3 fallos, flujo 3 fallos; N2 sin deleteExpoSqliteDatabase -> wipe 3/3 fallos; N3 borrar antes de close -> wipe 3/3 fallos; N4 filtrar solo antifragile.languagePreference -> servicio 3, flujo 3; N5 paso storage antes que la base -> servicio 2, flujo 2 (escenario 4); N6 borrar-datos fuera de Stack.Protected -> flujo 4 fallos (incluido escenario 6); N7 sin deleteData.confirm en en.ts -> catalogs.test.ts 1 fallo y tsc TS2741; N8 error original en el mensaje de DeleteAllDataError -> test de privacidad 1 fallo.
- Emulador Android (Medium_Phone_API_36.1 + Expo Go, Metro en 8085): Ajustes con la fila nueva, confirmación en ES y EN (coral solo en 'Borrar todo'), 'Cancelar' vuelve a Ajustes y el Borrador existente sigue en Intake. Capturas en docs/evidence/delete-all-data/ (01-confirm-es, 02-cancel-back-to-settings, 03-confirm-en, 04-intake-intact-after-cancel). El paso destructivo ('Borrar todo' -> onboarding -> Intake vacío) NO se ejecutó en el dispositivo: Expo Go tenía datos de una sesión anterior (Borrador de facts-manual-form) que esta sesión no creó; queda cubierto solo por los tests. iOS sin verificar (sin macOS); notificaciones reales sin verificar (no existe aún ninguna programada).
- Validación independiente (validator, 2026-12-08): ACCEPT. ./init.sh exit 0 (36 suites/709 tests); tests focalizados 17/17; negativos N1, N3, N6 re-ejecutados (6/3/4 fallos) y revertidos con md5 idéntico; sin cambios en package*.json ni migraciones; ruta /borrar-datos dentro de Stack.Protected; error sin contenido de usuario; capturas ES/EN revisadas. Paso destructivo en dispositivo, iOS y notificaciones reales sin verificar (registrado como pendiente).
