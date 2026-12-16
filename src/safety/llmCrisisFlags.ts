/**
 * LLM crisis flag, in session memory only (D4 of `crisis-signal-interruption`).
 *
 * When extraction returns `crisisSignal: true`, `dilemmaId -> fingerprint` of the text and Options
 * at that moment is stored; `confirmFacts` rejects the Dilemma while the current fingerprint
 * matches. Editing the text or the Options changes the fingerprint and releases the block. The
 * fingerprint is a hash (not the text) and is never logged or persisted; `deleteAllData` empties
 * the map. After restarting the app the flag is lost (residual risk recorded in
 * `docs/risks-and-open-questions.md`).
 */
import { normalizeForDetection } from './detection';

const flags = new Map<number, string>();

/** Non-cryptographic 53-bit hash (cyrb53): enough to compare fingerprints in memory. */
function hash53(value: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Content fingerprint (Dilemma text and its Options' descriptions, in order). */
export function crisisFingerprint(texts: readonly string[]): string {
  return hash53(texts.map(normalizeForDetection).join('\u0000'));
}

/** Marks a Dilemma as flagged by the LLM for that fingerprint (replaces the previous one). */
export function flagLlmCrisis(dilemmaId: number, fingerprint: string): void {
  flags.set(dilemmaId, fingerprint);
}

/** `true` if the LLM flagged this Dilemma with exactly this fingerprint in the current session. */
export function isLlmCrisisFlagged(dilemmaId: number, fingerprint: string): boolean {
  return flags.get(dilemmaId) === fingerprint;
}

/** Clears all flags (in-memory state step of `deleteAllData`). */
export function clearLlmCrisisFlags(): void {
  flags.clear();
}
