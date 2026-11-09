# Build Brief — AntifragileAI

## Problema

Las personas toman decisiones vitales (carrera, dinero personal, salud, hábitos, relaciones) optimizando el resultado esperado e ignorando la forma del riesgo: qué ocurre en el peor caso, si la decisión es reversible y cuánto aprenderán si sale mal. Además, al recordar decisiones pasadas reescriben su razonamiento (sesgo de retrospectiva), así que no calibran su confianza ni aprenden de los errores.

## Situación actual

Intuición, listas de pros y contras, conversaciones con terceros (a menudo sin Skin in the Game) o diarios de decisiones en notas sueltas. Ninguno distingue Ventanas de Canicas, exige acotar la pérdida máxima ni oculta el razonamiento original al revisar.

## Usuario objetivo

**Profesional reflexivo**: persona atraída por Taleb, el estoicismo o la toma de decisiones rigurosa, que acepta algo de esfuerzo (declarar supuestos, hacer revisiones) a cambio de decidir mejor. Un único tipo de usuario, sin roles ni compartición en el MVP.

## Objetivos

1. Ayudar a evaluar un Dilema con las cinco heurísticas (Reversibilidad, Barbell, Via Negativa, Lindy, Skin in the Game) y el principio de asimetría: L_max acotada, Upside abierto, evitar la Ruina.
2. Frenar las Ventanas (Pre-mortem, Plan de Contención, L_max obligatorios) y acelerar las Canicas (enfoque de Experimento).
3. Tratar las decisiones como perecederas: Supuestos con Check-in y Validez Fresh / Aging / Stale.
4. Medir la calibración del usuario con Revisiones a Ciegas e Índice de Sobreconfianza.

## No-objetivos

- Dar consejo médico, legal o de inversión concreto. La app estructura el razonamiento; no prescribe.
- Mostrar probabilidades inventadas (P(ruina), "99% de confianza") como si fueran cálculos.
- Barbell a nivel de cartera del usuario (recursos totales de tiempo/dinero/energía).
- Revisiones a 60 y 90 días, R_c, V_a y recalibración automática del rigor del asistente (MVP).
- Cuentas, login, sincronización multi-dispositivo o backup en la nube.
- Decisiones compartidas, de grupo o de pareja.
- Dictado por voz, inferencia automática del decay por LLM, modo claro.
- Gamificación (rachas, puntos, insignias).

## Rebanada MVP

Un ciclo completo de punta a punta, en iOS y Android, en español e inglés:

1. **Plantear** un Dilema en texto libre (con plantillas de arquetipo opcionales).
2. **Extraer**: el LLM propone Hechos Extraídos y Opciones (incluida "no actuar"); el usuario confirma o corrige.
3. **Evaluar**: el Motor Heurístico determinista produce la Evaluación (Ventana/Canica, Perfil de Asimetría, Señales Heurísticas, Avisos) con explicaciones redactadas por el LLM.
4. **Comprometer** una Decisión: Criterio de Éxito, Confianza Inicial, 2–4 Supuestos (≥1 Clave), estructura Barbell opcional. Si es Ventana: gate obligatorio de Pre-mortem + Plan de Contención + L_max y confirmación por pulsación larga.
5. **Seguir**: Check-in periódico de Supuestos por notificación local; Validez derivada; Alerta de Reevaluación al pasar a Stale.
6. **Revisar a ciegas** al día 30: registrar Resultado Real antes de ver el Razonamiento Sellado; después, comparación lado a lado.
7. **Calibrar**: Índice de Sobreconfianza acumulado (marcado como provisional con pocos datos).

Transversal: detección de señales de crisis que interrumpe el flujo y muestra recursos de ayuda; disclaimer en onboarding.

Detalle de entidades y reglas en `docs/domain-model.md`; stack en `docs/technical-discovery.md`; dirección visual en `DESIGN.md`.

## Plan de validación

- **Automático**: tests unitarios del Motor Heurístico (tabla de casos por heurística) y de las transiciones de estado (Dilema, Decisión, Supuesto, Validez); tests de integración del ciclo completo con reloj simulado para alcanzar el día 30; tests de contrato del esquema de Hechos Extraídos con respuestas LLM grabadas; casos de seguridad (señales de crisis ES/EN).
- **Con usuarios**: beta cerrada con 5–10 profesionales reflexivos durante ≥ 6 semanas (para que llegue la revisión del día 30).

## Criterios de éxito

1. El ciclo completo (Dilema → Decisión → Check-in → Revisión a Ciegas → I_s) pasa en tests automatizados con reloj simulado, en ES y EN.
2. Cada usuario beta registra ≥ 3 Decisiones.
3. ≥ 50% de los usuarios beta completa su primera Revisión a Ciegas.
4. Ninguna Ventana puede comprometerse sin Pre-mortem, Plan de Contención y L_max (verificado por test).
5. Ningún contenido de Dilema queda persistido fuera del dispositivo.

## Notas

- El enfoque antifrágil se complementa con: no ergodicidad (evitar la Ruina prima sobre el valor esperado), iatrogenia ("no actuar" como opción explícita), opcionalidad (preferir decisiones que abren opciones) y desconfianza de la falsa precisión.
- Las pantallas de Stitch muestran ejemplos de negocio (B2B SaaS); el producto apunta a decisiones personales. El contenido de los mockups es ilustrativo.
