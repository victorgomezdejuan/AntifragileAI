/**
 * Content fingerprint for the LLM crisis flag (`crisis-signal-interruption` D4, persisted by
 * `persist-llm-crisis-flag`). Pure: a 53-bit hash of the normalized Dilemma text and its Options'
 * descriptions, in order. The hash (never the text) is what `src/db` stores in `llm_crisis_flag`;
 * `src/intake` writes and reads it, `src/decision` reads it. Editing the text or the Options changes
 * the fingerprint. This module keeps no state.
 */
import { normalizeForDetection } from './detection';

/** Non-cryptographic 53-bit hash (cyrb53): enough to compare content fingerprints. */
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
