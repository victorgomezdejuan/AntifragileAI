// llm-proxy-deployment: the production entry (`worker/index.ts`), end to end with the global `fetch`
// replaced by a double, and the Wrangler configurations.
import fs from 'fs';
import path from 'path';
import ts from 'typescript';

import { readDailyCallCap, readProxyConfig } from '../config';
import { createFakeObjectStorage } from '../testing/fakeObjectStorage';
import { DILEMMA_TEXT_ES, fixtureText, TEST_SIGNING_KEY, TEST_TOKEN } from '../testing/fakes';
import worker, { LlmProxyObject } from '../worker';
import type { ObjectNamespace, WorkerEnv } from '../worker/platform';

const PROXY_DIR = path.resolve(__dirname, '..');

function readConfig(file: string) {
  const { config, error } = ts.parseConfigFileTextToJson(file, fs.readFileSync(path.join(PROXY_DIR, file), 'utf8'));
  expect(error).toBeUndefined();
  return config;
}

describe('production entry', () => {
  it('Worker -> EU object -> provider, without following redirects', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(fixtureText('valid-es.json'), { status: 200 }));
    try {
      const jurisdictions: string[] = [];
      const env: Record<string, unknown> = {
        ANTHROPIC_BASE_URL: 'https://provider.example.test',
        ANTHROPIC_MODEL: 'chat',
        ANTHROPIC_AUTH_TOKEN: 'test-token',
        RATE_LIMIT_HMAC_KEY: 'test-hmac-key-0123456789-0123456789',
        TOKEN_SIGNING_KEY: TEST_SIGNING_KEY,
        DAILY_CALL_CAP: '200',
      };
      const object = new LlmProxyObject({ storage: createFakeObjectStorage() }, env as WorkerEnv);
      const namespace: ObjectNamespace = {
        jurisdiction: (name) => {
          jurisdictions.push(name);
          return namespace;
        },
        idFromName: (name) => name,
        get: () => ({ fetch: (url, init) => object.fetch(new Request(url, init)) }),
      };
      const request = new Request('https://proxy.example.test/v1/extract', {
        method: 'POST',
        headers: { authorization: `Bearer ${TEST_TOKEN}`, 'cf-connecting-ip': '203.0.113.7' },
        body: JSON.stringify({ language: 'es', text: DILEMMA_TEXT_ES }),
      });
      const response = await worker.fetch(request, { ...env, LLM_PROXY: namespace });

      expect(response.status).toBe(200);
      expect(jurisdictions).toEqual(['eu']);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://provider.example.test/v1/messages');
      expect(init).toMatchObject({ method: 'POST', redirect: 'manual' });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      log.mockRestore();
    }
  });
});

describe('Wrangler configuration', () => {
  it('logs only what the proxy writes, and serves only the production URL', () => {
    const config = readConfig('wrangler.jsonc');
    expect(config.observability).toEqual({
      logs: { enabled: true, invocation_logs: false },
      traces: { enabled: false },
    });
    expect(config).toMatchObject({ main: 'worker/index.ts', workers_dev: true, preview_urls: false, send_metrics: false });
  });

  it('declares the SQLite object and the secrets by name; no credential among the variables', () => {
    const config = readConfig('wrangler.jsonc');
    expect(config.durable_objects.bindings).toEqual([{ name: 'LLM_PROXY', class_name: LlmProxyObject.name }]);
    // Without it, a busy object keeps the old code for up to 5 minutes after a deployment or rollback.
    expect(config.durable_objects.code_update_strategy).toEqual({ mode: 'immediate' });
    expect(config.migrations).toEqual([{ tag: 'v1', new_sqlite_classes: [LlmProxyObject.name] }]);
    expect(config.secrets).toEqual({ required: ['ANTHROPIC_AUTH_TOKEN', 'RATE_LIMIT_HMAC_KEY', 'TOKEN_SIGNING_KEY'] });
    expect(Object.keys(config.vars).sort()).toEqual([
      'ANTHROPIC_BASE_URL',
      'ANTHROPIC_MODEL',
      'CRISIS_CHECK_MODEL',
      'DAILY_CALL_CAP',
    ]);
    // A number would be dropped with the bindings, and the deployment would fail closed.
    expect(typeof config.vars.DAILY_CALL_CAP).toBe('string');
    expect(readDailyCallCap(config.vars)).toBeGreaterThan(0);
    expect(config.vars.ANTHROPIC_BASE_URL).toMatch(/^https:\/\//);
  });

  it('the deployment has the crisis check: without the variable it would be skipped in silence', () => {
    const { vars } = readConfig('wrangler.jsonc');
    expect(readProxyConfig({ ...vars, ANTHROPIC_AUTH_TOKEN: 'test-token' }).crisisCheck).toEqual({
      decisionsUrl: `${vars.ANTHROPIC_BASE_URL}/v1/decisions`,
      model: 'jev',
      bearerToken: 'test-token',
    });
  });

  it('the smoke configuration is another Worker, not deployable, with fake values and no fs double', () => {
    const smoke = readConfig('testing/wrangler.smoke.jsonc');
    expect(smoke.name).not.toBe(readConfig('wrangler.jsonc').name);
    expect(smoke.workers_dev).toBe(false);
    expect(smoke.vars.ANTHROPIC_AUTH_TOKEN).toMatch(/^fake-/);
    expect(smoke.vars.RATE_LIMIT_HMAC_KEY).toMatch(/^fake-/);
    expect(smoke.vars.TOKEN_SIGNING_KEY).toMatch(/^fake-/);
    expect(fs.readFileSync(path.join(PROXY_DIR, 'testing', 'smoke-worker.ts'), 'utf8')).not.toMatch(/from '\.\/fakes'/);
  });
});
