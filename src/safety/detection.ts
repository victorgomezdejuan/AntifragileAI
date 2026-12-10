/**
 * Detección local de Señales de crisis (D1, D7, D8 de `crisis-signal-interruption`). Pura,
 * determinista y sin red: funciona sin conexión. Devuelve solo códigos de categoría o un booleano,
 * nunca el fragmento detectado; no registra nada.
 */
import { CRISIS_CATEGORIES, CRISIS_PATTERN_SETS, type CrisisCategory } from './crisisPatterns';

/**
 * Texto comparable: minúsculas, sin diacríticos (NFD), todo lo que no es letra -> espacio y espacios
 * colapsados. "¡Quitarme LA VIDA!" -> "quitarme la vida"; "can't" -> "can t".
 */
export function normalizeForDetection(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
}

/** Categorías detectadas en cualquiera de los textos (orden de `CRISIS_CATEGORIES`, sin repetir). */
export function detectCrisisCategories(texts: readonly string[]): CrisisCategory[] {
  const normalized = texts.map(normalizeForDetection).filter((text) => text.length > 0);
  if (normalized.length === 0) return [];
  return CRISIS_CATEGORIES.filter((category) =>
    CRISIS_PATTERN_SETS.some((set) => set[category].some((pattern) => normalized.some((text) => pattern.test(text)))),
  );
}

/** `true` si algún texto contiene una Señal de crisis (patrones ES y EN, siempre ambos). */
export function hasCrisisSignal(texts: readonly string[]): boolean {
  return detectCrisisCategories(texts).length > 0;
}
