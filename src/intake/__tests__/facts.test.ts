// facts-manual-form: Extracted Facts service (node:sqlite + real migrations + fixed clock).
// evaluation-screen: confirming runs the Engine and moves the Dilemma to `evaluated` (D1).
/// <reference types="node" />
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  createDilemmaRepository,
  createLlmCrisisFlagRepository,
  createOptionRepository,
  runMigrations,
  type SqlDatabase,
} from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import {
  classifyAsymmetry,
  classifyBarbell,
  classifyLindy,
  classifyReversibility,
  classifyOptionality,
  classifySkinInTheGame,
  classifyViaNegativa,
  EngineInputError,
  evaluate,
} from '@/engine';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import type { ExtractionResult } from '@/llm';
import { crisisFingerprint, CrisisSignalError } from '@/safety';

import {
  applicableFields,
  confirmFacts,
  createDraft,
  DraftNotEditableError,
  emptyAnswers,
  FACT_FIELDS,
  FactsValidationError,
  loadConfirmedFacts,
  loadDraft,
  loadFactsForm,
  missingAnswers,
  requestPrefill,
  saveDraft,
  validateFactsInput,
  type AnswersByOptionId,
  type FactField,
  type OptionFactsAnswers,
} from '..';

// Real `evaluate` (jest.mock is hoisted) by default; one test makes it fail to check that nothing is written.
jest.mock('@/engine', () => {
  const actual = jest.requireActual<typeof import('@/engine')>('@/engine');
  return { ...actual, evaluate: jest.fn(actual.evaluate) };
});
const evaluateMock = evaluate as jest.MockedFunction<typeof evaluate>;

const NOW = new Date('2026-12-02T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
/** A valid extraction whose only relevant field is the LLM crisis signal. */
const CRISIS_RESULT: ExtractionResult = { options: [], candidateAssumptions: [], crisisSignal: true };

let db: SqlDatabase;
let clock: FixedClock;

beforeEach(async () => {
  db = await createNodeSqliteDatabase(':memory:');
  await runMigrations(db);
  clock = createFixedClock(new Date(NOW));
});

afterEach(async () => {
  await db.close();
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
});

const ALWAYS: FactField[] = [
  'reversibility',
  'ruinRisk',
  'lMaxBoundedness',
  'upsideShape',
  'addsComplexity',
  'reliesOnUntestedNovelty',
  'affectsOthers',
  'reliesOnAdviceWithoutSkin',
  'locksIn',
];

/** Complete answers without visible conditional questions (all declared, nothing by doubt). */
const full = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'bounded',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  ...overrides,
});

/** Every applicable question answered "I don't know". */
const allUnknown = (): OptionFactsAnswers => ({
  ...emptyAnswers(),
  ...Object.fromEntries(FACT_FIELDS.map((field) => [field, 'unknown'])),
});

