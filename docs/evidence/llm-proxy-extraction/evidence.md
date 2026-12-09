# Evidencia: llm-proxy-extraction

El proxy devuelve Hechos Extraídos validados desde el texto de un Dilema. Estado: `accepted`. Spec: `docs/specs/llm-proxy-extraction.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-08 al aceptar la feature. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero.

## Verificación pedida

- Tests de contrato con respuestas LLM grabadas (sin llamar a la API en CI)
- Test: respuesta fuera de esquema → error controlado
- Revisión: los logs del proxy no contienen cuerpos de petición

## Evidencia registrada

- 2026-12-08 implementer: proxy/ (handler independiente de plataforma, anthropic.ts con tool use forzado record_extraction, toolSchema.ts, prompt.ts ES/EN v1, rateLimiter.ts, logger.ts, config.ts, README.md, testing/fakes.ts) y src/llm/ (extraction/contract.ts, extraction/validate.ts, client.ts, mapping.ts, index.ts). Sin dependencias nuevas, sin cambios en src/engine/, i18n, SQLite ni UI.
- ./init.sh exit 0 (feature_list.json OK, typecheck, lint --max-warnings=0, jest --ci 41 suites / 870 tests en verde; antes 32 suites / 692 tests).
- npx jest src/llm proxy/__tests__: 9 suites / 178 tests en verde (validate, client, mapping, llm-boundaries, contract, prompt, rateLimiter, handler, privacy). Ningún test usa red real: fetchFn siempre falso, apiKey 'test-key'.
- Fixtures (proxy/__tests__/fixtures/, Messages API redactada a mano con Dilemas ficticios): valid-es.json, valid-en.json, valid-crisis-es.json (crisisSignal true) -> escenario 1; invalid-no-tool-use, invalid-extra-field (confidence 0.8), invalid-enum, invalid-two-status-quo, invalid-seven-options, invalid-text-201, invalid-max-tokens (.json) e invalid-json.txt -> escenario 2 (502 invalid_upstream_response). contract.test.ts comprueba que todas las fixtures del directorio están cubiertas.
- Escenarios 1-9 cubiertos: handler.test.ts (1-5: 200 ES/EN con URL, modelo, tool_choice, system por idioma y texto en user; 405/401/400/413; 429 con Retry-After y vuelta a 200 al avanzar now; 502 upstream_error sin el texto, 504 timeout, 500 config_error sin fetch), privacy.test.ts (6: 20 escenarios, un evento por petición con claves permitidas, sin texto, Opciones, token, IP, key ni textos de fixture en logger, console espiado ni respuestas de error), client.test.ts (7), mapping.test.ts (8), prompt.test.ts (9: 12 campos con descripción, D8 b-f, sin dígitos ni %).
- Negativas (aplicar, ver fallar, revertir): N1 text en el evento del logger -> privacy 19 fallos; N2 sin rechazo de claves extra en parseExtractionResult -> 2 fallos (validate confidence 0.8, handler invalid-extra-field); N3 sin affectsOthers en el prompt EN -> prompt 2 fallos; N4 null -> 'unknown' en mapping -> 2 fallos; N5 reenviar el cuerpo del upstream en upstream_error -> 2 fallos (handler escenario 5, privacy 502); N6 permitir http:// en el cliente -> client 1 fallo; N7 fetch( en src/intake/drafts.ts -> boundaries 1 fallo, 'api.anthropic.com' en client.ts -> boundaries 1 fallo; N8 rate limiter siempre permite -> 4 fallos (rateLimiter y escenario 4); N9 type 'number' en toolSchema -> contract 1 fallo. Árbol idéntico tras revertir (md5 de proxy/ y src/llm/, git diff y git status iguales).
- Revisión manual: grep 'console.' en proxy/*.ts (sin tests) -> solo proxy/logger.ts:53; grep ANTHROPIC_API_KEY en src/ y app/ -> vacío; ningún fichero .env creado. Docs: ARCHITECTURE.md, docs/architecture/modules.md, CONSTRAINTS.md (excepción concreta del cliente + 3 reglas), docs/technical-discovery.md, notas de implementación en la spec. Sin renderRouter ni smoke de dispositivo: la feature no tiene UI (spec). iOS no verificado.
