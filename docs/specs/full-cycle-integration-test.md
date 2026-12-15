# Feature Implementation Spec: Un test de integración recorre el ciclo completo con reloj simulado

## Source Feature

- `id`: full-cycle-integration-test
- `area`: verification
- `depends_on`: commit-ventana-gate, stale-reevaluation, overconfidence-index (todas `accepted`)
- `status`: not_started (al planificar)
- `source`: `feature_list.json` (nota: "Criterio de éxito 1 del brief")
- `verification`: (1) "El test pasa dentro del gate estándar de ./init.sh"; (2) "Recorrido E2E en emulador (p. ej. Maestro) en ambos idiomas"

## Goal

Cerrar el criterio de éxito 1 de `docs/build-brief.md`: un único test de flujo (`renderRouter` sobre `./app`, dentro de `npm test` y por tanto de `./init.sh`) recorre **solo por la UI** Dilema → Hechos → Evaluación Ventana → compromiso de la Ventana → Check-in del día 14 que deja la Decisión Stale → Revisión a Ciegas del día 30 (registrar y revelar) → I_s en Calibración, una vez en ES y otra en EN, con todo el tiempo controlado por un reloj simulado (nunca la fecha real). Además, un recorrido en emulador Android en ES y EN con capturas.

Es una feature de **verificación**: no cambia comportamiento de producto.

## Non-Goals

- Cambiar código de producto (`app/`, `src/` fuera de `src/__tests__/`), esquema, i18n, Motor o reglas. Si el test destapa un bug de producto, se para y se reporta (no se arregla aquí).
- Introducir un `ClockProvider`/contexto React o cambiar cómo las pantallas obtienen `systemClock`.
- Reevaluar la Decisión Stale (mantener/reabrir/revertir): ya cubierto por `stale-reevaluation.test.tsx`. Aquí la Decisión Stale sigue `active` hasta la Revisión.
- LLM (prefill/explicaciones), Barbell, Canica, señales de crisis, eventos de la beta y borrado de datos: cubiertos por sus tests.
- Añadir Maestro, Detox u otra herramienta E2E (dependencia npm, ficheros de flujo o paso en `init.sh`). Ver D4.
- Arreglar `src/__tests__/delete-all-data.test.tsx` (bug de fecha de `PROGRESS.md`), salvo la excepción acotada de D6.

## Job Story

Cuando cambio cualquier pieza del ciclo (Motor, compromiso, Check-in, Revisión, Calibración),
quiero que un test recorra el ciclo completo como lo haría un usuario, en ES y EN, saltando 14 y 30 días sin esperar,
para saber que el producto sigue cumpliendo su promesa central sin depender del día en que se ejecuta el test.

## Users And Permissions

- Desarrollador/agente: ejecuta `./init.sh` o `npx jest src/__tests__/full-cycle.test.tsx`. Sin red, sin permisos especiales.

## Decisiones del planner

