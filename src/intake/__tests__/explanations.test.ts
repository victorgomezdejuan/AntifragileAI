// llm-explanations: explanation service (closed slots, a budget of one call per Facts
// confirmation, template fallback) on node:sqlite with real migrations, a fixed clock and a
// gateway double (no network).
import { createExplanationRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { ENGINE_VERSION } from '@/engine';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import type { ExplainEvaluation, ExplainEvaluationErrorCode, ExplanationRequest } from '@/llm';

import {
  buildExplanationRequest,
  confirmFacts,
  createDraft,
  emptyAnswers,
  explanationItemsFromView,
  loadDraft,
  loadEvaluation,
  loadExplanations,
  mergeExplanations,
  NO_CALL_ERROR_CODES,
  type LoadedEvaluation,
  type OptionFactsAnswers,
} from '..';

const NOW = new Date('2026-12-09T09:00:00.000Z');
const TEXT = '¿Dejo la consultora para abrir una cafetería con Marta?';

/**
 * Firm Ventana, firm concave, firm Via Negativa and (since 0.10.0) firm Iatrogenics: it adds complexity
 * and its concave profile is worse than the convex status quo's.
 */
const CAFE: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'open',
  addsComplexity: true,
  subtractiveAlternativeExists: true,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
};
/** Convex Canica with Lindy by doubt. */
const STATUS_QUO: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  harmAccelerates: false,
  upsideShape: 'open',
  gainsFromVariability: true,
  addsComplexity: false,
  reliesOnUntestedNovelty: 'unknown',
  longStandingAlternativeExists: true,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
};

const W = 'Abrir la cafetería puede costarte más de lo que te devuelve: la pérdida no tiene techo claro.';
const V = 'Antes de sumar local y préstamo, piensa qué podrías quitar primero.';
const VALID = { explanations: [{ id: 'warning:o1', text: W }, { id: 'signal:o1:via_negativa', text: V }] };

let db: SqlDatabase;
let clock: FixedClock;
let dilemmaId: number;
let ids: { cafe: number; sq: number };

async function confirm(cafe: OptionFactsAnswers = CAFE) {
  await confirmFacts(db, clock, dilemmaId, { [ids.cafe]: cafe, [ids.sq]: STATUS_QUO });
}

async function loaded(): Promise<LoadedEvaluation> {
  const result = await loadEvaluation(db, dilemmaId);
  if (!result) throw new Error('not evaluated');
  return result;
}

type Outcome = Awaited<ReturnType<ExplainEvaluation>>;
const gateway = (outcome: Outcome | (() => Promise<Outcome>)) =>
  jest.fn<Promise<Outcome>, [ExplanationRequest]>(async () => (typeof outcome === 'function' ? outcome() : outcome));
const ok = () => gateway({ ok: true, result: VALID });
const row = () => createExplanationRepository(db, clock).get(dilemmaId);

beforeEach(async () => {
  db = await createNodeSqliteDatabase();
  await runMigrations(db);
  clock = createFixedClock(NOW);
  dilemmaId = await createDraft(db, clock, {
    text: TEXT,
    archetype: null,
    options: ['Abrir la cafetería'],
    language: 'es',
    statusQuoLabel: 'No actuar / mantener la situación actual',
  });
  const draft = (await loadDraft(db, dilemmaId))!;
  ids = { cafe: draft.options[0].id, sq: draft.statusQuo!.id };
  clock.advanceBy(1000);
  await confirm();
});

afterEach(async () => {
  await db.close();
});

