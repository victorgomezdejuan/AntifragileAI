/**
 * Flag de crisis del LLM, solo en memoria de sesión (D4 de `crisis-signal-interruption`).
 *
 * Cuando la extracción devuelve `crisisSignal: true` se guarda `dilemmaId -> huella` del texto y las
 * Opciones de ese momento; `confirmFacts` rechaza el Dilema mientras la huella actual coincida.
 * Editar el texto o las Opciones cambia la huella y libera el bloqueo. La huella es un hash (no el
 * texto) y nunca se registra ni se persiste; `deleteAllData` vacía el mapa. Tras reiniciar la app el
 * flag se pierde (riesgo residual registrado en `docs/risks-and-open-questions.md`).
 */
import { normalizeForDetection } from './detection';

const flags = new Map<number, string>();

/** Hash no criptográfico de 53 bits (cyrb53): basta para comparar huellas en memoria. */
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

/** Huella del contenido (texto del Dilema y descripciones de sus Opciones, en orden). */
export function crisisFingerprint(texts: readonly string[]): string {
  return hash53(texts.map(normalizeForDetection).join('\u0000'));
}

/** Marca un Dilema como señalado por el LLM para esa huella (sustituye la anterior). */
export function flagLlmCrisis(dilemmaId: number, fingerprint: string): void {
  flags.set(dilemmaId, fingerprint);
}

/** `true` si el LLM señaló este Dilema con exactamente esta huella en la sesión actual. */
export function isLlmCrisisFlagged(dilemmaId: number, fingerprint: string): boolean {
  return flags.get(dilemmaId) === fingerprint;
}

/** Vacía todos los flags (paso de estado en memoria de `deleteAllData`). */
export function clearLlmCrisisFlags(): void {
  flags.clear();
}
