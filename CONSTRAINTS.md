# Restricciones operativas

Reglas MUST / MUST NOT que toda feature debe respetar. Añade solo reglas duraderas con su motivo.

- **MUST** obtener la hora actual a través de un `Clock` inyectado (`src/lib/clock.ts`). El código de dominio **MUST NOT** llamar directamente a `Date.now()` ni a `new Date()` sin argumentos. Motivo: los plazos (día 14/30, revisiones) deben ser testeables de forma determinista.
- **MUST** pasar `npm run typecheck && npm run lint && npm test` (o `./init.sh`) antes de marcar una feature como `passing`. Lint falla también con warnings (`--max-warnings=0`).
- **MUST NOT** hacer que `init.sh` arranque procesos de larga duración (`expo start`, Metro, emuladores). Es un gate no bloqueante.
- **MUST NOT** poner tests, helpers ni componentes dentro de `app/`: Expo Router convierte cada archivo en ruta. Van en `src/`.
- **MUST** añadir dependencias de Expo/React Native con `npx expo install <paquete>` para mantenerlas alineadas con el SDK; comprobar con `npx expo-doctor`.
- **MUST** usar `await` con `renderRouter` y con `fireEvent.*` en los tests: en `@testing-library/react-native` v14 son asíncronos y, sin `await`, la navegación no se aplica.
- **MUST** mantener `init.sh` (y cualquier `*.sh`) con finales de línea LF (`.gitattributes`).
- **MUST** tomar colores, tipografía, radios y espaciado de `@/theme`. **MUST NOT** escribir literales de color (`#rgb`, `#rrggbb`, `rgb(`/`rgba(`) en `app/` ni `src/` fuera de `src/theme/`; lo vigila `src/theme/__tests__/no-hardcoded-colors.test.ts`. Motivo: los tokens de `DESIGN.md` son vinculantes.
- **MUST** cambiar primero `DESIGN.md` y después `src/theme/tokens.ts` si cambia un token; `tokens.test.ts` compara ambos leyendo el front matter real. Motivo: una sola fuente de verdad visual.
- **MUST NOT** usar texto de menos de 11px. Motivo: legibilidad (`DESIGN.md`, Typography).
- **MUST NOT** combinar `fontWeight` con las familias Inter / JetBrains Mono: el peso va en la familia (`Inter_600SemiBold`, etc.). Motivo: en Android provoca negrita sintética o vuelta a la fuente del sistema. (En `navigationTheme` React Navigation exige `fontWeight`; se usa `'normal'`.)
- **MUST NOT** usar el coral (`tertiary` / `semantic.ruin`) fuera de Ventana, Ruina, perfil cóncavo, Stale o acciones irreversibles. Motivo: el color codifica el riesgo.
- **MUST** importar fuentes de `@expo-google-fonts/*` por subruta (`@expo-google-fonts/inter/600SemiBold`), no desde la raíz del paquete. Motivo: la raíz empaqueta todos los pesos.
- **MUST** sacar todo texto de UI (visible o accesible: títulos, etiquetas, `accessibilityLabel`, placeholders) de `t('clave')` con la clave en `src/i18n/locales/es.ts` **y** `en.ts`. Lo vigilan `src/i18n/__tests__/catalogs.test.ts` (mismas claves, sin vacíos, mismos `{{x}}`), `no-hardcoded-ui-strings.test.ts` (literales en `app/` y `src/` fuera de `src/i18n/`) y el typecheck (claves tipadas). Motivo: la app es bilingüe desde el MVP.
- **MUST NOT** traducir ni pasar por i18n el texto introducido por el usuario (Dilemas, Supuestos, notas). Motivo: es contenido del usuario, no copy.
- **MUST** guardar preferencias de UI en AsyncStorage solo con claves prefijadas `antifragile.` y documentadas en `ARCHITECTURE.md` (hoy: `antifragile.languagePreference`); `delete-all-data` las debe borrar. **MUST NOT** guardar en AsyncStorage entidades de dominio (van en SQLite). Motivo: un único inventario de datos locales que borrar.
- **MUST NOT** importar `expo-sqlite` fuera de `src/db/expoSqliteDatabase.ts`; el resto del código usa la interfaz `SqlDatabase`. **MUST NOT** importar `src/db/testing/` desde código de la app (`node:sqlite` no existe en Metro). Motivo: los tests ejecutan el mismo SQL sobre `node:sqlite` sin dispositivo.
- **MUST NOT** editar una migración publicada de `src/db/migrations.ts`: todo cambio de esquema es una versión nueva (contigua) en `MIGRATIONS`. Motivo: las bases de los usuarios ya tienen aplicada la versión antigua (`PRAGMA user_version`).
- **MUST NOT** usar defaults ni funciones de tiempo de SQLite (`CURRENT_TIMESTAMP`, `datetime()`, `strftime()`, `julianday()`, `unixepoch()`, `'now'`) en `src/db/`; las fechas son INTEGER epoch ms escritas desde `Clock`. Lo vigila `src/db/__tests__/no-db-time-defaults.test.ts`. Motivo: plazos deterministas y testeables.
- **MUST** pasar los valores al SQL con parámetros `?`, nunca interpolando valores en la cadena SQL. Motivo: inyección y contenido del usuario con comillas.
- **MUST NOT** relajar ni borrar los triggers/CHECK de sellado (`decision_sealed`, `assumption_sealed`, `dilemma_text_sealed`, `option_sealed`, `blind_review_*`) sin cambiar antes `docs/domain-model.md`; los repositorios **MUST NOT** exponer funciones que editen el Razonamiento Sellado o el Resultado Real registrado. Motivo: el Razonamiento Sellado es inmutable (regla de producto no negociable).
