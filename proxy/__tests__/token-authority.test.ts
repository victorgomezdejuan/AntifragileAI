// proxy-abuse-hardening, D2: the token format, its signature and its expiry.
import { createHmac } from 'node:crypto';

import { ISSUED_TOKEN_PATTERN } from '../../src/llm/extraction/contract';
import { createTokenAuthority, TOKEN_LIFETIME_MS } from '../worker/tokenAuthority';

const KEY = 'signing-key-0123456789-0123456789';
const NOW = 1_700_000_000_000;

describe('token authority', () => {
  let clock = NOW;
  const authority = (key: unknown = KEY) => createTokenAuthority(key, () => clock)!;
  beforeEach(() => {
    clock = NOW;
  });

  it('issues distinct tokens in the shared format, with the expiry and the HMAC in clear', () => {
    const token = authority().issue();
    expect(token).toMatch(ISSUED_TOKEN_PATTERN);
    expect(token).toHaveLength(107);
    expect(parseInt(token.slice(3, 11), 16)).toBe((NOW + TOKEN_LIFETIME_MS) / 1000);
    const signature = createHmac('sha256', KEY).update(`installation-token|${token.slice(0, 43)}`).digest('hex');
    expect(token.slice(43)).toBe(signature);
    expect(authority().issue()).not.toBe(token);
  });

  it('matches the pattern of the previous proxy: a rollback accepts it', () => {
    expect(authority().issue()).toMatch(/^[A-Za-z0-9_-]{22,128}$/);
  });

  it('is valid for 30 days, up to but not including the expiry', () => {
    const token = authority().issue();
    expect(authority().verify(token)).toBe(true);
    clock = NOW + TOKEN_LIFETIME_MS - 1;
    expect(authority().verify(token)).toBe(true);
    clock += 1;
    expect(authority().verify(token)).toBe(false);
  });

  it('rejects a change in any position, including a later expiry', () => {
    const token = authority().issue();
    for (let i = 3; i < token.length; i += 1) {
      const changed = token.slice(0, i) + (token[i] === 'a' ? 'b' : 'a') + token.slice(i + 1);
      expect(authority().verify(changed)).toBe(false);
    }
  });

  it('has a single spelling: uppercase hex, spaces and other shapes are rejected', () => {
    const token = authority().issue();
    const upper = `p1_${token.slice(3).toUpperCase()}`;
    const upperId = token.slice(0, 11) + token.slice(11, 43).toUpperCase() + token.slice(43);
    // An uppercase form that carries its own valid signature must not pass either.
    const unsigned = upper.slice(0, 43);
    const resigned = unsigned + createHmac('sha256', KEY).update(`installation-token|${unsigned}`).digest('hex');
    for (const other of [upper, upperId, resigned, ` ${token}`, `${token}\n`, `${token}0`, token.slice(0, -1), '', 'p1_']) {
      expect(authority().verify(other)).toBe(false);
    }
  });

  it('rejects tokens of another key: rotating it revokes them all', () => {
    const token = authority().issue();
    expect(authority(`${KEY}x`).verify(token)).toBe(false);
  });

  it.each([undefined, null, 42, '', 'x'.repeat(31), `${'x'.repeat(31)}   `])('key %p: no authority', (key) => {
    expect(createTokenAuthority(key, () => clock)).toBeUndefined();
  });
});
