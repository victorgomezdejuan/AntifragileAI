# Progress Log

Estado verificado, pendientes abiertos y registro breve de las últimas sesiones. Las sesiones antiguas están en `docs/progress/`; la evidencia de cada feature, en `feature_list.json`.

## Estado verificado actual

- Raíz del repositorio: `C:\Training\DevExpert\AntifragileAI`
- Ruta estándar de arranque: `./init.sh`
- Ruta estándar de verificación: `./init.sh` (= `npm ci` si falta `node_modules/` o está desfasado + `node scripts/check-feature-list.mjs` + `npm run typecheck && npm run lint && npm test`). Arranque manual de la app: `npx expo start`.
- Feature en curso: ninguna. `bootstrap-expo-app`, `design-theme-tokens`, `i18n-es-en`, `local-db-schema`, `onboarding-disclaimer` y las seis reglas del Motor (`engine-reversibility-rule`, `engine-asymmetry-profile`, `engine-barbell-signal`, `engine-via-negativa-signal`, `engine-lindy-signal`, `engine-skin-in-the-game-warning`) y `dilemma-draft-capture` están `accepted`.
- Siguiente feature lista: `facts-manual-form` (también listas: `dilemma-discard`, `llm-proxy-extraction`, `delete-all-data`).
- `ENGINE_VERSION = '0.6.0'` (reglas 1–6). `OptionFacts` sin campos provisionales (`ruinDomains` informativo).
- Bloqueo actual: ninguno. Remoto `origin` en GitHub y `gh` autenticado; `github-flow` disponible en `main`.
- Última verificación de producto: 2026-11-26 — `./init.sh` exit 0: typecheck, lint y 30 suites / 599 tests en verde (`dilemma-draft-capture`), más recorrido en emulador Android.

## Pendientes y riesgos abiertos

Consolidado el 2026-12-02 a partir de los "Riesgos sin resolver" de las sesiones 001–015 (solo lo que sigue abierto). Quien cierre un punto lo borra de aquí y lo registra en su sesión. Los riesgos de producto viven en `docs/risks-and-open-questions.md`.

### Obligaciones de features futuras

- `delete-all-data`: borrar `antifragile.db` (incluidos los Borradores) y las claves de AsyncStorage `antifragile.languagePreference` y `antifragile.disclaimerAcceptance`; después, la app vuelve al onboarding (inventario en `ARCHITECTURE.md`).
- `facts-manual-form`: decidir cómo ligar Hechos a Opciones, porque los ids de las Opciones propias cambian al guardar un Borrador (Q8 en `docs/risks-and-open-questions.md`). Mitigar las Señales y Avisos por duda (Barbell, Via Negativa, Lindy, Skin in the Game casi universal, cóncavo) pidiendo los hechos que los evitan; lo mismo para el prompt del LLM en `llm-facts-prefill`.
- `evaluation-screen`: claves i18n para los códigos de motivo/aviso del Motor; prioridad de presentación entre Señales, Ventana y Aviso cóncavo; composición de R1–R6 en la Evaluación sellada; texto específico cuando `byDoubt`.
- `commit-canica-decision`: añadir un mutex a `withTransaction` (`src/db/transaction.ts`) antes de usar transacciones concurrentes; hoy dos a la vez fallarían en `BEGIN` (mitigado en el editor deshabilitando el guardado en curso).
- `crisis-signal-interruption`: hasta entonces el texto sensible se persiste antes de cualquier detección de crisis (solo en el dispositivo).
- `llm-proxy-extraction`: el aviso ya afirma que el proxy cifra en tránsito y no guarda ni registra; la implementación debe cumplirlo.
- Borrar una Decisión deja su Dilema en `committed` sin Decisión (el trigger impide volver atrás); decidir cuando exista una feature que borre Decisiones.

### Producto y legal (no bloqueante)

- Texto del aviso pendiente de revisión legal/usuario: mención de Anthropic sin verificar frente a su política de retención/entrenamiento; números de emergencia de ejemplo; RGPD y las tiendas pueden exigir una política de privacidad enlazada. Cualquier cambio de contenido sube `DISCLAIMER_VERSION`.
- "U >> L" (Upside acotado muy superior a una L_max pequeña) clasifica hoy como `linear`; diferido a beta (necesita magnitud de Upside y nueva versión del Motor).

