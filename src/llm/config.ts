/**
 * Configuración de la extracción LLM en la app (D8 de `llm-facts-prefill`). La URL del proxy no es
 * un secreto: va en `app.json` -> `expo.extra.extractionEndpoint` (sin `.env` ni `EXPO_PUBLIC_*`).
 * Hoy no se fija (no hay proxy desplegado): sin valor, la petición acaba en `not_configured`.
 */
import Constants from 'expo-constants';

/** URL del proxy de extracción o `null` si no está configurada. El cliente exige `https://`. */
export function getExtractionEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  if (typeof extra !== 'object' || extra === null) return null;
  const value = (extra as { extractionEndpoint?: unknown }).extractionEndpoint;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}
