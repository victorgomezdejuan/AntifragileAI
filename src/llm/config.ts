/**
 * LLM proxy configuration in the app (D8 of `llm-facts-prefill`; `llm-explanations`). The proxy
 * URLs are not secrets: they go in `app.json` -> `expo.extra` (no `.env` or `EXPO_PUBLIC_*`).
 * Each proxy handler is exposed on its own route in the adapter (`proxy/README.md`), so each
 * endpoint has its own key: `extractionEndpoint` and `explanationEndpoint`. They are not set today
 * (no proxy is deployed): without a value, the request ends in `not_configured` without network.
 */
import Constants from 'expo-constants';

function readEndpoint(extra: unknown, key: 'extractionEndpoint' | 'explanationEndpoint'): string | null {
  if (typeof extra !== 'object' || extra === null) return null;
  const value = (extra as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** Extraction proxy URL, or `null` if not configured. The client requires `https://`. */
export function getExtractionEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  return readEndpoint(extra, 'extractionEndpoint');
}

/** URL of the proxy's explanations endpoint, or `null` if not configured. The client requires `https://`. */
export function getExplanationEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  return readEndpoint(extra, 'explanationEndpoint');
}
