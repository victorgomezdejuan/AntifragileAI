/**
 * Local crisis signal detection (D1, D7, D8 of `crisis-signal-interruption`). Pure, deterministic
 * and network-free: it works offline. It only returns category codes or a boolean, never the
 * detected fragment; it logs nothing.
 */
import { CRISIS_CATEGORIES, CRISIS_PATTERN_SETS, type CrisisCategory } from './crisisPatterns';

/**
 * Comparable text: lowercase, no diacritics (NFD), everything that is not a letter -> space, and
 * collapsed spaces. "¡Quitarme LA VIDA!" -> "quitarme la vida"; "can't" -> "can t".
 */
export function normalizeForDetection(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
}

/** Categories detected in any of the texts (`CRISIS_CATEGORIES` order, no repeats). */
export function detectCrisisCategories(texts: readonly string[]): CrisisCategory[] {
  const normalized = texts.map(normalizeForDetection).filter((text) => text.length > 0);
  if (normalized.length === 0) return [];
  return CRISIS_CATEGORIES.filter((category) =>
    CRISIS_PATTERN_SETS.some((set) => set[category].some((pattern) => normalized.some((text) => pattern.test(text)))),
  );
}

/** `true` if any text contains a crisis signal (ES and EN patterns, always both). */
export function hasCrisisSignal(texts: readonly string[]): boolean {
  return detectCrisisCategories(texts).length > 0;
}
