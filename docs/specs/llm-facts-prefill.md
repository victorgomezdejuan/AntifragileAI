# Feature Implementation Spec: La app prerrellena el formulario de Hechos con la extracción del LLM

## Source Feature

- `id`: llm-facts-prefill
- `area`: intake
- `depends_on`: [`facts-manual-form`, `llm-proxy-extraction`] (ambas `accepted`, HEAD 4413857)
- `status`: not_started (al planificar, 2026-12-09; issue GitHub #19, rama `feature/llm-facts-prefill`)
- `source`: `feature_list.json` (verificación: "Test con proxy simulado: éxito prerrellena, error abre formulario vacío", "Test: nunca se evalúa sin confirmación del usuario")

## Goal

En el formulario de Hechos de un Borrador, el usuario pulsa "Pedir análisis": la app envía el texto y las Opciones del Dilema al proxy (`requestExtraction`, única salida de contenido) y, si la respuesta es válida, prerrellena **en memoria** las respuestas de las Opciones (y, si el Borrador no tiene Opciones propias, propone las Opciones del LLM para añadirlas). El usuario revisa, corrige y pulsa "Confirmar Hechos" como siempre; solo entonces se escribe y se evalúa. Si falla la red, el proxy o el esquema, el formulario queda vacío (como estaba) con un aviso. Cierra las obligaciones abiertas de `PROGRESS.md`: token anónimo de instalación y URL del endpoint.

## Decisiones (sesión no interactiva: se toma la opción recomendada y se registra el motivo; copiadas a `docs/risks-and-open-questions.md`)

- **D1 — Entrada**: botón "Pedir análisis" en una tarjeta al principio de `FactsForm`, visible solo si el Dilema es `draft` y alguna Opción está **en blanco** (sin ninguna respuesta, textos vacíos, sin ámbitos). No se lanza al abrir el formulario ni desde el editor. **Motivo**: enviar contenido fuera del dispositivo debe ser una acción explícita por petición (rate limit 10/h por token); el formulario es donde se revisa el resultado, y así no hay que pasar contenido ni flags entre pantallas (los parámetros de ruta solo llevan ids). Descartadas: análisis automático al abrir; botón en el editor con parámetro de ruta.
- **D2 — Nunca se evalúa sin confirmación**: el prefill solo cambia el estado React de `FactsForm`; no escribe `option_facts`, no toca `facts_confirmed_at` ni `status`. El único camino a `evaluated` sigue siendo "Confirmar Hechos" → `confirmFacts` (sin cambios). Las respuestas prerrellenadas cuentan como cambios sin confirmar (salir pide "¿Salir sin guardar?"). "Confirmar Hechos" está deshabilitado mientras el análisis está en curso.
- **D3 — No sobrescribir al usuario**: solo se prerrellenan Opciones en blanco, con `toOptionFactsAnswers` (`null` del LLM = pregunta sin responder, nunca "No lo sé"); una Opción con alguna respuesta no se toca. **Motivo**: no mezclar respuestas del usuario y del LLM dentro de una Opción ni perder trabajo (p. ej. respuestas conservadas tras editar el Borrador).
- **D4 — Casar Opciones**: el statu quo del Borrador ↔ la Opción con `isStatusQuo: true`; cada Opción propia ↔ la Opción devuelta no statu quo con la misma descripción normalizada (`trim`, espacios colapsados, `toLocaleLowerCase()`), cada una usada una vez. Sin casar → queda en blanco y se muestra el aviso parcial. Si el Borrador tiene Opciones propias, las Opciones extra que proponga el LLM se ignoran. **Motivo**: el prompt pide conservar la redacción enviada; casar por posición es frágil si el LLM reordena.
- **D5 — Borrador sin Opciones propias** (estado `needsOptions`): la tarjeta "Pedir análisis" aparece también ahí; con éxito muestra las Opciones propuestas (sin statu quo, sin duplicados normalizados ni iguales al statu quo guardado, máximo `DRAFT_LIMITS.userOptionsMax`) como chips seleccionables (todas seleccionadas) y "Añadir al Borrador". Al pulsarlo, `saveDraft` guarda el texto y arquetipo actuales con las seleccionadas (≥ 1), se recarga el formulario y se prerrellenan esas Opciones con el **mismo** resultado (D4), sin segunda llamada. Sin propuestas válidas → aviso `prefill.errors.noOptions`. **Motivo**: "las Opciones aparecen prerrellenadas para que el usuario las confirme o corrija": añadirlas es una confirmación explícita y editables después en el editor (los Hechos se conservan por id, Q8).
- **D6 — Errores**: cualquier fallo deja las respuestas como estaban y muestra un aviso accesible (`accessibilityLiveRegion="polite"`) con tres textos: `offline` (`network`, `timeout`), `rateLimited` (`rate_limited`) y `generic` (resto: `invalid_response`, `server_error`, `unauthorized`, `invalid_input`, `insecure_endpoint`, `not_configured`, `token_unavailable`). Se puede reintentar. Errores con código, sin contenido; nada en `console.*`.
- **D7 — Token anónimo de instalación**: clave AsyncStorage `antifragile.installationToken` (`src/llm/installationToken.ts`, `getOrCreateInstallationToken`), generada perezosamente en la primera petición con `Crypto.randomUUID()` de `expo-crypto` (`npx expo install expo-crypto`; generador inyectable para tests), validada con `INSTALLATION_TOKEN_PATTERN`, que se mueve a `src/llm/extraction/contract.ts` y la importa `proxy/handler.ts` (una sola fuente). Valor guardado inválido → se regenera. Sin caché en memoria (se lee cada vez). Fallo de AsyncStorage → `token_unavailable`. **Motivo**: el token no es un secreto (es autogenerado y falsificable, solo sirve al rate limiting), así que SecureStore no aporta y añadiría otra dependencia nativa; el prefijo `antifragile.` lo cubre ya `deleteAllData` (tras borrar se genera uno nuevo). `Math.random` descartado (no criptográfico).
- **D8 — URL del endpoint**: `app.json` → `expo.extra.extractionEndpoint`, leída con `expo-constants` en `src/llm/config.ts` (`getExtractionEndpoint(): string | null`). Hoy **no se fija** (no hay proxy desplegado): sin valor → `not_configured` → aviso genérico. `http://` lo rechaza el cliente (`insecure_endpoint`). **Motivo**: sin `.env` ni `EXPO_PUBLIC_*` (prohibido leer/crear `.env`); la URL es pública de todos modos. Fijarla es parte del despliegue del proxy (`proxy/README.md`).
- **D9 — Inyección**: `src/llm/gateway.ts` con `type ExtractDilemma = (request: ExtractionRequest) => Promise<ExtractDilemmaResult>` (`ExtractionClientResult` + códigos `not_configured`/`token_unavailable`), `getExtractDilemma()`/`setExtractDilemma()` (patrón de `setNotificationScheduler`). El valor por defecto compone config + token + `platformFetch` + `requestExtraction`. `platformFetch` se exporta desde `src/llm/client.ts` (`fetch(` sigue solo ahí). Los tests usan un proxy simulado (`setExtractDilemma(fake)`) o `requestExtraction` con `fetchFn` doble; nunca red ni key real.
- **D10 — Señal de crisis**: `crisisSignal` se devuelve en el resultado del servicio de prefill pero esta feature **no** actúa sobre él (sin pantalla de ayuda): lo hará `crisis-signal-interruption`, que depende de esta y es la siguiente en la lista. **Motivo**: alcance; hoy el formulario manual tampoco interrumpe. Riesgo registrado.
- **D11 — Supuestos candidatos**: se ignoran (ni UI ni persistencia); los usará `commit-canica-decision`.
- **D12 — Marca del prefill**: tras un prefill, aviso neutro "Respuestas propuestas por la IA a partir de tu texto: revísalas antes de confirmar" (+ aviso parcial si alguna Opción quedó sin casar). Las preguntas que el LLM dejó a `null` aparecen sin responder y las cuenta el progreso existente. Sin marca por pregunta (fuera de alcance).

## Decisiones de implementación (implementer, sesión no interactiva)

- **I1 — Propuestas como casillas**: las Opciones propuestas (D5) se muestran con `FactMultiQuestion` (píldoras-casilla accesibles, todas marcadas), no con `Chip`, porque `Chip` no es interactivo. Reutiliza un patrón existente del formulario.
- **I2 — Códigos extra del servicio**: `requestPrefill` devuelve `unavailable` si el Dilema ya no es `draft` (o no existe) y `server_error` si la extracción inyectada lanza (nunca lanza). Fallo de "Añadir al Borrador" → aviso genérico. Todos van al texto `prefill.errors.generic`.
- **I3 — `expo-crypto` en Jest**: jest-expo deja `randomUUID()` sin implementación (`undefined`); `jest.setup.ts` lo sustituye por `crypto.randomUUID` de Node (misma forma).
- **I4 — Copy de la tarjeta**: "Tu texto se envía al servidor de análisis solo al pulsar el botón, y nada se evalúa hasta que confirmes." Se evitó afirmar que el servidor no lo guarda (la retención del proveedor sigue sin verificar, ver riesgos del aviso).
- **I5 — "Confirmar Hechos" deshabilitado durante el análisis**: implementado (`disabled={saving || running}` y guarda en `confirm`), pero sin test automatizado: en RNTL v14 `fireEvent.press` espera dentro de `act` a que termine el manejador asíncrono, así que el estado intermedio no es observable sin `act` solapados (que rompen la suite). Queda como verificación por revisión de código.

## Non-Goals

- Interrupción por crisis y recursos de ayuda (`crisis-signal-interruption`); explicaciones redactadas por el LLM (`llm-explanations`); Supuestos candidatos.
- Cambios en el proxy salvo importar `INSTALLATION_TOKEN_PATTERN`; desplegar el proxy o fijar la URL real; cambios de prompt o esquema.
- Cambios en `src/engine/`, `ENGINE_VERSION`, `confirmFacts`, migraciones o `option_facts`.
- Prefill en Dilemas `evaluated` ("Corregir Hechos"), edición de Opciones dentro del formulario, marca por pregunta, caché de resultados.

## Job Story

Cuando he escrito mi Dilema y no quiero responder doce preguntas por Opción desde cero,
quiero que la app me proponga las respuestas a partir de mi texto,
para revisarlas, corregir lo que no encaje y confirmar más rápido, sabiendo que nada se evalúa sin mi confirmación.

## Acceptance Scenarios

1. **Éxito prerrellena**: Given un Borrador con 1 Opción propia + statu quo, sin Hechos, y un proxy simulado que devuelve `valid-es` con las mismas descripciones. When pulsa "Pedir análisis". Then las preguntas con valor del LLM aparecen seleccionadas en ambas Opciones, las `null` sin responder, se ve el aviso D12; la base sigue con `status = 'draft'`, `facts_confirmed_at` NULL y 0 filas `option_facts`.
2. **Error abre vacío**: Given el mismo Borrador. When el proxy simulado devuelve `network`, `timeout`, `rate_limited` o `invalid_response` (también un cuerpo fuera de esquema a través de `requestExtraction` real con `fetchFn` doble). Then el formulario sigue en blanco con el aviso correspondiente (D6), sin escrituras ni contenido en `console.*`; reintentar con éxito prerrellena.
3. **Nunca se evalúa sin confirmación**: tras el escenario 1, no se navega a `/evaluacion/<id>` ni cambia la base (también tras esperar y re-renderizar); atrás → "¿Salir sin guardar?" y "Salir" no escribe nada. Solo al completar lo pendiente y pulsar "Confirmar Hechos" el Dilema pasa a `evaluated` y se abre la Evaluación.
4. **No sobrescribe**: Given una Opción con respuestas conservadas y otra en blanco. When pide análisis. Then solo cambia la Opción en blanco.
5. **Casado parcial**: Given una Opción propia cuya descripción no devuelve el LLM. Then queda en blanco y se ve el aviso parcial; el statu quo se prerrellena.
6. **Sin Opciones propias**: Given un Borrador con 0 propias. When pide análisis con éxito, deselecciona una propuesta y pulsa "Añadir al Borrador". Then el Borrador guarda solo las seleccionadas (más el statu quo existente), el formulario muestra esas Opciones prerrellenadas sin una segunda llamada al proxy, y sigue sin evaluarse.
7. **Token**: la primera petición genera y guarda `antifragile.installationToken` (patrón válido) y lo envía como `Bearer`; la segunda reutiliza el mismo; `deleteAllData` lo borra y la siguiente petición genera otro.
8. **Sin endpoint**: sin `extra.extractionEndpoint` → `not_configured`, aviso genérico, sin `fetch`.
9. **Bilingüe**: la petición usa `dilemma.language`; en EN todos los textos nuevos salen en inglés; las descripciones de Opciones no se traducen.

## Repository Research

### Files Inspected

- `src/llm/client.ts`, `src/llm/mapping.ts`, `src/llm/index.ts`, `src/llm/extraction/contract.ts`, `validate.ts` — cliente (`ClientFetch` inyectado, códigos de error), `toOptionFactsAnswers`, contrato.
- `src/llm/__tests__/llm-boundaries.test.ts` — `fetch(` solo en `client.ts`; sin `ANTHROPIC_`.
- `proxy/handler.ts` (`INSTALLATION_TOKEN_PATTERN`), `proxy/prompt.ts` (conserva la redacción de las Opciones enviadas; siempre un statu quo), `proxy/README.md`, `proxy/__tests__/fixtures/valid-*.json`.
- `src/intake/facts.ts` (`loadFactsForm`, `emptyAnswers`, `applicableFields`, `confirmFacts`), `src/intake/drafts.ts` (`saveDraft`, `loadDraft`, `DRAFT_LIMITS`), `src/intake/components/FactsForm.tsx`, `DilemmaDraftEditor.tsx`, `app/hechos/[id].tsx`.
- `src/privacy/deleteAllData.ts` y su test (borra por prefijo `antifragile.`), `src/notifications/` (patrón get/set).
- `src/db/records.ts` (`DilemmaRecord.language`), `app.json`, `package.json` (sin `expo-crypto` ni `expo-secure-store`; `expo-constants` presente), `jest.setup.ts`.
- `docs/specs/llm-proxy-extraction.md` (D7, D11, D12), `docs/specs/facts-manual-form.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/risks-and-open-questions.md`, `PROGRESS.md`.

### Existing Patterns To Follow

- Servicio sin React en `src/intake/` con errores por código; componentes en `src/intake/components/`.
- Registro inyectable de módulo (`getNotificationScheduler`/`setNotificationScheduler`).
- Flujos con `renderRouter` en `src/__tests__/` (`facts-form.test.tsx`, `evaluation-screen.test.tsx`), `await` en `renderRouter`/`fireEvent`.
- Ciclo de imports: `src/llm/mapping.ts` importa `@/intake/facts`; el nuevo `src/intake/prefill.ts` importa `@/llm`. `facts.ts` **no** debe importar `prefill.ts`, y `mapping.ts` sigue importando `@/intake/facts` (no el índice `@/intake`).

### Current Gaps

- No hay token, URL de endpoint, `fetch` de plataforma conectado ni proxy desplegado (el éxito real solo se prueba con dobles). `expo-crypto` no está instalado.

## Technical Approach

1. `src/llm/extraction/contract.ts`: exportar `INSTALLATION_TOKEN_PATTERN`; `proxy/handler.ts` lo importa (re-exportarlo desde ahí si algún test lo usa).
2. `src/llm/client.ts`: `export const platformFetch: ClientFetch = (url, init) => fetch(url, init);`.
3. `src/llm/config.ts`: `getExtractionEndpoint()` desde `Constants.expoConfig?.extra?.extractionEndpoint` (string no vacía o `null`).
4. `src/llm/installationToken.ts`: `INSTALLATION_TOKEN_KEY`, `getOrCreateInstallationToken(generate = () => Crypto.randomUUID())`.
5. `src/llm/gateway.ts` (D9); exportar todo desde `src/llm/index.ts`.
6. `src/intake/prefill.ts` (puro salvo el último): `buildExtractionRequest(form)` (idioma del Dilema, texto, descripciones propias en orden; sin `options` si no hay), `isBlankAnswers(a)`, `applyExtraction(form, answers, result) → { answers, prefilledOptionIds, unmatchedOptionIds }` (D3–D4), `proposedOptions(result, statusQuoDescription)` (D5), `requestPrefill(db, dilemmaId, extract = getExtractDilemma())` → `{ ok: true, form, result, crisisSignal } | { ok: false, code }` (carga con `loadFactsForm`, solo `draft`; nunca lanza por red), `addProposedOptions(db, clock, dilemmaId, descriptions)` → `saveDraft` con `text`/`archetype` de `loadDraft`.
7. `FactsForm.tsx`: estado `analysis: 'idle' | 'running' | 'done' | 'error'`, `prefillError`, `proposals`; tarjeta "Pedir análisis" (D1/D5) con `PrimaryButton`/`GhostButton` y `Chip`; aplicar con `setAnswers` (no `setInitial`, para que cuente como cambio); deshabilitar "Confirmar Hechos" mientras `running`; ignorar resultados tras desmontar (`active`).
8. i18n `prefill.*` ES/EN; `ARCHITECTURE.md`, `CONSTRAINTS.md`, `modules.md`, `proxy/README.md`.

## Expected File Changes

- `src/llm/extraction/contract.ts`, `src/llm/client.ts`, `src/llm/index.ts` — modify.
- `src/llm/config.ts`, `src/llm/installationToken.ts`, `src/llm/gateway.ts` — create; tests en `src/llm/__tests__/` (`installationToken.test.ts`, `gateway.test.ts`, `config.test.ts`).
- `proxy/handler.ts` — modify (importar el patrón).
- `src/intake/prefill.ts` + `src/intake/__tests__/prefill.test.ts` — create; `src/intake/index.ts` — modify.
- `src/intake/components/FactsForm.tsx` — modify.
- `src/__tests__/facts-prefill.test.tsx` — create (flujo `renderRouter`).
- `src/privacy/__tests__/deleteAllData.test.ts` — modify (sembrar y comprobar `antifragile.installationToken`).
- `src/i18n/locales/es.ts`, `en.ts` — modify.
- `package.json`, `package-lock.json` — modify vía `npx expo install expo-crypto`; `jest.setup.ts` — mock de `expo-crypto` solo si jest-expo no lo resuelve.
- `ARCHITECTURE.md`, `CONSTRAINTS.md`, `docs/architecture/modules.md`, `proxy/README.md`, `docs/domain-model.md` (una frase) — modify.

## Visual Design Impact

- UI involved: sí. Design source: `DESIGN.md` (tokens vinculantes) + primitivas `Card`, `PrimaryButton`, `GhostButton`, `Chip`.
- Estados: tarjeta de análisis (inicial, "Analizando…" deshabilitado, aviso de éxito, aviso parcial, error), propuestas de Opciones con chips seleccionables.
- Color: avisos neutros (`onSurfaceVariant`); error con `colors.error`; **sin coral** (no es Ventana/Ruina). Sin cifras ni "% confianza". New design artifact: no.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — `src/llm` (gateway, config, token), inventario AsyncStorage (`antifragile.installationToken`), estado del documento.
- `CONSTRAINTS.md`: update — (1) la regla AsyncStorage admite el token de instalación como única clave no de UI; (2) nueva: el prefill **MUST NOT** escribir `option_facts`, `facts_confirmed_at` ni `status`: solo `confirmFacts` tras "Confirmar Hechos"; y **MUST NOT** sobrescribir respuestas del usuario; (3) la llamada al proxy desde la app **MUST** pasar por `getExtractDilemma()`.
- `AGENTS.md`: not needed (sin cambio de flujo de agentes).
- Otros: `docs/architecture/modules.md` (`src/llm`, `FactsForm`), `proxy/README.md` (URL en `extra.extractionEndpoint`, token resuelto), `docs/domain-model.md` (prefill solo en memoria hasta confirmar), `docs/risks-and-open-questions.md` (ya actualizado por el planner).

## Product Rules Impact

- Motor determinista; el LLM solo extrae: **aplica** — el prefill solo propone respuestas del formulario; la clasificación la hace `evaluate` al confirmar. Test: escenarios 1 y 3.
- Ventana sin Pre-mortem: n.a. Razonamiento Sellado: n.a. (no se toca ningún trigger).
- Sin probabilidades inventadas: **aplica** — el esquema no admite números; los textos nuevos no llevan `%` ni cifras (test de catálogo del bloque `prefill`).
- Contenido fuera del dispositivo: **aplica** — solo sale por `requestExtraction` (`https://`, excepción existente); nada en `console.*`, AsyncStorage (el token no es contenido), rutas ni errores. Test: espías de `console` y claves de AsyncStorage en el flujo; `llm-boundaries` sigue verde.
- Crisis: **aplica parcialmente** — D10: el flag se expone; la interrupción es de `crisis-signal-interruption`.
- i18n ES/EN: **aplica** — claves nuevas: `prefill.title`, `prefill.body`, `prefill.request`, `prefill.running`, `prefill.applied`, `prefill.partial`, `prefill.proposals.title`, `prefill.proposals.add`, `prefill.errors.offline`, `prefill.errors.rateLimited`, `prefill.errors.generic`, `prefill.errors.noOptions`.
- `CONSTRAINTS.md` tocadas: AsyncStorage `antifragile.*`; todo almacén nuevo en `deleteAllData` y su test; contenido solo por `src/llm/client.ts`; `fetch(` solo en el cliente y sin `ANTHROPIC_`; `null` del LLM = sin responder; confirmar Hechos solo con `markEvaluated`; `saveDraft` en sitio (Q8); `npx expo install`; `Clock`; i18n y sin literales de UI/colores; `await` con `renderRouter`.

## Implementation Plan

1. Infraestructura `src/llm` (patrón, `platformFetch`, config, token, gateway) con tests unitarios; instalar `expo-crypto`.
2. Servicio `src/intake/prefill.ts` con tests unitarios (casado, no sobrescribir, propuestas, errores).
3. UI en `FactsForm` + i18n + flujo `facts-prefill.test.tsx`.
4. `deleteAllData` test con el token; docs duraderas; gate, negativas, smoke.

## Implementation Tasks

- [ ] `INSTALLATION_TOKEN_PATTERN` al contrato; proxy lo importa; tests del proxy verdes.
- [ ] `platformFetch`, `getExtractionEndpoint`, `getOrCreateInstallationToken`, `get/setExtractDilemma` + tests (sin endpoint → `not_configured` sin llamar; token persistente; token inválido regenerado; Bearer correcto).
- [ ] `prefill.ts` + `prefill.test.ts` (fixtures `proxy/__tests__/fixtures/valid-es.json`/`valid-en.json` leídas como `ExtractionResult` validado).
- [ ] `FactsForm`: tarjeta, propuestas, avisos, bloqueo de confirmar durante el análisis.
- [ ] i18n ES/EN; guardas verdes.
- [ ] `facts-prefill.test.tsx` (escenarios 1–6, 9) con `setExtractDilemma(fake)` y reset en `afterEach`.
- [ ] `deleteAllData.test.ts` incluye `antifragile.installationToken`.
- [ ] Docs duraderas.

## Verification Plan

- `npx jest src/llm src/intake/__tests__/prefill.test.ts src/__tests__/facts-prefill.test.tsx src/privacy proxy/__tests__`.
- Gate: `./init.sh` (feature list + `npm run typecheck` + `npm run lint` + `npm test`), exit 0. No arranca procesos largos.
- `npx expo-doctor` tras instalar `expo-crypto` (registrar el resultado; la deriva 19/20 previa es conocida).
- Flujo: `src/__tests__/facts-prefill.test.tsx` (`renderRouter`) cubre éxito, error, no-evaluación, propuestas y EN.
- Device smoke (Android emulador + Expo Go, `npx expo start --android`), ES y EN: Borrador con Opción → Hechos → "Pedir análisis" → aviso genérico (sin endpoint configurado) y formulario vacío; con modo avión, el mismo resultado; Borrador sin Opciones → tarjeta visible. Capturas en `docs/evidence/llm-facts-prefill/`. El éxito real no se verifica en dispositivo (no hay proxy desplegado). iOS no verificado.

### Negative Checks

1. `applyExtraction` llama a `confirmFacts` o `FactsForm` navega a la Evaluación tras el prefill → escenario 3 falla.
2. `applyExtraction` mapea `null` a `'unknown'` (no usa `toOptionFactsAnswers`) → tests de prefill y flujo fallan.
3. Quitar la condición de Opción en blanco (sobrescribe) → escenario 4 falla.
4. En error, aplicar respuestas o no mostrar el aviso → escenario 2 falla.
5. Casar por posición en lugar de por descripción → escenario 5 falla.
6. Guardar el token con una clave sin prefijo `antifragile.` → `deleteAllData.test.ts` y test del token fallan.
7. Llamar a `fetch(` directamente en `gateway.ts` → `llm-boundaries.test.ts` falla.
8. `console.log` del resultado en `requestPrefill` → test de privacidad del flujo falla.

Registrar cuántos tests fallan en cada una y revertir con árbol idéntico.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), tests focalizados, negativas con su número de fallos, `npx expo-doctor`, capturas ES/EN en `docs/evidence/llm-facts-prefill/`.

## Validator Checklist

- [ ] Alcance: sin crisis UI, sin cambios en Motor, migraciones, `confirmFacts`, prompt o esquema; proxy solo importa el patrón.
- [ ] Escenarios 1–9 cubiertos; flujo `renderRouter` presente.
- [ ] Ninguna escritura en la base por el prefill salvo "Añadir al Borrador" (`saveDraft`); evaluar solo con "Confirmar Hechos".
- [ ] Token en `antifragile.installationToken`, cubierto por `deleteAllData` y su test; documentado en el inventario.
- [ ] Sin `.env`, `EXPO_PUBLIC_*` ni key; tests con dobles, sin red.
- [ ] Negativas ejecutadas y revertidas; guardas sin relajar.
- [ ] `ARCHITECTURE.md`, `CONSTRAINTS.md`, `modules.md`, `proxy/README.md`, `PROGRESS.md`, `feature_list.json` actualizados.
