---
name: AntifragileAI
description: Asistente de decisiones estoico y analítico. Oscuro mate, superficies tonales, color reservado a la semántica del riesgo.
designAssets:
  sourceOfTruth:
    - path: docs/design/source/stitch/stitch-design-system.md
      role: Sistema de diseño original de Stitch (tokens en front matter)
    - path: docs/design/source/stitch/1_decision_intake.png
      role: Intake del Dilema y clasificación heurística
    - path: docs/design/source/stitch/2_convexity_debiasing_lab.png
      role: Evaluación en profundidad (Pre-mortem, Via Negativa, Barbell, horizonte de revisión)
    - path: docs/design/source/stitch/3_active_decisions_dashboard.png
      role: Decisiones activas y Validez
    - path: docs/design/source/stitch/4_blind_retrospective_audit.png
      role: Revisión a Ciegas e Índice de Sobreconfianza
  generatedConcepts: []
colors:
  background: "#10141a"
  surface: "#10141a"
  surface-container-lowest: "#0a0e14"
  surface-container-low: "#181c22"
  surface-container: "#1c2026"
  surface-container-high: "#262a31"
  surface-container-highest: "#31353c"
  on-surface: "#dfe2eb"
  on-surface-variant: "#bbcabf"
  outline: "#86948a"
  outline-variant: "#3c4a42"
  primary: "#4edea3"
  on-primary: "#003824"
  primary-container: "#10b981"
  secondary: "#ffb95f"
  on-secondary: "#472a00"
  secondary-container: "#ee9800"
  tertiary: "#ffb3ad"
  on-tertiary: "#68000a"
  tertiary-container: "#ff7a73"
  error: "#ffb4ab"
  error-container: "#93000a"
  hairline: "rgba(255,255,255,0.08)"
  hairline-strong: "rgba(255,255,255,0.15)"
semantic:
  convex: "{colors.primary}"        # Canica, convexidad, Fresh, acción principal
  heuristic: "{colors.secondary}"   # Señales Heurísticas, Barbell, Aging
  ruin: "{colors.tertiary}"         # Ventana, Ruina, concavidad, Stale
typography:
  display:      { fontFamily: Inter, fontSize: 34px, fontWeight: 700, lineHeight: 40px, letterSpacing: -0.025em }
  headline-lg:  { fontFamily: Inter, fontSize: 22px, fontWeight: 600, lineHeight: 28px, letterSpacing: -0.015em }
  headline-md:  { fontFamily: Inter, fontSize: 20px, fontWeight: 600, lineHeight: 26px, letterSpacing: -0.015em }
  headline-sm:  { fontFamily: Inter, fontSize: 17px, fontWeight: 600, lineHeight: 22px, letterSpacing: -0.01em }
  body-lg:      { fontFamily: Inter, fontSize: 16px, fontWeight: 400, lineHeight: 24px }
  body-md:      { fontFamily: Inter, fontSize: 14px, fontWeight: 400, lineHeight: 20px }
  body-sm:      { fontFamily: Inter, fontSize: 12px, fontWeight: 400, lineHeight: 16px }
  label-lg:     { fontFamily: JetBrains Mono, fontSize: 13px, fontWeight: 500, lineHeight: 16px, letterSpacing: 0.02em }
  label-md:     { fontFamily: JetBrains Mono, fontSize: 11px, fontWeight: 500, lineHeight: 14px, letterSpacing: 0.04em }
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  screen-margin: 16px
components:
  button-primary:   { backgroundColor: "{colors.primary}", textColor: "{colors.on-primary}", rounded: "{rounded.DEFAULT}" }
  button-ventana:   { backgroundColor: "{colors.surface}", borderColor: "{colors.tertiary}", textColor: "{colors.tertiary}", rounded: "{rounded.DEFAULT}", confirm: long-press-1200ms }
  button-ghost:     { backgroundColor: transparent, borderColor: "{colors.outline-variant}", textColor: "{colors.on-surface}", rounded: "{rounded.DEFAULT}" }
  card:             { backgroundColor: "{colors.surface-container}", borderColor: "{colors.hairline}", rounded: "{rounded.lg}" }
  chip:             { fontStyle: "{typography.label-md}", rounded: "{rounded.full}", fill: "color @ 12%", stroke: "color @ 25%" }
---

# Design Direction

## Overview

Sensación estoica, analítica y precisa. Sin ruido, sin gamificación. El color no decora: codifica el riesgo. Base visual: paquete de Stitch en `docs/design/source/stitch/`.

## Existing Design Assets

- **Paquete Stitch** (`docs/design/source/stitch/`): sistema de diseño + 4 pantallas (PNG + HTML de referencia).
- **Autoridad: fuente de verdad visual.** Tokens, tipografía, formas, componentes y semántica de color son vinculantes.
- **Contenido y features de las pantallas: ilustrativos.** Los ejemplos son de negocio (B2B SaaS); el producto trata decisiones personales. Las features fuera del MVP (dictado por voz, revisiones 60/90, R_c, pestaña Convexity, "Live model", semillas, payload cifrado) no se implementan.
- **Conflicto de tokens resuelto**: la prosa de Stitch cita hex tipo GitHub (`#0D1117`, `#10B981`, `#EF4444`), pero las pantallas usan los tokens del front matter (`#10141a`, `#4edea3`, `#ffb3ad`). **Mandan los tokens del front matter**, recogidos arriba.

## Product Feel

Cuaderno de un estratega: tranquilo, denso pero legible, números en monoespaciada. Transmite disciplina, no urgencia. Las notificaciones son pocas y sobrias.

## Colors

