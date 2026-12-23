/**
 * Proxy test doubles (Jest only): hand-recorded Messages API responses and a fake `fetch`.
 * No test uses the real network or a real API key (`'test-key'`).
 */
import fs from 'fs';
import path from 'path';

import type { ProxyFetch } from '../anthropic';
import type { DailyCap } from '../dailyCap';
import type { ProxyRequest } from '../handler';
import type { ProxyLogEvent, ProxyLogger } from '../logger';
import { createTokenAuthority } from '../worker/tokenAuthority';

const FIXTURES_DIR = path.join(__dirname, '..', '__tests__', 'fixtures');

/** Raw content of a fixture (`.json` or `.txt`). */
export const fixtureText = (name: string): string => fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8');

export const fixtureJson = (name: string): Record<string, unknown> => JSON.parse(fixtureText(name));

/** Tool `input` in a valid fixture. */
export const fixtureToolInput = (name: string): unknown => {
  const content = fixtureJson(name).content as { type: string; input?: unknown }[];
  return content.find((block) => block.type === 'tool_use')?.input;
};

export interface FakeFetchCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Fake `fetch` that always responds with `status` and `body` and records the calls. */
export function fakeFetch(status: number, body: string): ProxyFetch & { calls: FakeFetchCall[] } {
  const calls: FakeFetchCall[] = [];
  const fn = (async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { status, text: async () => body };
  }) as ProxyFetch & { calls: FakeFetchCall[] };
  fn.calls = calls;
  return fn;
}

/** Response of the crisis check (`/v1/decisions`) with this probability of a crisis. */
export const decisionText = (crisis: unknown): string =>
  JSON.stringify({ answers: { crisis: { probabilities: { crisis } } } });

/** One `fetch` per provider endpoint, and the paths called in order. */
export function fakeProvider(decisions: ProxyFetch, messages: ProxyFetch): ProxyFetch & { paths: string[] } {
  const paths: string[] = [];
  const fn = ((url, init) => {
    paths.push(new URL(url).pathname);
    return (url.endsWith('/v1/decisions') ? decisions : messages)(url, init);
  }) as ProxyFetch & { paths: string[] };
  fn.paths = paths;
  return fn;
}

/** `fetch` that never resolves (for the timeout). */
export const hangingFetch: ProxyFetch = () => new Promise(() => undefined);

export function memoryLogger(): ProxyLogger & { events: ProxyLogEvent[] } {
  const events: ProxyLogEvent[] = [];
  return { events, log: (event) => events.push(event) };
}

export const TEST_SIGNING_KEY = 'test-signing-key-0123456789-0123456789';
/** A new token under `TEST_SIGNING_KEY`, issued far in the future: valid at any clock the tests use. */
export const issueTestToken = (): string =>
  createTokenAuthority(TEST_SIGNING_KEY, () => Date.UTC(2099, 0, 1))!.issue();
export const TEST_TOKEN = issueTestToken();
/** What `verifyToken` and `dailyCap` have no default for: real verification, and a cap never reached. */
export const TEST_GUARDS = {
  verifyToken: createTokenAuthority(TEST_SIGNING_KEY, () => 0)!.verify,
  dailyCap: { reserve: () => ({ allowed: true }) } as DailyCap,
};
export const TEST_ENV = { ANTHROPIC_API_KEY: 'test-key' } as const;
/** Custom provider with the crisis check configured. */
export const TEST_CHECK_ENV = {
  ANTHROPIC_BASE_URL: 'https://provider.example.test',
  ANTHROPIC_AUTH_TOKEN: 'test-token',
  ANTHROPIC_MODEL: 'chat',
  CRISIS_CHECK_MODEL: 'jev',
} as const;
export const DILEMMA_TEXT_ES =
  'Llevo ocho años en la consultora y quiero dejarlo para abrir una cafetería con mi socia Marta en Lavapiés.';
export const DILEMMA_TEXT_EN = 'We are thinking of moving the family from Manchester to Lisbon for a remote job.';

export function proxyRequest(overrides: Partial<ProxyRequest> & { json?: unknown } = {}): ProxyRequest {
  const { json, ...rest } = overrides;
  return {
    method: 'POST',
    headers: { authorization: `Bearer ${TEST_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(json ?? { language: 'es', text: DILEMMA_TEXT_ES, options: ['Abrir la cafetería'] }),
    clientIp: '203.0.113.7',
    ...rest,
  };
}

/** Sample explanation request (`llm-explanations`): Warning and Signal on o1, by-doubt Signal on o2. */
export function explanationRequestJson(language: 'es' | 'en' = 'es') {
  return {
    language,
    text: language === 'es' ? DILEMMA_TEXT_ES : DILEMMA_TEXT_EN,
    options: [
      {
        key: 'o1',
        description: language === 'es' ? 'Abrir la cafetería' : 'Move to Lisbon',
        isStatusQuo: false,
        class: 'ventana',
        profile: 'concave',
      },
      {
        key: 'o2',
        description: language === 'es' ? 'Seguir como ahora' : 'Stay as we are',
        isStatusQuo: true,
        class: 'canica',
        profile: 'linear',
      },
    ],
    items: [
      { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
      { id: 'signal:o1:via_negativa', kind: 'signal', option: 'o1', code: 'via_negativa', byDoubt: false },
      { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: true },
    ],
  };
}
