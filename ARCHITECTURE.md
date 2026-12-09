# Arquitectura

Estado: bootstrap + tema oscuro + i18n ES/EN + persistencia SQLite local (esquema v2) + onboarding con aviso + Motor Heurístico (reglas 1–6) + captura de Borradores en Intake + formulario de Hechos Extraídos + Evaluación del Dilema + descarte y borrado de Dilemas + borrado de todos los datos desde Ajustes (offline) + contrato y cliente de extracción LLM con su proxy (handler sin desplegar) + prefill del formulario de Hechos con la extracción (bajo petición, solo en memoria hasta confirmar) + compromiso de una Canica como Decisión con Razonamiento Sellado. Expo SDK 58, React Native 0.88, Expo Router, TypeScript estricto.

Este documento recoge capas, fronteras y reglas que aplican a toda feature. El detalle de cada ruta y módulo (funciones, ficheros, decisiones locales) está en `docs/architecture/modules.md`: léelo solo para el módulo que vayas a tocar. Las reglas MUST/MUST NOT están en `CONSTRAINTS.md`.

## Capas y dirección de dependencias

```text
app/ (rutas Expo Router, finas)
  └─> src/<feature>/components  (pantallas y piezas de UI de una feature)
        └─> src/<feature>/*.ts  (servicios sin React: validación, transacciones)
              └─> src/db  (SqlDatabase, repositorios, migraciones)
src/engine  (Motor Heurístico: TypeScript puro, no importa nada de fuera de src/engine)
src/theme, src/i18n, src/components, src/lib/clock  (transversales)
src/llm  (cliente HTTPS del proxy, puerta inyectable getExtractDilemma, token de instalación, URL de app.json, mapeo al formulario de Hechos)
  └─> src/llm/extraction  (contrato y validador: TS puro, solo importa constantes de src/engine/facts)
proxy/  (servidor del proxy LLM: importa solo src/llm/extraction; la app no lo importa)
```

- `app/` — **solo rutas**: cada archivo es una pantalla o layout. Pantallas finas que componen piezas de `src/`, sin lógica de dominio, sin tests ni utilidades (Expo Router las convertiría en rutas).
  - `app/_layout.tsx` mantiene el splash hasta cargar fuentes, idioma, aceptación del aviso y base de datos; si la base falla, muestra `StartupErrorScreen`.
  - **Gate del aviso**: todo salvo `onboarding` va dentro de `<Stack.Protected guard={accepted}>`; sin aceptación vigente ninguna URL (incluidos deep links) llega a las pestañas.
  - Pestañas: Intake (`index`), Activas, Revisión, Calibración. Ajustes, Aviso y Borrar datos (`borrar-datos`) son pantallas del Stack raíz.
  - Los parámetros de ruta llevan solo ids numéricos, nunca contenido.
- `src/` — código importable con el alias `@/`.
  - `src/engine/` — **Motor Heurístico**: determinista, versionado (`ENGINE_VERSION`), una regla por fichero, salida en códigos (sin prosa ni números). Desconocido = `null` y la duda resuelve hacia lo conservador. Pureza vigilada por `src/engine/__tests__/purity.test.ts`.
  - `src/db/` — **persistencia local**: `antifragile.db` es el único almacén de entidades de dominio. Todo el SQL pasa por la interfaz `SqlDatabase`; `expo-sqlite` solo se importa en el adaptador de dispositivo y los tests usan `node:sqlite`. Migraciones versionadas por `PRAGMA user_version`; triggers y CHECK hacen inmutables el Razonamiento Sellado y el Resultado Real.
  - `src/intake/` — captura de Dilemas como Borradores, formulario de Hechos Extraídos por Opción, Evaluación y descarte y borrado de Dilemas (`drafts.ts`, `facts.ts`, `evaluation.ts`, `discard.ts`: servicios sin React; componentes del editor, las listas —Borradores, Evaluados y Descartados—, el formulario y la pantalla de Evaluación). Confirmar los Hechos ejecuta el Motor (`evaluate`, R1–R6) y pasa el Dilema a `evaluated` en una transacción; la Evaluación **no se persiste**: `loadEvaluation` la recalcula con el `ENGINE_VERSION` actual cada vez (la copia sellada la guarda el compromiso de la Decisión). Ruta `evaluacion/[id]`.
  - `src/decision/` — **compromiso de Decisiones** (`commit.ts`, sin React; `components/CommitCanicaScreen`; ruta `compromiso/[id]`). Solo Canica por ahora: `commitCanicaDecision` recalcula `evaluate(loadConfirmedFacts(...))`, rechaza una Ventana y, en **una** transacción (`markCommitted` con estado y `facts_confirmed_at` en el `WHERE`, primero), crea la Decisión `active` con el Razonamiento Sellado (Hechos y Evaluación en JSON con su `engineVersion`), sus Supuestos `intact` y la Revisión a Ciegas `Programada` a 30 días (ms fijos desde `Clock`). Tras comprometer, la UI no muestra nada de lo sellado.
  - `src/llm/` — **extracción LLM en la app**: contrato y validador compartidos con el proxy (`extraction/`), cliente `requestExtraction` (única salida de contenido del dispositivo, solo `https://`) y `toOptionFactsAnswers` (`null` del LLM = sin responder, nunca "No lo sé"). La app llama al proxy solo por la puerta inyectable `getExtractDilemma()` (`gateway.ts`: URL de `app.json` -> `expo.extra.extractionEndpoint` con `getExtractionEndpoint`, token anónimo de instalación y `platformFetch`; los tests la sustituyen con `setExtractDilemma`). Sin URL configurada (hoy) la petición acaba en `not_configured` sin red. Fronteras vigiladas por `src/llm/__tests__/llm-boundaries.test.ts`.
  - Prefill (`src/intake/prefill.ts`, `llm-facts-prefill`): "Pedir análisis" en el formulario de Hechos de un Borrador propone respuestas **solo en memoria** para las Opciones en blanco, casadas por descripción normalizada; nunca escribe `option_facts` ni evalúa: solo "Confirmar Hechos" (`confirmFacts`) evalúa. La única escritura es "Añadir al Borrador" (Opciones propuestas, por `saveDraft`).
  - `src/onboarding/` — aceptación del aviso versionada (`DISCLAIMER_VERSION`).
  - `src/privacy/` — borrado de todos los datos locales (`deleteAllData`: base, notificaciones, claves `antifragile.*` y estado en memoria; error `DeleteAllDataError` solo con el paso) y su pantalla de confirmación.
  - `src/notifications/` — puerta única a las notificaciones locales (`NotificationScheduler`, registro `getNotificationScheduler`/`setNotificationScheduler`; hoy adaptador sin efecto, sin `expo-notifications`).
  - `src/i18n/` — catálogos ES/EN tipados, idioma del sistema o preferencia guardada.
  - `src/theme/` — **única fuente de estilo**, réplica de los tokens de `DESIGN.md`.
  - `src/components/` y `src/components/ui/` — componentes reutilizables y primitivas de `DESIGN.md`.
  - `src/navigation/` — orden y títulos de pestañas, opciones de header.
  - `src/lib/clock.ts` — reloj inyectable.
  - Tests en `src/__tests__/` (flujos con `renderRouter`) y `src/**/__tests__/` (unidad).
