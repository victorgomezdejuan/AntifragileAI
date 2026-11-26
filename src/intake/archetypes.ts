/**
 * Arquetipos de Dilema: etiqueta opcional que solo sirve para insertar una plantilla inicial en el
 * editor. Se guarda en `dilemma.archetype`; el Motor Heurístico nunca la lee.
 */
export const ARCHETYPES = ['career', 'money', 'housing', 'relationships', 'learning'] as const;

export type Archetype = (typeof ARCHETYPES)[number];

export function isArchetype(value: unknown): value is Archetype {
  return typeof value === 'string' && (ARCHETYPES as readonly string[]).includes(value);
}
