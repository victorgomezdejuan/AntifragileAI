# Registro de sesiones archivado (020)

Copia literal de la sesión 020 de `PROGRESS.md` (2026-12-02), archivada el 2026-12-09 al superar el registro las 5 sesiones. Los riesgos que siguen abiertos están consolidados en `PROGRESS.md`, sección "Pendientes y riesgos abiertos".

### Sesión 020

- Fecha: 2026-12-02
- Objetivo: `facts-manual-form` (implementer; spec `docs/specs/facts-manual-form.md`, D1–D10, Q8 decidida).
- Completado: migración v2 (`option_facts` con CHECK y cascada, `dilemma.facts_confirmed_at`, triggers `option_facts_sealed_update`/`_delete`); `saveDraft` actualiza las Opciones en sitio por id (Q8) y anula la confirmación; servicio `src/intake/facts.ts` (aplicabilidad condicional, obligatorias con "No lo sé" -> `null`, `confirmFacts` en transacción solo en `draft`, `loadConfirmedFacts` para `evaluation-screen`); UI `FactsForm`/`FactQuestion`, ruta protegida `/hechos/[id]`, sección "Hechos" en el editor y chip `HECHOS CONFIRMADOS` en Intake; i18n ES/EN. Docs: `ARCHITECTURE.md`, `docs/architecture/modules.md`, `CONSTRAINTS.md` (3 reglas), `docs/domain-model.md`. Sesiones 014–015 archivadas en `docs/progress/sessions-014-015.md`.
- Verificación ejecutada: `./init.sh` exit 0 (32 suites / 692 tests); 8 negativas de la spec ejecutadas y revertidas (todas fallan donde deben; árbol idéntico); recorrido en emulador Android con modo avión (capturas en `docs/evidence/facts-manual-form/`). Detalle en `feature_list.json`.
- Riesgos sin resolver: formulario largo (hasta 6 Opciones x 12 preguntas) pendiente de validar con usuarios; renombrar una Opción hasta cambiar su sentido conserva sus Hechos (mitigado: hay que reconfirmar); arranque en frío offline sin verificar (Expo Go).
- Validación: validator independiente ACCEPT (2026-12-02): `./init.sh` 32 suites / 692 tests, negativos N1, N2, N4, N5 re-ejecutados; evidencia en `docs/evidence/facts-manual-form/evidence.md`.
- Siguiente paso: `evaluation-screen`.
