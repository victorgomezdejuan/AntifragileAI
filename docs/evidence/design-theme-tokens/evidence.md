# Evidencia: design-theme-tokens

La UI usa el tema oscuro de DESIGN.md. Estado: `accepted`. Spec: `docs/specs/design-theme-tokens.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-02 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero.

## Verificación pedida

- Test unitario que compara el módulo de tema con los tokens del front matter de DESIGN.md
- Captura de pantalla de una pestaña con tarjeta, chip y botón primario

## Evidencia registrada

- 2026-11-20 implementer. Deps via npx expo install: expo-font 58.0.12, expo-system-ui 58.0.7, @expo-google-fonts/inter 0.4.2, @expo-google-fonts/jetbrains-mono 0.4.1 (añadió el plugin expo-font a app.json); devDeps: yaml 2.9.1 (parser del test), @types/node ^26.6.6 (fs/path en tests, referenciado con triple-slash para no exponer tipos Node al código de app).
- ./init.sh -> exit 0: typecheck 0 errores, lint 0 problemas (--max-warnings=0), jest 5 suites / 38 tests passed (antes 2 / 11). useFonts resuelve bajo jest-expo sin mock.
- src/theme/__tests__/tokens.test.ts lee DESIGN.md (front matter con yaml) y compara colors, semantic, typography (px, letterSpacing em*fontSize, familia cargada por peso, sin fontWeight), rounded, spacing y components; >= 11px y 10 pares de contraste WCAG >= 4.5:1, todo verde.
- Negativa tokens: colors.primary -> #4edea4 => 3 tests fallan mostrando primary #4edea3 vs #4edea4 y button-primary; revertido.
- Negativa guarda: borderColor '#ffffff' en PlaceholderScreen.tsx => no-hardcoded-colors falla con 'srccomponentsPlaceholderScreen.tsx:38'; revertido.
- npx expo export --platform android -> exit 0, 1183 módulos, exactamente 5 .ttf empaquetados (Inter 400/500/600/700, JetBrainsMono 500).
- npx expo-doctor -> 19/20: el único fallo son desajustes de parche preexistentes en paquetes no tocados por esta feature (expo 58.0.23 vs ~58.0.26, expo-constants, expo-linking, expo-router, expo-splash-screen, expo-status-bar, jest-expo); los paquetes nuevos no aparecen. No se actualizan aquí por alcance.
- Emulador Android Medium_Phone_API_36.1 + Expo Go (npx expo start --android, Android Bundled 1318 módulos): capturas docs/evidence/design-theme-tokens/{intake,activas,calibracion}-android.png. Muestreo de píxeles (pngjs): barra de estado, header y escena #10141a, tarjeta #1c2026, barra de pestañas #181c22, botón #4edea3 con 115 px de alto (~44 dp a 420 dpi). Iconos de estado claros, pestaña activa esmeralda, inactivas on-surface-variant, etiquetas y chip PRÓXIMAMENTE monoespaciados, títulos Inter. Activas/Calibración sin botón.
- font_scale 1.3 (restaurado a 1.0): la prosa se ajusta en dos líneas y el botón crece; la etiqueta 'Calibración' se trunca a 'Calibra…' en la barra.
- No verificado: destello blanco al arrancar en build nativa (en Expo Go el splash es el de Expo Go; app.json fija splash y backgroundColor raíz a #10141a); iOS (sin macOS).
- 2026-11-20 validator (independiente): accept. ./init.sh exit 0 (5 suites / 38 tests); negativas de tokens y de guarda de colores fallan como se espera y se revierten; expo-doctor 19/20 solo por deriva de parches preexistente (no bloqueante); capturas revisadas. Sin verificar: destello blanco en build nativa, iOS.
