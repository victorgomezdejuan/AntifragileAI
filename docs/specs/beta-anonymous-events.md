# Feature Implementation Spec: Durante la beta se registran eventos anónimos con consentimiento

## Source Feature

- `id`: beta-anonymous-events
- `area`: observability
- `depends_on`: blind-review-reveal (accepted), checkin-reminders (accepted)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` — "Si el usuario lo acepta, la app envía eventos anónimos (dilema_evaluado, decision_comprometida, checkin_completado, revision_revelada) sin ningún texto del usuario." Verificación: "Test: sin consentimiento no se envía nada" y "Test: el payload de cada evento no contiene campos de texto libre". Nota: necesario para medir los criterios de éxito 2 (≥ 3 Decisiones por usuario beta) y 3 (≥ 50 % completa su primera Revisión a Ciegas) de `docs/build-brief.md`.

## Goal

Dar a la beta una forma de medir los criterios de éxito 2 y 3 sin romper la privacidad: un **consentimiento opt-in** en Ajustes (apagado por defecto) y, solo con él activo **y** con un endpoint `https://` configurado en `app.json` (`expo.extra.betaEventsEndpoint`, hoy sin fijar), la app envía cuatro **eventos anónimos** con un payload cerrado: nombre del evento, versión del esquema, un identificador aleatorio de la beta (no el token del proxy LLM) y, solo en `decision_comprometida`, la clase (`canica`/`ventana`). Ningún texto del usuario, id de entidad, fecha ni cifra. Sin consentimiento, o sin endpoint, no se lee ni genera el identificador y no hay red. Revocar o "Borrar todos mis datos" borra consentimiento e identificador.

## Non-Goals

- Servidor/receptor de eventos, panel de métricas o despliegue (no existe proxy desplegado; el endpoint queda sin fijar). Tampoco handler en `proxy/`.
- Cola persistente, reintentos o envío diferido: un envío fallido se pierde (D7).
- Crash reporting, métricas del proxy, eventos distintos de los cuatro, propiedades extra (idioma, plataforma, versión de la app, número de cambios del Check-in, Cumplimiento, Confianza).
- Pedir el consentimiento en el onboarding o cambiar el texto `disclaimer.*` (no sube `DISCLAIMER_VERSION`; D9).
- Migración SQLite (no hay almacén de dominio nuevo; el esquema sigue en v5).

## Job Story

Cuando pruebo la beta y quiero ayudar a mejorarla,
quiero poder activar (y desactivar) el envío de eventos de uso sin ningún texto mío,
para que el equipo sepa si el ciclo Decisión → Revisión funciona sin exponer mis Dilemas.

## Users And Permissions

- Usuario único local con el aviso aceptado; Ajustes ya está dentro de `Stack.Protected` (sin ruta nueva).

## Decisiones del planner

Sesión no interactiva: opción recomendada; las **[revisión humana]** conviene confirmarlas en la PR.

