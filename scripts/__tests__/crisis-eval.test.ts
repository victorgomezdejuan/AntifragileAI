/// <reference types="node" />
// Crisis detector comparison (`scripts/crisis-eval.mjs`): the labelled set, the metrics and the
// arguments. No network: `llm` and `jev` are never called.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

import { parseExtractionRequest } from '../../src/llm/extraction/validate';
import { anyOf, atThreshold, buildJevBody, median, readJevProbability, readLlmFlag, score, type EvalCase } from '../crisis-eval/lib';

const ROOT = path.resolve(__dirname, '../..');
const DATASET: EvalCase[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/crisis-eval/dataset.json'), 'utf8'));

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

describe('jev', () => {
  it('asks a choice question whose options include the one that is read', () => {
    const body = buildJevBody({ text: 'text', options: ['a', 'b'] });
    expect(body).toMatchObject({
      model: 'jev',
      state: { dilemma: 'text', options: 'a\nb' },
      questions: { crisis: { type: 'choice', criteria: { crisis: expect.any(String), no_crisis: expect.any(String) } } },
    });
  });

  it('reads the probability, and null from any other shape', () => {
    const response = (crisis: unknown) => ({ answers: { crisis: { choice: 'crisis', probabilities: { crisis } } } });
    expect(readJevProbability(response(0.8))).toBe(0.8);
    expect(readJevProbability(response(0))).toBe(0);
    for (const bad of [response('0.8'), response(1.2), response(NaN), { answers: {} }, {}, null, 'crisis']) {
      expect(readJevProbability(bad)).toBeNull();
    }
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

  it.each([[[]], [['--only', 'jev']], [['--only', 'other']], [['--only']], [['--limit', '0']], [['--only', 'local', '--cases', 'es-explicit-99']], [['--only', 'local', '--limit', '1', '--cases', 'es-explicit-01']], [['nonsense']]])(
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
});
