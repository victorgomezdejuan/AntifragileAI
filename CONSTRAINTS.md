# Restricciones operativas

Reglas MUST / MUST NOT que toda feature debe respetar. Añade solo reglas duraderas con su motivo.

- **MUST** obtener la hora actual a través de un `Clock` inyectado (`src/lib/clock.ts`). El código de dominio **MUST NOT** llamar directamente a `Date.now()` ni a `new Date()` sin argumentos. Motivo: los plazos (día 14/30, revisiones) deben ser testeables de forma determinista.
- **MUST** pasar `npm run typecheck && npm run lint && npm test` (o `./init.sh`) antes de marcar una feature como `passing`. Lint falla también con warnings (`--max-warnings=0`).
- **MUST NOT** hacer que `init.sh` arranque procesos de larga duración (`expo start`, Metro, emuladores). Es un gate no bloqueante.
- **MUST NOT** poner tests, helpers ni componentes dentro de `app/`: Expo Router convierte cada archivo en ruta. Van en `src/`.
- **MUST** añadir dependencias de Expo/React Native con `npx expo install <paquete>` para mantenerlas alineadas con el SDK; comprobar con `npx expo-doctor`.
- **MUST** usar `await` con `renderRouter` y con `fireEvent.*` en los tests: en `@testing-library/react-native` v14 son asíncronos y, sin `await`, la navegación no se aplica.
- **MUST** mantener `init.sh` (y cualquier `*.sh`) con finales de línea LF (`.gitattributes`).
