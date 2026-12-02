# Instrucciones para agentes

Este repositorio contiene **AntifragileAI**, una app móvil (React Native + Expo, iOS/Android, ES/EN) que ayuda a profesionales reflexivos a evaluar dilemas con el enfoque antifrágil de Taleb, comprometer decisiones con supuestos explícitos y revisarlas a ciegas para medir su sobreconfianza.

## Leer primero

- `CONTEXT.md` — lenguaje de dominio. Usa sus términos en código y UI.
- `docs/build-brief.md` — objetivos, no-objetivos y rebanada MVP.
- `docs/domain-model.md` — entidades, reglas del Motor Heurístico y máquinas de estado.
- `docs/risks-and-open-questions.md` — riesgos y preguntas abiertas.
- `ARCHITECTURE.md` — capas, fronteras, reloj inyectable e inventario de datos locales.
- `CONSTRAINTS.md` — reglas operativas MUST/MUST NOT.

Solo cuando sea relevante:

- `docs/architecture/modules.md` — detalle de cada ruta y módulo; lee solo la parte del módulo que vas a tocar.
- `docs/progress/` — sesiones archivadas; solo para investigar una decisión antigua.

- `docs/technical-discovery.md` — al tocar stack, persistencia, proxy LLM, notificaciones, i18n, pruebas u observabilidad.
- `DESIGN.md` y `docs/design/source/stitch/` — al tocar cualquier UI. Los tokens de `DESIGN.md` son vinculantes; el contenido de los mockups es ilustrativo.

## Flujo de arranque

Antes de escribir código:

1. Confirma el directorio con `pwd`.
2. Lee `PROGRESS.md` (estado verificado y siguiente paso).
3. Consulta `node scripts/features.mjs` (resumen, `ready`, `next`, `show <id>`) en lugar de leer `feature_list.json` entero, y elige la primera feature no terminada cuyas `depends_on` estén todas en `accepted` (validadas de forma independiente), en orden de lista.
4. Ejecuta `./init.sh` (instala con `npm ci` si falta `node_modules/` o está desfasado, comprueba la integridad de `feature_list.json` y ejecuta el gate `npm run typecheck`, `npm run lint`, `npm test`). Para abrir la app: `npx expo start` (manual, no lo hace `init.sh`).
5. Si la verificación base falla, arréglala antes de empezar trabajo nuevo.

## Reglas de trabajo

- Una feature cada vez; como mucho una en `in_progress`.
- No marques una feature como `passing` solo porque haya código: hace falta verificación ejecutada y evidencia.
- No salgas del alcance de la feature salvo un arreglo de soporte mínimo para un bloqueo.
- No cambies en silencio las reglas de verificación.
- Registra el estado en los artefactos del repo, no en resúmenes de chat. En `PROGRESS.md`, una entrada breve por sesión; la evidencia detallada va en `feature_list.json`.
- Para una feature completa usa la skill `feature-flow` (planner → implementer → validator, subagentes en `.claude/agents/`).

## Flujo multi-feature en GitHub

- Para varias features en paralelo usa la skill `github-flow` (`.claude/skills/github-flow/SKILL.md`): un issue, una rama `feature/<id>`, un worktree en `../AntifragileAI-worktrees/<id>` y una sesión `claude -p` con `feature-flow` por feature.
- `plan` es solo lectura; `execute` implementa y, para cada feature `accepted`, hace push de su rama y abre la PR; `publish` vuelve a publicar y resuelve conflictos tras cada merge. Nunca hace merge: el merge es humano.
- Dentro de un worktree de feature se siguen estas mismas reglas (una feature, `./init.sh`); la sesión del worktree no hace push, publica el orquestador.
- Fuera de `github-flow`, `feature-flow` trabaja en `feature/<id>` (nunca en `main`) y, al aceptar, hace push y abre la PR.
- **Únicos pasos humanos**: revisar la PR y mergearla.

## Permisos del agente

`.claude/settings.json` (compartido) solo endurece: **deny** para push forzado, saltarse hooks (`--no-verify`), `gh pr merge`, aprobar PRs, `npm audit fix --force` y leer o editar ficheros `.env` reales y el push directo a `main`; **ask** para borrados de ramas/worktrees, `git reset --hard`, `git clean`, cerrar issues/PRs y `npm install` (las dependencias van con `npx expo install`). El push normal de ramas `feature/*` y `gh pr create` no están en ask: el agente publica solo. Para que no pida permiso según el modo de la sesión, añade a tus reglas allow `Bash(git push -u origin feature/*)`, `Bash(git push origin feature/*)` y `Bash(gh pr create *)`. Las reglas **allow** para no tener que aprobar las órdenes de verificación son una decisión de cada persona: van en `.claude/settings.local.json` (no se versiona).

## Reglas de producto que no se negocian

- El **Motor Heurístico** es determinista, TypeScript puro y testeado; el LLM solo extrae y redacta, nunca clasifica.
- Ninguna Ventana se compromete sin Pre-mortem, Plan de Contención y L_max acotada.
- El Razonamiento Sellado es inmutable y no se muestra hasta registrar el Resultado Real.
- Nunca se muestran probabilidades inventadas (P(ruina), "% confianza" del sistema).
- El contenido de los Dilemas no se persiste fuera del dispositivo; el proxy no registra cuerpos de petición.
- Las señales de crisis interrumpen el flujo y muestran recursos de ayuda.
- Todo texto de UI va por i18n en ES y EN.

## Artefactos obligatorios

- `feature_list.json` — fuente de verdad del estado de las features. Consúltalo con `node scripts/features.mjs`; edita solo la entrada de tu feature. Al aceptar una feature, su evidencia detallada pasa a `docs/evidence/<id>/evidence.md` (`evidence_file`, obligatorio en toda feature `accepted`: lo exige `./init.sh`) y en la lista queda la línea de la validación.
- `PROGRESS.md` — estado verificado actual, pendientes y riesgos abiertos, y registro breve de las últimas sesiones. Cuando el registro pase de 5 sesiones, mueve las más antiguas tal cual a `docs/progress/` y deja una línea por sesión en el índice.
- `init.sh` — ruta estándar de arranque y verificación.

## Definición de hecho

Una feature está hecha solo cuando:

- el comportamiento objetivo está implementado,
- la verificación requerida se ha ejecutado de verdad,
- la evidencia está registrada en `feature_list.json` o `PROGRESS.md`,
- el repo sigue arrancando con `./init.sh`,
- la documentación relevante está actualizada si cambian comportamiento, reglas de dominio o verificación.

## Fin de sesión

1. Actualiza `PROGRESS.md`.
2. Actualiza `feature_list.json`.
3. Registra riesgos o bloqueos sin resolver en "Pendientes y riesgos abiertos" de `PROGRESS.md` (y borra los que cierres).
4. Deja el repo listo para que la siguiente sesión ejecute `./init.sh` sin más.