- **D1 — Reloj simulado sin tocar producto.** Las pantallas usan el objeto `systemClock` de `src/lib/clock.ts` y lo pasan a los servicios (`clock.now()` en cada llamada). El test crea `const clock = createFixedClock(T0)` y hace `jest.spyOn(systemClock, 'now').mockImplementation(() => clock.now())` **antes** de `renderRouter` (precedente: `onboarding.test.tsx` escenario 3). Avanza el tiempo solo con `clock.advanceBy(...)`/`clock.set(...)`. Se restaura el spy en `afterEach`. Prohibido en este fichero: `Date.now()`, `new Date()` sin argumento, `jest.useFakeTimers`/`setSystemTime` (rompen las esperas asíncronas de RNTL) y semillas relativas a la hora real. `T0 = 2030-01-15T09:00:00.000Z`, deliberadamente lejos de hoy: el test da el mismo resultado cualquier día.
- **D2 — Todo por la UI.** No se siembra nada con repositorios ni SQL: Borrador desde "Plantear un Dilema", Hechos con el formulario, compromiso con el Botón Ventana, Check-in, registro, revelado y Calibración. La base solo se **lee** para aserciones de estado (`decision.status`, `blind_review`). La navegación usa pulsaciones (pestañas, tarjetas, botones); `router.push` solo si una pantalla no ofrece entrada visible en ese punto (justificarlo en un comentario).
- **D3 — ES y EN con el mismo recorrido.** `describe.each` sobre una tabla `{ lang, ...literales }` con los textos de ancla escritos a mano en cada idioma (no `i18n.t(...)`, para que una traducción rota falle). Idioma: `await i18n.changeLanguage('es')` en `beforeEach` y, para EN, `await act(async () => applyLanguagePreference('en'))` tras arrancar (patrón de `overconfidence-index.test.tsx`). El Dilema EN se crea en EN (su statu quo es "Do nothing / keep things as they are").
- **D4 — Recorrido en emulador sin Maestro (REVISIÓN HUMANA).** Maestro no está instalado (`which maestro` vacío; Java 25 y Android SDK sí). Instalarlo es software externo en la máquina del usuario, su flujo YAML no correría en `./init.sh` ni en CI y no puede simular el reloj de la app salvo cambiando la hora del dispositivo. La verificación dice "p. ej. Maestro": se satisface con un **recorrido manual en emulador Android + Expo Go en ES y EN**, avanzando la hora del dispositivo con `adb` para los días 14 y 30 (método ya usado en `checkin-reminders`), con capturas en `docs/evidence/full-cycle-integration-test/`. No se versiona ningún flujo Maestro sin ejecutar. La pregunta "Herramienta E2E" de `docs/risks-and-open-questions.md` pasa a "Decided" como *aplazada*, marcada **pendiente de revisión humana**. Si el entorno no permite cambiar la hora (Expo Go cae, emulador sin `adb`), el implementer documenta hasta dónde llegó y el validator decide; no es motivo para relajar la verificación (1).
- **D5 — Valores del recorrido.** Una Opción propia irreversible con L_max acotada (Ventana firme), Confianza 70, un Supuesto Clave y uno Secundario; Check-in el día 14 con Clave Roto (→ STALE); Revisión el día 30 con Cumplimiento parcial (0,5) → I_s = 70 − 50 = **+20 puntos / +20 points**, n = 1, PROVISIONAL.
- **D6 — `delete-all-data.test.tsx`.** Fuera de alcance. Excepción de soporte mínimo: si en la fecha de implementación o validación (a partir del 2026-12-20) ese test rompe `./init.sh`, se permite el arreglo descrito en `PROGRESS.md` (no filtrar por `status = 'active'` o sembrar relativo a la hora usada por las pantallas), en un cambio separado y registrado en la sesión, sin tocar otras aserciones. **REVISIÓN HUMANA**: preferible arreglarlo antes, aparte.

## Acceptance Scenarios

Todos en `src/__tests__/full-cycle.test.tsx`, ejecutados para `es` y `en`, sin red (`fetch` rechazado y `expect(fetchMock).not.toHaveBeenCalled()`), con `createFakeNotificationScheduler('granted')`.

### Scenario 1: día 0, Dilema → Evaluación Ventana

Given la app recién instalada con el aviso aceptado y el reloj en T0
When el usuario plantea un Dilema con una Opción, lo guarda, abre "Completar Hechos", responde (Opción propia: reversible "no", L_max acotada con texto y magnitud, resto sin abrir condicionales; statu quo: Canica) y pulsa "Confirmar Hechos"
Then se abre `/evaluacion/<id>` con la clase VENTANA y el botón "Comprometer Ventana" / "Commit Window"; `dilemma.status = 'evaluated'`.

### Scenario 2: día 0, compromiso de la Ventana

Given la Evaluación Ventana
When el usuario abre el compromiso, elige la Opción (L_max prerrellenada), escribe Pre-mortem, Plan de Contención, Criterio, Confianza 70, Supuesto Clave y Secundario y sella con pulsación larga
Then aparece `commit-done`; la Decisión es `active`, `reversibility_class = 'ventana'`, `committed_at = T0`; `blind_review.scheduled_for = T0 + 30·DAY_MS`; el planificador falso tiene `checkin-<id>` con `fireAt = T0 + 14·DAY_MS` y `review-<id>` con `fireAt = T0 + 30·DAY_MS` (con `waitFor`, la sincronización es `void`); ningún texto sellado se ve en pantalla.

### Scenario 3: día 14, Check-in → Stale

Given el reloj en T0 + 14·DAY_MS − 1 ms
When el usuario abre Activas
Then la Tarjeta es FRESH y no muestra "CHECK-IN PENDIENTE" / "CHECK-IN DUE"
And al avanzar 1 ms y volver a enfocar Activas, sí lo muestra
When abre la Tarjeta, marca el Supuesto Clave como Roto y guarda
Then ve `checkin-stale-note`; al volver, la Tarjeta tiene chip STALE y la Alerta de Reevaluación; la Decisión sigue `active`; la pestaña Revisión la lista en Programadas con "Disponible en 16 días" / "Available in 16 days".

