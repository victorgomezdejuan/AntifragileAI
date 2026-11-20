# Risks and Open Questions

## Blocking Next Phase

Ninguna. El descubrimiento basta para derivar el harness y las primeras features.

## Implementation-Time Questions

- **Modelo LLM**: qué modelo Claude usar para extracción (prioridad: fiabilidad del JSON y coste) y para redacción. Recomendación: empezar con un único modelo y medir.
- **Plataforma del proxy**: cualquier serverless con secretos gestionados; elegir por coste y región (UE preferible por RGPD).
- **Umbrales del Motor**: qué es "coste de reversión alto" o "L_max no pequeña" para Barbell. Posición inicial: categorías declaradas por el usuario (bajo/medio/alto), no cifras.
- **Frecuencia de Check-in**: posición inicial 14 días; validar en beta si es molesta.
- **Recursos de crisis por país**: lista mínima ES (España/LatAm) y EN (EE. UU./Reino Unido) con fallback internacional.
- **Exportación local** (JSON) como mitigación de pérdida de datos: decidir si entra en MVP.
- **Herramienta E2E**: Maestro u otra compatible con Expo.

## Decided

- **Idioma por defecto** (`i18n-es-en`, 2026-11-20): primer `es`/`en` en la lista de idiomas del sistema; si no hay ninguno, **inglés** (`fallbackLng: 'en'`). El usuario puede fijar ES/EN o volver a "Idioma del sistema" en Ajustes.
- **Preferencias de UI fuera de SQLite** (`i18n-es-en`): la preferencia de idioma vive en AsyncStorage (`antifragile.languagePreference`), separada del fichero SQLite de `local-db-schema`. Si se quiere moverla a SQLite, migrar leyendo esa clave. `delete-all-data` debe borrarla.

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

## Research Tasks

- Política de retención y uso para entrenamiento de datos en la Anthropic API; requisitos RGPD para un proxy sin persistencia.
- Requisitos de App Store / Google Play para apps de bienestar con IA y detección de crisis.
- Validar con 2–3 usuarios objetivo el flujo de confirmación de Hechos antes de construir la Revisión a Ciegas.
