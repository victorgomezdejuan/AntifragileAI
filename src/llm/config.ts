/**
 * Configuración del proxy LLM en la app (D8 de `llm-facts-prefill`; `llm-explanations`). Las URL
 * del proxy no son secretos: van en `app.json` -> `expo.extra` (sin `.env` ni `EXPO_PUBLIC_*`).
 * Cada handler del proxy se expone con su propia ruta en el adaptador (`proxy/README.md`), así que
 * cada endpoint tiene su clave: `extractionEndpoint` y `explanationEndpoint`. Hoy no se fijan (no
 * hay proxy desplegado): sin valor, la petición acaba en `not_configured` sin red.
 */
import Constants from 'expo-constants';

function readEndpoint(extra: unknown, key: 'extractionEndpoint' | 'explanationEndpoint'): string | null {
  if (typeof extra !== 'object' || extra === null) return null;
  const value = (extra as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/** URL del proxy de extracción o `null` si no está configurada. El cliente exige `https://`. */
export function getExtractionEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  return readEndpoint(extra, 'extractionEndpoint');
}

/** URL del endpoint de explicaciones del proxy o `null` si no está configurada. El cliente exige `https://`. */
export function getExplanationEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  return readEndpoint(extra, 'explanationEndpoint');
}
