# Evidencia: i18n-es-en

La interfaz cambia entre español e inglés. Estado: `accepted`. Spec: `docs/specs/i18n-es-en.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-02 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero.

## Verificación pedida

- Test que verifica que los catálogos ES y EN tienen las mismas claves
- Prueba manual: cambiar idioma y comprobar las 4 pestañas

## Evidencia registrada

- 2026-11-20 implementer. Deps via npx expo install: i18next 27.2.2, react-i18next 18.0.3, expo-localization 58.0.5, @react-native-async-storage/async-storage 2.2.0 (expo install añadió el plugin expo-localization a app.json). APIs confirmadas en node_modules: mock oficial '@react-native-async-storage/async-storage/jest/async-storage-mock'; i18next 27 usa 'initAsync: false' para init síncrono; getLocales() devuelve Locale[] con languageCode: string | null.
- ./init.sh -> exit 0: typecheck 0 errores, lint 0 problemas (--max-warnings=0), jest 10 suites / 90 tests passed (antes 5 / 38). Nuevas suites: src/i18n/__tests__/{language,catalogs,preferenceStorage,no-hardcoded-ui-strings}.test.ts, src/__tests__/settings-language.test.tsx; navigation.test.tsx actualizado (ES por defecto, en-US, fallback fr/vacío/ca+es/de+en+es).
- Escenarios cubiertos por renderRouter: 1 (es-ES/en-US), 2 (fallback por lista de locales), 3 (Ajustes -> English: header Settings, radio English checked, al volver pestañas Intake/Active/Review/Calibration y COMING SOON sin recargar), 4 (AsyncStorage 'en' + sistema es-ES arranca en inglés; 'Idioma del sistema' borra la clave), 5 (valor 'fr' y error de lectura -> system; error de escritura -> el idioma cambia igual), 6 (catálogos y guarda).
- Negativas (revertidas): (1) borrar settings.languageSection de en.ts -> catalogs.test falla con missingInEn ['settings.languageSection'] y tsc TS2741 en en.ts; (2) <Text>Hola</Text> en PlaceholderScreen.tsx -> guarda falla con 'srccomponentsPlaceholderScreen.tsx:22'; (3) title: 'Activas' en (tabs)/_layout.tsx -> guarda falla con 'app(tabs)_layout.tsx:37'; (4) t('tabs.noExiste') en activas.tsx -> tsc TS2345.
- tsc también pasa sin .expo/types/router.d.ts (clon limpio); con rutas tipadas regeneradas por expo start, router.push('/ajustes') tipa.
- npx expo-doctor -> 19/20: mismo fallo preexistente de parches (expo, expo-constants, expo-linking, expo-router, expo-splash-screen, expo-status-bar, jest-expo); los paquetes nuevos no aparecen.
- Emulador Android Medium_Phone_API_36.1 + Expo Go (npx expo start --android, Android Bundled 1359 módulos), idioma de Expo Go fijado con 'cmd locale set-app-locales': es-ES -> pestañas Intake/Activas/Revisión/Calibración, PRÓXIMAMENTE, Plantear un Dilema; Ajustes -> English -> header Settings, English checked (uiautomator checked=true) y al volver todo en inglés sin recargar; force-stop + reabrir -> sigue en inglés; Idioma del sistema -> vuelve a ES; preferencia system con en-US -> EN; con fr-FR -> EN; vuelta a es-ES -> ES. Botón Ajustes 116 px de alto (~44 dp a 420 dpi). Capturas en docs/evidence/i18n-es-en/{intake-es,ajustes-sistema-es,settings-english,intake-en,calibration-en,font-scale-1.3-es,font-scale-1.3-en}-android.png.
- font_scale 1.3 (restaurado a 1.0): 'Calibración' y 'Calibration' se truncan a 'Calibra…' en la barra; prosa en dos líneas. Solo se registra (no-goal).
- No verificado: iOS (sin macOS); E2E persistente (no hay harness).
- 2026-11-20 validator (independent): accept. ./init.sh exit 0 (typecheck 0, lint 0, jest 10 suites / 90 tests). Negatives re-run and reverted (git diff byte-identical before/after): delete en.settings.languageSection -> catalogs.test missingInEn + tsc TS2741; <Text>Hola</Text> in PlaceholderScreen.tsx -> guard :23; title: 'Activas' in (tabs)/_layout.tsx -> guard :37; t('tabs.noExiste') -> tsc TS2345. PlaceholderScreen.tsx clean. AsyncStorage key antifragile.languagePreference confirmed; no expo-sqlite; docs coherent; 7 screenshots in docs/evidence/i18n-es-en/ exist and match. Emulator not re-run by validator.
