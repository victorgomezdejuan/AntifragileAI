# Sesión archivada 031

Texto literal movido desde `PROGRESS.md` el 2026-12-14 (sesión 036).

### Sesión 031

- Fecha: 2026-12-11
- Objetivo: `active-decisions-list` (implementer; spec `docs/specs/active-decisions-list.md`, D1–D11; rama `feature/active-decisions-list`, en paralelo con `blind-review-record`).
- Completado: módulo `src/tracking/` (`deriveValidity`, `listActiveDecisions` con DTO cerrado `ActiveDecisionSummary`, `countByValidity`; `ActiveDecisionsScreen`, `ActiveDecisionCard`, `ValidityFilter`); `decisionRepository.listByStatus` (solo lectura); `app/(tabs)/activas.tsx` sustituye el marcador de posición; i18n `activas.*` ES/EN; `navigation.test.tsx` usa `/calibracion` como marcador de posición (D11). Docs: `ARCHITECTURE.md`, `CONSTRAINTS.md` (1 regla ampliada, 1 nueva), `docs/architecture/modules.md`, `docs/domain-model.md`, `docs/risks-and-open-questions.md` (D1–D11 en Decided).
- Verificación ejecutada: `./init.sh` exit 0 (80 suites / 1535 tests, +31); negativas N1–N6 ejecutadas y revertidas (hash del árbol idéntico); recorrido en emulador Android ES/EN (capturas en `docs/evidence/active-decisions-list/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: D3 (Opción elegida y texto del Dilema visibles) y D4 (Barra Barbell en Activas) pendientes de revisión humana en la PR; Ventana, Aging/Stale y Barbell en Activas solo por tests (en dispositivo solo se produce Fresh hasta `assumption-checkin`); N+1 consultas por Decisión (aceptado en MVP); iOS sin verificar. Posible conflicto con `blind-review-record` en `PROGRESS.md`, `feature_list.json`, i18n y docs. En el Expo Go del emulador queda un Dilema ficticio comprometido ("Pruebo un curso de ceramica?") y el idioma de la app en English. Registro con 8 sesiones (024–031): archivado aplazado al merge, como en sesiones anteriores, para no chocar con ramas paralelas.
- Validación: 2026-12-11 validator (independiente) accept — ./init.sh exit 0 (80 suites / 1535 tests), negativas N1–N4 y N6 re-ejecutadas; evidencia en `docs/evidence/active-decisions-list/evidence.md`.
- Siguiente paso: revisar y mergear la PR de `active-decisions-list`; después `blind-review-record`.
