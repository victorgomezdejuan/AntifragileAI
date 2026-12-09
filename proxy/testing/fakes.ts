/**
 * Dobles de prueba del proxy (solo Jest): respuestas grabadas a mano de la Messages API y un
 * `fetch` falso. Ningún test usa red real ni una API key real (`'test-key'`).
 */
import fs from 'fs';
import path from 'path';

import type { ProxyFetch } from '../anthropic';
import type { ProxyRequest } from '../handler';
import type { ProxyLogEvent, ProxyLogger } from '../logger';

const FIXTURES_DIR = path.join(__dirname, '..', '__tests__', 'fixtures');

/** Contenido en bruto de una fixture (`.json` o `.txt`). */
export const fixtureText = (name: string): string => fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8');

export const fixtureJson = (name: string): Record<string, unknown> => JSON.parse(fixtureText(name));

/** `input` de la herramienta en una fixture válida. */
export const fixtureToolInput = (name: string): unknown => {
  const content = fixtureJson(name).content as { type: string; input?: unknown }[];
  return content.find((block) => block.type === 'tool_use')?.input;
};

export interface FakeFetchCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** `fetch` falso que responde siempre con `status` y `body` y registra las llamadas. */
export function fakeFetch(status: number, body: string): ProxyFetch & { calls: FakeFetchCall[] } {
  const calls: FakeFetchCall[] = [];
  const fn = (async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { status, text: async () => body };
  }) as ProxyFetch & { calls: FakeFetchCall[] };
  fn.calls = calls;
  return fn;
}

/** `fetch` que nunca resuelve (para el timeout). */
export const hangingFetch: ProxyFetch = () => new Promise(() => undefined);

export function memoryLogger(): ProxyLogger & { events: ProxyLogEvent[] } {
  const events: ProxyLogEvent[] = [];
  return { events, log: (event) => events.push(event) };
}

export const TEST_TOKEN = 'install_token_ABCDEFGHIJKLMNOP_0123';
export const TEST_ENV = { ANTHROPIC_API_KEY: 'test-key' } as const;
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

/** Petición de explicación de ejemplo (`llm-explanations`): Aviso y Señal en o1, Señal por duda en o2. */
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