- **D1 — Módulo nuevo `src/telemetry/`** (sin React salvo `components/`): `events.ts` (TS puro: tipos, nombres, construcción y validación del payload), `consent.ts` (AsyncStorage), `config.ts` (`getBetaEventsEndpoint`, `expo-constants`, mismo patrón que `src/llm/config.ts`), `client.ts` (`sendBetaEventPayload`, `https://` obligatorio, timeout 10 s, nunca lanza), `gateway.ts` (puerta inyectable `getRecordBetaEvent`/`setRecordBetaEvent` + `createRecordBetaEvent(deps)`) y `track.ts` (`trackBetaEvent(event): Promise<BetaEventResult>`, que los llamadores usan con `void`). La red usa `platformFetch`/`ClientFetch` importados de `@/llm/client` (único `fetch(` de la app: **no** se toca `llm-boundaries.test.ts`).
- **D2 — Payload cerrado** `BetaEventPayload` = `{ schema: 1, event: BetaEventName, betaId: string }` y, solo para `decision_comprometida`, además `decisionClass: 'canica' | 'ventana'`. `BETA_EVENT_NAMES = ['dilema_evaluado','decision_comprometida','checkin_completado','revision_revelada'] as const`. `BetaEvent` (entrada de `trackBetaEvent`) es la unión discriminada `{ name: 'decision_comprometida'; decisionClass } | { name: <otros tres> }`. `buildBetaEventPayload(event, betaId)` y `parseBetaEventPayload(unknown)` (claves exactas, `schema === 1`, nombre en lista, `betaId` UUID v4 por patrón, `decisionClass` presente solo y obligatoriamente en `decision_comprometida`); el gateway valida **antes** de enviar (`invalid` sin red). Cuerpo: `JSON.stringify(payload)`; cabeceras solo `content-type: application/json` (sin `authorization`).
- **D3 [revisión humana] — Identificador aleatorio de la beta** `antifragile.betaEventsId` (UUID v4 de `expo-crypto`), distinto de `antifragile.installationToken` para no enlazar eventos con peticiones al LLM. Se crea al activar el consentimiento y se borra al revocarlo (re-activar = id nuevo). Es imprescindible para agrupar por usuario (criterios 2 y 3); no lleva datos personales. Si el consentimiento está activo y el id falta o es inválido, el gateway lo regenera antes de enviar.
- **D4 — Consentimiento** `antifragile.betaEventsConsent` = JSON `{ version: 1, granted: true, decidedAt: <epoch ms del Clock> }`; ausente, inválido o con lectura fallida = **sin consentimiento** (nunca se asume). `loadBetaEventsConsent(): Promise<boolean>`, `grantBetaEventsConsent(clock)` (guarda consentimiento y crea id), `revokeBetaEventsConsent()` (borra ambas claves). Sin caché en memoria: el gateway relee el almacenamiento en cada evento (tras borrar los datos no queda nada que limpiar en memoria).
- **D5 — Orden del gateway** (`createRecordBetaEvent({ loadConsent, getEndpoint, getOrCreateBetaId, fetchFn, timeoutMs })`): 1) consentimiento → si no, `{ ok: false, code: 'no_consent' }` sin leer endpoint ni id ni red; 2) endpoint → `null` = `not_configured` sin generar id ni red; 3) id; 4) construir + validar payload (`invalid`); 5) enviar. Códigos: `sent | no_consent | not_configured | id_unavailable | invalid | insecure_endpoint | network | timeout | server_error` (2xx = `sent`; respuesta ignorada). Nunca lanza ni registra (`console` prohibido en `src/telemetry`).
- **D6 — Puntos de emisión en la capa de UI**, tras el éxito del servicio y sin bloquear el flujo (`void trackBetaEvent(...)`): `dilema_evaluado` en `FactsForm` tras `confirmFacts` (cada confirmación cuenta, también reconfirmar un Evaluado); `decision_comprometida` en `CommitCanicaScreen.seal` tras `commitCanicaDecision`/`commitVentanaDecision` con `decisionClass` de la vía (`isVentana ? 'ventana' : 'canica'`); `checkin_completado` en `CheckinScreen` tras `saveCheckin` **y** tras `recordUnchangedCheckin`; `revision_revelada` en `BlindReviewScreen.reveal` solo si `revealBlindReview` devuelve `{ revealed: true }`. Los servicios de dominio no importan `@/telemetry`.
- **D7 [revisión humana] — Sin cola ni reintento:** envío inmediato best-effort; sin red se pierde el evento. Evita un almacén nuevo con datos de uso; la beta puede infracontar (riesgo registrado).
- **D8 — `revealBlindReview` devuelve `Promise<{ revealed: boolean }>`**: `true` solo si `markRevealed` escribió; idempotente (ya revelada) → `false`. Cambio mínimo en código aceptado para emitir exactamente una vez.
- **D9 [revisión humana] — UI: tarjeta `BetaEventsConsentCard` en Ajustes** (entre `LanguageSelector` y las filas de enlace): título "Eventos anónimos de la beta", texto de qué se envía (cuatro hechos de uso y la clase de la Decisión; nunca texto, Dilemas, Supuestos, fechas ni cifras), `Switch` de RN (`accessibilityRole="switch"`, `accessibilityLabel` por i18n, `trackColor`/`thumbColor` de `@/theme`, sin coral) apagado por defecto, y, si `getBetaEventsEndpoint()` es `null`, nota `settings.betaEvents.notConfigured` ("Esta versión no tiene servidor de eventos: aunque lo actives, no se envía nada"). Cambiar el switch llama a grant/revoke; si falla el guardado, el switch vuelve al valor anterior y se muestra `settings.betaEvents.error` (alert). El aviso legal no cambia (la política de privacidad de la beta debe revisarlo un humano).
- **D10 — Borrado:** las dos claves llevan el prefijo `antifragile.`, así que `deleteAllData` ya las borra; se añaden al test y al copy `deleteData.items.preferences` ("…y tu elección sobre los eventos anónimos"; no es texto del aviso).

