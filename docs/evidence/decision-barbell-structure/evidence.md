# Evidencia: decision-barbell-structure

El usuario estructura su Decisión como Barbell. Estado: `accepted`. Spec: `docs/specs/decision-barbell-structure.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-10 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Capturas del emulador en esta misma carpeta.

## Verificación pedida

- Test de componente: la sección aparece solo con Señal Barbell y es opcional

## Evidencia registrada

- 2026-12-10 implementer (sesión 030): ./init.sh exit 0 — feature_list OK, typecheck, lint (--max-warnings=0) y jest 77 suites / 1504 tests en verde.
- Jest focalizado (npx jest src/decision src/__tests__/commit-barbell.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/commit-ventana.test.tsx src/components/ui src/i18n src/theme): 14 suites / 239 tests en verde.
- Verificación de feature_list (la sección aparece solo con Señal Barbell y es opcional): src/__tests__/commit-barbell.test.tsx (renderRouter, 20 tests: escenarios 1, 2, 3, 4 Canica y Ventana con diálogo y pulsación larga, 5, 6, 8, 9 y escudo), src/decision/__tests__/commit-barbell.test.ts (32 tests: validateBarbellInput, sellado Canica/Ventana, NULL/NULL, barbell_not_signaled, crisis, barbellSignalByOption) y src/components/ui/__tests__/BarbellBar.test.tsx (4 tests: 9:1, tokens, a11y ES/EN, copy sin %).
- Negativas N1–N8 de la spec (jest de las 3 suites nuevas, 56 tests; restauración desde copia y hash sha256 de git diff + ficheros sin seguimiento 84ef58707c3cba98 idéntico antes y después en las 8): N1 sección siempre visible -> 3 fallan; N2 Barbell obligatorio -> 13; N3 sealDecision con null fijo -> 5; N4 Barbell fuera de commitTextsHaveCrisisSignal -> 9; N5 servicio sin barbell_not_signaled -> 2 (escenario 7 Canica y Ventana); N6 sin normalizar espacios a NULL -> 6; N7 parte segura en commit-done -> 3 (escudo); N8 % en commit.barbell.chip -> 3.
- Emulador Android (Medium_Phone_API_36.1 + Expo Go, Metro en el puerto 8085, esquema v3 sin DatabaseVersionError, sin pm clear): Dilemas ficticios con Opción reversible, sin Ruina, L_max acotada media y Upside acotado (Canica). EN y ES: statu quo sin sección -> Opción con Señal muestra la sección (chip ámbar, barra 9:1, leyenda que envuelve en ES) -> una sola parte da barbell_incomplete -> ambas -> Decisión comprometida con la barra y sin texto del usuario. Capturas docs/evidence/decision-barbell-structure/{en,es}-0{1-hidden,2-section,3-error,4-done}.png. Metro, emulador y servidor adb detenidos al terminar; idioma de la app devuelto a 'Idioma del sistema'. iOS sin verificar.
- Sin migración (v3), sin almacén nuevo, sin red ni LLM; Motor y ENGINE_VERSION intactos; ningún test existente modificado. Escaneo de caracteres de control en los 24 ficheros cambiados: 0.
- 2026-12-10 validator (independiente): accept — ./init.sh exit 0 (77 suites / 1504 tests); negativas N1, N3, N4 y N7 re-ejecutadas (3/5/9/3 fallos, coinciden con lo registrado) y revertidas con hash de árbol idéntico; reglas de producto limpias (sin %, escudo anti-retrospectiva, crisis en las partes Barbell, Clock, privacidad); sin migración (v3) ni almacén nuevo; 8 capturas distintas revisadas por muestreo, emulador no re-ejecutado; D1 y D5 para revisión humana en la PR.
