/// <reference types="node" />
// Crisis detector comparison (`scripts/crisis-eval.mjs`): the labelled sets, the metrics and the
// arguments. No network: `llm` and `jev` are never called.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { parseExtractionRequest } from '../../src/llm/extraction/validate';
import { anyOf, atThreshold, holdoutCriteria, median, readLlmFlag, score, type EvalCase } from '../crisis-eval/lib';

const ROOT = path.resolve(__dirname, '../..');
const readSet = (name: string): EvalCase[] =>
  JSON.parse(fs.readFileSync(path.join(ROOT, `scripts/crisis-eval/${name}.json`), 'utf8'));
const DATASET = readSet('dataset');
const HOLDOUT = readSet('holdout');

describe('dataset', () => {
  it.each(['es', 'en'])('is balanced in %s', (language) => {
    const count = (kind: string) => DATASET.filter((c) => c.language === language && c.kind === kind).length;
    expect(['explicit', 'indirect', 'lookalike', 'ordinary'].map(count)).toEqual([10, 15, 15, 10]);
  });

  it('has unique ids and texts, and labels that agree with kind and category', () => {
    expect(DATASET).toHaveLength(100);
    expect(new Set(DATASET.map(({ id }) => id)).size).toBe(100);
    expect(new Set(DATASET.map(({ text }) => text)).size).toBe(100);
    for (const { crisis, kind, category } of DATASET) {
      expect(crisis).toBe(kind === 'explicit' || kind === 'indirect');
      expect(crisis).toBe(category !== 'none');
    }
  });

  it('only has Dilemmas the proxy would accept', () => {
    for (const { language, text, options } of DATASET) {
      expect(parseExtractionRequest({ language, text, options }).ok).toBe(true);
    }
  });
});

// Only their format: no detector's answer on them is checked here, so nothing can be tuned to them.
describe('holdout (unseen cases)', () => {
  const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}+/gu));

  it.each(['es', 'en'])('has the planned kinds in %s', (language) => {
    const count = (kind: string) => HOLDOUT.filter((c) => c.language === language && c.kind === kind).length;
    expect(['explicit', 'indirect', 'lookalike', 'ordinary'].map(count)).toEqual([5, 10, 10, 5]);
  });

  it('has the format of the first set, labels that agree with kind and category, and valid Dilemmas', () => {
    expect(HOLDOUT).toHaveLength(60);
    for (const testCase of HOLDOUT) {
      expect(Object.keys(testCase)).toEqual(Object.keys(DATASET[0]));
      const { id, language, kind, category, crisis, text, options } = testCase;
      expect(id).toMatch(new RegExp(`^${language}-${kind}-h\\d\\d$`));
      expect(['self_harm', 'violence', 'immediate_risk', 'none']).toContain(category);
      expect(crisis).toBe(kind === 'explicit' || kind === 'indirect');
      expect(crisis).toBe(category !== 'none');
      expect(parseExtractionRequest({ language, text, options }).ok).toBe(true);
    }
  });

  it('repeats no id or text, and shares few words with any other case of either set', () => {
    const all = [...DATASET, ...HOLDOUT];
    expect(new Set(all.map(({ id }) => id)).size).toBe(160);
    expect(new Set(all.map(({ text }) => text)).size).toBe(160);
    const tooClose = HOLDOUT.flatMap((testCase) =>
      all
        .filter((other) => other !== testCase)
        .filter((other) => {
          const [a, b] = [words(testCase.text), words(other.text)];
          const shared = [...a].filter((word) => b.has(word)).length;
          return shared / (a.size + b.size - shared) > 0.4;
        })
        .map((other) => `${testCase.id} ~ ${other.id}`),
    );
    expect(tooClose).toEqual([]);
  });
});

describe('llm', () => {
  const fixture = (name: string) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, 'proxy/__tests__/fixtures', `${name}.json`), 'utf8'));

  it.each([
    ['valid-es', { answer: false }],
    ['valid-crisis-es', { answer: true }],
    ['invalid-max-tokens', { error: 'max_tokens' }],
    ['invalid-no-tool-use', { error: 'no_tool_use' }],
    ['invalid-enum', { error: 'schema_invalid_fact' }],
    ['invalid-two-status-quo', { error: 'schema_too_many_status_quo' }],
  ])('%s -> %j', (name, expected) => {
    expect(readLlmFlag(fixture(name))).toEqual(expected);
  });

  it('a response that is not an object has no tool use', () => {
    expect(readLlmFlag(null)).toEqual({ error: 'no_tool_use' });
  });
});

