/**
 * Endpoint de los eventos anónimos de la beta (`beta-anonymous-events`, D1): `app.json` ->
 * `expo.extra.betaEventsEndpoint` (no es un secreto; sin `.env` ni `EXPO_PUBLIC_*`). Hoy no se fija
 * (no hay receptor desplegado): sin valor, cada evento acaba en `not_configured` sin red.
 */
import Constants from 'expo-constants';

/** URL del receptor de eventos o `null` si no está configurada. El cliente exige `https://`. */
export function getBetaEventsEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  if (typeof extra !== 'object' || extra === null) return null;
  const value = (extra as Record<string, unknown>).betaEventsEndpoint;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}