- `proxy/` — **servidor del proxy LLM** (no lo importa la app): handler independiente de plataforma (`ProxyRequest` -> `ProxyResponse`) con `fetch`, reloj y entorno inyectados; tool use forzado, validación estricta, rate limiting en memoria y logs sin contenido (`ProxyLogEvent`). La API key solo vive en su entorno. Adaptador y despliegue pendientes (`proxy/README.md`).
- `scripts/` — utilidades de Node para el harness (no forman parte de la app ni las importa `src/`). Hoy: `check-feature-list.mjs` (integridad, lo ejecuta `init.sh`) y `features.mjs` (consultas de solo lectura: resumen, `ready`, `next`, `show <id>`, `list`).

Patrón para una feature nueva con datos: servicio sin React en `src/<feature>/` (recibe `db` y `Clock`, valida, usa `withTransaction`, lanza errores con código y sin contenido) + componentes en `src/<feature>/components/` + ruta fina en `app/`. Referencia: `src/intake/`.

Transacciones: `withTransaction` serializa las transacciones de una misma conexión con una cola por conexión (`commit-canica-decision`, D9); un fallo hace ROLLBACK y no bloquea la cola. **No se anidan**: llamar a `withTransaction` dentro de otra sobre la misma conexión se bloquea.

## Tiempo

`Clock` es la única fuente de tiempo para el código de dominio (cálculo de día 14/30, revisiones, etc.). El código de producción recibe un `Clock` (por parámetro o, más adelante, por contexto React); los tests usan `createFixedClock` y `advanceBy`.

## Verificación

- `npm run typecheck` (`tsc --noEmit`), `npm run lint` (ESLint flat config `eslint-config-expo`, `--max-warnings=0`), `npm test` (Jest con preset `jest-expo`, `@testing-library/react-native` y `expo-router/testing-library`).
- En Jest, `expo-sqlite` se sustituye por `node:sqlite` en memoria, AsyncStorage por su mock oficial y `expo-localization` por `es-ES`; detalles y trampas conocidas en `docs/architecture/modules.md`, "Configuración de tests".
- Las rutas tipadas (`experiments.typedRoutes`) se generan en `.expo/types/router.d.ts` (ignorado por git) al ejecutar `npx expo start`; tras añadir una ruta, arrancar Metro una vez para que `router.push('/nueva')` tipe.
- `./init.sh` comprueba la integridad de `feature_list.json` (`scripts/check-feature-list.mjs`: campos obligatorios, ids únicos, estados válidos, dependencias existentes y sin ciclos, dependencias `accepted` para lo que está en curso o terminado, como mucho una `in_progress`, `evidence_file` en toda feature `accepted` y solo en ellas) y ejecuta los tres. Instala con `npm ci` si falta `node_modules/` o si `package-lock.json` es más reciente que `node_modules/.package-lock.json` (tras un merge o un cambio de rama).

## Datos locales (inventario)

- SQLite: `antifragile.db` (entidades de dominio; desde v2 también los Hechos Extraídos por Opción, `option_facts`, y `dilemma.facts_confirmed_at`; desde `commit-canica-decision` se escriben `decision`, `assumption` y `blind_review` del esquema v1, sin migración nueva).
- AsyncStorage: `antifragile.languagePreference` (idioma), `antifragile.disclaimerAcceptance` (aceptación del aviso) y `antifragile.installationToken` (token anónimo de instalación para el rate limiting del proxy LLM: UUID de `expo-crypto`, generado en la primera petición; no es contenido ni secreto).
- Notificaciones locales: ninguna programada todavía; toda feature que las programe lo hace por `src/notifications` (`NotificationScheduler`).
- Borrado (`delete-all-data`, `src/privacy/deleteAllData.ts`): borra el **fichero** `antifragile.db` (y su WAL) con `wipeDatabase()` y lo recrea vacío y migrado, cancela todas las notificaciones con `NotificationScheduler.cancelAll()` y borra **todas** las claves de AsyncStorage con prefijo `antifragile.`; después la app vuelve al onboarding en el idioma del sistema. Todo almacén local nuevo debe quedar cubierto por `deleteAllData` (ver `CONSTRAINTS.md`).