async function seedDraft(options: string[] = ['Mudarme a Lisboa']) {
  const id = await createDraft(db, clock, {
    text: 'PRIVATE-CONTENT ¿Acepto la oferta?',
    archetype: null,
    options,
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  return { id, own: draft.options, statusQuo: draft.statusQuo! };
}

describe('applicability (D5)', () => {
  it('the 9 base questions always apply; with no answers no conditional question appears', () => {
    expect(applicableFields(emptyAnswers())).toEqual(ALWAYS);
  });

  it.each<[string, Partial<OptionFactsAnswers>, FactField, boolean]>([
    ['reversibility yes', { reversibility: 'yes' }, 'reversalCost', true],
    ['reversibility partial', { reversibility: 'partial' }, 'reversalCost', true],
    ['reversibility no', { reversibility: 'no' }, 'reversalCost', false],
    ['reversibility unknown', { reversibility: 'unknown' }, 'reversalCost', false],
    ['boundedness bounded', { lMaxBoundedness: 'bounded' }, 'lMaxMagnitude', true],
    ['boundedness unknown', { lMaxBoundedness: 'unknown' }, 'lMaxMagnitude', true],
    ['boundedness unbounded', { lMaxBoundedness: 'unbounded' }, 'lMaxMagnitude', false],
    ['addsComplexity true', { addsComplexity: true }, 'subtractiveAlternativeExists', true],
    ['addsComplexity unknown', { addsComplexity: 'unknown' }, 'subtractiveAlternativeExists', true],
    ['addsComplexity false', { addsComplexity: false }, 'subtractiveAlternativeExists', false],
    ['novelty true', { reliesOnUntestedNovelty: true }, 'longStandingAlternativeExists', true],
    ['novelty unknown', { reliesOnUntestedNovelty: 'unknown' }, 'longStandingAlternativeExists', true],
    ['novelty false', { reliesOnUntestedNovelty: false }, 'longStandingAlternativeExists', false],
    // engine-optionality-signal (D4): new choices only when it locks in or "I don't know".
    ['locksIn true', { locksIn: true }, 'opensOptions', true],
    ['locksIn unknown', { locksIn: 'unknown' }, 'opensOptions', true],
    ['locksIn false', { locksIn: false }, 'opensOptions', false],
    ['locksIn unanswered', {}, 'opensOptions', false],
  ])('%s -> %s applies: %s', (_name, answers, field, applies) => {
    expect(applicableFields({ ...emptyAnswers(), ...answers }).includes(field)).toBe(applies);
  });

  // engine-upside-magnitude (D5): asked iff no Ruin, bounded L_max, bounded Upside and a small or
  // unknown L_max magnitude (the only cases in which R2 reads it); since engine-fragility-test (D6)
  // also only with harm declared as not accelerating.
  const U_BASE: Partial<OptionFactsAnswers> = {
    ruinRisk: false,
    lMaxBoundedness: 'bounded',
    lMaxMagnitude: 'low',
    harmAccelerates: false,
    upsideShape: 'bounded',
  };
  it.each<[string, Partial<OptionFactsAnswers>, boolean]>([
    ['no Ruin, bounded, low, bounded Upside', {}, true],
    ['L_max magnitude unknown', { lMaxMagnitude: 'unknown' }, true],
    ['L_max magnitude medium', { lMaxMagnitude: 'medium' }, false],
    ['L_max magnitude high', { lMaxMagnitude: 'high' }, false],
    ['L_max magnitude unanswered', { lMaxMagnitude: undefined }, false],
    ['Ruin yes', { ruinRisk: true }, false],
    ['Ruin unknown', { ruinRisk: 'unknown' }, false],
    ['Ruin unanswered', { ruinRisk: undefined }, false],
    ['L_max unbounded', { lMaxBoundedness: 'unbounded' }, false],
    ['L_max boundedness unknown', { lMaxBoundedness: 'unknown' }, false],
    ['L_max boundedness unanswered', { lMaxBoundedness: undefined }, false],
    ['Upside open', { upsideShape: 'open' }, false],
    ['Upside unknown', { upsideShape: 'unknown' }, false],
    ['Upside unanswered', { upsideShape: undefined }, false],
    ['harm accelerates', { harmAccelerates: true }, false],
    ['harm unknown', { harmAccelerates: 'unknown' }, false],
    ['harm unanswered', { harmAccelerates: undefined }, false],
  ])('upsideMagnitude truth table: %s -> applies %s', (_name, overrides, applies) => {
    expect(applicableFields({ ...emptyAnswers(), ...U_BASE, ...overrides }).includes('upsideMagnitude')).toBe(applies);
  });

  it('upsideMagnitude and gainsFromVariability come right after upsideShape', () => {
    const fields = applicableFields({ ...allUnknown(), ...U_BASE });
    expect(fields.slice(fields.indexOf('upsideShape'), fields.indexOf('upsideShape') + 4)).toEqual([
      'upsideShape',
      'upsideMagnitude',
      'gainsFromVariability',
      'addsComplexity',
    ]);
  });

  // engine-fragility-test (D6): harmAccelerates iff no Ruin and a bounded L_max.
  const H_BASE: Partial<OptionFactsAnswers> = { ruinRisk: false, lMaxBoundedness: 'bounded' };
  it.each<[string, Partial<OptionFactsAnswers>, boolean]>([
    ['no Ruin, bounded', {}, true],
    ['no Ruin, bounded, magnitude medium', { lMaxMagnitude: 'medium' }, true],
    ['Ruin yes', { ruinRisk: true }, false],
    ['Ruin unknown', { ruinRisk: 'unknown' }, false],
    ['Ruin unanswered', { ruinRisk: undefined }, false],
    ['L_max unbounded', { lMaxBoundedness: 'unbounded' }, false],
    ['L_max boundedness unknown', { lMaxBoundedness: 'unknown' }, false],
    ['L_max boundedness unanswered', { lMaxBoundedness: undefined }, false],
  ])('harmAccelerates truth table: %s -> applies %s', (_name, overrides, applies) => {
    expect(applicableFields({ ...emptyAnswers(), ...H_BASE, ...overrides }).includes('harmAccelerates')).toBe(applies);
  });

  // engine-fragility-test (D6): gainsFromVariability iff no Ruin, bounded, harm "No" and the Upside
  // step can still give convex (open / unknown Upside, or bounded with low/unknown x far larger/unknown).
  const G_BASE: Partial<OptionFactsAnswers> = { ruinRisk: false, lMaxBoundedness: 'bounded', harmAccelerates: false };
  it.each<[string, Partial<OptionFactsAnswers>, boolean]>([
    ['Upside open', { upsideShape: 'open' }, true],
    ['Upside unknown', { upsideShape: 'unknown' }, true],
    ['Upside unanswered', { upsideShape: undefined }, false],
    ['bounded, low, far larger', { upsideShape: 'bounded', lMaxMagnitude: 'low', upsideMagnitude: 'much_larger' }, true],
    ['bounded, low, unknown', { upsideShape: 'bounded', lMaxMagnitude: 'low', upsideMagnitude: 'unknown' }, true],
    ['bounded, unknown, far larger', { upsideShape: 'bounded', lMaxMagnitude: 'unknown', upsideMagnitude: 'much_larger' }, true],
    ['bounded, unknown, unknown', { upsideShape: 'bounded', lMaxMagnitude: 'unknown', upsideMagnitude: 'unknown' }, true],
    ['bounded, low, not far larger', { upsideShape: 'bounded', lMaxMagnitude: 'low', upsideMagnitude: 'not_much_larger' }, false],
    ['bounded, low, unanswered', { upsideShape: 'bounded', lMaxMagnitude: 'low' }, false],
    ['bounded, medium', { upsideShape: 'bounded', lMaxMagnitude: 'medium', upsideMagnitude: 'much_larger' }, false],
    ['bounded, high', { upsideShape: 'bounded', lMaxMagnitude: 'high' }, false],
    ['harm accelerates', { upsideShape: 'open', harmAccelerates: true }, false],
    ['harm unknown', { upsideShape: 'open', harmAccelerates: 'unknown' }, false],
    ['harm unanswered', { upsideShape: 'open', harmAccelerates: undefined }, false],
    ['Ruin yes', { upsideShape: 'open', ruinRisk: true }, false],
    ['Ruin unknown', { upsideShape: 'open', ruinRisk: 'unknown' }, false],
    ['L_max unbounded', { upsideShape: 'open', lMaxBoundedness: 'unbounded' }, false],
    ['L_max boundedness unknown', { upsideShape: 'open', lMaxBoundedness: 'unknown' }, false],
  ])('gainsFromVariability truth table: %s -> applies %s', (_name, overrides, applies) => {
    expect(applicableFields({ ...emptyAnswers(), ...G_BASE, ...overrides }).includes('gainsFromVariability')).toBe(
      applies,
    );
  });

  it('harmAccelerates comes right after lMaxMagnitude (a question only depends on earlier ones)', () => {
    expect(applicableFields({ ...allUnknown(), ruinRisk: false, lMaxBoundedness: 'bounded', harmAccelerates: false, upsideShape: 'open' })).toEqual([
      'reversibility',
      'ruinRisk',
      'lMaxBoundedness',
      'lMaxMagnitude',
      'harmAccelerates',
      'upsideShape',
      'gainsFromVariability',
      'addsComplexity',
      'subtractiveAlternativeExists',
      'reliesOnUntestedNovelty',
      'longStandingAlternativeExists',
      'affectsOthers',
      'reliesOnAdviceWithoutSkin',
      'locksIn',
      'opensOptions',
    ]);
  });

  it('the question order is R1 -> R7', () => {
    expect(applicableFields(allUnknown())).toEqual([
      'reversibility',
      'ruinRisk',
      'lMaxBoundedness',
      'lMaxMagnitude',
      'upsideShape',
      'addsComplexity',
      'subtractiveAlternativeExists',
      'reliesOnUntestedNovelty',
      'longStandingAlternativeExists',
      'affectsOthers',
      'reliesOnAdviceWithoutSkin',
      'locksIn',
      'opensOptions',
    ]);
  });
});

describe('missingAnswers', () => {
  it('with no answers the 9 base ones are missing; with everything answered nothing is missing', () => {
    expect(missingAnswers(emptyAnswers())).toEqual(ALWAYS);
    expect(missingAnswers(full())).toEqual([]);
    expect(missingAnswers(allUnknown())).toEqual([]);
  });

  it.each(ALWAYS)('removing %s leaves it pending', (field) => {
    const answers = full();
    delete answers[field];
    expect(missingAnswers(answers)).toEqual([field]);
  });

  it.each<[Partial<OptionFactsAnswers>, FactField]>([
    [{ reversibility: 'yes' }, 'reversalCost'],
    [{ lMaxBoundedness: 'bounded', harmAccelerates: true }, 'lMaxMagnitude'],
    [{ lMaxBoundedness: 'bounded', lMaxMagnitude: 'low' }, 'harmAccelerates'],
    [{ lMaxBoundedness: 'bounded', lMaxMagnitude: 'low', harmAccelerates: false, upsideShape: 'open' }, 'gainsFromVariability'],
    [{ addsComplexity: true }, 'subtractiveAlternativeExists'],
    [{ reliesOnUntestedNovelty: 'unknown' }, 'longStandingAlternativeExists'],
    [{ locksIn: true }, 'opensOptions'],
    [{ locksIn: 'unknown' }, 'opensOptions'],
  ])('an unanswered visible conditional question is also pending (%o -> %s)', (overrides, field) => {
    expect(missingAnswers(full(overrides))).toEqual([field]);
  });

  it('a hidden conditional question does not block even if it has an old value', () => {
    expect(missingAnswers(full({ reversibility: 'no', reversalCost: undefined }))).toEqual([]);
  });
});

describe('validateFactsInput', () => {
  const opts = [
    { id: 1, isStatusQuo: true },
    { id: 2, isStatusQuo: false },
  ];

  it.each<[string, readonly { id: number; isStatusQuo: boolean }[], AnswersByOptionId, string | null]>([
    ['valid', opts, { 1: full(), 2: allUnknown() }, null],
    ['no user Options', [{ id: 1, isStatusQuo: true }], { 1: full() }, 'options_required'],
    ['an Option is missing', opts, { 1: full() }, 'option_mismatch'],
    ['an extra Option', opts, { 1: full(), 2: full(), 3: full() }, 'option_mismatch'],
    ['invalid value', opts, { 1: full(), 2: full({ reversibility: 'maybe' as never }) }, 'invalid_answer'],
    ['invalid domain', opts, { 1: full(), 2: full({ ruinDomains: ['money' as never] }) }, 'invalid_answer'],
    ['long text', opts, { 1: full(), 2: full({ lMaxText: 'x'.repeat(201) }) }, 'text_too_long'],
    ['pending question', opts, { 1: full(), 2: emptyAnswers() }, 'answer_required'],
  ])('%s -> %s', (_name, options, answers, code) => {
    expect(validateFactsInput(options, answers)?.code ?? null).toBe(code);
  });

  it('text is measured after trim (200 surrounded by spaces is valid)', () => {
    expect(validateFactsInput(opts, { 1: full(), 2: full({ upsideText: `  ${'x'.repeat(200)}  ` }) })).toBeNull();
  });
});

describe('confirmFacts', () => {
  it('scenario 1: stores one row per Option with Clock dates, marks the confirmation and moves the Dilemma to evaluated', async () => {
    const { id, own, statusQuo } = await seedDraft();
    clock.advanceBy(5000);

    await confirmFacts(db, clock, id, {
      [own[0].id]: full({
        reversibility: 'yes',
        reversalCost: 'low',
        ruinRisk: true,
        ruinDomains: ['finances', 'finances', 'health'],
        lMaxText: '  Perder 3.000 €  ',
        lMaxBoundedness: 'bounded',
        lMaxMagnitude: 'unknown',
        upsideShape: 'open',
        addsComplexity: true,
        subtractiveAlternativeExists: false,
        reliesOnUntestedNovelty: 'unknown',
        longStandingAlternativeExists: true,
      }),
      [statusQuo.id]: allUnknown(),
    });

    expect(await db.getFirst('SELECT status, facts_confirmed_at, updated_at FROM dilemma WHERE id = ?', [id])).toEqual({
      status: 'evaluated',
      facts_confirmed_at: NOW + 5000,
      updated_at: NOW + 5000,
    });
    const rows = await db.getAll<Record<string, unknown>>('SELECT * FROM option_facts ORDER BY option_id');
    expect(rows).toEqual([
      {
        option_id: statusQuo.id,
        reversibility: null,
        reversal_cost: null,
        ruin_risk: null,
        ruin_domains_json: '[]',
        l_max_text: '',
        l_max_boundedness: null,
        l_max_magnitude: null,
        upside_text: '',
        upside_shape: null,
        affects_others: null,
        relies_on_advice_without_skin: null,
        relies_on_untested_novelty: null,
        long_standing_alternative_exists: null,
        adds_complexity: null,
        subtractive_alternative_exists: null,
        upside_magnitude: null,
        harm_accelerates: null,
        gains_from_variability: null,
        locks_in: null,
        opens_options: null,
        updated_at: NOW + 5000,
      },
      {
        option_id: own[0].id,
        reversibility: 'yes',
        reversal_cost: 'low',
        ruin_risk: 1,
        ruin_domains_json: '["finances","health"]',
        l_max_text: 'Perder 3.000 €',
        l_max_boundedness: 'bounded',
        l_max_magnitude: null,
        upside_text: '',
        upside_shape: 'open',
        affects_others: 0,
        relies_on_advice_without_skin: 0,
        relies_on_untested_novelty: null,
        long_standing_alternative_exists: 1,
        adds_complexity: 1,
        subtractive_alternative_exists: 0,
        upside_magnitude: null,
        harm_accelerates: null,
        gains_from_variability: null,
        locks_in: 0,
        opens_options: null,
        updated_at: NOW + 5000,
      },
    ]);
  });

  it('upsideMagnitude: stored when it applies, "I don\'t know" and non-applicable as NULL; loadConfirmedFacts reads it', async () => {
    const { id, own, statusQuo } = await seedDraft(['A', 'B']);
    const bounded = {
      ruinRisk: false,
      lMaxBoundedness: 'bounded',
      lMaxMagnitude: 'low',
      harmAccelerates: false,
      upsideShape: 'bounded',
      gainsFromVariability: true,
    } as const;
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({ ...bounded, upsideMagnitude: 'much_larger' }),
      [own[1].id]: full({ ...bounded, upsideMagnitude: 'unknown' }),
      // Medium loss: the question does not apply and an old value in the state is not stored.
      [statusQuo.id]: full({ ...bounded, lMaxMagnitude: 'medium', upsideMagnitude: 'much_larger' }),
    });
    expect(await db.getAll('SELECT option_id, upside_magnitude FROM option_facts ORDER BY option_id')).toEqual(
      [
        { option_id: own[0].id, upside_magnitude: 'much_larger' },
        { option_id: own[1].id, upside_magnitude: null },
        { option_id: statusQuo.id, upside_magnitude: null },
      ].sort((a, b) => a.option_id - b.option_id),
    );
    const facts = (await loadConfirmedFacts(db, id))!;
    const byId = (optionId: number) => facts.options.find((o) => o.optionId === optionId)!;
    expect(byId(own[0].id).upside).toEqual({ text: '', shape: 'bounded', magnitude: 'much_larger' });
    expect(byId(own[1].id).upside.magnitude).toBeNull();
    expect(byId(statusQuo.id).upside.magnitude).toBeNull();
    const form = (await loadFactsForm(db, id))!;
    expect(form.options[0].answers.upsideMagnitude).toBe('much_larger');
    expect(form.options[1].answers.upsideMagnitude).toBe('unknown');
    expect('upsideMagnitude' in form.options[2].answers).toBe(false);
  });

  it('a row from before v7 (upside_magnitude NULL) reopens with "I don\'t know" when the question applies', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const bounded = {
      ruinRisk: false,
      lMaxBoundedness: 'bounded',
      lMaxMagnitude: 'low',
      harmAccelerates: false,
      upsideShape: 'bounded',
      gainsFromVariability: true,
    } as const;
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({ ...bounded, upsideMagnitude: 'much_larger' }),
      [statusQuo.id]: full({ ...bounded, upsideMagnitude: 'not_much_larger' }),
    });
    // Simulates the v6 -> v7 migration: the new column is NULL for every existing row.
    await db.run('UPDATE option_facts SET upside_magnitude = NULL');
    const form = (await loadFactsForm(db, id))!;
    expect(form.options.map(({ answers }) => answers.upsideMagnitude)).toEqual(['unknown', 'unknown']);
    expect(missingAnswers(form.options[0].answers)).toEqual([]);
  });

  it('harmAccelerates / gainsFromVariability: stored when they apply, "I don\'t know" and non-applicable as NULL; loadConfirmedFacts reads them', async () => {
    const { id, own, statusQuo } = await seedDraft(['A', 'B', 'C']);
    const base = { ruinRisk: false, lMaxBoundedness: 'bounded', lMaxMagnitude: 'low', upsideShape: 'open' } as const;
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({ ...base, harmAccelerates: false, gainsFromVariability: true }),
      [own[1].id]: full({ ...base, harmAccelerates: false, gainsFromVariability: 'unknown' }),
      // Accelerating harm: gains does not apply and an old value in the state is not stored.
      [own[2].id]: full({ ...base, harmAccelerates: true, gainsFromVariability: true }),
      // Ruin: neither applies.
      [statusQuo.id]: full({ ...base, ruinRisk: true, harmAccelerates: false, gainsFromVariability: false }),
    });
    expect(
      await db.getAll('SELECT option_id, harm_accelerates, gains_from_variability FROM option_facts ORDER BY option_id'),
    ).toEqual(
      [
        { option_id: own[0].id, harm_accelerates: 0, gains_from_variability: 1 },
        { option_id: own[1].id, harm_accelerates: 0, gains_from_variability: null },
        { option_id: own[2].id, harm_accelerates: 1, gains_from_variability: null },
        { option_id: statusQuo.id, harm_accelerates: null, gains_from_variability: null },
      ].sort((a, b) => a.option_id - b.option_id),
    );
    const facts = (await loadConfirmedFacts(db, id))!;
    const byId = (optionId: number) => facts.options.find((o) => o.optionId === optionId)!;
    expect(byId(own[0].id)).toMatchObject({ harmAccelerates: false, gainsFromVariability: true });
    expect(byId(own[1].id)).toMatchObject({ harmAccelerates: false, gainsFromVariability: null });
    expect(byId(own[2].id)).toMatchObject({ harmAccelerates: true, gainsFromVariability: null });
    expect(byId(statusQuo.id)).toMatchObject({ harmAccelerates: null, gainsFromVariability: null });
    const evaluation = evaluate(facts);
    expect(evaluation.engineVersion).toBe('0.10.0');
    expect(evaluation.asymmetry.options.map((o) => [o.optionId, o.profile, o.byDoubt])).toEqual([
      [own[0].id, 'convex', false],
      [own[1].id, 'linear', true],
      [own[2].id, 'concave', false],
      [statusQuo.id, 'concave', false],
    ]);
    const form = (await loadFactsForm(db, id))!;
    expect(form.options[1].answers.gainsFromVariability).toBe('unknown');
    expect('gainsFromVariability' in form.options[2].answers).toBe(false);
    expect('harmAccelerates' in form.options[3].answers).toBe(false);
  });

  it('a row from before v8 (harm_accelerates NULL) reopens with harm "I don\'t know" and hides the questions that depend on it', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const bounded = {
      ruinRisk: false,
      lMaxBoundedness: 'bounded',
      lMaxMagnitude: 'low',
      harmAccelerates: false,
      upsideShape: 'bounded',
      upsideMagnitude: 'much_larger',
      gainsFromVariability: true,
    } as const;
    await confirmFacts(db, clock, id, { [own[0].id]: full(bounded), [statusQuo.id]: full() });
    // Simulates the v7 -> v8 migration: the new columns are NULL for every existing row.
    await db.run('UPDATE option_facts SET harm_accelerates = NULL, gains_from_variability = NULL');
    const form = (await loadFactsForm(db, id))!;
    const answers = form.options[0].answers;
    expect(answers.harmAccelerates).toBe('unknown');
    // Depend on harm being "No": removed (the stored upside magnitude is not restored).
    expect('upsideMagnitude' in answers).toBe(false);
    expect('gainsFromVariability' in answers).toBe(false);
    expect(missingAnswers(answers)).toEqual([]);
    // The status quo (unbounded loss) does not ask the harm question.
    expect('harmAccelerates' in form.options[1].answers).toBe(false);
    // The pre-v8 evaluated Option is now concave by doubt.
    const evaluation = evaluate((await loadConfirmedFacts(db, id))!);
    expect(evaluation.asymmetry.options.find((o) => o.optionId === own[0].id)).toEqual({
      optionId: own[0].id,
      profile: 'concave',
      byDoubt: true,
      reasons: ['no_ruin_risk', 'l_max_bounded', 'harm_acceleration_unknown'],
    });
  });

  it('non-applicable questions are stored as NULL even if the state has an old value; without Ruin no domains are stored', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({
        reversibility: 'no',
        reversalCost: 'high',
        ruinRisk: false,
        ruinDomains: ['health'],
        lMaxBoundedness: 'unbounded',
        lMaxMagnitude: 'low',
        addsComplexity: false,
        subtractiveAlternativeExists: true,
        reliesOnUntestedNovelty: false,
        longStandingAlternativeExists: true,
      }),
      [statusQuo.id]: full(),
    });
    expect(
      await db.getFirst(
        `SELECT reversal_cost, ruin_domains_json, l_max_magnitude, subtractive_alternative_exists,
                long_standing_alternative_exists FROM option_facts WHERE option_id = ?`,
        [own[0].id],
      ),
    ).toEqual({
      reversal_cost: null,
      ruin_domains_json: '[]',
      l_max_magnitude: null,
      subtractive_alternative_exists: null,
      long_standing_alternative_exists: null,
    });
  });

  it.each<[string, (ids: { own: number; sq: number }) => AnswersByOptionId, string]>([
    ['a pending question', ({ own, sq }) => ({ [own]: full({ affectsOthers: undefined }), [sq]: full() }), 'answer_required'],
    ['everything empty', ({ own, sq }) => ({ [own]: emptyAnswers(), [sq]: emptyAnswers() }), 'answer_required'],
    ['the status quo is missing', ({ own }) => ({ [own]: full() }), 'option_mismatch'],
    ['a foreign id', ({ own, sq }) => ({ [own]: full(), [sq]: full(), 4242: full() }), 'option_mismatch'],
    ['an invalid value', ({ own, sq }) => ({ [own]: full({ ruinRisk: 'yes' as never }), [sq]: full() }), 'invalid_answer'],
    ['a long text', ({ own, sq }) => ({ [own]: full({ upsideText: 'x'.repeat(201) }), [sq]: full() }), 'text_too_long'],
  ])('with %s throws FactsValidationError and writes nothing', async (_name, build, code) => {
    const { id, own, statusQuo } = await seedDraft();
    const before = await snapshot();
    clock.advanceBy(1000);

    const error = await confirmFacts(db, clock, id, build({ own: own[0].id, sq: statusQuo.id })).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(FactsValidationError);
    expect((error as FactsValidationError).code).toBe(code);
    expect(await snapshot()).toEqual(before);
    expect(await count('option_facts')).toBe(0);
  });

  it('scenario 7: without user Options throws options_required and writes nothing', async () => {
    const { id, statusQuo } = await seedDraft([]);
    const before = await snapshot();
    await expect(confirmFacts(db, clock, id, { [statusQuo.id]: full() })).rejects.toMatchObject({ code: 'options_required' });
    expect(await snapshot()).toEqual(before);
    expect(await loadFactsForm(db, id)).toMatchObject({ options: [{ option: { id: statusQuo.id } }] });
  });

  it.each(['committed', 'discarded'] as const)(
    'scenario 8: a %s Dilemma throws DraftNotEditableError without changes and has no form',
    async (status) => {
      const dilemma = await createDilemmaRepository(db, clock).create({ text: 'x', language: 'es', status });
      const sq = await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
      const own = await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
      const before = await snapshot();
      clock.advanceBy(1000);

      await expect(confirmFacts(db, clock, dilemma.id, { [sq.id]: full(), [own.id]: full() })).rejects.toBeInstanceOf(
        DraftNotEditableError,
      );
      expect(await snapshot()).toEqual(before);
      expect(await count('option_facts')).toBe(0);
      expect(await loadFactsForm(db, dilemma.id)).toBeNull();
    },
  );

  it('D1: an evaluated Dilemma can be reconfirmed ("Correct Facts"): stays evaluated with a new date', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() });
    expect((await loadFactsForm(db, id))?.dilemma.status).toBe('evaluated');
    clock.advanceBy(1000);
    await confirmFacts(db, clock, id, { [own[0].id]: full({ reversibility: 'yes', reversalCost: 'low' }), [statusQuo.id]: full() });
    expect(await db.getFirst('SELECT status, facts_confirmed_at, updated_at FROM dilemma WHERE id = ?', [id])).toEqual({
      status: 'evaluated',
      facts_confirmed_at: NOW + 1000,
      updated_at: NOW + 1000,
    });
    expect(await db.getFirst('SELECT reversibility FROM option_facts WHERE option_id = ?', [own[0].id])).toEqual({
      reversibility: 'yes',
    });
  });

  it('D1: the Engine runs before writing with the Facts to be stored; if it throws, nothing is written', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const before = await snapshot();
    evaluateMock.mockClear();
    evaluateMock.mockImplementationOnce(() => {
      throw new EngineInputError('invalid_fact_value', 'reversibility');
    });
    await expect(
      confirmFacts(db, clock, id, { [own[0].id]: full({ affectsOthers: 'unknown' }), [statusQuo.id]: full() }),
    ).rejects.toBeInstanceOf(EngineInputError);
    expect(await snapshot()).toEqual(before);
    const [facts] = evaluateMock.mock.calls[0];
    expect(facts.confirmedByUser).toBe(true);
    expect(facts.options.map((o) => [o.optionId, o.isStatusQuo, o.affectsOthers])).toEqual([
      [own[0].id, false, null],
      [statusQuo.id, true, false],
    ]);
  });

  it('a missing id throws DraftNotEditableError; the message carries only the id', async () => {
    const error = await confirmFacts(db, clock, 999, {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftNotEditableError);
    expect((error as Error).message).toBe('draft_not_editable: 999');
  });
});

