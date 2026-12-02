# Registro de sesiones archivado (014–015)

Copia literal de las sesiones 014–015 de `PROGRESS.md` (2026-12-02), archivadas el 2026-12-02 al superar el registro las 5 sesiones. Los riesgos que siguen abiertos están consolidados en `PROGRESS.md`, sección "Pendientes y riesgos abiertos".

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
