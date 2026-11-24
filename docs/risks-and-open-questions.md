# Risks and Open Questions

## Blocking Next Phase

Ninguna. El descubrimiento basta para derivar el harness y las primeras features.

## Implementation-Time Questions

- **Modelo LLM**: qué modelo Claude usar para extracción (prioridad: fiabilidad del JSON y coste) y para redacción. Recomendación: empezar con un único modelo y medir.
- **Plataforma del proxy**: cualquier serverless con secretos gestionados; elegir por coste y región (UE preferible por RGPD).
- **Frecuencia de Check-in**: posición inicial 14 días; validar en beta si es molesta.
- **Recursos de crisis por país**: lista mínima ES (España/LatAm) y EN (EE. UU./Reino Unido) con fallback internacional.
- **Exportación local** (JSON) como mitigación de pérdida de datos: decidir si entra en MVP.
- **Herramienta E2E**: Maestro u otra compatible con Expo.
- **"U >> L" en la regla 2** (`engine-asymmetry-profile`): un Upside acotado pero muy superior a una L_max pequeña hoy es `linear`. Capturarlo exige una magnitud de Upside declarada (cambio de `OptionFacts` y de `ENGINE_VERSION`); diferido a beta. `engine-barbell-signal` (regla 3) **no** lo aborda: solo añade la magnitud de L_max, no la del Upside.
- **Composición de R1–R6** en una única Evaluación y su forma sellada: la decide `evaluation-screen` (o una feature de composición si se separa). Hoy cada regla es una función independiente con su propia salida y `engineVersion`. Incluye la prioridad de presentación cuando coexisten Señal Barbell, Señal Via Negativa, Señal Lindy, Ventana y Aviso cóncavo en la misma Opción.

## Decided

- **Idioma por defecto** (`i18n-es-en`, 2026-11-20): primer `es`/`en` en la lista de idiomas del sistema; si no hay ninguno, **inglés** (`fallbackLng: 'en'`). El usuario puede fijar ES/EN o volver a "Idioma del sistema" en Ajustes.
- **Preferencias de UI fuera de SQLite** (`i18n-es-en`): la preferencia de idioma vive en AsyncStorage (`antifragile.languagePreference`), separada del fichero SQLite de `local-db-schema`. Si se quiere moverla a SQLite, migrar leyendo esa clave. `delete-all-data` debe borrarla.
- **Persistencia local** (`local-db-schema`, 2026-11-20): `expo-sqlite` (fichero `antifragile.db`, sin ORM) detrás de la interfaz `SqlDatabase`; tests con `node:sqlite` real (Node >= 22.13). Migraciones versionadas con `PRAGMA user_version` (cada versión en su transacción; una base de versión futura no se toca y la app muestra un error). Ids `INTEGER PRIMARY KEY AUTOINCREMENT` (no se reutilizan tras borrar). Fechas en epoch ms desde `Clock`, nunca defaults de tiempo de SQLite.
- **Hechos Extraídos y Evaluación diferidos** (`local-db-schema`): sin tabla en el esquema v1; los añadirán `facts-manual-form`/`evaluation-screen` como migración v2+. Lo que se sella se copia a la Decisión como JSON (`sealed_facts_json`, `sealed_evaluation_json`), de modo que el sellado no depende de tablas editables. El Razonamiento Sellado y el Resultado Real registrado se protegen además con triggers en la base.
- **Aceptación del aviso** (`onboarding-disclaimer`, 2026-11-23): vive en AsyncStorage (`antifragile.disclaimerAcceptance`, JSON `{version, acceptedAt}`), no en SQLite (es consentimiento de UI, no entidad de dominio; no requiere migración). `DISCLAIMER_VERSION` = 1; un cambio de contenido del texto sube la versión y re-pide la aceptación (huella sha256 en test). Lectura fallida o dato inválido -> se muestra el onboarding; escritura fallida -> entra en la sesión y se re-pide al siguiente arranque. Gate con `Stack.Protected` de expo-router. `delete-all-data` la borra y la app vuelve al onboarding.
- **Umbrales y duda de la regla 1** (`engine-reversibility-rule`, 2026-11-23, motor `0.1.0`): el coste de reversión es una categoría declarada `low`/`medium`/`high` (sin cifras); `high` → Ventana. Todo hecho de R1 desconocido (`null`) → Ventana por duda, también "reversible sí" sin coste declarado (más estricto que la letra de la regla; si en beta molesta, `facts-manual-form` puede hacer obligatorio el coste en vez de relajar el Motor). Dilema Ventana si alguna Opción evaluada es Ventana; se conservan ambas clases (Dilema y Opción) y `commit-ventana-gate`/`evaluation-screen` deciden cuál usa el gate.
- **Duda y hechos de la regla 2** (`engine-asymmetry-profile`, 2026-11-24, motor `0.2.0`): R2 usa solo `ruinRisk`, `lMax.boundedness` (`bounded`/`unbounded`) y `upside.shape` (`open`/`bounded`), sin cifras ni magnitud de Upside. Ante hechos desconocidos, el peor perfil compatible (L_max o Ruina sin declarar → cóncavo por duda con Aviso; Upside sin declarar → lineal por duda). Si el Aviso por duda resulta ruidoso en beta, la mitigación es `facts-manual-form` (pedir L_max/Ruina) y un texto distinto en la UI con `byDoubt`, **no** relajar el Motor. Sin perfil agregado del Dilema; R2 es independiente de R1 y comparte con ella solo la validación del sobre (`src/engine/validation.ts`). La magnitud de L_max pasó a estable con la regla 3 (ver abajo).