### Scenario 4: día 30, Revisión a Ciegas (límite exacto)

Given el reloj en T0 + 30·DAY_MS − 1 ms
When el usuario enfoca Revisión
Then la Revisión sigue en Programadas (no Disponible)
When el reloj llega a T0 + 30·DAY_MS y vuelve a enfocar Revisión
Then aparece en Disponibles; `decision.status = 'pending_review'` (promovida); al abrirla ve "Día 30" / "Day 30", el Criterio (D1 de `blind-review-record`) y ningún otro dato sellado
When registra Resultado Real, Cumplimiento parcial y confirma el diálogo (`Alert.alert` espiado, botón "Registrar"/"Record")
Then `blind-review-recorded`; `decision.status = 'reviewed'`; `checkin-<id>` y `review-<id>` ya no están programados.

### Scenario 5: revelado e I_s

Given la Revisión registrada
When pulsa "Revelar mi razonamiento original" / "Reveal my original reasoning"
Then ve "Lo que pensabas · Día 0" con Criterio, Confianza "70 de 100" / "70 out of 100", Pre-mortem y Contención, y "Lo que ocurrió · Día 30" / "What happened · Day 30"; `revealed_at = T0 + 30·DAY_MS`
When abre la pestaña Calibración
Then ve "+20 puntos"/"+20 points", "Sobreconfianza"/"Overconfidence", "Confianza media 70 de 100", "Cumplimiento medio 50 de 100", "Basado en 1 revisión revelada"/"Based on 1 revealed review" y PROVISIONAL; ningún texto contiene `%`.

### Scenario 6: independencia de la fecha real

Given la fecha real del sistema es cualquiera (hoy, o posterior al 2026-12-20)
When se ejecuta el test
Then pasa igual; la negativa 4 lo demuestra.

## Repository Research

### Files Inspected

- `PROGRESS.md`, `CONSTRAINTS.md`, `ARCHITECTURE.md` (Tiempo, Verificación), `docs/build-brief.md` (criterio 1), `docs/technical-discovery.md` (Pruebas), `docs/risks-and-open-questions.md` ("Herramienta E2E").
- `src/lib/clock.ts` — `systemClock`, `createFixedClock` (`set`, `advanceBy`), `DAY_MS`.
- `app/_layout.tsx`, `ActiveDecisionsScreen.tsx`, `CheckinScreen.tsx`, `CommitCanicaScreen.tsx`, `FactsForm.tsx`, `BlindReviewListScreen.tsx`, `BlindReviewScreen.tsx` — todas usan `systemClock` del módulo; ningún `Date.now()`/`new Date()` en producto fuera de `clock.ts` (grep).
- `src/__tests__/onboarding.test.tsx` (spy de `systemClock.now`), `dilemma-draft.test.tsx` (Borrador por UI), `facts-form.test.tsx` (`fact-<optionId>-<field>-<key>`, `fact-<id>-lMaxText`), `commit-ventana.test.tsx` (`fillValidForm`, `commit-ventana-submit`), `assumption-checkin.test.tsx`, `stale-reevaluation.test.tsx`, `blind-review-record.test.tsx` (diálogo de registro), `blind-review-reveal.test.tsx`, `overconfidence-index.test.tsx` (textos de Calibración, EN), `review-reminder.test.tsx`.
- `src/notifications/testing/fakeNotificationScheduler.ts` (`requests()` con `fireAt`), `src/tracking/checkinSchedule.ts` (`now >= anchor + 14 d`), `src/review/blindReview.ts` (disponibilidad por `scheduled_for`), `src/calibration/overconfidence.ts` (pesos 1/0,5/0).
- `jest.setup.ts`, `package.json` (`testTimeout: 20000`).
- Entorno: `maestro` y `adb` no están en el PATH; `adb` existe en `%LOCALAPPDATA%\Android\Sdk\platform-tools`; Java 25.

### Existing Patterns To Follow

- Cabecera estándar de tests de flujo: `resetDatabaseForTests()`, `AsyncStorage.clear()`, `saveDisclaimerAcceptance(0)`, `fetch` rechazado, planificador falso, spies restaurados uno a uno (nunca `jest.restoreAllMocks()`: vaciaría el mock global de `openExpoSqliteDatabase`).
- `await` en `renderRouter` y `fireEvent.*` (`CONSTRAINTS.md`); helpers `tabButton`, `textOf`, `allText` copiados localmente (no hay módulo compartido de helpers de flujo; no crearlo).

