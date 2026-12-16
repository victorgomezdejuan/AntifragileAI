/**
 * Endpoint for the beta anonymous events (`beta-anonymous-events`, D1): `app.json` ->
 * `expo.extra.betaEventsEndpoint` (not a secret; no `.env` or `EXPO_PUBLIC_*`). It is not set today
 * (no receiver is deployed): without a value, every event ends in `not_configured` without network.
 */
import Constants from 'expo-constants';

/** Event receiver URL, or `null` if not configured. The client requires `https://`. */
export function getBetaEventsEndpoint(extra: unknown = Constants.expoConfig?.extra): string | null {
  if (typeof extra !== 'object' || extra === null) return null;
  const value = (extra as Record<string, unknown>).betaEventsEndpoint;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}
