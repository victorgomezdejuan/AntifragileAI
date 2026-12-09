# Registro de sesiones archivado (021)

Copia literal de la sesión 021 de `PROGRESS.md` (2026-12-08), archivada el 2026-12-09 al superar el registro las 5 sesiones (integración de `llm-explanations` con `main`). Los riesgos que siguen abiertos están consolidados en `PROGRESS.md`, sección "Pendientes y riesgos abiertos".

### Sesión 021

- Fecha: 2026-12-08
- Objetivo: `dilemma-discard` (implementer; spec `docs/specs/dilemma-discard.md`, D1–D8; worktree propio, issue #11).
- Completado: `dilemmaRepository.discard`/`deleteDiscarded` con el estado en el `WHERE`; servicio `src/intake/discard.ts` (`discardDilemma`, `deleteDiscardedDilemma`, `listDiscarded`) y errores `DilemmaNotDiscardableError`/`DilemmaNotDeletableError`; tarjeta "Descartar Dilema" en el editor de Borradores; sección "Descartados" (`DiscardedList`) en Intake con "Borrar"; prop opcional `accessibilityLabel` en `GhostButton`; i18n ES/EN. Sin migración. Docs: `CONSTRAINTS.md` (1 regla), `ARCHITECTURE.md`, `modules.md`, `domain-model.md`, `docs/risks-and-open-questions.md` (D1–D8, Q6).
- Verificación ejecutada: `./init.sh` exit 0 (34 suites / 723 tests); 9 negativas ejecutadas y revertidas (árbol idéntico); smoke en emulador Android ES y EN (capturas en `docs/evidence/dilemma-discard/`). Detalle en `docs/evidence/dilemma-discard/evidence.md`.
- Riesgos sin resolver: los Dilemas `evaluated` no tienen entrada de UI para descartar hasta `evaluation-screen` (obligación registrada); `repos.dilemmas.delete` sigue borrando cualquier estado (reservado a `delete-all-data`). Conflictos probables con ramas paralelas en `es.ts`/`en.ts`, `PROGRESS.md` y `modules.md`.
- Validación: validator (independiente) ACCEPT 2026-12-08 — `./init.sh` 34 suites / 723 tests; negativas N1, N3, N4, N5 re-ejecutadas y revertidas. Evidencia en `docs/evidence/dilemma-discard/evidence.md`.
- Registro con 6 sesiones (016–021): archivado de la 016 en `docs/progress/` aplazado al merge para no generar conflictos con ramas paralelas.