## Acceptance Scenarios

### Scenario 1: sin consentimiento no se envía nada
Given consentimiento ausente (estado inicial) y un endpoint `https://` y `fetch` falsos inyectados
When ocurre cada uno de los cuatro eventos (servicio y flujo completo)
Then el resultado es `no_consent`, `fetch` no se llama y no existe `antifragile.betaEventsId`.

### Scenario 2: con consentimiento y endpoint, un evento por acción
Given consentimiento activo y endpoint/`fetch` falsos
When el usuario confirma Hechos, compromete una Canica (y una Ventana), completa un Check-in (con cambios y "Todo sigue igual") y revela una Revisión
Then se envía exactamente un POST por acción al endpoint con `{ schema: 1, event, betaId }` (+ `decisionClass` correcto en el compromiso), el mismo `betaId` en todos; revelar de nuevo una ya revelada no envía.

### Scenario 3: el payload no contiene texto libre
Given cualquier `BetaEvent` válido
When se construye y valida el payload
Then sus claves son exactamente las de D2, cada valor es una constante cerrada o el UUID; el validador rechaza claves extra, nombres desconocidos, `decisionClass` fuera de lista o en otro evento y `betaId` no UUID. En el flujo, ningún cuerpo enviado contiene el texto del Dilema, Opciones, Criterio, Supuestos, Resultado Real ni ids numéricos de entidades.

### Scenario 4: sin endpoint configurado
Given consentimiento activo y `getBetaEventsEndpoint()` = `null` (estado real de `app.json`)
When ocurre un evento
Then `not_configured`, sin red y sin generar id; Ajustes muestra la nota de servidor no configurado.

### Scenario 5: activar, desactivar y persistir
Given Ajustes con el switch apagado
When el usuario lo activa, reinicia la app y lo desactiva
Then tras activar existen consentimiento (`decidedAt` = Reloj) e id; tras reiniciar el switch sigue activo; tras desactivar ambas claves desaparecen y los eventos vuelven a `no_consent`.

### Scenario 6: borrar todos los datos revoca
Given consentimiento e id guardados
When "Borrar todos mis datos"
Then ninguna de las dos claves existe y el siguiente evento es `no_consent`.

### Scenario 7: fallos sin efecto en el flujo
Given consentimiento y endpoint `http://`, o `fetch` que lanza, tarda más del timeout o responde 500
When ocurre un evento
Then `insecure_endpoint`/`network`/`timeout`/`server_error`, nada se registra en `console` y la pantalla completa su flujo normal (navegación y estados iguales que sin telemetría).

### Scenario 8: ES y EN
Given idioma EN
Then la tarjeta y la nota se ven en inglés (claves en ambos catálogos).

## Repository Research

### Files Inspected