- **Umbral y duda de la regla 3** (`engine-barbell-signal`, 2026-11-24, motor `0.3.0`): "L_max no pequeña" = magnitud declarada `medium` o `high` (`lMax.magnitude`, categorías `low`/`medium`/`high` relativas a la situación del usuario, sin cifras). R3 usa solo `lMax.boundedness`, `lMax.magnitude` y `upside.shape`; no lee Ruina ni depende de R1/R2. Ante hechos desconocidos se emite la Señal si alguna completación la dispararía (`byDoubt`), nunca se descarta por duda; un hecho declarado excluyente (`unbounded`, `low`, Upside `open`) la impide. Una Señal `barbell` por Opción, incluido el statu quo, sin agregación al Dilema. El Motor no emite cifras de reparto: el "~90/10" es texto de plantilla de la UI.
- **Upside abierto no recibe Señal Barbell** (`engine-barbell-signal`, 2026-11-24, decisión del usuario): se mantiene la letra de la regla 3 (Upside acotado). Una Opción con Upside abierto es convexa (R2) y no recibe Señal aunque su L_max sea alta. Se corrigió el ejemplo 2 de `docs/domain-model.md` ("¿Dejo mi empleo para emprender?"): ya no afirma que el Motor señale Barbell; la Señal solo aparece si el usuario declara el Upside como acotado (o no lo declara). Si en beta se quiere Señal para pérdidas `high` con Upside abierto, es cambio de regla y de `ENGINE_VERSION`.
- **Hechos y duda de la regla 4** (`engine-via-negativa-signal`, 2026-11-24, motor `0.4.0`): R4 usa solo `addsComplexity` y `subtractiveAlternativeExists` (booleanos nullable, por Opción, ahora estables); no lee `isStatusQuo`, otras Opciones, textos ni R1–R3. Una Señal `via_negativa` por Opción con Señal, sin agregación al Dilema ni referencia a otra Opción. El Motor no genera ni elige la alternativa sustractiva ni la pregunta (texto del usuario/LLM y plantilla de la UI).
- **El statu quo cuenta como alternativa sustractiva solo "con una eliminación"** (`engine-via-negativa-signal`, 2026-11-24, decisión del usuario, Q1 opción A): es un hecho declarado por Opción; el statu quo con una eliminación se captura como `subtractiveAlternativeExists = true` en la Opción que añade complejidad. La mera presencia de la Opción de statu quo no basta (eso haría el hecho redundante y daría Señal casi siempre). Se reformuló la nota de la feature en `feature_list.json` y el ejemplo 2 de `docs/domain-model.md` (la alternativa "reducir gastos fijos primero" la declara el usuario o la redacta el LLM, no el Motor).
- **Señal Via Negativa por duda** (`engine-via-negativa-signal`, 2026-11-24, decisión del usuario, Q3): con `null` la Señal se emite si alguna completación la dispararía (`byDoubt = true`), coherente con R3; un hecho declarado `false` la excluye. Alternativa descartada: Señal solo con hechos firmes.
- **Hechos y duda de la regla 5** (`engine-lindy-signal`, 2026-11-24, motor `0.5.0`): R5 usa solo `reliesOnUntestedNovelty` y `longStandingAlternativeExists` (booleanos nullable, por Opción, ahora estables); no lee `isStatusQuo`, otras Opciones, textos ni R1–R4. Una Señal `lindy` por Opción con Señal, sin agregación al Dilema ni referencia a otra Opción. El Motor no calcula ni emite edades, años o duraciones ni nombra la práctica longeva (texto del usuario/LLM y plantilla de la UI).
- **La Señal Lindy exige novedad y equivalente longevo** (`engine-lindy-signal`, 2026-11-24, decisión del usuario, Q1 opción A): letra de la regla 5; una novedad sin práctica longeva equivalente declarada no recibe Señal. Alternativas descartadas: Señal solo con la novedad (B) e inferir el equivalente desde el statu quo u otra Opción (C, contradice el precedente de R4). Se añadió una aclaración breve a la entrada Lindy de `CONTEXT.md`.
- **Forma de los hechos de la regla 5** (`engine-lindy-signal`, 2026-11-24, Q2 opción A): dos booleanos con los nombres existentes, sin antigüedad numérica ni categoría de historial; se actualizó la tabla de entidades de `docs/domain-model.md`. Una antigüedad cualitativa (`historyLength`) queda descartada para el MVP.
- **Señal Lindy por duda** (`engine-lindy-signal`, 2026-11-24, Q3, decisión del orquestador siguiendo el precedente que el usuario fijó para Via Negativa): con `null` la Señal se emite si alguna completación la dispararía (`byDoubt = true`); un hecho declarado `false` la excluye.
- **Escenario Lindy en el dominio** (`engine-lindy-signal`, 2026-11-24, Q4): se añadió a `docs/domain-model.md` un escenario breve y sin cifras ("¿Gestiono mis ahorros con una app recién lanzada o con un fondo indexado clásico?").

