# Registro de sesiones archivado (016)

Copia literal de la sesión 016 de `PROGRESS.md` (2026-12-02), archivada el 2026-12-08 al superar el registro las 5 sesiones. Los riesgos que siguen abiertos están consolidados en `PROGRESS.md`, sección "Pendientes y riesgos abiertos".

### Sesión 016

- Fecha: 2026-12-02
- Objetivo: reducir el contexto que cargan los agentes en cada sesión (`PROGRESS.md` ~54 KB, `ARCHITECTURE.md` ~19 KB). Solo docs; ninguna feature cambia de estado.
- Completado: sesiones 001–013 movidas literalmente a `docs/progress/sessions-001-013.md`, con un índice de una línea por sesión aquí; nueva sección "Pendientes y riesgos abiertos" que consolida los riesgos aún abiertos de todas las sesiones. `ARCHITECTURE.md` condensado a capas, fronteras y reglas; el detalle por módulo pasa literal a `docs/architecture/modules.md` (se lee solo al tocar ese módulo). Regla de rotación del registro en `AGENTS.md` y en las skills.
- Verificación ejecutada: script que compara cada línea no vacía de `PROGRESS.md` y `ARCHITECTURE.md` de `main` con los ficheros nuevos: solo faltan las 5 reescritas a propósito (estado actual, encabezado y línea de estado de la arquitectura). `./init.sh` exit 0 (33 features, 599 tests). Tamaños: `PROGRESS.md` 54 -> 11 KB, `ARCHITECTURE.md` 19 -> 5 KB.
- Riesgos sin resolver: `feature_list.json` (~73 KB) sigue siendo el fichero más grande que leen los agentes.
- Siguiente paso: `facts-manual-form`.
