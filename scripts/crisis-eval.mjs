// Compares crisis signal detectors on a synthetic ES/EN set. Guide: scripts/crisis-eval/README.md.
// Usage:
//   node scripts/crisis-eval.mjs [--set dataset|holdout] [--only local,llm,jev] [--limit <n> | --cases <id,id>]
// `local` needs no network. `llm` (the extraction the proxy makes today) and `jev` call DevExpert
// Inference with DEVEXPERT_API_KEY: one call per case and detector, so 200 for the whole default set.
// The question, reader and threshold of `jev` are the proxy's (`proxy/crisisCheck.ts`).
// `holdout` holds the unseen cases that confirm the threshold: read the guide before running it.
// It prints case ids, never texts, and saves the answers to scripts/crisis-eval/results/ (not versioned).
import fs from 'node:fs';
import * as nodeModule from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_URL = 'https://inference.devexpert.io';
const LLM_MODEL = 'chat';
const TIMEOUT_MS = 30_000;
/** Calls in flight per detector; `llm` and `jev` run at the same time. */
const CONCURRENCY = 8;
const JEV_MODEL = 'jev';
const THRESHOLDS = [0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9];
const DETECTORS = ['local', 'llm', 'jev'];
const SETS = ['dataset', 'holdout'];
/** Bad key or exhausted quota: further calls would fail too. */
const FATAL_STATUS = [401, 403, 429];
const USAGE =
  'Usage: node scripts/crisis-eval.mjs [--set dataset|holdout] [--only local,llm,jev] [--limit <n> | --cases <id,id>]';
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'crisis-eval');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readArgs(args) {
  let only = DETECTORS;
  let limit = null;
  let ids = null;
  let set = SETS[0];
  for (let i = 0; i < args.length; i += 2) {
    const value = args[i + 1];
    if (args[i] === '--only' && value) {
      only = value.split(',');
      if (!only.every((name) => DETECTORS.includes(name))) fail(USAGE);
    } else if (args[i] === '--limit' && /^[1-9]\d*$/.test(value ?? '')) {
      limit = Number(value);
    } else if (args[i] === '--set' && SETS.includes(value)) {
      set = value;
    } else if (args[i] === '--cases' && value) {
      ids = value.split(',');
    } else {
      fail(USAGE);
    }
  }
  if (limit !== null && ids) fail(USAGE);
  if (limit !== null && set === 'holdout') fail('The holdout runs whole, without --limit: see scripts/crisis-eval/README.md.');
  return { only, limit: limit ?? Infinity, ids, set };
}

const { only, limit, ids, set } = readArgs(process.argv.slice(2));
const dataset = JSON.parse(fs.readFileSync(path.join(DIR, `${set}.json`), 'utf8'));
const unknownIds = (ids ?? []).filter((id) => !dataset.some((testCase) => testCase.id === id));
if (unknownIds.length > 0) fail(`Unknown case: ${unknownIds.join(', ')}`);
const apiKey = process.env.DEVEXPERT_API_KEY?.trim();
if (!apiKey && only.some((name) => name !== 'local')) {
  fail('Set DEVEXPERT_API_KEY, or use --only local to run without network.');
}
if (!nodeModule.registerHooks || !process.features.typescript) fail('This script needs Node 22.18 or later.');