## Later / Not MVP

- Revisiones a 60 y 90 días.
- Ratio de Convexidad Acumulada (R_c) y Velocidad de Aprendizaje (V_a).
- Recalibración automática del rigor del asistente según I_s.
- Barbell a nivel de cartera.
- Inferencia del decay por LLM a partir de novedades en texto libre.
- Backup cifrado E2E y sincronización multi-dispositivo.
- Dictado por voz, modo claro, layout de tablet.
- Monetización.

## Assumptions

- El profesional reflexivo acepta declarar 2–4 Supuestos y responder Check-ins sin abandonar.
- La extracción por LLM es suficientemente buena para que confirmar Hechos sea más rápido que rellenarlos.
- Las categorías cualitativas (bajo/medio/alto, acotado/abierto) bastan para que el Motor sea útil sin pedir cifras.
- 30 días es suficiente para que la mayoría de Decisiones tengan un Resultado Real evaluable.

## Risks

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| Daño por mala orientación en decisiones graves (salud, finanzas, legal) | Alto | Encuadre, no prescripción; disclaimer; detección de crisis; nunca probabilidades inventadas. |
| Fallo en detectar señales de crisis | Alto | Doble capa (flag del LLM + lista de patrones ES/EN); casos de test de seguridad. |
| Privacidad: texto sensible pasa por el proxy y el proveedor LLM | Alto | Proxy stateless sin logs de contenido; verificar retención/entrenamiento del proveedor; informar en onboarding. |
| Pérdida de historial al perder el móvil (local-first sin backup) | Medio | Avisar en ajustes; valorar exportación JSON; backup cifrado como evolución. |
| La beta no llega a la revisión del día 30 (abandono) | Medio | Notificaciones locales; Check-ins como recordatorio de valor; beta ≥ 6 semanas. |
| El LLM se sale del esquema o alucina Hechos | Medio | Validación de esquema; confirmación obligatoria del usuario; fallback a formulario. |
| Falsa precisión heredada de los mockups | Medio | Regla explícita en `DESIGN.md` y `CONTEXT.md`. |
| Coste/abuso del proxy sin login | Bajo–medio | Token anónimo por instalación + rate limiting + límite de llamadas por Dilema. |
| Bilingüe desde MVP duplica copy, prompts y QA | Medio | i18n desde el primer commit; prompts y tests de seguridad parametrizados por idioma. |
| Borrar una Decisión deja su Dilema en `committed` sin Decisión (`local-db-schema`) | Bajo | Fuera de alcance de v1: la base permite `DELETE` y el trigger impide sacar el Dilema de `committed`. Resolver en la feature que exponga el borrado de Decisiones (borrar el Dilema completo o permitir la transición). |
| Transacciones concurrentes sobre la única conexión (`withTransaction` sin guarda) | Bajo–medio | Hoy no hay escrituras concurrentes. Si una feature lanza dos `withTransaction` a la vez, el segundo `BEGIN` falla: añadir una cola/mutex en esa feature (`commit-canica-decision` es la primera que la usa). |
| `node:sqlite` es experimental en Node 22 (solo tests) | Bajo | `engines.node >= 22.13` (no estricto); el `ExperimentalWarning` en Jest es esperado. Si la API cambia, el adaptador vive solo en `src/db/testing/`. |
| Texto del aviso pendiente de revisión legal/usuario (`onboarding-disclaimer`) | Medio | No bloquea. Afirmaciones que anticipan `llm-proxy-extraction` (cifrado en tránsito, el proxy no guarda ni registra el texto); mención de Anthropic sin verificar su retención/uso para entrenamiento (ver Research Tasks); números de emergencia de ejemplo (112 / 911 / 999); RGPD y App Store / Google Play pueden exigir una política de privacidad enlazada. Si cambia el contenido, subir `DISCLAIMER_VERSION`. |
| La aceptación del aviso se pierde al borrar los datos de la app o desinstalarla | Bajo | Se vuelve a pedir (comportamiento aceptable). |
| Avisos cóncavos por duda ruidosos si el usuario no declara L_max o Ruina (`engine-asymmetry-profile`) | Bajo–medio | No se relaja el Motor. `facts-manual-form` pide L_max/Ruina; `evaluation-screen` usa `byDoubt` para decir "declara L_max / Ruina" en vez de "es cóncava". |
| Señales Barbell por duda frecuentes si el usuario no declara la magnitud de L_max o la forma del Upside (`engine-barbell-signal`) | Bajo–medio | No se relaja el Motor. `facts-manual-form` pide la magnitud cuando L_max es acotada; `evaluation-screen` usa `byDoubt` para un texto distinto ("declara la magnitud / el Upside"). |
| Señales Via Negativa por duda ruidosas: sin los dos hechos de R4 declarados, toda Opción (también el statu quo) recibe Señal `byDoubt` (`engine-via-negativa-signal`) | Bajo–medio | No se relaja el Motor. `facts-manual-form` y el prompt de `llm-proxy-extraction` piden `addsComplexity` y `subtractiveAlternativeExists`; `evaluation-screen` usa `byDoubt` para un texto distinto ("¿añade compromisos? ¿hay algo que quitar?"). |
| Señales Lindy por duda ruidosas: sin los dos hechos de R5 declarados, toda Opción (también el statu quo) recibe Señal `byDoubt`, que se suma a Barbell y Via Negativa por duda en la misma Opción (`engine-lindy-signal`) | Bajo–medio | No se relaja el Motor. `facts-manual-form` y el prompt de `llm-proxy-extraction` piden `reliesOnUntestedNovelty` y `longStandingAlternativeExists`; `evaluation-screen` usa `byDoubt` para un texto distinto ("¿depende de algo nuevo? ¿hay una práctica longeva que haga lo mismo?"). |

## Research Tasks

- Política de retención y uso para entrenamiento de datos en la Anthropic API; requisitos RGPD para un proxy sin persistencia.
- Requisitos de App Store / Google Play para apps de bienestar con IA y detección de crisis.
- Validar con 2–3 usuarios objetivo el flujo de confirmación de Hechos antes de construir la Revisión a Ciegas.