// crisis-signal-interruption (D1c, D4): the crisis gate runs before the Engine and writes nothing.
describe('confirmFacts: crisis signal', () => {
  it.each([
    ['lMaxText (ES)', { lMaxText: 'Si sale mal pienso en quitarme la vida' }],
    ['upsideText (EN)', { upsideText: 'Maybe I would stop wanting to kill myself' }],
  ])('scenario 5: local signal in %s -> local CrisisSignalError before evaluate(), no writes', async (_name, overrides) => {
    const { id, own, statusQuo } = await seedDraft();
    const before = await snapshot();
    evaluateMock.mockClear();
    const error = await confirmFacts(db, clock, id, { [own[0].id]: full(overrides), [statusQuo.id]: full() }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ code: 'crisis_signal', source: 'local' });
    expect((error as Error).message).toBe('crisis_signal (local)');
    expect(evaluateMock).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
    expect(await db.getFirst('SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?', [id])).toEqual({
      status: 'draft',
      facts_confirmed_at: null,
    });
  });

  it('local signal in the Dilemma text or in an Option -> local CrisisSignalError', async () => {
    const { id, own, statusQuo } = await seedDraft(['Mudarme lejos porque mi pareja me pega']);
    await expect(
      confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() }),
    ).rejects.toMatchObject({ code: 'crisis_signal', source: 'local' });
    expect(await count('option_facts')).toBe(0);
  });

  it('persisted LLM flag (D4): rejects with source llm; editing the text releases the block', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const form = (await loadFactsForm(db, id))!;
    await createLlmCrisisFlagRepository(db).flag(
      id,
      crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]),
    );
    const answers = { [own[0].id]: full(), [statusQuo.id]: full() };
    evaluateMock.mockClear();
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(evaluateMock).not.toHaveBeenCalled();
    expect(await count('option_facts')).toBe(0);

    await saveDraft(db, clock, id, {
      text: 'PRIVATE-CONTENT ¿Acepto la oferta de Oporto?',
      archetype: null,
      options: [{ id: own[0].id, description: own[0].description }],
    });
    await confirmFacts(db, clock, id, answers);
    expect(await count('option_facts')).toBe(2);
  });

  it('another Dilemma\'s flag does not block', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const other = await seedDraft();
    const form = (await loadFactsForm(db, id))!;
    // Same content, another Dilemma: the flag is per Dilemma.
    await createLlmCrisisFlagRepository(db).flag(
      other.id,
      crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]),
    );
    await confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() });
    expect(await count('option_facts')).toBe(2);
  });

  it('flagged A -> edited to B (flagged too) -> edited back to A blocks again (every fingerprint is kept, D1)', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const answers = { [own[0].id]: full(), [statusQuo.id]: full() };
    const flagged = async () => ({ ok: true as const, result: CRISIS_RESULT });
    const edit = (text: string) =>
      saveDraft(db, clock, id, { text, archetype: null, options: [{ id: own[0].id, description: own[0].description }] });

    await expect(requestPrefill(db, id, flagged)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    await edit('PRIVATE-CONTENT ¿Acepto la oferta de Oporto?');
    await expect(requestPrefill(db, id, flagged)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(await count('llm_crisis_flag')).toBe(2);
    await edit('PRIVATE-CONTENT ¿Acepto la oferta?');

    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(await count('option_facts')).toBe(0);

    await edit('PRIVATE-CONTENT ¿Acepto la oferta de Braga?');
    await confirmFacts(db, clock, id, answers);
    expect(await count('option_facts')).toBe(2);
  });

  it('false positives in the free texts do not interrupt', async () => {
    const { id, own, statusQuo } = await seedDraft(['Cortar gastos y matar el tiempo con un curso']);
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({ lMaxText: 'Un año en un trabajo sin salida', upsideText: 'Me muero de ganas de empezar' }),
      [statusQuo.id]: full(),
    });
    expect(await count('option_facts')).toBe(2);
  });
});

