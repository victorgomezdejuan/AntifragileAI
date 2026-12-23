/**
 * Issues and verifies the installation tokens. Stateless: nothing is stored per installation.
 *
 * Format (`ISSUED_TOKEN_PATTERN`): `p1_` + expiry (8 hex, epoch seconds) + random id (32 hex) +
 * HMAC-SHA256 (64 hex) of everything before it. Lowercase hex only, so a token has one spelling and an
 * altered one cannot open a new rate-limit bucket. Rotating `TOKEN_SIGNING_KEY` revokes every token.
 *
 * With `keyHash.ts`, the only files in `proxy/` that use `node:crypto`.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { ISSUED_TOKEN_PATTERN } from '../../src/llm/extraction/contract';

export const MIN_SIGNING_KEY_LENGTH = 32;
export const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const PREFIX = 'p1_';
const EXPIRY_LENGTH = 8;
const SIGNATURE_LENGTH = 64;

export interface TokenAuthority {
  issue(): string;
  /** `false` for any token not issued with this key, altered or expired. */
  verify(token: string): boolean;
}

/** Authority for `TOKEN_SIGNING_KEY`, or `undefined` if it is missing or too short (fail closed). */
export function createTokenAuthority(secret: unknown, now: () => number): TokenAuthority | undefined {
  const signingKey = typeof secret === 'string' ? secret.trim() : '';
  if (signingKey.length < MIN_SIGNING_KEY_LENGTH) return undefined;
  const sign = (unsigned: string) =>
    createHmac('sha256', signingKey).update(`installation-token|${unsigned}`).digest('hex');
  return {
    issue() {
      const expiry = Math.floor((now() + TOKEN_LIFETIME_MS) / 1000);
      const unsigned = `${PREFIX}${expiry.toString(16).padStart(EXPIRY_LENGTH, '0')}${randomBytes(16).toString('hex')}`;
      return unsigned + sign(unsigned);
    },
    verify(token) {
      if (!ISSUED_TOKEN_PATTERN.test(token)) return false;
      const unsigned = token.slice(0, -SIGNATURE_LENGTH);
      const signature = token.slice(-SIGNATURE_LENGTH);
      if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(unsigned)))) return false;
      const expiry = parseInt(token.slice(PREFIX.length, PREFIX.length + EXPIRY_LENGTH), 16);
      return now() < expiry * 1000;
    },
  };
}