- `AGENTS.md`, `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md`, `docs/technical-discovery.md` (Observabilidad: "Eventos anónimos opt-in durante la beta…"), `docs/build-brief.md` (criterios 2 y 3), `docs/risks-and-open-questions.md` (sin entrada previa de telemetría).
- `src/llm/{config,gateway,client,installationToken,index}.ts` — patrón de endpoint en `expo.extra`, puerta inyectable, `platformFetch` (único `fetch(`), token UUID con `expo-crypto`.
- `src/llm/__tests__/llm-boundaries.test.ts` — `fetch(` solo en `src/llm/client.ts`.
- `src/privacy/deleteAllData.ts` y `__tests__/deleteAllData.test.ts` — borra todas las claves `antifragile.*`.
- `app/ajustes.tsx`, `src/components/LanguageSelector.tsx` (tarjeta con `Card`), `src/__tests__/settings-language.test.tsx` (patrón de flujo de Ajustes).
- `src/intake/components/FactsForm.tsx` (l. ~306), `src/decision/components/CommitCanicaScreen.tsx` (`seal`, `isVentana`), `src/tracking/components/CheckinScreen.tsx` (`save`, `confirmUnchanged`), `src/review/components/BlindReviewScreen.tsx` (`reveal`), `src/review/reveal.ts` (`revealBlindReview` → `void`, idempotente).
- `src/i18n/locales/es.ts` (`settings`, `deleteData`, `disclaimer` — este último sin mención de telemetría), `app.json` (sin `extra`).

### Existing Patterns To Follow

- Puerta inyectable con `get*/set*` y `create*(deps)` (`src/llm/gateway.ts`); configuración por `expo.extra` sin `.env`; errores por código sin contenido.
- Flujos con `renderRouter` y `await fireEvent.*`; AsyncStorage mock oficial; `createFixedClock`.

### Current Gaps

- No hay receptor de eventos ni URL: en dispositivo solo se puede verificar la UI y la ausencia de envío. El envío real queda cubierto solo con `fetch` falso.

## Technical Approach

Ver D1–D10. Los cuatro puntos de emisión llaman a `trackBetaEvent` sin `await`; la decisión de enviar está íntegra en el gateway (consentimiento → endpoint → id → payload validado → `https` → `fetch`). Los tests sustituyen la puerta con `setRecordBetaEvent(createRecordBetaEvent({ getEndpoint: () => 'https://events.test/beta', fetchFn: fake }))` (consentimiento real de AsyncStorage) y la restauran en `afterEach`. Para afirmar ausencia de envío, envolver el recorder y esperar (`waitFor`) a que haya un resultado antes de comprobar `fetch` no llamado. Por defecto en Jest no hay endpoint (`app.json` sin `extra`): los tests existentes no cambian.

## Expected File Changes

- `src/telemetry/{events,consent,config,client,gateway,track,index}.ts` — crear (D1–D5).
- `src/telemetry/components/BetaEventsConsentCard.tsx` — crear (D9).
- `src/telemetry/__tests__/{events,consent,gateway,telemetry-boundaries}.test.ts` — crear.
- `src/__tests__/beta-anonymous-events.test.tsx` — crear (flujo: Ajustes + cuatro eventos).
- `app/ajustes.tsx` — modificar (montar la tarjeta).
- `src/intake/components/FactsForm.tsx`, `src/decision/components/CommitCanicaScreen.tsx`, `src/tracking/components/CheckinScreen.tsx`, `src/review/components/BlindReviewScreen.tsx` — modificar (una línea de emisión cada una).
- `src/review/reveal.ts` + `src/review/__tests__/reveal.test.ts` — modificar (D8: `{ revealed }`).
- `src/i18n/locales/{es,en}.ts` — claves nuevas `settings.betaEvents.*` y copy de `deleteData.items.preferences`.
- `src/privacy/__tests__/deleteAllData.test.ts` (y, si aplica, `src/__tests__/delete-all-data.test.tsx`) — sembrar y comprobar las dos claves.
- Docs: ver abajo.

## Visual Design Impact

- UI: sí, solo Ajustes. Fuente: `DESIGN.md` (tokens de `@/theme`, `Card`, tipografía `labelLg`/body, objetivo táctil `MIN_TOUCH_TARGET`). Sin mockup específico en Stitch: se sigue el estilo de `LanguageSelector`. Estados: apagado, activado, nota "no configurado", error de guardado. Sin coral. Sin artefacto de diseño nuevo.

## Durable Documentation Impact