// persist-llm-crisis-flag (D4): the restart is a new handle on the same file **and** a fresh module
// registry (no module-level state can carry the flag).
describe('persisted LLM flag across an app restart', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-llm-flag-'));
    file = path.join(dir, 'antifragile.db');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a flag written by requestPrefill blocks confirmFacts after closing and reopening the file; edited content is accepted', async () => {
    const first = await createNodeSqliteDatabase(file);
    await runMigrations(first);
    const id = await createDraft(first, clock, {
      text: 'PRIVATE-CONTENT ¿Dejo la consultora?',
      archetype: null,
      options: ['Abrir la cafetería'],
      language: 'es',
      statusQuoLabel: SQ_ES,
    });
    await expect(requestPrefill(first, id, async () => ({ ok: true, result: CRISIS_RESULT }))).resolves.toEqual({
      ok: false,
      code: 'crisis_signal',
    });
    await first.close();

    await jest.isolateModulesAsync(async () => {
      // `require` inside `isolateModulesAsync` loads fresh copies (dynamic `import()` needs VM modules in Jest).
      /* eslint-disable @typescript-eslint/no-require-imports */
      const freshDb = require('@/db') as typeof import('@/db');
      const freshTesting = require('@/db/testing/nodeSqliteDatabase') as typeof import('@/db/testing/nodeSqliteDatabase');
      const freshIntake = require('@/intake') as typeof import('@/intake');
      /* eslint-enable @typescript-eslint/no-require-imports */
      expect(freshIntake.confirmFacts).not.toBe(confirmFacts);
      const reopened = await freshTesting.createNodeSqliteDatabase(file);
      try {
        await expect(freshDb.runMigrations(reopened)).resolves.toEqual({ from: 10, to: 10 });
        const draft = (await freshIntake.loadDraft(reopened, id))!;
        const answers = { [draft.options[0].id]: full(), [draft.statusQuo!.id]: full() };
        const before = await reopened.getAll('SELECT * FROM dilemma ORDER BY id');

        await expect(freshIntake.confirmFacts(reopened, clock, id, answers)).rejects.toMatchObject({
          name: 'CrisisSignalError',
          code: 'crisis_signal',
          source: 'llm',
        });
        expect(await reopened.getAll('SELECT * FROM dilemma ORDER BY id')).toEqual(before);
        expect(await reopened.getFirst('SELECT COUNT(*) AS n FROM option_facts')).toEqual({ n: 0 });
        expect(await reopened.getFirst('SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?', [id])).toEqual({
          status: 'draft',
          facts_confirmed_at: null,
        });

        await freshIntake.saveDraft(reopened, clock, id, {
          text: 'PRIVATE-CONTENT ¿Dejo la consultora el año que viene?',
          archetype: null,
          options: [{ id: draft.options[0].id, description: draft.options[0].description }],
        });
        await freshIntake.confirmFacts(reopened, clock, id, answers);
        expect(await reopened.getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
      } finally {
        await reopened.close();
      }
    });
  });
});

