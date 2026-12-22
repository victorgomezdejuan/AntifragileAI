/// <reference types="node" />
// llm-proxy-deployment: the proxy URLs in `app.json` (read directly: tests do not see them through
// `expo-constants`, see `jest.setup.ts`) and the arguments of the smoke script. No network.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');

/** Problems of the two endpoints: both absent, or both https:// on one origin with their route. */
function endpointProblems(extra: Record<string, unknown>): string[] {
  const { extractionEndpoint, explanationEndpoint } = extra;
  if (extractionEndpoint === undefined && explanationEndpoint === undefined) return [];
  if (typeof extractionEndpoint !== 'string' || typeof explanationEndpoint !== 'string') return ['only one endpoint is set'];
  const problems = [extractionEndpoint, explanationEndpoint]
    .filter((url) => !url.startsWith('https://'))
    .map((url) => `not https: ${url}`);
  if (problems.length > 0) return problems;
  const [extraction, explanation] = [new URL(extractionEndpoint), new URL(explanationEndpoint)];
  if (extraction.origin !== explanation.origin) problems.push('different origins');
  if (extractionEndpoint !== `${extraction.origin}/v1/extract`) problems.push('extraction route');
  if (explanationEndpoint !== `${explanation.origin}/v1/explain`) problems.push('explanation route');
  return problems;
}

describe('proxy endpoints in app.json', () => {
  it('are both absent, or both https:// on the same origin with their routes', () => {
    const { expo } = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
    expect(endpointProblems(expo.extra)).toEqual([]);
  });

  const A = 'https://a.example.test';
  it.each([
    [{}, 0],
    [{ extractionEndpoint: `${A}/v1/extract`, explanationEndpoint: `${A}/v1/explain` }, 0],
    [{ extractionEndpoint: `${A}/v1/extract` }, 1],
    [{ extractionEndpoint: 'http://a.example.test/v1/extract', explanationEndpoint: `${A}/v1/explain` }, 1],
    [{ extractionEndpoint: `${A}/v1/extract`, explanationEndpoint: 'https://b.example.test/v1/explain' }, 1],
    [{ extractionEndpoint: `${A}/v1/explain`, explanationEndpoint: `${A}/v1/extract` }, 2],
  ])('the check itself: %j -> %i problem(s)', (extra, count) => {
    expect(endpointProblems(extra)).toHaveLength(count);
  });
});

describe('scripts/proxy-smoke.mjs', () => {
  it.each([[[]], [['nonsense']], [['http://proxy.example.test']], [['ftp://localhost']], [['https://a.example.test', 'b']]])(
    'refuses %j before any request',
    (args) => {
      const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/proxy-smoke.mjs'), ...args], { encoding: 'utf8' });
      expect(run.status).toBe(1);
      expect(run.stdout).toBe('');
    },
  );
});