- `ARCHITECTURE.md`: actualizar — capa `src/telemetry` (dependencias: `@/llm/client` solo para `platformFetch`, AsyncStorage, `expo-crypto`, `expo-constants`; no importa `@/db`, `@/engine`, `@/intake`, `@/decision`, `@/tracking`, `@/review`, `@/safety`), salida de red opt-in e inventario AsyncStorage (dos claves).
- `CONSTRAINTS.md`: actualizar la regla de claves de AsyncStorage (añadir `antifragile.betaEventsConsent`, `antifragile.betaEventsId`) y añadir regla nueva: los eventos de la beta **MUST** enviarse solo por `trackBetaEvent` → puerta del gateway, con consentimiento explícito y endpoint `https://`, payload cerrado validado por `parseBetaEventPayload` (sin texto, ids de entidades, fechas ni cifras), sin `authorization` ni token del LLM; ampliar el payload exige cambiar antes esta regla.
- `AGENTS.md`: no necesario (la regla "contenido no sale del dispositivo" sigue igual).
- `docs/architecture/modules.md`: sección `src/telemetry` y `app/ajustes.tsx`. `docs/technical-discovery.md`: "Datos y almacenamiento" (segunda salida opt-in, sin contenido) y Observabilidad ("implementado en `beta-anonymous-events`; endpoint sin fijar"). `docs/risks-and-open-questions.md`: entrada de decisiones D1–D10 y riesgo de infraconteo/receptor pendiente.

## Product Rules Impact

- Motor Heurístico determinista: no aplica (no se toca `src/engine`; la clase enviada es la de la vía ya decidida).
- Ventana sin gate: no aplica (se emite tras el compromiso, sin cambiar el gate).
- Razonamiento Sellado: aplica indirectamente — el payload no lleva nada sellado; `revealBlindReview` solo cambia su retorno. Guardas: `events.test.ts`, `reveal.test.ts`.
- Sin probabilidades inventadas: aplica — la UI no muestra cifras; el payload no lleva números salvo `schema: 1`.
- Contenido del Dilema no sale del dispositivo: **aplica** — payload cerrado, test de cuerpos sin contenido sembrado, sin ids de entidad. Guardas: `events.test.ts`, `beta-anonymous-events.test.tsx`.
- Señales de crisis: no aplica (sin texto nuevo del usuario).
- i18n ES/EN: aplica — claves nuevas `settings.betaEvents.{title,body,toggleLabel,notConfigured,error}` y cambio de `deleteData.items.preferences`. Guardas: `catalogs.test.ts`, `no-hardcoded-ui-strings.test.ts`.

Reglas de `CONSTRAINTS.md` tocadas: Clock (`decidedAt`), AsyncStorage con prefijo y documentado, `deleteAllData` cubre todo almacén nuevo, `fetch(` solo en `src/llm/client.ts`, contenido de Dilemas fuera de red (regla de privacidad), colores de `@/theme` y coral, `fontWeight` con Inter, texto ≥ 11px, i18n, `await` con `renderRouter`/`fireEvent`, nada en `app/` salvo la ruta. Sin migración (v5; la siguiente sería v6), sin `ENGINE_VERSION`, sin `DISCLAIMER_VERSION`.

## Implementation Plan

1. `events.ts` + tests (payload cerrado, validador).
2. `consent.ts`, `config.ts`, `client.ts`, `gateway.ts`, `track.ts` + tests (orden D5, códigos, sin `console`).
3. D8 en `reveal.ts` y su test.
4. Emisión en las cuatro pantallas.
5. Tarjeta de Ajustes + i18n ES/EN.
6. `deleteAllData` tests, guarda de fronteras, flujo `beta-anonymous-events.test.tsx`.
7. Docs durables, negativas, `./init.sh`, emulador.

## Implementation Tasks