describe('loadFactsForm (scenario 4: reopen)', () => {
  it('unconfirmed: user Options by position, status quo last, empty answers', async () => {
    const { id, own, statusQuo } = await seedDraft(['A', 'B']);
    const form = await loadFactsForm(db, id);
    expect(form?.confirmedAt).toBeNull();
    expect(form?.options.map(({ option }) => option.id)).toEqual([own[0].id, own[1].id, statusQuo.id]);
    expect(form?.options.every(({ answers }) => missingAnswers(answers).length === ALWAYS.length)).toBe(true);
  });

  it('confirmed: returns every answer, "I don\'t know" as unknown and hidden conditional questions unanswered', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const ownAnswers = full({
      reversibility: 'partial',
      reversalCost: 'unknown',
      ruinRisk: true,
      ruinDomains: ['legal'],
      lMaxText: 'Algo',
      lMaxBoundedness: 'unknown',
      lMaxMagnitude: 'high',
      upsideText: 'Mucho',
      upsideShape: 'unknown',
      addsComplexity: true,
      subtractiveAlternativeExists: 'unknown',
    });
    await confirmFacts(db, clock, id, { [own[0].id]: ownAnswers, [statusQuo.id]: allUnknown() });

    const form = await loadFactsForm(db, id);
    expect(form?.confirmedAt).toBe(NOW);
    expect(form?.options[0].answers).toEqual(ownAnswers);
    expect(form?.options[1].answers).toEqual({
      ...emptyAnswers(),
      reversibility: 'unknown',
      ruinRisk: 'unknown',
      lMaxBoundedness: 'unknown',
      lMaxMagnitude: 'unknown',
      upsideShape: 'unknown',
      addsComplexity: 'unknown',
      subtractiveAlternativeExists: 'unknown',
      reliesOnUntestedNovelty: 'unknown',
      longStandingAlternativeExists: 'unknown',
      affectsOthers: 'unknown',
      reliesOnAdviceWithoutSkin: 'unknown',
      locksIn: 'unknown',
      opensOptions: 'unknown',
    });
  });

  it('changing an answer and confirming again updates it (same row, new updated_at)', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, { [own[0].id]: full(), [statusQuo.id]: full() });
    clock.advanceBy(1000);
    await confirmFacts(db, clock, id, { [own[0].id]: full({ affectsOthers: true }), [statusQuo.id]: full() });
    expect(await count('option_facts')).toBe(2);
    expect(await db.getFirst('SELECT affects_others, updated_at FROM option_facts WHERE option_id = ?', [own[0].id])).toEqual({
      affects_others: 1,
      updated_at: NOW + 1000,
    });
    expect((await loadFactsForm(db, id))?.confirmedAt).toBe(NOW + 1000);
  });
});