- **Esmeralda (`primary`)**: convexidad, Canica, Experimento, Fresh, acción principal.
- **Ámbar (`secondary`)**: Señales Heurísticas (Barbell, Via Negativa, Lindy, Skin in the Game), Aging, avisos no críticos.
- **Coral (`tertiary`)**: Ventana, Ruina, perfil cóncavo, Stale, acciones irreversibles.
- Neutros: escalera tonal `surface-container-*`; bordes hairline. Nunca negro puro.
- El color nunca es la única señal: siempre acompañado de etiqueta o icono.

## Typography

- **Inter** para UI y prosa; titulares con tracking negativo.
- **JetBrains Mono** para etiquetas cuantitativas y chips (`L_MAX: 12 MESES`, `CONFIANZA 85%`, `BARBELL 90/10`), con `tabular-nums`.
- Tamaño mínimo 11px (se descarta el `label-sm` de 9px de Stitch por legibilidad). Soportar Dynamic Type / escala de fuente del sistema.

## Layout

- Mobile-first, una columna, margen lateral 16px, separación entre tarjetas 12–16px, rejilla 4/8px.
- Navegación inferior de 4 pestañas: **Intake**, **Activas**, **Revisión**, **Calibración** (sustituye a "Convexity"; en MVP muestra solo I_s; el historial queda diferido).
- Acción principal anclada abajo, alcanzable con el pulgar.
- Tablet: fuera de alcance MVP (la app debe funcionar, sin layout específico).

## Shapes

Botones e inputs 8px; tarjetas 16px; chips y badges en píldora; barras de progreso planas.

## Components

- **Tarjeta de Decisión**: banda lateral de 3px con el color de su clase (esmeralda Canica / coral Ventana) y chip de Validez (Fresh/Aging/Stale).
- **Selector Ventana/Canica**: segmentado; muestra la clase calculada por el Motor y su porqué. El usuario no lo cambia directamente: corrige los Hechos.
- **Chips de Señal Heurística**: ámbar, monoespaciados, con explicación al pulsar.
- **Barra Barbell**: segmentada 90/10 (neutro / esmeralda).
- **Mini-curva de asimetría**: SVG esquemático (cóncavo/lineal/convexo) sin ejes numéricos inventados.
- **Botón Ventana**: borde coral, confirmación por pulsación larga de 1,2 s.
- **Escudo anti-retrospectiva**: bloque que oculta el Razonamiento Sellado hasta registrar el Resultado Real.
- **Indicador de I_s**: brecha confianza vs cumplimiento, n de revisiones y etiqueta "provisional" si n < 5. En el MVP (`overconfidence-index`, D6) se dibuja sin dependencias nuevas: cifra de I_s con signo en JetBrains Mono ("+14 puntos", nunca `%`) y dos barras planas "N de 100" (Confianza media en `on-surface-variant`, Cumplimiento medio en `primary`) sobre una pista `surface-container-high`; sin coral ni ámbar. El anillo (requiere `react-native-svg`) queda diferido.

## Core Screens

| Pantalla MVP | Referencia Stitch | Ajustes respecto al mockup |
| --- | --- | --- |
| Intake del Dilema + confirmación de Hechos + Evaluación | `1_decision_intake.png` | Sin dictado por voz ni "% Conf" del sistema; añadir formulario de Hechos Extraídos editable y Opción "no actuar". |
| Compromiso (gate Ventana, Barbell, Supuestos, Criterio, Confianza) | `2_convexity_debiasing_lab.png` | Horizonte fijo a 30 días; sin "P(Survival)"; añadir lista de Supuestos con peso Clave/Secundario. |
| Decisiones activas + Check-in | `3_active_decisions_dashboard.png` | Sin R_c ni P(RUIN); mostrar Check-ins y Revisiones pendientes; acciones de Reevaluación en Stale. |
| Revisión a Ciegas + I_s | `4_blind_retrospective_audit.png` | Cumplimiento cumplido/parcial/no cumplido; sin hashes ni "archivos" decorativos. |
| Onboarding + disclaimer | — | Pantalla breve: qué hace y qué no hace la app; idioma. |
| Interrupción por crisis | — | Pantalla calmada, sin colores de alarma agresivos, con recursos de ayuda por idioma/país. |

## Responsive Baseline

Optimizado para 360–430 px de ancho. Textos en ES suelen ser ~20–30% más largos que en EN: ningún componente puede depender de longitud fija (evitar truncados como los de los mockups).

## Accessibility Baseline

- Contraste WCAG AA para texto sobre todas las superficies.
- Objetivos táctiles ≥ 44×44 pt.
- Etiquetas de accesibilidad en ambos idiomas; estados comunicados sin depender del color.
- Respetar "reducir movimiento" (sin brillos animados) y escala de fuente del sistema.
- La pulsación larga del botón Ventana tiene alternativa accesible (confirmación explícita en diálogo).

## Do's and Don'ts

- **Do**: mostrar solo números declarados por el usuario o derivados de sus registros (L_max, Confianza, I_s con n).
- **Do**: explicar cada Señal Heurística en lenguaje llano con el término de Taleb como etiqueta.
- **Don't**: inventar probabilidades (P(ruina), P(survival), "% Conf" del motor), versiones de modelo, semillas o hashes decorativos.
- **Don't**: usar coral fuera de Ventana/Ruina/Stale, ni esmeralda para algo que no sea convexo/positivo.
- **Don't**: gamificación, rachas, confeti.
- **Don't**: avatares ni imágenes de personas reales.

## Open Design Questions

- Icono y logotipo definitivos (los mockups usan un placeholder roto).
- Ilustración/estado vacío de "Activas" y "Calibración" sin datos.