### Current Gaps

- Ningún test recorre el ciclo entero por la UI: los existentes siembran Decisiones con repositorios y varios con fechas relativas a la hora real (`Date.now() - daysAgo`).
- No hay herramienta E2E (D4).

## Technical Approach

Un fichero nuevo `src/__tests__/full-cycle.test.tsx` con `describe.each(LANGS)` y un `it` por idioma (el ciclo es un único recorrido con estado; partirlo en varios `it` obligaría a sembrar). Helpers locales por paso (`createDilemma`, `answerFacts`, `commitVentana`, `checkinToStale`, `recordReview`, `revealAndCalibrate`) para que el cuerpo se lea como el ciclo. Timeout propio del test (`it(..., 90_000)` o el mínimo que haga falta), sin cambiar el `testTimeout` global. Las aserciones sobre fechas comparan con `T0 + k·DAY_MS`, nunca con la hora real.

## Expected File Changes

- `src/__tests__/full-cycle.test.tsx` — crear.
- `docs/evidence/full-cycle-integration-test/evidence.md` + capturas PNG (ES y EN) — crear.
- `ARCHITECTURE.md` — actualizar "Tiempo": los tests de flujo que cruzan días simulan el tiempo con un `FixedClock` al que delega `jest.spyOn(systemClock, 'now')` (no `Date.now()` ni fake timers); citar `full-cycle.test.tsx`.
- `docs/risks-and-open-questions.md` — mover "Herramienta E2E" a Decided (D4, aplazada, revisión humana).
- `docs/technical-discovery.md` — línea de E2E: remitir a D4.
- `feature_list.json` (solo esta entrada), `PROGRESS.md`.
- Ningún fichero de `app/` ni `src/` de producción.

## Visual Design Impact

- UI involved: no (solo se recorre). Las capturas del emulador documentan, no cambian diseño.

## Durable Documentation Impact

- `ARCHITECTURE.md`: update — patrón de reloj simulado en tests de flujo.
- `CONSTRAINTS.md`: not needed — la regla del `Clock` ya existe; no se añade una regla que tests existentes incumplen (deuda en `PROGRESS.md`). **Revisión humana opcional**: convertir D1 en regla para tests de flujo nuevos.
- `AGENTS.md`: not needed.
- `docs/risks-and-open-questions.md`, `docs/technical-discovery.md`: update (D4).
- `docs/architecture/modules.md`: not needed (no cambia ningún módulo).

## Product Rules Impact

- Motor determinista; el LLM no clasifica: applies (verifica) — la clase VENTANA sale del Motor sin red; `fetch` nunca llamado.
- Ninguna Ventana sin Pre-mortem, Contención y L_max acotada: applies (verifica) — el compromiso se hace con los tres; el gate negativo ya lo cubre `commit-ventana.test.tsx`.
- Razonamiento Sellado inmutable y oculto hasta el Resultado Real: applies (verifica) — tras comprometer, en Activas, Check-in y Revisión antes de registrar no aparecen Pre-mortem, Contención, L_max, Supuestos (salvo en Check-in, que los muestra por diseño) ni Confianza; solo tras revelar.
- Sin probabilidades inventadas: applies (verifica) — sin `%` en Calibración ni revelado.
- Contenido del Dilema en el dispositivo: applies (verifica) — sin red; notificaciones sin texto del usuario (aserción sobre `title`/`body` de `requests()`).
- Señales de crisis: not applicable (textos neutros; cubierto por `crisis-interruption.test.tsx`).
- i18n ES/EN: applies (verifica) — el recorrido entero en ambos idiomas; nuevas claves: ninguna.

Reglas de `CONSTRAINTS.md` tocadas: `Clock` inyectado (D1), `await` con `renderRouter`/`fireEvent`, `MUST NOT` tests dentro de `app/`, gate `npm run typecheck && lint && test`, `feature_list.json` consistente (`evidence_file` al aceptar), `init.sh` sin procesos largos (el emulador es manual), notificaciones solo por `src/notifications` con plantillas sin contenido (se verifica), Índice en puntos con `n` y "provisional" (se verifica), `revealed_at` solo con `revealBlindReview` y Resultado Real solo con `recordBlindReview` (se ejercitan por la UI).

## Implementation Plan

