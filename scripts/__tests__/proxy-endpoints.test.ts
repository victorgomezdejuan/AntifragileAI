/// <reference types="node" />
// llm-proxy-deployment: the proxy URLs in `app.json` (read directly: tests do not see them through
// `expo-constants`, see `jest.setup.ts`) and the arguments of the smoke script. No network.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');

const ROUTES = { extractionEndpoint: '/v1/extract', explanationEndpoint: '/v1/explain', tokenEndpoint: '/v1/token' };

/** Problems of the three endpoints: all absent, or all https:// on one origin with their route. */
function endpointProblems(extra: Record<string, unknown>): string[] {
  const endpoints = Object.entries(ROUTES).map(([key, route]) => ({ key, route, url: extra[key] }));
  if (endpoints.every(({ url }) => url === undefined)) return [];
  const missing = endpoints.filter(({ url }) => typeof url !== 'string').map(({ key }) => `missing: ${key}`);
  if (missing.length > 0) return missing;
  const insecure = endpoints.filter(({ url }) => !String(url).startsWith('https://')).map(({ key }) => `not https: ${key}`);
  if (insecure.length > 0) return insecure;
  const origins = new Set(endpoints.map(({ url }) => new URL(String(url)).origin));
  return [
    ...(origins.size > 1 ? ['different origins'] : []),
    ...endpoints.filter(({ url, route }) => url !== new URL(String(url)).origin + route).map(({ key }) => `route: ${key}`),
  ];
}

describe('proxy endpoints in app.json', () => {
  it('are all absent, or all https:// on the same origin with their routes', () => {
    const { expo } = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
    expect(endpointProblems(expo.extra)).toEqual([]);
  });

  const A = 'https://a.example.test';
  const ALL = { extractionEndpoint: `${A}/v1/extract`, explanationEndpoint: `${A}/v1/explain`, tokenEndpoint: `${A}/v1/token` };
  it.each([
    [{}, 0],
    [ALL, 0],
    [{ extractionEndpoint: ALL.extractionEndpoint }, 2],
    [{ ...ALL, tokenEndpoint: undefined }, 1],
    [{ ...ALL, extractionEndpoint: 'http://a.example.test/v1/extract' }, 1],
    [{ ...ALL, tokenEndpoint: 'https://b.example.test/v1/token' }, 1],
    [{ ...ALL, extractionEndpoint: ALL.explanationEndpoint, explanationEndpoint: ALL.extractionEndpoint }, 2],
  ])('the check itself: %j -> %i problem(s)', (extra, count) => {
    expect(endpointProblems(extra)).toHaveLength(count);
  });
});

describe('scripts/proxy-smoke.mjs', () => {
  it.each([[[]], [['nonsense']], [['http://proxy.example.test']], [['ftp://localhost']], [['https://a.example.test', 'b']], [['https://a.example.test', '--daily-cap']]])(
    'refuses %j before any request',
    (args) => {
      const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/proxy-smoke.mjs'), ...args], { encoding: 'utf8' });
      expect(run.status).toBe(1);
      expect(run.stdout).toBe('');
    },
  );
});