- [ ] `buildBetaEventPayload`/`parseBetaEventPayload` con tests de claves exactas por evento y rechazos.
- [ ] Consentimiento (grant/revoke/load) con tests de JSON inválido = sin consentimiento.
- [ ] Gateway con dobles: `no_consent` sin endpoint/id/fetch; `not_configured` sin id; `http://` → `insecure_endpoint`; lanzamiento/timeout/500; 2xx → `sent`; cuerpo y cabeceras exactas.
- [ ] `telemetry-boundaries.test.ts`: `src/telemetry` sin `console`, sin `fetch(`, sin imports de `@/db|@/engine|@/intake|@/decision|@/tracking|@/review|@/safety`; ningún servicio de dominio (`src/{intake,decision,tracking,review}/*.ts` fuera de `components/`) importa `@/telemetry`.
- [ ] `revealBlindReview` → `{ revealed }` + test.
- [ ] Cuatro emisiones + `BetaEventsConsentCard` + `app/ajustes.tsx`.
- [ ] Claves i18n y copy de borrado.
- [ ] Tests de `deleteAllData` con las dos claves.
- [ ] Flujo `src/__tests__/beta-anonymous-events.test.tsx` (escenarios 1, 2, 3, 5, 6, 8).
- [ ] Docs durables y `PROGRESS.md`/`feature_list.json`.

## Verification Plan

- Unidad: `npx jest src/telemetry src/review/__tests__/reveal.test.ts src/privacy` — verde.
- Flujo: `npx jest src/__tests__/beta-anonymous-events.test.tsx src/__tests__/settings-language.test.tsx src/__tests__/blind-review-reveal.test.tsx src/__tests__/commit-canica.test.tsx src/__tests__/assumption-checkin.test.tsx src/__tests__/facts-form.test.tsx`.
- Gate estándar: `./init.sh` (feature_list + typecheck + lint + test; no arranca procesos largos).
- Emulador Android + Expo Go (`npx expo start --android`), ES y EN: Ajustes muestra la tarjeta apagada con la nota de no configurado; activar, cerrar y reabrir la app → sigue activa; desactivar; activar y "Borrar todos mis datos" → tras el onboarding, apagada. Capturas en `docs/evidence/beta-anonymous-events/` (`settings-off-es.png`, `settings-on-en.png`, `settings-after-delete-es.png`). Envío real no verificable (sin receptor). iOS sin verificar (no hay macOS).

### Negative Checks

1. Quitar el paso de consentimiento del gateway → fallan `gateway.test.ts` (escenario 1) y el flujo.
2. Añadir `dilemmaText` (o `decisionId`) al payload construido → fallan `events.test.ts` (claves exactas) y el flujo (cuerpo sin contenido/ids).
3. Quitar la comprobación `https://` → falla el test `insecure_endpoint`.
4. Guardar el consentimiento en una clave sin prefijo `antifragile.` → falla `deleteAllData.test.ts`.
5. Emitir `revision_revelada` ignorando `revealed` → falla el flujo (re-revelar no envía) y `reveal.test.ts` si se fuerza `true`.
6. Escribir un literal en `BetaEventsConsentCard` o quitar una clave de `en.ts` → fallan `no-hardcoded-ui-strings` / `catalogs`.
7. Poner `fetch(` en `src/telemetry/client.ts` → falla `llm-boundaries.test.ts`; importar `@/telemetry` en `src/intake/facts.ts` → falla `telemetry-boundaries.test.ts`.

## Evidence To Capture

- Salida de `./init.sh` (suites/tests), resultados de cada negativa (n.º de tests en rojo), capturas del emulador, lista de cuerpos capturados en el flujo (forma, no contenido) en `docs/evidence/beta-anonymous-events/evidence.md`.

## Validator Checklist

- [ ] Sin consentimiento o sin endpoint: cero llamadas a `fetch` y sin id (unidad y flujo).
- [ ] Payload exactamente D2 para los cuatro eventos; ningún texto, id de entidad, fecha ni cifra salvo `schema`.
- [ ] Un evento por acción; re-revelar no emite; Canica/Ventana correctas.
- [ ] Revocar y `deleteAllData` borran ambas claves; test actualizado.
- [ ] `fetch(` sigue solo en `src/llm/client.ts`; `src/telemetry` sin `console`; servicios de dominio sin `@/telemetry`.
- [ ] UI con tokens de `@/theme`, i18n ES/EN, nota de no configurado; aviso legal y `DISCLAIMER_VERSION` intactos.
- [ ] `CONSTRAINTS.md`, `ARCHITECTURE.md`, `modules.md`, `technical-discovery.md`, `risks-and-open-questions.md` actualizados.
- [ ] Sin migración; `./init.sh` en verde; capturas ES/EN.
