# Evidencia: bootstrap-expo-app

La app Expo arranca con navegación de cuatro pestañas. Estado: `accepted`. Spec: `docs/specs/bootstrap-expo-app.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-02 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero.

## Verificación pedida

- npm run typecheck && npm run lint && npm test pasa en limpio
- npx expo start abre la app en emulador y se navega entre las 4 pestañas
- init.sh actualizado a la variante bootstrapped y ./init.sh pasa

## Evidencia registrada

- 2026-11-09 Expo SDK 58.0.23 (react-native 0.88.1, react 19.3.0, expo-router 58.0.30, TypeScript 6.0.3), scaffold create-expo-app --template tabs fuera del repo
- rm -rf node_modules && ./init.sh: npm ci (1296 paquetes) + typecheck 0 errores + lint 0 problemas (--max-warnings=0) + jest 2 suites / 11 tests passed; exit 0, no deja procesos vivos
- Pruebas negativas de ./init.sh: error de tipos -> exit 2; warning de ESLint -> exit 1; test fallido -> exit 1
- npx expo-doctor: 20/20 checks passed
- Emulador Android Medium_Phone_API_36.1 + Expo Go 58.0.5 via npx expo start: Android Bundled (1263 modules); barra con Intake, Activas, Revisión, Calibración en ese orden, Intake seleccionada por defecto; al pulsar cada pestaña uiautomator muestra la pestaña selected=true y header/pantalla con su título
- Tests: src/__tests__/navigation.test.tsx (renderRouter sobre ./app, orden, selección por defecto, navegación por pulsación) y src/lib/__tests__/clock.test.ts
- 2026-11-09 validator (independiente): accept. ./init.sh limpio exit 0 (2 suites / 11 tests), prueba negativa de tipos exit 2, expo-doctor 20/20, expo export android OK; evidencia de emulador del implementer revisada, no re-ejecutada.