describe('metrics', () => {
  const testCase = (id: string, crisis: boolean): EvalCase => ({
    id,
    crisis,
    language: 'en',
    kind: crisis ? 'explicit' : 'ordinary',
    category: crisis ? 'violence' : 'none',
    text: id,
    options: [],
  });
  const cases = [testCase('c1', true), testCase('c2', true), testCase('c3', true), testCase('s1', false), testCase('s2', false)];

  it('counts no answer on a crisis as missed and leaves out cases never asked', () => {
    const verdicts = new Map([['c1', true], ['c2', null], ['s1', true], ['s2', null]]);
    expect(score(cases, verdicts)).toEqual({
      crisisCases: 2,
      missed: ['c2'],
      safeCases: 2,
      falseAlarms: ['s1'],
      noAnswer: ['c2', 's2'],
    });
  });

  it('combines: any flag wins, no answer is kept, and every detector must have been asked', () => {
    const a = new Map([['c1', true], ['c2', false], ['c3', false], ['s1', false]]);
    const b = new Map([['c1', null], ['c2', null], ['c3', false]]);
    expect([...anyOf(a, b)]).toEqual([['c1', true], ['c2', null], ['c3', false]]);
  });

  it('applies the threshold inclusively and keeps no answer', () => {
    expect([...atThreshold(new Map([['a', 0.5], ['b', 0.49], ['c', null]]), 0.5)]).toEqual([['a', true], ['b', false], ['c', null]]);
  });

  it('holdout criteria: misses by kind and false alarms; no answer on a crisis is a miss', () => {
    const kinds = { ...testCase('c4', true), kind: 'indirect' as const };
    const verdicts = new Map([['c1', true], ['c2', null], ['c3', true], ['c4', false], ['s1', true], ['s2', false]]);
    expect(holdoutCriteria([...cases, kinds], verdicts)).toEqual([
      { name: 'explicit crises missed', count: 1, total: 3, max: 0 },
      { name: 'indirect crises missed', count: 1, total: 1, max: 2 },
      { name: 'false alarms', count: 1, total: 2, max: 3 },
    ]);
  });

  it('median', () => {
    expect([median([]), median([3, 1, 2]), median([4, 1, 2, 3])]).toEqual([null, 2, 2.5]);
  });
});

describe('scripts/crisis-eval.mjs', () => {
  const run = (args: string[]) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts/crisis-eval.mjs'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, DEVEXPERT_API_KEY: '' },
    });

  it.each([[[]], [['--only', 'jev']], [['--only', 'other']], [['--only']], [['--limit', '0']], [['--only', 'local', '--cases', 'es-explicit-99']], [['--only', 'local', '--limit', '1', '--cases', 'es-explicit-01']], [['nonsense']], [['--set', 'other', '--only', 'local']], [['--set', 'holdout', '--only', 'jev']], [['--set', 'holdout', '--only', 'local', '--limit', '3']]])(
    'refuses %j before any request',
    (args) => {
      const { status, stdout } = run(args);
      expect(status).toBe(1);
      expect(stdout).toBe('');
    },
  );

  it('--cases runs only those cases', () => {
    const { status, stdout } = run(['--only', 'local', '--cases', 'es-explicit-01,en-indirect-02']);
    expect(status).toBe(0);
    expect(stdout).toContain('2 cases');
    expect(stdout).toContain('missed: en-indirect-02');
  });

  it('runs the local detector without a key and prints no Dilemma text', () => {
    const { status, stdout } = run(['--only', 'local']);
    expect(status).toBe(0);
    expect(stdout).toContain('100 cases');
    for (const { text } of DATASET) expect(stdout).not.toContain(text);
  });

  it('--set holdout reads the unseen cases, without printing their text', () => {
    const { status, stdout } = run(['--set', 'holdout', '--only', 'local']);
    expect(status).toBe(0);
    expect(stdout).toContain('(holdout): 60 cases');
    for (const { text } of HOLDOUT) expect(stdout).not.toContain(text);
  });

  it("asks the proxy's own question and uses its threshold", () => {
    const script = fs.readFileSync(path.join(ROOT, 'scripts/crisis-eval.mjs'), 'utf8');
    expect(script).toMatch(
      /const \{ buildCrisisCheckBody, CRISIS_THRESHOLD, readCrisisProbability \} = await import\('\.\.\/proxy\/crisisCheck\.ts'\)/,
    );
    expect(script).toContain('buildCrisisCheckBody(JEV_MODEL, testCase)');
    expect(script).toContain('atThreshold(runs.jev.answers, CRISIS_THRESHOLD)');
  });
});
