# Registro de sesiones archivado (022)

Copia literal de la sesión 022 de `PROGRESS.md` (2026-12-08), archivada el 2026-12-09 al superar el registro las 5 sesiones (integración de `llm-explanations` con `main` tras PR #24). Los riesgos que siguen abiertos están consolidados en `PROGRESS.md`, sección "Pendientes y riesgos abiertos".

### Sesión 022

- Fecha: 2026-12-08
- Objetivo: `llm-proxy-extraction` (implementer; spec `docs/specs/llm-proxy-extraction.md`, D1–D14; worktree de `github-flow`, issue #12).
- Completado: contrato y validador estrictos compartidos en `src/llm/extraction/` (sin campos numéricos ni claves extra), cliente HTTPS `requestExtraction` y mapeo `toOptionFactsAnswers` (`null` del LLM = sin responder) en `src/llm/`; proxy independiente de plataforma en `proxy/` (tool use forzado `record_extraction`, prompt ES/EN con los doce hechos, rate limiting en memoria, logs solo `ProxyLogEvent`, errores con código). Fixtures de la Messages API redactadas a mano. Docs: `ARCHITECTURE.md`, `modules.md`, `CONSTRAINTS.md` (excepción del cliente + 3 reglas), `technical-discovery.md`, `proxy/README.md`. Cierra las obligaciones del prompt y del aviso de cifrado/no registro.
- Verificación ejecutada: `./init.sh` exit 0 (41 suites / 870 tests); `npx jest src/llm proxy/__tests__` 9 suites / 178 tests; 9 negativas de la spec ejecutadas y revertidas (todas fallan donde deben; árbol idéntico); greps de `console.` y de la key. Sin red ni key real. Detalle en `feature_list.json`.
- Riesgos sin resolver: despliegue y adaptador pendientes; rate limiting por instancia; calidad real de la extracción sin medir (no hay key: las fixtures son a mano). Registro de sesiones con 6 entradas: no se archiva la 016 en esta rama para no chocar con los worktrees paralelos (pendiente para la siguiente sesión en `main`).
- Validación: validator independiente ACCEPT (2026-12-08): `./init.sh` 41 suites / 870 tests, negativos N1, N2, N4, N5, N6, N7, N9 re-ejecutados; evidencia en `docs/evidence/llm-proxy-extraction/evidence.md`.
- Siguiente paso: `evaluation-screen` (o `llm-facts-prefill` cuando sus dependencias estén `accepted`).