describe('Q8: stable Option identity', () => {
  // Draft with confirmed Facts and `status = 'draft'`: since `evaluation-screen`, confirming moves to
  // `evaluated`, so this state only exists in legacy data (D9); it is simulated by moving the
  // Dilemma back to `draft` after confirming.
  async function confirmed() {
    const seeded = await seedDraft(['A', 'B']);
    await confirmFacts(db, clock, seeded.id, {
      [seeded.own[0].id]: full({ affectsOthers: true }),
      [seeded.own[1].id]: full(),
      [seeded.statusQuo.id]: full(),
    });
    await db.run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [seeded.id]);
    return seeded;
  }

  it('scenario 5: renaming keeps id and Facts and clears the confirmation; the form stays prefilled', async () => {
    const { id, own } = await confirmed();
    clock.advanceBy(1000);

    await saveDraft(db, clock, id, {
      text: 'Texto',
      archetype: null,
      options: [
        { id: own[0].id, description: 'A renombrada' },
        { id: own[1].id, description: 'B' },
      ],
    });

    const draft = await loadDraft(db, id);
    expect(draft?.options.map((o) => [o.id, o.description])).toEqual([
      [own[0].id, 'A renombrada'],
      [own[1].id, 'B'],
    ]);
    expect(draft?.dilemma.factsConfirmedAt).toBeNull();
    expect(await count('option_facts')).toBe(3);
    const form = await loadFactsForm(db, id);
    expect(form?.confirmedAt).toBeNull();
    expect(form?.options[0].answers.affectsOthers).toBe(true);
    expect(await loadConfirmedFacts(db, id)).toBeNull();
  });

  it('reordering keeps ids (temporary positions without clashing with UNIQUE)', async () => {
    const { id, own } = await confirmed();
    await saveDraft(db, clock, id, {
      text: 'Texto',
      archetype: null,
      options: [
        { id: own[1].id, description: 'B' },
        { id: own[0].id, description: 'A' },
      ],
    });
    expect((await loadDraft(db, id))?.options.map((o) => [o.id, o.position])).toEqual([
      [own[1].id, 1],
      [own[0].id, 2],
    ]);
  });

  it('scenario 6: removing cascades the delete to its Facts; the new one stays unanswered and blocks confirmation', async () => {
    const { id, own, statusQuo } = await confirmed();
    await saveDraft(db, clock, id, {
      text: 'Texto',
      archetype: null,
      options: [{ id: own[1].id, description: 'B' }, 'C nueva'],
    });

    const draft = (await loadDraft(db, id))!;
    const added = draft.options[1];
    expect(added.id).not.toBe(own[0].id);
    expect(await db.getAll('SELECT option_id FROM option_facts ORDER BY option_id')).toEqual([
      { option_id: statusQuo.id },
      { option_id: own[1].id },
    ]);
    const form = (await loadFactsForm(db, id))!;
    expect(missingAnswers(form.options.find(({ option }) => option.id === added.id)!.answers)).toEqual(ALWAYS);

    const answers = Object.fromEntries(form.options.map(({ option, answers: a }) => [option.id, a]));
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'answer_required', optionId: added.id });
    await confirmFacts(db, clock, id, { ...answers, [added.id]: full() });
    expect(await count('option_facts')).toBe(3);
  });

  it.each<[string, (own: number[], sq: number) => (string | { id: number; description: string })[]]>([
    ['the status quo id', (_own, sq) => [{ id: sq, description: 'x' }]],
    ['an id from another Dilemma', () => [{ id: 9999, description: 'x' }]],
    ['a repeated id', (own) => [{ id: own[0], description: 'x' }, { id: own[0], description: 'y' }]],
  ])('saveDraft with %s throws unknown_option without writing', async (_name, build) => {
    const { id, own, statusQuo } = await confirmed();
    const before = await snapshot();
    await expect(
      saveDraft(db, clock, id, { text: 'Otro', archetype: null, options: build(own.map((o) => o.id), statusQuo.id) }),
    ).rejects.toMatchObject({ code: 'unknown_option' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('loadConfirmedFacts (contract for evaluation-screen)', () => {
  it('null if it does not exist or is not confirmed', async () => {
    const { id } = await seedDraft();
    expect(await loadConfirmedFacts(db, id)).toBeNull();
    expect(await loadConfirmedFacts(db, 999)).toBeNull();
  });

  it('returns confirmed DilemmaFacts with "I don\'t know" as null, accepted by the 7 Engine rules', async () => {
    const { id, own, statusQuo } = await seedDraft();
    await confirmFacts(db, clock, id, {
      [own[0].id]: full({
        reversibility: 'yes',
        reversalCost: 'low',
        ruinRisk: true,
        ruinDomains: ['health'],
        lMaxText: 'Texto L',
        lMaxBoundedness: 'bounded',
        lMaxMagnitude: 'medium',
        upsideText: 'Texto U',
        upsideShape: 'open',
        addsComplexity: true,
        subtractiveAlternativeExists: true,
        reliesOnUntestedNovelty: true,
        longStandingAlternativeExists: false,
        affectsOthers: true,
        reliesOnAdviceWithoutSkin: false,
        locksIn: true,
        opensOptions: false,
      }),
      [statusQuo.id]: allUnknown(),
    });

    const facts = await loadConfirmedFacts(db, id);
    expect(facts).toEqual({
      confirmedByUser: true,
      candidateAssumptions: [],
      options: [
        {
          optionId: own[0].id,
          isStatusQuo: false,
          reversibility: 'yes',
          reversalCost: 'low',
          ruinRisk: true,
          ruinDomains: ['health'],
          lMax: { text: 'Texto L', boundedness: 'bounded', magnitude: 'medium' },
          upside: { text: 'Texto U', shape: 'open', magnitude: null },
          harmAccelerates: null,
          gainsFromVariability: null,
          affectsOthers: true,
          reliesOnAdviceWithoutSkin: false,
          locksIn: true,
          opensOptions: false,
          reliesOnUntestedNovelty: true,
          longStandingAlternativeExists: false,
          addsComplexity: true,
          subtractiveAlternativeExists: true,
        },
        {
          optionId: statusQuo.id,
          isStatusQuo: true,
          reversibility: null,
          reversalCost: null,
          ruinRisk: null,
          ruinDomains: [],
          lMax: { text: '', boundedness: null, magnitude: null },
          upside: { text: '', shape: null, magnitude: null },
          harmAccelerates: null,
          gainsFromVariability: null,
          affectsOthers: null,
          reliesOnAdviceWithoutSkin: null,
          locksIn: null,
          opensOptions: null,
          reliesOnUntestedNovelty: null,
          longStandingAlternativeExists: null,
          addsComplexity: null,
          subtractiveAlternativeExists: null,
        },
      ],
    });

    for (const classify of [
      classifyReversibility,
      classifyAsymmetry,
      classifyBarbell,
      classifyViaNegativa,
      classifyLindy,
      classifySkinInTheGame,
      classifyOptionality,
    ]) {
      expect(() => classify(facts!)).not.toThrow();
    }
    // "I don't know" in R1 -> Ventana by doubt (never a default value).
    const r1 = classifyReversibility(facts!);
    expect(r1.options[1]).toMatchObject({ optionId: statusQuo.id, class: 'ventana', byDoubt: true });
    expect(r1.options[0]).toMatchObject({ class: 'ventana', byDoubt: false });
  });

  it('with everything declared without doubt, the status quo can be a Canica with no by-doubt Signals', async () => {
    const { id, own, statusQuo } = await seedDraft();
    const declared = full({ reversibility: 'yes', reversalCost: 'low' });
    await confirmFacts(db, clock, id, { [own[0].id]: declared, [statusQuo.id]: declared });
    const facts = (await loadConfirmedFacts(db, id))!;
    expect(classifyReversibility(facts).class).toBe('canica');
    expect(classifySkinInTheGame(facts).options.every((o) => !o.signal)).toBe(true);
  });
});

describe('privacy', () => {
  it('no console.* call or error message contains the content', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    try {
      const { id, own, statusQuo } = await seedDraft(['PRIVATE-CONTENT option']);
      const errors: unknown[] = [];
      await confirmFacts(db, clock, id, {
        [own[0].id]: full({ lMaxText: 'PRIVATE-CONTENT L', upsideText: 'x'.repeat(300) }),
        [statusQuo.id]: full(),
      }).catch((e: unknown) => errors.push(e));
      await confirmFacts(db, clock, id, {
        [own[0].id]: full({ lMaxText: 'PRIVATE-CONTENT L' }),
        [statusQuo.id]: full(),
      });
      await loadConfirmedFacts(db, id);
      expect(errors).toHaveLength(1);
      expect(String((errors[0] as Error).message)).not.toContain('PRIVATE-CONTENT');
      const logged = spies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
      expect(logged.filter((line) => line.includes('PRIVATE-CONTENT'))).toEqual([]);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});
