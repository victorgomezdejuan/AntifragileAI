# Technical Discovery

Separado del brief porque el modelo híbrido LLM + reglas, el enfoque local-first y la privacidad condicionan toda la arquitectura.

## Superficie

App móvil iOS + Android. Sin web, sin backoffice. Bilingüe ES/EN desde el MVP. Solo tema oscuro (ver `DESIGN.md`).

## Stack candidato

- **App**: React Native + Expo (TypeScript), Expo Router.
- **Persistencia local**: SQLite (expo-sqlite) con migraciones versionadas.
- **Notificaciones**: notificaciones locales programadas (expo-notifications) para Check-ins (cada 14 días) y Revisiones (día 30). Sin push remoto.
- **i18n**: textos externalizados (p. ej. i18next) con catálogos ES/EN; prompts del LLM por idioma.
- **Motor Heurístico**: paquete TypeScript puro, sin dependencias de UI ni red, versionado (`version del motor` se guarda en cada Evaluación).
- **Backend proxy**: función serverless stateless que guarda la API key del LLM y reenvía peticiones. No persiste ni registra contenido de Dilemas.
- **LLM**: Claude vía Anthropic API con salida estructurada para Hechos Extraídos. Extracción decidida en `llm-proxy-extraction`: tool use forzado (herramienta única `record_extraction`, esquema estricto sin campos numéricos), `claude-sonnet-5-5` por defecto (configurable con `ANTHROPIC_MODEL`), sin SDK (`fetch` inyectado). Redacción decidida en `llm-explanations` (D9): mismo modelo que la extracción (`ANTHROPIC_MODEL`), con override opcional `ANTHROPIC_EXPLANATION_MODEL`; tool use forzado `record_explanations` con los `id` pedidos como `enum` y validación compartida que descarta cualquier cifra.

## Flujo LLM + reglas

1. App → proxy → LLM: texto del Dilema + idioma → Hechos Extraídos + Opciones + Supuestos candidatos + flag de señal de crisis (JSON validado contra esquema).
2. Usuario confirma/corrige en formulario estructurado.
3. Motor Heurístico (local, determinista) → Evaluación.
4. App → proxy → LLM: texto, Opciones con su clase y perfil (conclusiones del Motor) y huecos cerrados (Avisos y Señales) → un texto por hueco (opcional; como mucho una llamada por confirmación de Hechos, cacheada en `evaluation_explanation`; si falla, no hay proxy o el idioma no coincide, se muestran las plantillas). Implementado en `llm-explanations`; la puerta de la app se cablea a la URL y el token de `llm-facts-prefill`.

El LLM nunca decide clasificación ni avisos. Sin conexión, el paso 1 se sustituye por el formulario vacío y el 4 por plantillas.

## Datos y almacenamiento

- Todo en el dispositivo. Sin cuenta ni identificador personal.
- Única salida de contenido: el texto del Dilema y los Hechos al LLM, en tránsito, vía proxy.
- Segunda salida, opt-in y sin contenido (`beta-anonymous-events`): eventos anónimos de la beta con payload cerrado (nombre, versión del esquema, UUID aleatorio de la beta y, al comprometer, la clase), solo con consentimiento explícito en Ajustes y endpoint `https://` en `expo.extra.betaEventsEndpoint`.
- Razonamiento Sellado: inmutable a nivel de dominio (sin operaciones de edición) y oculto en UI hasta registrar el Resultado Real. No requiere cifrado criptográfico en MVP.
- Borrado total de datos disponible en ajustes.

## Integraciones

Solo Anthropic API (vía proxy). Nada más en MVP.

## Autenticación y autorización

Sin login. El proxy limita abuso con un token anónimo por instalación + rate limiting. Política de retención de datos del proveedor LLM a verificar (ver riesgos).

## Despliegue y operación

- Builds con EAS; beta por TestFlight y Google Play Internal Testing.
- Proxy en cualquier plataforma serverless; secretos fuera del repo.
- Operador día 1: el propio equipo/autor.

## Pruebas y verificación

- Unitarias del Motor (tabla de casos por heurística y por regla de Validez).
- Máquinas de estado de Dilema, Decisión, Supuesto y Revisión.
- Integración del ciclo completo con reloj inyectable (simular día 14 y día 30): `src/__tests__/full-cycle.test.tsx`.
- Contrato del esquema de Hechos Extraídos con respuestas LLM grabadas (sin llamar a la API en CI).
- Casos de seguridad: señales de crisis ES/EN.
- Al menos un recorrido E2E en dispositivo/emulador en ambos idiomas. Herramienta E2E aplazada (D4 de `full-cycle-integration-test`, ver "Herramienta E2E: aplazada" en `docs/risks-and-open-questions.md`): recorrido manual en emulador Android + Expo Go con la hora avanzada por `adb`.

## Observabilidad

- Sin telemetría de contenido.
- Eventos anónimos opt-in durante la beta para medir criterios de éxito: `dilema_evaluado`, `decision_comprometida` (clase), `checkin_completado`, `revision_revelada`. Implementado en `beta-anonymous-events` (`src/telemetry`): consentimiento apagado por defecto, sin cola ni reintento; el endpoint (`expo.extra.betaEventsEndpoint`) y el receptor siguen sin fijar, así que hoy no se envía nada.
- Proxy: métricas de latencia, errores y uso de tokens, sin cuerpos de petición.
- Crash reporting con scrubbing de texto de usuario.

## Restricciones

- Privacidad: datos sensibles (salud, finanzas, relaciones). RGPD aplica al proxy aunque no persista.
- No consejo médico, legal ni de inversión; detección de crisis obligatoria.
- Coste por evaluación acotado (dos llamadas LLM como máximo por Dilema evaluado).
