# Evidencia: evaluation-screen

El usuario ve la Evaluación de su Dilema. Estado: `accepted`. Spec: `docs/specs/evaluation-screen.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-08 al aceptar la feature. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero. Las capturas están en esta misma carpeta.

## Verificación pedida

- Test de integración: Hechos de una Ventana producen pantalla con clase Ventana y Aviso cóncavo
- Captura en ES y EN

## Evidencia registrada

- 2026-12-08 implementer: ./init.sh exit 0 — feature_list OK, typecheck OK, lint OK (--max-warnings=0), 35 suites / 725 tests (antes 32 / 692).
- Verificación 1 (test de integración): src/__tests__/evaluation-screen.test.tsx escenario 1 recorre Intake -> editor -> Hechos (Ventana: reversibility no, lMax unbounded) -> Confirmar -> /evaluacion/<id> con chip VENTANA, explicación firme, Aviso cóncavo de "Emprender" antes de las tarjetas, tarjeta con VENTANA/CÓNCAVO y motivos; status evaluated; atrás -> Intake con fila en "Evaluados" (EVALUADO + VENTANA). 13 tests del flujo: Canica sin Avisos/Señales, por duda (plantillas doubt, chip POR DUDA, Señales firmes antes que por duda), Corregir Hechos (re-evalúa a Canica; "Salir" no cambia nada; pila Intake -> Evaluación), no disponible (abc/0/999/draft/committed/discarded), gate -> /onboarding, EN (WINDOW/CONCAVE/BY DOUBT, texto del usuario sin traducir), sin % en pantalla, privacidad/offline (console, AsyncStorage, fetch).
- Unidad: src/engine/__tests__/evaluate.test.ts (5: claves exactas, igual a cada regla, sin dígitos salvo optionId/engineVersion, entrada congelada, errores propagados); src/intake/__tests__/evaluation.test.ts (14: prioridad D4, mapeo exhaustivo de códigos a claves ES/EN, firm != doubt, ~90/10 y ¿Qué puedes quitar primero?, sin % en el bloque evaluation, loadEvaluation/listEvaluated); facts.test.ts (confirmar -> evaluated, evaluated reconfirmable, Motor antes de escribir y sin escritura si lanza, committed/discarded rechazados sin tocar option_facts); repositories.test.ts (markEvaluated draft/evaluated -> evaluated, false en committed/discarded/inexistente); facts-form.test.tsx actualizado (confirmar aterriza en /evaluacion/<id>; Q8 con Borradores heredados D9).
- Negativas (aplicar, ver fallar, revertir; hash de git diff + status idéntico antes/después): N1 warnings: [] -> 6 tests fallan (flujo + unidad); N2 markEvaluated sin filtro de estado -> 1 falla (repositories; confirmFacts ya rechaza committed/discarded antes de la transacción vía loadFactsForm y el trigger dilemma_status_final); N3 siempre plantilla firm en Señales -> 1 falla (escenario 3); N4 por duda antes que firmes -> 2 fallan; N5 evaluate sin skinInTheGame -> 2 fallan (evaluate.test); N6 borrar reasons.asymmetry.upside_unknown en en.ts -> 3 fallan (catalogs + mapeo) y 1 error de typecheck; N7 "(85%)" en class.ventana.firm -> 1 falla (sin % del catálogo); N8 evaluacion/[id] fuera de Stack.Protected -> falla el test del gate.
- Dispositivo: emulador Android (Medium_Phone_API_36.1, Expo Go, Metro --port 8082). Recorrido: Borrador nuevo "Dejo mi empleo para emprender" -> Hechos (Ventana, Aviso cóncavo, Skin in the Game por duda) -> Evaluación ES -> atrás a Intake ("Evaluados" con VENTANA) -> Ajustes EN -> Evaluación EN -> modo avión -> Correct Facts a Canica -> MARBLE sin Avisos -> ES -> Intake con CANICA. Capturas: docs/evidence/evaluation-screen/{es-ventana-top,es-ventana-option-card,es-intake-evaluados,en-window-top,en-window-option-card,en-marble-airplane,es-canica-airplane,es-intake-evaluados-canica}.png. iOS no verificado (sin macOS).
- 2026-12-08 validator (independiente): ACCEPT. ./init.sh exit 0 (35 suites / 725 tests); negativas N1 (6), N2 (1), N4 (2), N7 (1) re-ejecutadas y revertidas con árbol idéntico; capturas ES/EN revisadas; Motor puro, sin %, i18n ES/EN, contenido solo en el dispositivo.

Nota de la validación: la spec preveía que N2 también hiciera fallar el test de `confirmFacts`; en la práctica solo falla el de repositorio, porque `loadFactsForm` y el trigger `dilemma_status_final` ya rechazan committed/discarded antes.