### Calidad, guardas y plataforma

- Guardas heurísticas: la de literales de UI es por línea (no ve JSX multilínea ni props con otros nombres) y la de pureza del Motor es por texto (no detectaría un import dinámico).
- Rutas tipadas: viven en `.expo/types` (ignorado) y solo se regeneran con `npx expo start`; sin ese fichero `tsc` acepta cualquier ruta.
- Accesibilidad: con `font_scale` 1.3 la pestaña "Calibración"/"Calibration" se trunca ("Calibra…"); las etiquetas accesibles de pestaña ("…, tab, 1 of 4") las genera React Navigation en inglés.
- Dependencias: `npx expo-doctor` 19/20 por deriva de parches preexistente (arreglar con `npx expo install --check` en una tarea de mantenimiento); `npm audit` con vulnerabilidades moderadas transitivas del toolchain de Expo (no usar `npm audit fix --force`).
- Sin verificar: iOS (no hay macOS); ausencia de destello blanco al arrancar en build nativa; `StartupErrorScreen` solo por tests. `node:sqlite` es experimental (solo tests).
- Nombre: el sufijo `-warning` de `engine-skin-in-the-game-warning` ya no describe la salida (es una Señal); solo afecta al id.

### Notas de entorno

- Emulador Android (Medium_Phone_API_36.1 + Expo Go 58.0.5): el primer `adb install`/`expo start --android` puede colgar el servicio package; se resuelve con arranque en frío del emulador. El botón flotante de Expo Go tapa la esquina superior derecha del header (solo Expo Go).

## Registro de sesiones

Sesiones archivadas (texto literal en `docs/progress/sessions-001-013.md`):

| Sesión | Fecha | Feature / objetivo | Resultado |
| --- | --- | --- | --- |
| 001 | 2026-11-09 | Descubrimiento y harness mínimo | Docs de descubrimiento, `AGENTS.md`, `init.sh`, `feature_list.json` (33 features) |
| 002 | 2026-11-09 | `bootstrap-expo-app` | accepted |
| 003 | 2026-11-20 | `design-theme-tokens` | accepted |
| 004 | 2026-11-20 | `i18n-es-en` | accepted |
| 005 | 2026-11-20/23 | `local-db-schema` | accepted |
| 006 | 2026-11-23 | `onboarding-disclaimer` | accepted |
| 007 | 2026-11-23 | `engine-reversibility-rule` | accepted |
| 008 | 2026-11-24 | `engine-asymmetry-profile` | accepted |
| 009 | 2026-11-24 | `engine-barbell-signal` | accepted |
| 010 | 2026-11-24 | `engine-via-negativa-signal` | accepted |
| 011 | 2026-11-24 | `engine-lindy-signal` | accepted |
| 012 | 2026-11-25 | `engine-skin-in-the-game-warning` | accepted |
| 013 | 2026-11-26 | `dilemma-draft-capture` | accepted (tras un revise de docs) |

### Sesión 014

- Fecha: 2026-12-02
- Objetivo: incorporar la skill `github-flow` (origen: `devexpert-io/ai-expert-project`, `.agents/skills/github-flow`) adaptada a este repo. Solo tooling; ninguna feature cambia de estado.
- Completado: `.claude/skills/github-flow/SKILL.md` adaptada: sesiones headless de Claude Code (`claude -p --permission-mode auto`) en lugar de `opencode run`; raíz de worktrees derivada del checkout principal con `git rev-parse --git-common-dir` (`../AntifragileAI-worktrees/<id>`, funciona también desde `.claude/worktrees/`); dependencias leídas de `main:feature_list.json`; entorno independiente por worktree (`node_modules` propio, `./init.sh`, sin `expo start`); issues/PRs en español sin contenido de Dilemas, con `Closes #<issue>`; sección de conflictos (`feature_list.json` y `PROGRESS.md` en paralelo). `references/evals.md` con features reales (`evaluation-screen` bloqueada por `facts-manual-form`; `facts-manual-form` + `llm-proxy-extraction` listas; `dilemma-discard` rechazada en publish) y un eval nuevo para invocación desde un worktree de Claude. `AGENTS.md`: sección "Flujo multi-feature en GitHub".
- Verificación ejecutada: resolución de `<worktrees-root>` desde un worktree de Claude -> `C:/Training/DevExpert/AntifragileAI-worktrees`; estados de los evals comprobados con `git show main:feature_list.json`. `./init.sh` exit 0 (npm ci + typecheck + lint + 30 suites / 599 tests). Evals de la skill no ejecutados: el repo no tiene remoto `origin` y `gh` no está autenticado.
- Bloqueo para usar `github-flow`: falta crear el repositorio en GitHub, añadir `origin`, hacer push de `main` y `gh auth login` (acciones manuales del usuario).
- Siguiente paso: tras las acciones manuales, `github-flow` en modo `plan` para `facts-manual-form`, `dilemma-discard`, `llm-proxy-extraction` y `delete-all-data` (las cuatro features listas).