1. Ejecutar `./init.sh` (base verde; si falla por D6, aplicar la excepción).
2. Escribir el test en ES paso a paso (escenarios 1→5), ejecutándolo con `npx jest src/__tests__/full-cycle.test.tsx` tras cada paso.
3. Parametrizar con la tabla ES/EN y pasar EN.
4. Negativas, revertir, `./init.sh` completo.
5. Recorrido en emulador ES y EN (D4), capturas y `evidence.md`.
6. Documentación (ARCHITECTURE, riesgos, discovery), `feature_list.json`, `PROGRESS.md`.

## Implementation Tasks

- [ ] Cabecera, spy de `systemClock.now` → `clock.now()`, planificador falso, `fetch` rechazado.
- [ ] Helpers de paso y tabla de literales ES/EN.
- [ ] Escenarios 1–5 con aserciones de UI y de base.
- [ ] Aserción de notificaciones (`fireAt` y plantillas sin texto del usuario).
- [ ] Negativas 1–5 registradas.
- [ ] Emulador ES/EN con capturas.
- [ ] Docs y artefactos.

## Verification Plan

- `npx jest src/__tests__/full-cycle.test.tsx` → 2 tests en verde (ES, EN); ejecutarlo 3 veces seguidas para descartar intermitencia.
- `./init.sh` → exit 0; recuento esperado 106 suites / 1945 tests (base 105 / 1943 + 2).
- Fecha real indiferente: la negativa 4 demuestra que sin el spy falla; con él no depende del día.
- Emulador (manual, D4): Android emulator + Expo Go (`npx expo start --android`), datos de Expo Go limpios (`adb shell pm clear host.exp.exponent`). Por idioma: plantear Dilema → Hechos → Evaluación VENTANA → comprometer; `adb shell settings put global auto_time 0` y `adb shell cmd alarm set-time <T+14d ms>` → Activas CHECK-IN PENDIENTE → Check-in Clave Roto → STALE; `set-time <T+30d ms>` → Revisión Disponible "Día 30" → registrar → revelar → Calibración +20. Restaurar `auto_time 1`. Capturas mínimas por idioma: Evaluación, compromiso hecho, Activas STALE, Revisión día 30, revelado, Calibración. iOS no verificado (sin macOS).

### Negative Checks

Aplicar, ejecutar `npx jest src/__tests__/full-cycle.test.tsx`, anotar tests fallidos, revertir y comprobar `git diff` vacío en producto:

1. `src/decision/commit.ts`: `REVIEW_HORIZON_DAYS = 31` en vez de 30 → falla escenario 2/4 (2 tests).
2. `src/calibration/overconfidence.ts`: peso de `partial` 0.5 → 0.6 → falla el I_s (2 tests).
3. `src/tracking/validity.ts`: no derivar STALE con un Clave Roto → falla escenario 3 (2 tests).
4. Quitar el `jest.spyOn(systemClock, 'now')` del test → falla (la fecha real no es T0+14/30 d) (2 tests).
5. `src/i18n/locales/en.ts`: `review.form.day` `'Day {{day}}'` → `'Día {{day}}'` → falla solo EN (1 test); `catalogs.test.ts` no lo detecta, el ciclo sí.

## Evidence To Capture

- Salida de `npx jest src/__tests__/full-cycle.test.tsx` (3 ejecuciones) y de `./init.sh` (suites/tests).
- Negativas con número de tests fallidos.
- Capturas ES/EN en `docs/evidence/full-cycle-integration-test/` y método de cambio de hora usado; lo que no se pudo verificar en el emulador.

## Validator Checklist

- [ ] Solo cambia el test, la evidencia y la documentación listada; nada de producto (`git diff --stat`).
- [ ] El test recorre el ciclo por la UI sin sembrar con repositorios/SQL (D2).
- [ ] Ningún `Date.now()`, `new Date()` sin argumento, fake timers ni semilla relativa a la hora real en el test (grep).
- [ ] ES y EN pasan; literales escritos a mano, no `i18n.t`.
- [ ] Negativas fallan como se describe y el árbol queda limpio.
- [ ] `./init.sh` verde; `testTimeout` global sin cambiar.
- [ ] Recorrido de emulador ES/EN con capturas, o limitaciones documentadas (D4, revisión humana).
- [ ] D4 y D6 constan como pendientes de revisión humana en `PROGRESS.md`/riesgos.
- [ ] `feature_list.json` y `PROGRESS.md` actualizados.