describe('slots and request (pure)', () => {
  it('slots derived from the view with position keys, never SQLite ids', async () => {
    const items = explanationItemsFromView((await loaded()).view);
    expect(items).toEqual([
      { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
      { id: 'signal:o1:via_negativa', kind: 'signal', option: 'o1', code: 'via_negativa', byDoubt: false },
      { id: 'signal:o1:iatrogenics', kind: 'signal', option: 'o1', code: 'iatrogenics', byDoubt: false },
      { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: true },
    ]);
  });

  it('the request carries language, text, Options with the Engine conclusions and the slots', async () => {
    const built = buildExplanationRequest(await loaded(), 'en')!;
    expect(built.request).toEqual({
      language: 'en',
      text: TEXT,
      options: [
        { key: 'o1', description: 'Abrir la cafetería', isStatusQuo: false, class: 'ventana', profile: 'concave' },
        { key: 'o2', description: 'No actuar / mantener la situación actual', isStatusQuo: true, class: 'canica', profile: 'convex' },
      ],
      items: expect.any(Array),
    });
    expect([...built.keyToOptionId]).toEqual([
      ['o1', ids.cafe],
      ['o2', ids.sq],
    ]);
    expect(JSON.stringify(built.request)).not.toMatch(new RegExp(`"(optionId|id)":${ids.cafe}\\b`));
  });

  it('with no Warnings or Signals there is no request', async () => {
    const result = await loaded();
    expect(buildExplanationRequest({ ...result, view: { ...result.view, warnings: [], options: result.view.options.map((o) => ({ ...o, signals: [] })) } }, 'es')).toBeNull();
  });
});

describe('loadExplanations: valid response and budget (scenarios 1 and 2)', () => {
  it('calls once, stores the ready row and returns the texts of the returned slots', async () => {
    const explain = ok();
    const texts = await loadExplanations(db, clock, await loaded(), 'es', explain);

    expect(explain).toHaveBeenCalledTimes(1);
    expect(explain.mock.calls[0][0].items.map((item) => item.id)).toEqual([
      'warning:o1',
      'signal:o1:via_negativa',
      'signal:o1:iatrogenics',
      'signal:o2:lindy',
    ]);
    expect([...texts]).toEqual([
      ['warning:o1', W],
      ['signal:o1:via_negativa', V],
    ]);
    expect(await row()).toMatchObject({ state: 'ready', language: 'es', engineVersion: ENGINE_VERSION, updatedAt: clock.now().getTime() });
  });

  it('engine-iatrogenics-signal (scenario 8): a valid body for the iatrogenics slot is returned', async () => {
    const I = 'Antes de abrir la cafetería, pregúntate qué ganas que no te dé seguir en la consultora.';
    const explain = gateway({ ok: true, result: { explanations: [...VALID.explanations, { id: 'signal:o1:iatrogenics', text: I }] } });
    const texts = await loadExplanations(db, clock, await loaded(), 'es', explain);
    expect(texts.get('signal:o1:iatrogenics')).toBe(I);
  });

  it('loading again (new instance, same focus or reopening) does not call again', async () => {
    await loadExplanations(db, clock, await loaded(), 'es', ok());
    const again = ok();
    const texts = await loadExplanations(db, clock, await loaded(), 'es', again);
    expect(again).not.toHaveBeenCalled();
    expect(texts.get('warning:o1')).toBe(W);
  });

  it('two concurrent loads share a single call', async () => {
    const explain = ok();
    const result = await loaded();
    const [a, b] = await Promise.all([
      loadExplanations(db, clock, result, 'es', explain),
      loadExplanations(db, clock, result, 'es', explain),
    ]);
    expect(explain).toHaveBeenCalledTimes(1);
    expect(a.get('warning:o1')).toBe(W);
    expect(b.get('warning:o1')).toBe(W);
  });

  it('reconfirming the Facts enables a new call', async () => {
    await loadExplanations(db, clock, await loaded(), 'es', ok());
    clock.advanceBy(60_000);
    await confirm();
    const explain = ok();
    await loadExplanations(db, clock, await loaded(), 'es', explain);
    expect(explain).toHaveBeenCalledTimes(1);
    expect(await row()).toMatchObject({ state: 'ready', factsConfirmedAt: clock.now().getTime() });
  });

  it('the requested reservation is written before calling', async () => {
    let seen: unknown = null;
    const explain = gateway(async () => {
      seen = await row();
      return { ok: true, result: VALID };
    });
    await loadExplanations(db, clock, await loaded(), 'es', explain);
    expect(seen).toMatchObject({ state: 'requested', explanationsJson: null });
  });

  it('an orphaned requested row (app closed) leaves templates without calling', async () => {
    const { dilemma } = await loaded();
    await createExplanationRepository(db, clock).markRequested(dilemmaId, dilemma.factsConfirmedAt!, 'es', ENGINE_VERSION);
    const explain = ok();
    expect((await loadExplanations(db, clock, await loaded(), 'es', explain)).size).toBe(0);
    expect(explain).not.toHaveBeenCalled();
  });
});

describe('loadExplanations: template fallback (scenario 3)', () => {
  const NO_CALL = ['not_configured', 'token_unavailable', 'insecure_endpoint', 'invalid_input', 'network', 'rate_limited', 'daily_cap_reached', 'unauthorized'] as const;
  const MAY_HAVE_CALLED = ['timeout', 'server_error', 'invalid_response'] as const;

  it('the no-LLM-call codes are exactly those of D4', () => {
    expect([...NO_CALL_ERROR_CODES].sort()).toEqual([...NO_CALL].sort());
  });

  it.each(NO_CALL)('%s: templates, the reservation is released and retried on reopen', async (code) => {
    const failing = gateway({ ok: false, code: code as ExplainEvaluationErrorCode });
    expect((await loadExplanations(db, clock, await loaded(), 'es', failing)).size).toBe(0);
    expect(await row()).toBeNull();
    const retry = ok();
    expect((await loadExplanations(db, clock, await loaded(), 'es', retry)).size).toBe(2);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it.each(MAY_HAVE_CALLED)('%s: templates, stays failed and is not retried', async (code) => {
    const failing = gateway({ ok: false, code });
    expect((await loadExplanations(db, clock, await loaded(), 'es', failing)).size).toBe(0);
    expect(await row()).toMatchObject({ state: 'failed', explanationsJson: null });
    const retry = ok();
    expect((await loadExplanations(db, clock, await loaded(), 'es', retry)).size).toBe(0);
    expect(retry).not.toHaveBeenCalled();
  });

  it('a gateway that throws: templates, failed and no retry', async () => {
    const throwing = gateway(async () => {
      throw new Error(`boom ${TEXT}`);
    });
    expect((await loadExplanations(db, clock, await loaded(), 'es', throwing)).size).toBe(0);
    expect(await row()).toMatchObject({ state: 'failed' });
  });

  it.each([
    ['unrequested id', { explanations: [{ id: 'warning:o2', text: W }] }],
    ['extra key', { explanations: [], class: 'canica' }],
    ['text with 70%', { explanations: [{ id: 'warning:o1', text: 'Un 70% de las cafeterías cierran.' }] }],
  ])('a gateway that returns ok with an invalid result (%s): failed and templates', async (_name, result) => {
    const bad = gateway({ ok: true, result } as unknown as Outcome);
    expect((await loadExplanations(db, clock, await loaded(), 'es', bad)).size).toBe(0);
    expect(await row()).toMatchObject({ state: 'failed' });
  });

  it('never throws or logs: with the database closed it returns an empty map', async () => {
    const result = await loaded();
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    await db.close();
    await expect(loadExplanations(db, clock, result, 'es', ok())).resolves.toEqual(new Map());
    expect(spies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
    spies.forEach((spy) => spy.mockRestore());
    db = await createNodeSqliteDatabase();
  });
});

describe('language and changed view (scenario 5, D6)', () => {
  it('ready row in es and app in en: templates without calling', async () => {
    await loadExplanations(db, clock, await loaded(), 'es', ok());
    const explain = ok();
    expect((await loadExplanations(db, clock, await loaded(), 'en', explain)).size).toBe(0);
    expect(explain).not.toHaveBeenCalled();
  });

  it('a slot stored as firm that is now by doubt (or has another code) uses the template', async () => {
    const result = await loaded();
    const stored = {
      state: 'ready' as const,
      language: 'es' as const,
      explanationsJson: JSON.stringify({
        items: [
          { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
          { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: false },
        ],
        explanations: [
          { id: 'warning:o1', text: W },
          { id: 'signal:o2:lindy', text: 'Lindy firme.' },
        ],
      }),
    };
    expect([...mergeExplanations(result.view, stored, 'es')]).toEqual([['warning:o1', W]]);
  });

  it('a tampered cache with figures or broken JSON does not reach the UI', async () => {
    const result = await loaded();
    const items = explanationItemsFromView(result.view);
    const withDigits = JSON.stringify({ items, explanations: [{ id: 'warning:o1', text: 'Un 70% falla.' }] });
    expect(mergeExplanations(result.view, { state: 'ready', language: 'es', explanationsJson: withDigits }, 'es').size).toBe(0);
    expect(mergeExplanations(result.view, { state: 'ready', language: 'es', explanationsJson: '{' }, 'es').size).toBe(0);
    expect(mergeExplanations(result.view, { state: 'failed', language: 'es', explanationsJson: null }, 'es').size).toBe(0);
  });
});

describe('evaluation_explanation repository', () => {
  it('markRequested reserves only once per confirmation and transitions require the same confirmation', async () => {
    const repo = createExplanationRepository(db, clock);
    await expect(repo.markRequested(dilemmaId, 10, 'es', ENGINE_VERSION)).resolves.toBe(true);
    await expect(repo.markRequested(dilemmaId, 10, 'en', ENGINE_VERSION)).resolves.toBe(false);
    await repo.markReady(dilemmaId, 9, '{}');
    await repo.markFailed(dilemmaId, 9);
    await repo.clear(dilemmaId, 9);
    expect(await repo.get(dilemmaId)).toMatchObject({ state: 'requested', language: 'es', factsConfirmedAt: 10 });
    await expect(repo.markRequested(dilemmaId, 11, 'en', ENGINE_VERSION)).resolves.toBe(true);
    expect(await repo.get(dilemmaId)).toMatchObject({ state: 'requested', language: 'en', factsConfirmedAt: 11 });
    await repo.markReady(dilemmaId, 11, '{"items":[],"explanations":[]}');
    await repo.markFailed(dilemmaId, 11);
    await repo.clear(dilemmaId, 11);
    expect(await repo.get(dilemmaId)).toMatchObject({ state: 'ready' });
  });
});
