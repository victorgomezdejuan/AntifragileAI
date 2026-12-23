/**
 * Keyed hash of the rate-limit identifiers (token, IP): the store never receives them raw. With
 * `tokenAuthority.ts`, the only files in `proxy/` that use `node:crypto` (Web Crypto is asynchronous
 * and does not fit `RateLimiter.hit()`). An HMAC of an IP is pseudonymous, not anonymous; rotating
 * the secret makes old rows unlinkable.
 */
import { createHmac } from 'node:crypto';

export const MIN_HMAC_KEY_LENGTH = 32;

export type KeyHasher = (scope: string, key: string) => string;

/** Hasher for `RATE_LIMIT_HMAC_KEY`, or `undefined` if it is missing or too short (fail closed). */
export function createKeyHasher(secret: unknown): KeyHasher | undefined {
  const hmacKey = typeof secret === 'string' ? secret.trim() : '';
  if (hmacKey.length < MIN_HMAC_KEY_LENGTH) return undefined;
  return (scope, key) => createHmac('sha256', hmacKey).update(`${scope}|${key}`).digest('hex');
}