### Sesión 015

- Fecha: 2026-12-02
- Objetivo: revisar skills y harness y corregir lo que no encaja con este repo. Solo tooling; ninguna feature cambia de estado.
- Completado: `scripts/check-feature-list.mjs` (integridad de `feature_list.json`) y `init.sh` lo ejecuta y reinstala con `npm ci` si `package-lock.json` es más reciente que `node_modules`. Skills `feature-spec`, `feature-implementer`, `feature-validator` y `feature-flow` sin restos de otro proyecto (pnpm, Next.js, `docs/product-brief.md`, `docs/validations/`, `bootstrap-nextjs-shell.md`); cobertura de flujo = tests `renderRouter` + smoke en emulador Android; secciones "Product Rules Impact" y "Negative Checks" en la plantilla de spec; "Product Rules Gate" en el validador; rúbrica alineada con el estado `accepted`; checklist de seguridad reescrita para la app (contenido del Dilema en el dispositivo, sellado, proxy LLM, crisis, sin falsa precisión). Subagentes, `AGENTS.md`, `ARCHITECTURE.md` y `CONSTRAINTS.md` actualizados.
- Verificación ejecutada: `./init.sh` exit 0 con `package-lock.json` más reciente (ejecuta `npm ci`; chequeo OK 33 features; typecheck y lint limpios; 30 suites / 599 tests); segunda ejecución sin `npm ci`. Negativas del chequeo sobre copias (id duplicado, dependencia inexistente, ciclo, dos `in_progress`, `passing` con dependencia no aceptada, estado inválido, campo ausente, JSON roto): todas exit 1 con el motivo. `init.sh` con `evaluation-screen` en `passing` -> exit 1 antes del typecheck; revertido con `git checkout`.
- Riesgos sin resolver: `PROGRESS.md` (~50 KB) y `ARCHITECTURE.md` (inventario de ficheros) son largos para el contexto de los agentes; las skills `build-brief` y `harness-starter` siguen genéricas (fase de descubrimiento ya cerrada).
- Siguiente paso: `facts-manual-form`.

### Sesión 016

- Fecha: 2026-12-02
- Objetivo: reducir el contexto que cargan los agentes en cada sesión (`PROGRESS.md` ~54 KB, `ARCHITECTURE.md` ~19 KB). Solo docs; ninguna feature cambia de estado.
- Completado: sesiones 001–013 movidas literalmente a `docs/progress/sessions-001-013.md`, con un índice de una línea por sesión aquí; nueva sección "Pendientes y riesgos abiertos" que consolida los riesgos aún abiertos de todas las sesiones. `ARCHITECTURE.md` condensado a capas, fronteras y reglas; el detalle por módulo pasa literal a `docs/architecture/modules.md` (se lee solo al tocar ese módulo). Regla de rotación del registro en `AGENTS.md` y en las skills.
- Verificación ejecutada: script que compara cada línea no vacía de `PROGRESS.md` y `ARCHITECTURE.md` de `main` con los ficheros nuevos: solo faltan las 5 reescritas a propósito (estado actual, encabezado y línea de estado de la arquitectura). `./init.sh` exit 0 (33 features, 599 tests). Tamaños: `PROGRESS.md` 54 -> 11 KB, `ARCHITECTURE.md` 19 -> 5 KB.
- Riesgos sin resolver: `feature_list.json` (~73 KB) sigue siendo el fichero más grande que leen los agentes.
- Siguiente paso: `facts-manual-form`.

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
