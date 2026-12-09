# Evidencia: commit-canica-decision

El usuario compromete una Canica como Decisión. Estado: `accepted`. Spec: `docs/specs/commit-canica-decision.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-09 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Capturas del emulador en esta misma carpeta.

## Verificación pedida

- Tests del gate: rechaza 1 o 5 Supuestos, ninguno Clave o sin Criterio
- Test: el Razonamiento Sellado no puede editarse tras el compromiso

## Evidencia registrada

- 2026-12-09 implementer: ./init.sh exit 0 — check de feature_list.json, typecheck, lint y 58 suites / 1084 tests en verde (base 55 / 1020).
- Focalizados (spec): npx jest src/decision src/db src/__tests__/commit-canica.test.tsx src/__tests__/evaluation-screen.test.tsx -> 10 suites / 169 tests en verde.
- Gate del servicio (src/decision/__tests__/commit.test.ts, 46 tests): 1 y 5 Supuestos -> assumptions_count; ninguno Clave -> assumption_key_missing; Criterio vacío/espacios -> criterion_empty; criterion_too_long, confidence_missing, confidence_invalid (-1, 101, 50.5), assumption_empty, assumption_too_long, option_missing, option_not_in_dilemma; en todos no se escribe nada (instantánea de tablas idéntica). Ventana -> DecisionNotCommittableError(not_canica); draft/discarded/committed/id inexistente -> not_evaluated; Hechos reconfirmados o Dilema descartado entre la carga y la transacción -> not_evaluated y ROLLBACK; atomicidad (fallo al insertar Supuesto o Revisión) -> sin Decisión y Dilema evaluated; dos compromisos simultáneos -> uno gana.
- Razonamiento Sellado inmutable (commit.test.ts): UPDATE de 9 columnas selladas de decision y de text/weight de assumption abortan con sealed_reasoning_immutable; scheduled_for inmutable; confirmFacts/saveDraft/discardDilemma lanzan y no cambian nada; option_facts/option/dilemma.text no cambian. Sellado = loadConfirmedFacts + evaluate() íntegro + ENGINE_VERSION; Revisión scheduled_for = committed_at + 30*DAY_MS.
- Flujo renderRouter (src/__tests__/commit-canica.test.tsx, 14 tests): compromiso feliz desde la Evaluación con comprobación en base; estado comprometido sin Criterio/Confianza/Supuestos; Volver a Intake y Atrás -> /; errores del primer código en la UI, Quitar deshabilitado con 2 y Añadir oculto con 4; Ventana sin botón y con nota, /compromiso/<id> no disponible; abc/0/999, draft/discarded/committed no disponibles; Evaluación y Hechos de un comprometido no disponibles; gate del aviso; EN completo; sin fetch ni contenido en console/AsyncStorage. evaluation-screen.test.tsx: botón solo con Canica. transaction.test.ts (3) y repositories.test.ts (markCommitted).
- Negativas (ejecutadas y revertidas con fichero idéntico por hash; git diff --stat igual): N1 sin chequeo canica -> 2 fallan; N2a mínimo 1 -> 2; N2b máximo 5 -> 1; N3 sin chequeo Clave -> 2; N4 sin status=evaluated en markCommitted -> 3; N5 sin facts_confirmed_at -> 2; N6 markCommitted fuera de la transacción -> 4; N7 sin cola en withTransaction -> 3; N8 Criterio visible tras comprometer -> 1; N9 botón también con Ventana -> 3.
- Rutas tipadas regeneradas con Metro (npx expo start --port 8082; .expo/types/router.d.ts incluye /compromiso/[id]) y tsc en verde; Metro y emulador parados al terminar.
- Emulador Android (Medium_Phone_API_36.1 + Expo Go, datos de Expo Go borrados con pm clear porque la base del emulador era v3 de otra rama): ES y EN — Evaluación Canica con Comprometer Decisión, formulario con error (sin Clave / Supuesto vacío), compromiso correcto, estado Decisión comprometida, Atrás de hardware y Volver a Intake llevan a Intake sin el Dilema; Ventana con la nota y sin botón. Capturas en docs/evidence/commit-canica-decision/ (es-01..04, es-03b, en-01..04). iOS sin verificar.
- Sin migración (D4): esquema sigue en v2; sin almacén nuevo (D10), deleteAllData sin cambios.
- 2026-12-09 validator (independiente): accept — ./init.sh exit 0 (58 suites / 1084 tests); negativas N1, N3, N4, N7 y N8 re-ejecutadas (2/2/3/3/1 fallos, coinciden con lo registrado) y revertidas con hash idéntico y git diff --stat igual; gate de reglas de producto y checklist de seguridad limpios; esquema v2, sin almacén nuevo; emulador revisado por capturas, no re-ejecutado.
