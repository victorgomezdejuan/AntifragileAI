# Registro de sesiones archivado (017–019)

Copia literal de las sesiones 017–019 de `PROGRESS.md` (2026-12-02), archivadas el 2026-12-09 al superar el registro las 5 sesiones. Los riesgos que siguen abiertos están consolidados en `PROGRESS.md`, sección "Pendientes y riesgos abiertos".

### Sesión 017

- Fecha: 2026-12-02
- Objetivo: reducir `feature_list.json` (~73 KB, dos tercios evidencia de features ya aceptadas) y evitar que los agentes lo lean entero. Solo tooling y docs; ninguna feature cambia de estado.
- Completado: la evidencia de las 12 features `accepted` pasa literal a `docs/evidence/<id>/evidence.md` (con su lista `verification`); en la lista queda la línea de la validación independiente y el campo `evidence_file`. `scripts/features.mjs` para consultas de solo lectura (resumen, `ready`, `next`, `show <id>`, `list`, `--file`). `check-feature-list.mjs` valida `evidence_file`. Skills, `AGENTS.md`, `ARCHITECTURE.md` y `CONSTRAINTS.md` usan el comando y describen el archivado al aceptar (lo hace `feature-flow`).
- Verificación ejecutada: script que compara la lista de `main` con la nueva: 0 líneas de evidencia perdidas y ningún otro campo cambiado. Negativas del chequeo: `evidence_file` inexistente, `evidence_file` en una feature no aceptada y feature `accepted` sin `evidence_file` -> exit 1; el chequeo resuelve `evidence_file` desde la raíz del repo, así que una copia de la lista en otra carpeta pasa igual. `./init.sh` exit 0 (33 features, 599 tests). `feature_list.json` 73 -> 31 KB.
- Riesgos sin resolver: ninguno nuevo. El chequeo exige `evidence_file` en toda feature `accepted` (decisión del usuario), así que aceptar y archivar van en el mismo commit.
- Siguiente paso: `facts-manual-form`.

### Sesión 018

- Fecha: 2026-12-02
- Objetivo: retirar las skills de la fase de descubrimiento, que ya terminó. Solo tooling; ninguna feature cambia de estado.
- Completado: eliminadas `.claude/skills/build-brief/` y `.claude/skills/harness-starter/`. Sus artefactos siguen vigentes (`docs/build-brief.md`, `CONTEXT.md`, `docs/domain-model.md`, `AGENTS.md`, `init.sh`, `feature_list.json`); la fuente original está en `devexpert-io/ai-expert-project` y en el historial de git (commit anterior a esta sesión). `feature-spec` ya no remite a la skill de harness si falta `feature_list.json`.
- Verificación ejecutada: búsqueda de referencias a ambas skills fuera de su carpeta (solo quedan menciones al documento `docs/build-brief.md` y registros históricos); `./init.sh` exit 0.
- Riesgos sin resolver: si llega un cambio de producto grande (post-MVP), no hay skill de entrevista; recuperarla del historial o del repo de origen.
- Siguiente paso: `facts-manual-form`.

### Sesión 019

- Fecha: 2026-12-02
- Objetivo: permisos de Claude Code y publicación automática: el agente hace push y abre la PR; los únicos pasos humanos son revisar y mergear (decisión del usuario). Solo tooling; ninguna feature cambia de estado.
- Completado: `.claude/settings.json` (compartido) con **deny** (push forzado, push directo a `main`, `--no-verify`, `gh pr merge`, aprobar PRs, `npm audit fix --force`, leer/editar `.env` reales) y **ask** (`git reset --hard`, `git clean`, borrar ramas/worktrees, cerrar issues/PRs, `npm install`). Sin reglas allow (decisión personal en `.claude/settings.local.json`, ahora en `.gitignore`). `github-flow`: `execute` publica (push + PR) cada feature aceptada sin permiso por ejecución; `publish` vuelve a publicar y resuelve conflictos con un merge normal de `main` (revalidando si toca código de producto). `feature-flow` fuera de `github-flow`: trabaja en `feature/<id>`, nunca en `main`, y al aceptar hace push y abre la PR. `AGENTS.md` actualizado.
- Verificación ejecutada: JSON válido; sintaxis de reglas contrastada con la documentación oficial de permisos. Las reglas no se han probado en vivo: los ajustes se cargan al iniciar sesión.
- Riesgos sin resolver: las reglas de Bash casan por texto (`git push` sin argumentos estando en `main` no lo detectan); la protección real de `main` es la regla de rama en GitHub (paso manual recomendado). Sin reglas allow, la sesión puede pedir confirmación para el push según su modo de permisos.
- Siguiente paso: activar la protección de `main` en GitHub y abrir una sesión nueva para comprobar las reglas; después, `facts-manual-form`.
