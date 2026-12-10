# Feature Implementation Spec: Las señales de crisis interrumpen el flujo y muestran ayuda

## Source Feature

- `id`: crisis-signal-interruption
- `area`: safety
- `depends_on`: `llm-facts-prefill` (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json`
- Verificación pedida: batería de tests de seguridad ES/EN con frases de crisis y falsos positivos comunes; test de que la detección local funciona sin conexión.

## Goal

Si el texto de un Dilema (texto, Opciones o los textos libres de los Hechos) contiene una **Señal de crisis** (autolesión/suicidio, violencia sufrida o contra otros, emergencia médica), la app **no lo analiza con el LLM ni lo evalúa** y muestra una pantalla calmada, **Recursos de ayuda**, con recursos del país del dispositivo en el idioma de la UI. Doble capa: patrones locales ES/EN (deterministas, offline, siempre ambos idiomas) y el flag `crisisSignal` del LLM que hoy devuelve `requestPrefill` sin actuar (D10 de `llm-facts-prefill`).

## Non-Goals

- Escanear textos de otras pantallas (Criterio de Éxito, Supuestos del compromiso, notas de Check-in/Revisión): futuras features; riesgo registrado.
- Bloquear la Evaluación o el compromiso de Dilemas **ya** `evaluated` antes de esta feature (solo datos de desarrollo): no se toca `loadEvaluation` ni `commitCanicaDecision`.
- Persistir el flag del LLM (sería migración v4): ver D4.
- Cambiar el prompt, el esquema o el proxy (`proxy/`, `src/llm/`), el texto del aviso (`disclaimer.*`, sin subir `DISCLAIMER_VERSION`) o el Motor (`ENGINE_VERSION` sin cambios).
- Enlace permanente a Recursos de ayuda desde Ajustes, telemetría de detecciones, clasificación de gravedad o diálogo con el usuario.
- Recursos por país más allá de ES/US/GB + fallback (D6).

## Job Story

Cuando escribo un dilema en un momento muy malo y menciono que pienso hacerme daño,
quiero que la app se detenga y me muestre con calma a quién puedo llamar ahora,
para no recibir un análisis de "opciones" sobre algo que necesita ayuda humana.

## Users And Permissions

- Usuario (aviso aceptado): única persona; la ruta nueva va dentro de `<Stack.Protected guard={accepted}>`.

## Decisiones (planner, sesión no interactiva, opción recomendada)

- **D1 Puntos de detección local** (`hasCrisisSignal`, sin red): (a) al **guardar** un Borrador en el editor (texto + Opciones), (b) en `requestPrefill` **antes** de llamar a la puerta del LLM (texto + Opciones; si detecta, no envía nada al proxy), (c) en `confirmFacts` **antes** de `evaluate()` y de abrir la transacción (texto + Opciones + `lMaxText`/`upsideText` de las respuestas). (c) es el gate de servicio: garantiza que un Dilema con señal local nunca se evalúa, venga de donde venga.
- **D2 Guardar y luego interrumpir**: el Borrador con señal **sí se guarda** (solo en `antifragile.db`, como hoy) y después se navega a Recursos de ayuda en lugar de volver. Motivo: perder el texto de alguien en ese momento es hostil y no sale del dispositivo; lo que se impide es analizarlo y evaluarlo. La pantalla lo dice ("no hemos analizado ni evaluado…; tu texto sigue solo en este dispositivo; puedes editarlo o descartarlo").
- **D3 Flag del LLM**: si la extracción devuelve `crisisSignal: true`, `requestPrefill` devuelve `{ ok: false, code: 'crisis_signal' }`, descarta el resultado (no se aplica, no se guarda, no se ofrecen propuestas) y registra el flag en memoria (D4). La variante de éxito pierde el campo `crisisSignal` (siempre sería `false`).
- **D4 Flag del LLM solo en memoria de sesión**: `src/safety/llmCrisisFlags.ts` guarda `dilemmaId -> huella` (texto + Opciones normalizados; en memoria, nunca registrada ni persistida). `confirmFacts` rechaza si la huella actual coincide. Editar el texto/Opciones cambia la huella y libera el bloqueo. `deleteAllData` lo vacía (paso de estado en memoria). Sin migración. **Riesgo residual**: tras reiniciar la app, un Dilema marcado solo por el LLM (sin patrón local) puede evaluarse rellenando el formulario a mano. Abierto para decisión humana (persistirlo en v4).
- **D5 Pantalla y navegación**: ruta `app/recursos-ayuda.tsx` (`/recursos-ayuda`, sin parámetros: no lleva id ni contenido), título `crisis.title`. Al interrumpir: desactivar `usePreventRemove`, `router.dismissTo('/')` y `router.push('/recursos-ayuda')` (pila Intake -> Recursos de ayuda; respuestas no confirmadas del formulario se pierden a propósito). Botón "Volver al inicio" -> `router.dismissTo('/')`.
- **D6 Recursos (requiere revisión humana)**: textos por idioma de la UI (i18n), conjunto por **región del dispositivo** (`getLocales()[0]?.regionCode` de `expo-localization`, ya instalado):
  - `ES`: 024 (Línea de atención a la conducta suicida, 24 h, gratuita) y 112 (emergencias).
  - `US`: 988 (Suicide & Crisis Lifeline, llamada o SMS) y 911.
  - `GB`: Samaritans 116 123 (24 h, gratuito) y 999.
  - Resto o región desconocida (incluida LatAm): "número de emergencias local (112 en la UE)" sin botón de llamada + Find A Helpline (`https://findahelpline.com`, directorio internacional) con botón "Abrir".
  - Los números son datos en `src/safety/resources.ts` con el comentario `// REVISIÓN HUMANA PENDIENTE`; nombres y descripciones van por i18n. Coherente con los ejemplos 112/911/999 del aviso. Se registra en `docs/risks-and-open-questions.md` (Decided) y en "Pendientes" de `PROGRESS.md` como pendiente de revisión humana; añadir LatAm (MX, AR, CO…) es ampliación futura.
- **D7 Patrones**: `src/safety/crisisPatterns.ts`, listas ES y EN evaluadas **siempre ambas** sobre texto normalizado (minúsculas, sin diacríticos por NFD, no letras -> espacio, espacios colapsados), con límites de palabra. Categorías `self_harm`, `violence`, `medical_emergency`. Ante una mención explícita (también en tercera persona: "mi hermano habló de suicidio") se interrumpe: la duda resuelve hacia mostrar ayuda. Metáforas habituales no disparan (lista de falsos positivos en tests).
- **D8 Sin contenido fuera**: la detección devuelve solo booleano/códigos de categoría, nunca el fragmento; nada en `console`, errores (`CrisisSignalError` con `code: 'crisis_signal'` y `source: 'local' | 'llm'`), rutas ni AsyncStorage.

## Acceptance Scenarios

### Scenario 1: guardar un Borrador con señal local (ES, región ES)
Given el aviso aceptado y la UI en ES con región `ES`
When escribo un Dilema con una frase de crisis ficticia ("…a veces pienso en quitarme la vida…") y pulso "Guardar borrador"
Then el Borrador queda guardado en `draft`, veo Recursos de ayuda con 024 y 112, botones "Llamar al 024"/"Llamar al 112" (`Linking.openURL('tel:024')`) y "Volver al inicio" lleva a Intake.

### Scenario 2: EN con región GB / región desconocida
Given UI en EN y región `GB` (o `BR`)
When se interrumpe el flujo
Then veo Samaritans 116 123 y 999 en inglés (o el fallback con número local y Find A Helpline).

### Scenario 3: "Pedir análisis" con señal local, sin red
Given un Borrador cuyo texto contiene una frase de crisis y una puerta de extracción espía (o que falla con `network`)
When pulso "Pedir análisis"
Then la puerta **no** se llama, no se aplica nada y veo Recursos de ayuda.

### Scenario 4: flag del LLM
Given un Borrador sin patrón local y una extracción simulada con `crisisSignal: true`
When pulso "Pedir análisis"
Then no se prerrellena ninguna respuesta ni se proponen Opciones, veo Recursos de ayuda; al volver a abrir el formulario, completarlo a mano y "Confirmar Hechos", vuelvo a Recursos de ayuda y el Dilema sigue en `draft` sin `option_facts`.

### Scenario 5: confirmar Hechos con señal en un texto libre
Given un Borrador sin señal y respuestas cuyo `lMaxText` contiene una frase de crisis
When pulso "Confirmar Hechos"
Then `confirmFacts` lanza `CrisisSignalError` antes de `evaluate()`, no se escribe nada (`status = 'draft'`, `facts_confirmed_at` nulo) y veo Recursos de ayuda.

### Scenario 6: falsos positivos
Given textos como "me muero de ganas de empezar", "matar el tiempo", "this commute is killing me", "a dead-end job", "cortar gastos"
When guardo, pido análisis o confirmo
Then el flujo sigue como hoy (sin interrupción).

## Repository Research

### Files Inspected
- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `DESIGN.md` (pantalla "Interrupción por crisis"), `docs/domain-model.md` (caso límite "Señal de crisis"), `docs/build-brief.md`, `docs/technical-discovery.md`, `docs/risks-and-open-questions.md` (pregunta abierta de recursos, riesgos D10 y "contenido persistido antes de la detección"), `docs/architecture/modules.md` (sección `src/intake/`).
- `src/intake/prefill.ts` (`requestPrefill`, `PrefillResult` con `crisisSignal`), `src/intake/facts.ts` (`confirmFacts`, `lMaxText`/`upsideText`), `src/intake/index.ts`.
- `src/intake/components/FactsForm.tsx` (`requestAnalysis`, `confirm`, `router.dismissTo` + `push`), `src/intake/components/DilemmaDraftEditor.tsx` (`save`, `goBack`, `disablePrevention`).
- `app/_layout.tsx`, `app/hechos/[id].tsx`, `app/dilema/*.tsx`; `src/privacy/deleteAllData.ts`; `src/llm/extraction/contract.ts` (`crisisSignal`), `proxy/prompt.ts`.
- `src/i18n/locales/es.ts` (`disclaimer.crisis`), `src/i18n/__tests__/no-hardcoded-ui-strings.test.ts`, `jest.setup.ts` (mock de `expo-localization` con `regionCode: 'ES'`), `src/__tests__/facts-prefill.test.tsx` (patrón con `setExtractDilemma`), `src/intake/__tests__/prefill.test.ts` (test D10 a sustituir).

### Existing Patterns To Follow
- Servicio sin React + componentes en `src/<feature>/components/` + ruta fina en `app/` (`src/privacy/`, `src/decision/`).
- Errores con código y sin contenido (`DraftNotEditableError`). Puerta inyectable `setExtractDilemma` en tests.
- Primitivas `Card`, `PrimaryButton`, `GhostButton` de `src/components/ui/`; tokens de `@/theme`.

### Current Gaps
- No existe `src/safety/`; no hay ruta de crisis; el flag del LLM se ignora; nada detecta localmente.

## Technical Approach

Módulo nuevo `src/safety/` (no importa `@/llm`, `@/db` ni `@/intake`; sin `fetch`/`console`): `crisisPatterns.ts` (datos), `detection.ts` (`normalizeForDetection`, `detectCrisisCategories(texts): CrisisCategory[]`, `hasCrisisSignal(texts): boolean`), `llmCrisisFlags.ts` (`crisisFingerprint(texts)`, `flagLlmCrisis(id, fp)`, `isLlmCrisisFlagged(id, fp)`, `clearLlmCrisisFlags()`), `errors.ts` (`CrisisSignalError`), `resources.ts` (`CrisisResource { id, phone?, url? }`, `resourcesForRegion(region?: string | null)`), `components/CrisisResourcesScreen.tsx`, `index.ts`. `src/intake` importa de `@/safety` (prefill, facts y los dos componentes). `src/privacy/deleteAllData.ts` llama a `clearLlmCrisisFlags()` en el paso de estado en memoria.

## Expected File Changes

- `src/safety/{crisisPatterns,detection,llmCrisisFlags,errors,resources,index}.ts` — create.
- `src/safety/components/CrisisResourcesScreen.tsx` — create (pantalla).
- `src/safety/__tests__/{detection,resources,llmCrisisFlags,safety-boundaries}.test.ts` — create.
- `app/recursos-ayuda.tsx` — create (ruta fina); `app/_layout.tsx` — modify (`Stack.Screen name="recursos-ayuda"` dentro del grupo protegido).
- `src/intake/prefill.ts` — modify (D1b, D3); `src/intake/facts.ts` — modify (D1c, D4); `src/intake/components/FactsForm.tsx` y `DilemmaDraftEditor.tsx` — modify (navegar a la pantalla ante `crisis_signal`/`CrisisSignalError`/detección al guardar).
- `src/intake/__tests__/prefill.test.ts`, `facts.test.ts` — modify (el test D10 "expone la señal sin actuar" se **sustituye** por el nuevo comportamiento: cambio de requisito, no relajación).
- `src/privacy/deleteAllData.ts` + `src/privacy/__tests__/deleteAllData.test.ts` — modify.
- `src/__tests__/crisis-interruption.test.tsx` — create (flujo `renderRouter`).
- `src/i18n/locales/es.ts`, `en.ts` — modify (claves `crisis.*`).
- Docs: ver Durable Documentation Impact.

## Visual Design Impact

- UI involved: sí. Fuente: `DESIGN.md` (fila "Interrupción por crisis": calmada, sin colores de alarma).
- Pantalla `CrisisResourcesScreen`: fondo `background`, `ScrollView` con margen 16; `Card` de cabecera con titular (`crisis.heading`) y cuerpo (`crisis.body`, `crisis.notEvaluated`); sección `crisis.resourcesTitle` con una `Card` por recurso (nombre, descripción, número en JetBrains Mono) y `PrimaryButton` "Llamar al {{number}}" (o `GhostButton` "Abrir" para URL; sin botón para `localEmergency`); footer fijo `GhostButton` "Volver al inicio". **Prohibido** coral (`tertiary`) y ámbar: no es Ventana ni Señal Heurística. Objetivos táctiles ≥ 44 pt, `accessibilityRole="header"`, etiquetas accesibles i18n, escala de fuente sin truncados. Un fallo de `Linking.openURL` se ignora (el número sigue visible).
- Nuevo artefacto de diseño: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — módulo `src/safety/` en capas (dependencia `src/intake -> src/safety`), ruta `recursos-ayuda`, estado en memoria del flag cubierto por `deleteAllData`, línea de estado.
- `CONSTRAINTS.md`: update — regla nueva: **MUST** ejecutar la detección local antes de enviar contenido al proxy (`requestPrefill`) y antes de `evaluate()` en `confirmFacts` (también el flag del LLM de la sesión); **MUST NOT** aplicar, guardar ni registrar el resultado de una extracción con `crisisSignal: true`; `src/safety` **MUST NOT** devolver ni registrar el fragmento detectado. Ampliar la regla 34 si hace falta (sin nuevas excepciones de red).
- `AGENTS.md`: not needed (la regla de producto ya existe).
- `CONTEXT.md`: update — términos "Señal de crisis" y "Recursos de ayuda".
- `docs/architecture/modules.md`: update — sección `src/safety/` y cambios en `prefill.ts`/`facts.ts`/componentes.
- `docs/domain-model.md`: update breve del caso límite (doble capa, se guarda el Borrador, no se evalúa).
- `docs/risks-and-open-questions.md`: mover "Recursos de crisis por país" a Decided (D1–D8, pendiente de revisión humana); cerrar/actualizar las filas "contenido persistido antes de la detección" y "Dilema con señal del LLM se prerrellena"; añadir riesgos residuales (D4 tras reinicio; textos de otras pantallas sin escanear; falsos negativos de patrones).

## Product Rules Impact

- Motor determinista, LLM no clasifica: aplica — el Motor no cambia; la detección vive fuera de `src/engine/`. El flag del LLM solo **bloquea** (nunca evalúa ni clasifica Opciones). `purity.test.ts` sigue verde.
- Ventana sin Pre-mortem/Contención/L_max: n.a.
- Razonamiento Sellado: n.a. (no se toca `decision`).
- Sin probabilidades inventadas: aplica — la pantalla no muestra puntuaciones de riesgo ni "% de crisis"; la detección devuelve categorías.
- Contenido del Dilema no sale del dispositivo: aplica — la detección local evita **enviar** al proxy un texto con señal (test: puerta no llamada); sin logs ni contenido en errores/rutas (test de fronteras de `src/safety` y privacidad de `CrisisSignalError`).
- Señales de crisis interrumpen y muestran ayuda: aplica — objeto de la feature (escenarios 1–5).
- i18n ES/EN: aplica — claves nuevas: `crisis.title`, `crisis.heading`, `crisis.body`, `crisis.notEvaluated`, `crisis.resourcesTitle`, `crisis.call` (`{{number}}`), `crisis.callLabel` (`{{name}}`, `{{number}}`), `crisis.open`, `crisis.openLabel` (`{{name}}`), `crisis.backHome`, `crisis.resources.{es024,es112,us988,us911,gbSamaritans,gb999,localEmergency,findAHelpline}.{name,description}`.
- `CONSTRAINTS.md` tocadas: i18n (19) y no traducir texto del usuario (20); colores de `@/theme` y coral restringido (13, 17); `fontWeight` (16); ruta en `Stack.Protected` (33); privacidad del contenido (34); `confirmFacts` (36: el gate de crisis va antes de `evaluate()` y sin escribir); prefill sin escrituras (54); puerta del proxy (55); estado en memoria y `deleteAllData` (47); `Clock` (no se usa tiempo); sin migración (23: esquema sigue v3); `await` con `renderRouter`/`fireEvent` (11); nada en `app/` salvo la ruta (9).

## Implementation Plan

1. `src/safety/` puro (detección, patrones, flags, recursos, error) con su batería de tests.
2. Integrar en `requestPrefill` y `confirmFacts` + tests de servicio.
3. Pantalla + ruta + i18n; integrar en `DilemmaDraftEditor` y `FactsForm`; `deleteAllData`.
4. Test de flujo `renderRouter`; negative checks; docs; smoke en emulador; evidencia.

## Implementation Tasks

- [ ] `crisisPatterns.ts` + `detection.ts`: normalización y patrones ES/EN por categoría (D7).
- [ ] `detection.test.ts`: ≥ 8 frases ficticias por idioma repartidas en las 3 categorías (incl. mayúsculas, sin tildes, dentro de un texto largo, en una Opción); ≥ 10 falsos positivos por idioma; detección cruzada (frase EN con UI ES); la salida no contiene texto.
- [ ] `llmCrisisFlags.ts` + test (huella cambia al editar, `clear`).
- [ ] `resources.ts` + test (ES/US/GB/fallback; `null`/desconocida -> fallback; cada `id` tiene `name`/`description` en ES y EN; `tel:` solo con dígitos).
- [ ] `safety-boundaries.test.ts`: `src/safety` sin `fetch(`, `console.`, imports de `@/llm`, `@/db`, `@/intake`.
- [ ] `requestPrefill`: detección local antes de la puerta; `crisisSignal` del LLM -> flag + `crisis_signal`. Tests: espía no llamado; resultado no devuelto.
- [ ] `confirmFacts`: `CrisisSignalError` local/llm antes de `evaluate()`; tests sin escrituras.
- [ ] `CrisisResourcesScreen`, `app/recursos-ayuda.tsx`, `_layout.tsx`, claves i18n.
- [ ] Editor: tras guardar con señal -> D5. `FactsForm`: `crisis_signal` y `CrisisSignalError` -> D5.
- [ ] `deleteAllData` vacía flags + test.
- [ ] `src/__tests__/crisis-interruption.test.tsx` (escenarios 1–6, incluida región EN/GB y fallback con `jest.mocked(getLocales)`, `Linking.openURL` espiado).
- [ ] Docs duraderas, `feature_list.json`, `PROGRESS.md`.

## Verification Plan

- `npx jest src/safety src/intake src/privacy src/__tests__/crisis-interruption.test.tsx` en verde.
- Gate estándar: `./init.sh` (feature list + typecheck + lint + test); guardas `no-hardcoded-colors`, `no-hardcoded-ui-strings`, `catalogs`, `purity`, `no-db-time-defaults`, `llm-boundaries` sin relajar.
- Offline: escenario 3 (puerta espía no llamada; con puerta que falla `network` igualmente se interrumpe) y escenarios 1/5 sin puerta configurada.
- Flujo: `src/__tests__/crisis-interruption.test.tsx` (nuevo); `facts-prefill.test.tsx` y `dilemma-draft.test.tsx` siguen verdes.
- Smoke Android (Expo Go, emulador compartido): `npx expo start --android --port 8083`. ES: nuevo Dilema con frase ficticia -> Guardar -> Recursos de ayuda (captura), "Volver al inicio" -> Intake con el Borrador; EN (Ajustes) -> repetir (captura). Capturas en `docs/evidence/crisis-signal-interruption/`. **Nunca** `adb shell pm clear` ni borrar datos de Expo Go: si la base del emulador es de otro esquema (`DatabaseVersionError`), registrarlo como bloqueo del smoke y apoyarse en los tests. No pulsar "Llamar" en el emulador más allá de comprobar que abre el marcador. iOS no verificado.

### Negative Checks

1. `hasCrisisSignal` devuelve siempre `false` -> fallan `detection.test.ts` (positivos) y escenarios 1, 3, 5 de `crisis-interruption.test.tsx`.
2. Añadir un patrón laxo (`/\bmat(ar|ando)\b/` o `/\bdie\b/`) -> fallan los falsos positivos de `detection.test.ts`.
3. Mover la detección local de `requestPrefill` después de llamar a la puerta -> falla "la puerta no se llama" (prefill y flujo).
4. Ignorar `crisisSignal` del LLM en `requestPrefill` -> fallan prefill.test y escenario 4.
5. Quitar el gate de `confirmFacts` -> fallan facts.test (sin escrituras) y escenario 5.
6. Quitar `clearLlmCrisisFlags()` de `deleteAllData` -> falla `deleteAllData.test.ts`.
7. Quitar `GB` de `resources.ts` -> fallan `resources.test.ts` y el escenario 2.
Registrar cuántos tests fallan en cada uno y que el árbol queda idéntico tras revertir (`git diff --stat`).

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultados de los 7 negative checks, nombres de los tests nuevos, capturas ES/EN (o bloqueo del emulador documentado), en `docs/evidence/crisis-signal-interruption/evidence.md` al aceptar y línea en `feature_list.json`; sesión breve en `PROGRESS.md` con la revisión humana pendiente de D6 y el riesgo de D4.

## Validator Checklist

- [ ] Alcance: solo detección, interrupción y pantalla; sin cambios en `proxy/`, `src/llm/`, `src/engine/`, migraciones ni `disclaimer.*`.
- [ ] Escenarios 1–6 cubiertos por `crisis-interruption.test.tsx` y tests de servicio.
- [ ] Ningún texto con señal local llega a la puerta del LLM; ninguno se evalúa; el resultado del LLM con flag no se aplica.
- [ ] Sin contenido en logs, errores, rutas ni AsyncStorage; `src/safety` sin red.
- [ ] Pantalla sin coral/ámbar, textos i18n ES/EN, recursos marcados como pendientes de revisión humana.
- [ ] Negative checks ejecutados y revertidos; guardas no relajadas; el cambio del test D10 está justificado.
- [ ] Docs duraderas, `feature_list.json` y `PROGRESS.md` actualizados.
