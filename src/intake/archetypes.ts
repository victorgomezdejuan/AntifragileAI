/**
 * Dilemma archetypes: an optional label whose only purpose is to insert a starting template into the
 * editor. Stored in `dilemma.archetype`; the Heuristic Engine never reads it.
 */
export const ARCHETYPES = ['career', 'money', 'housing', 'relationships', 'learning'] as const;

export type Archetype = (typeof ARCHETYPES)[number];

export function isArchetype(value: unknown): value is Archetype {
  return typeof value === 'string' && (ARCHETYPES as readonly string[]).includes(value);
}
