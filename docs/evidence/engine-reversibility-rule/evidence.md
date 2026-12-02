# Evidencia: engine-reversibility-rule

El Motor clasifica un Dilema como Ventana o Canica. Estado: `accepted`. Spec: `docs/specs/engine-reversibility-rule.md`.

Copia literal del array `evidence` de `feature_list.json`, movida aquí el 2026-12-02 al aceptar la feature para reducir el tamaño de la lista. En `feature_list.json` queda la línea de la validación independiente y `evidence_file` apunta a este fichero.

## Verificación pedida

- Tabla de tests unitarios con todos los casos de la regla 1 de docs/domain-model.md, incluido el caso de duda → Ventana

## Evidencia registrada

- 2026-11-23 implementer. src/engine/ creado: facts.ts (HechosExtraidos, OptionFacts, REVERSIBILITY_VALUES/LEVEL_VALUES/RUIN_DOMAIN_VALUES), errors.ts (EngineInputError: facts_not_confirmed, no_options, duplicate_option, invalid_fact_value), version.ts (ENGINE_VERSION = '0.1.0'), reversibility.ts (classifyOptionReversibility, classifyReversibility), index.ts. Sin dependencias nuevas; sin cambios en app/, src/db/, src/i18n/ ni package.json.
- npx jest src/engine -> 3 suites / 84 tests passed: reversibility.test.ts (tabla literal de 48 filas [reversibility, ruinRisk, reversalCost, clase, reasons, byDoubt] escrita a mano, incluido 'partial sin coste -> ventana por duda'; propiedades en bucle sobre las 48 combinaciones: canica sii predicado, reasons no vacío/sin duplicados/orden canónico, byDoubt => ventana, monotonía; escenarios 1-3 de Dilema, statu quo Ventana, orden de Opciones; negativos del escenario 4 + ruinDomains inválido, optionId 0/1.5/-2/'1'; determinismo con deepFreeze y variación de campos R2-R6/textos/ruinDomains), purity.test.ts, facts.test.ts (asignabilidad mutua con ReversibilityClass de @/db/records, constantes, semver).
- ./init.sh -> exit 0: typecheck 0 errores, lint 0 problemas (--max-warnings=0), jest 22 suites / 275 tests passed (antes 19 / 191; los 191 previos en verde).
- Negativa de la guarda (revertida, sha256 idéntico): añadir "import { Platform } from 'react-native';" y Date.now() a src/engine/reversibility.ts -> purity.test.ts falla 2 tests citando 'src\engine\reversibility.ts: react-native' y 'src\engine\reversibility.ts:166: Date'; tras revertir 4/4 en verde.
- Docs: ARCHITECTURE.md (sección src/engine/), CONSTRAINTS.md (3 reglas: pureza, subir ENGINE_VERSION, null nunca por defecto), docs/domain-model.md (regla 1 concretada: Canica solo con hechos positivos, desconocido -> Ventana, agregación, códigos y claves), docs/risks-and-open-questions.md (Decided: umbrales/duda/agregación de R1; Umbrales del Motor queda abierto solo para Barbell). E2E/emulador: no aplica (sin UI).
- 2026-11-23 validator (independent): accept. ./init.sh exit 0 (22 suites / 275 tests), npx jest src/engine 3/84. Purity negatives (react-native import, Date.now()) fail purity.test.ts; logic negatives (partial+high -> canica: 5 fails; ruinRisk ignored: 34 fails) fail the hand-written 48-row table/properties; all reverted, tree sha256 identical. No changes in app/, src/db/, src/i18n/, package.json; docs coherent with code. Non-blocking: text-based purity guard; duplicate ruinDomains accepted (informative only).
