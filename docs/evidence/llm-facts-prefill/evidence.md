# Evidencia: llm-facts-prefill

La app prerrellena el formulario de Hechos con la extracción del LLM. Estado: `accepted`. Spec: `docs/specs/llm-facts-prefill.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-09 al aceptar la feature. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Las capturas están en esta misma carpeta.

## Verificación pedida

- Test con proxy simulado: éxito prerrellena, error abre formulario vacío
- Test: nunca se evalúa sin confirmación del usuario

## Evidencia registrada

- 2026-12-09 implementer: ./init.sh exit 0 — feature_list OK, typecheck, lint (0 warnings) y 55 suites / 1020 tests en verde (baseline 50/955).
- Focalizados: npx jest src/llm src/intake/__tests__/prefill.test.ts src/__tests__/facts-prefill.test.tsx src/privacy proxy/__tests__ -> 15 suites / 249 tests en verde.
- Flujo renderRouter src/__tests__/facts-prefill.test.tsx (17 tests, proxy simulado con setExtractDilemma): esc. 1 éxito prerrellena (null = sin responder, nunca 'No lo sé'; base sigue draft, facts_confirmed_at NULL, 0 option_facts); esc. 2 network/timeout/rate_limited/invalid_response/server_error dejan el formulario vacío con su aviso y reintentar prerrellena, y cuerpo fuera de esquema por requestExtraction real con fetchFn doble -> aviso genérico; esc. 3 no navega ni escribe tras el prefill, salir pide '¿Salir sin guardar?' y no escribe, solo 'Confirmar Hechos' evalúa; esc. 4 no sobrescribe (en pantalla y con respuestas guardadas); esc. 5 casado parcial con aviso; esc. 6 propuestas -> 'Añadir al Borrador' guarda solo las seleccionadas y prerrellena sin segunda llamada, y sin propuestas -> aviso; esc. 8 sin endpoint -> aviso genérico sin fetch; evaluado sin tarjeta; esc. 9 EN; privacidad (console/AsyncStorage/ruta sin contenido). global.fetch nunca llamado.
- Unitarios: src/intake/__tests__/prefill.test.ts (25: casado normalizado, no sobrescribe, parcial, no por posición, propuestas, requestPrefill sin escrituras, crisis expuesta, solo draft, addProposedOptions), src/llm/__tests__/{gateway,installationToken,config}.test.ts (esc. 7 token generado/guardado/Bearer/reutilizado/borrado por deleteAllData/regenerado; esc. 8 not_configured sin fetch; http:// -> insecure_endpoint; fallo de AsyncStorage -> token_unavailable), deleteAllData.test.ts siembra y comprueba antifragile.installationToken.
- Negativas (aplicar, ver fallar, revertir; árbol idéntico por sha256 de git diff+status): 1 navegar a /evaluacion tras el prefill -> 12 fallos en facts-prefill; 2 null->'unknown' -> 2 fallos; 3 sin condición de Opción en blanco -> 3; 4 error sin aviso -> 8; 5 casar por posición -> 6; 6 clave del token sin prefijo antifragile. -> 3 (token, gateway, deleteAllData); 7 fetch( en gateway.ts -> 1 (llm-boundaries); 8 console.log del resultado en requestPrefill -> 1 (privacidad del flujo).
- npx expo install expo-crypto -> ~58.0.9; npx expo-doctor 19/20 (misma deriva de parches preexistente; expo-crypto alineado). npm audit sin cambios atribuibles (expo-crypto sin dependencias).
- Device smoke Android (Medium_Phone_API_36.1 + Expo Go, Metro 8082, después parados): Borrador con Opción -> Hechos -> tarjeta 'Análisis de tu texto' -> 'Pedir análisis' -> aviso genérico (sin endpoint configurado) y formulario 0/16; Borrador sin Opciones -> tarjeta visible y mismo aviso; EN 'Request analysis' -> 'The analysis is not available right now…'. Capturas en docs/evidence/llm-facts-prefill/. No verificado: éxito real (sin proxy desplegado), modo avión (sin endpoint el resultado es idéntico: not_configured antes de la red), iOS, y test automatizado de 'Confirmar Hechos' deshabilitado durante el análisis (I5 de la spec).
- 2026-12-09 validator (independiente): ACCEPT. ./init.sh exit 0 (55 suites/1020 tests); negativas 1/2/3 re-ejecutadas (12/2/3 fallos) y revertidas con árbol idéntico; I5 comprobado por revisión de código (disabled={saving || running} y guarda en confirm()); Product Rules Gate y checklist de seguridad limpios. Sin verificar: éxito con proxy real, iOS.