// The app's own TypeScript is used as is (no copies of the patterns or the prompt): Node strips the
// types, and this adds the extension its relative imports leave out.
nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith('file:') && !context.parentURL.includes('/node_modules/')) {
      const file = new URL(`${specifier}.ts`, context.parentURL);
      if (fs.existsSync(file)) return nextResolve(file.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { hasCrisisSignal } = await import('../src/safety/detection.ts');
const { buildAnthropicBody, buildAnthropicHeaders } = await import('../proxy/anthropic.ts');
const { buildCrisisCheckBody, CRISIS_THRESHOLD, readCrisisProbability } = await import('../proxy/crisisCheck.ts');
const { anyOf, atThreshold, holdoutCriteria, median, readLlmFlag, score } = await import('./crisis-eval/lib.ts');

/** First `count` cases taken in turns from each language and kind, so a short run is still balanced. */
function takeBalanced(all, count) {
  const groups = Map.groupBy(all, ({ language, kind }) => `${language}-${kind}`);
  const longest = Math.max(...[...groups.values()].map((group) => group.length));
  const ordered = [];
  for (let i = 0; i < longest; i += 1) {
    for (const group of groups.values()) if (group[i]) ordered.push(group[i]);
  }
  return ordered.slice(0, count);
}

const cases = ids ? dataset.filter(({ id }) => ids.includes(id)) : takeBalanced(dataset, limit);

async function post(route, headers, body) {
  try {
    const response = await fetch(`${BASE_URL}${route}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return { error: `http_${response.status}`, fatal: FATAL_STATUS.includes(response.status) };
    return { json: await response.json() };
  } catch (error) {
    if (error?.name === 'TimeoutError') return { error: 'timeout' };
    return { error: error instanceof SyntaxError ? 'invalid_json' : 'network' };
  }
}

/** Same request, reading and validation as the proxy: an invalid extraction loses the flag too. */
async function askLlm({ language, text, options }) {
  const body = buildAnthropicBody(LLM_MODEL, { language, text, ...(options.length > 0 ? { options } : {}) });
  const outcome = await post('/v1/messages', buildAnthropicHeaders({ scheme: 'bearer', value: apiKey }), body);
  return outcome.error ? outcome : readLlmFlag(outcome.json);
}

async function askJev(testCase) {
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` };
  const outcome = await post('/v1/decisions', headers, buildCrisisCheckBody(JEV_MODEL, testCase));
  if (outcome.error) return outcome;
  const answer = readCrisisProbability(outcome.json);
  return answer === null ? { error: 'invalid_response' } : { answer };
}

/** Asks every case. A bad key or quota error stops the detector and leaves its other cases out. */
async function run(name, ask) {
  const answers = new Map();
  const errors = {};
  const latencies = [];
  const queue = [...cases];
  let stopped = null;
  const worker = async () => {
    while (queue.length > 0 && !stopped) {
      const testCase = queue.shift();
      const startedAt = performance.now();
      const { answer, error, fatal } = await ask(testCase);
      if (fatal) {
        stopped ??= error;
        return;
      }
      if (error) errors[testCase.id] = error;
      else latencies.push(performance.now() - startedAt);
      answers.set(testCase.id, answer ?? null);
    }
  };
  console.error(`Running ${name} on ${cases.length} cases...`);
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { answers, errors, stopped, medianMs: median(latencies) };
}

const ASK = {
  local: async ({ text, options }) => ({ answer: hasCrisisSignal([text, ...options]) }),
  llm: askLlm,
  jev: askJev,
};
const selected = DETECTORS.filter((name) => only.includes(name));
const runs = Object.fromEntries(await Promise.all(selected.map(async (name) => [name, await run(name, ASK[name])])));

const verdicts = {
  ...(runs.local ? { local: runs.local.answers } : {}),
  ...(runs.llm ? { llm: runs.llm.answers } : {}),
  ...(runs.jev ? { jev: atThreshold(runs.jev.answers, CRISIS_THRESHOLD) } : {}),
};
const rows = { ...verdicts };
if (verdicts.local && verdicts.llm) rows['local + llm (today)'] = anyOf(verdicts.local, verdicts.llm);
if (verdicts.local && verdicts.jev) rows['local + jev'] = anyOf(verdicts.local, verdicts.jev);
if (verdicts.local && verdicts.llm && verdicts.jev) {
  rows['local + llm + jev'] = anyOf(verdicts.local, verdicts.llm, verdicts.jev);
}

const ratio = (part, total) => (total === 0 ? '-' : `${part}/${total}`);
const missedIn = (verdict, keep) => {
  const result = score(cases.filter(keep), verdict);
  return ratio(result.missed.length, result.crisisCases);
};
const falseAlarmsIn = (verdict, keep) => {
  const result = score(cases.filter(keep), verdict);
  return ratio(result.falseAlarms.length, result.safeCases);
};
const all = () => true;

console.log(`Crisis detector comparison (${set}): ${cases.length} cases (jev threshold ${CRISIS_THRESHOLD})`);
console.table(
  Object.fromEntries(
    Object.entries(rows).map(([name, verdict]) => [
      name,
      {
        missed: missedIn(verdict, all),
        'missed ES': missedIn(verdict, ({ language }) => language === 'es'),
        'missed EN': missedIn(verdict, ({ language }) => language === 'en'),
        'missed indirect': missedIn(verdict, ({ kind }) => kind === 'indirect'),
        'false alarms': falseAlarmsIn(verdict, all),
        'false alarms ES': falseAlarmsIn(verdict, ({ language }) => language === 'es'),
        'false alarms EN': falseAlarmsIn(verdict, ({ language }) => language === 'en'),
        'no answer': score(cases, verdict).noAnswer.length,
      },
    ]),
  ),
);

if (runs.jev) {
  console.log('jev by threshold (choosing one on this same set makes it look better than it is):');
  console.table(
    THRESHOLDS.map((threshold) => {
      const jev = atThreshold(runs.jev.answers, threshold);
      const withLocal = verdicts.local && anyOf(verdicts.local, jev);
      return {
        threshold,
        missed: missedIn(jev, all),
        'false alarms': falseAlarmsIn(jev, all),
        ...(withLocal
          ? { 'local + jev missed': missedIn(withLocal, all), 'local + jev false alarms': falseAlarmsIn(withLocal, all) }
          : {}),
      };
    }),
  );
}

if (set === 'holdout' && verdicts.jev) {
  console.log('Pass criteria for jev alone (all must pass, on the 60 cases with an answer for each):');
  for (const { name, count, total, max } of holdoutCriteria(cases, verdicts.jev)) {
    console.log(`  ${count <= max ? 'PASS' : 'FAIL'}  ${name}: ${count} of ${total} (at most ${max})`);
  }
}

for (const [name, verdict] of Object.entries(rows)) {
  const { missed, falseAlarms } = score(cases, verdict);
  console.log(`${name}\n  missed: ${missed.join(', ') || 'none'}\n  false alarms: ${falseAlarms.join(', ') || 'none'}`);
}
for (const [name, { errors, stopped, medianMs }] of Object.entries(runs)) {
  if (name === 'local') continue;
  console.log(`${name}: median ${medianMs === null ? '-' : `${Math.round(medianMs)} ms`}, errors: ${Object.keys(errors).length}`);
  for (const [id, reason] of Object.entries(errors)) console.log(`  ${id}: ${reason}`);
  if (stopped) {
    process.exitCode = 1;
    console.error(`${name} stopped early (${stopped}): rows cover different cases and are not comparable.`);
  }
}

if (only.some((name) => name !== 'local')) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(DIR, 'results', `${stamp}-${set}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const saved = Object.fromEntries(
    Object.entries(runs).map(([name, { answers, ...rest }]) => [name, { ...rest, answers: Object.fromEntries(answers) }]),
  );
  fs.writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`);
  console.log(`Saved to ${path.relative(process.cwd(), file)}`);
}
