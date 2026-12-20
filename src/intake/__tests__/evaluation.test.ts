// evaluation-screen: Evaluation service (view with D4 priority, mapping of codes to i18n keys,
// loading and listing) on node:sqlite with real migrations and a fixed clock.
import { createDilemmaRepository, createOptionRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { evaluate, type DilemmaFacts, type OptionFacts } from '@/engine';
import { i18n } from '@/i18n';
import { en } from '@/i18n/locales/en';
import { es } from '@/i18n/locales/es';
import { createFixedClock, type FixedClock } from '@/lib/clock';

import {
  ASYMMETRY_REASON_KEYS,
  buildEvaluationView,
  confirmFacts,
  createDraft,
  emptyAnswers,
  listEvaluated,
  loadDraft,
  loadEvaluation,
  REVERSIBILITY_REASON_KEYS,
  SIGNAL_CODES,
  type OptionFactsAnswers,
} from '..';

const NOW = new Date('2026-12-08T09:00:00.000Z').getTime();

function option(overrides: Partial<OptionFacts>): OptionFacts {
  return {
    optionId: 1,
    isStatusQuo: false,
    reversibility: 'yes',
    reversalCost: 'low',
    ruinRisk: false,
    ruinDomains: [],
    lMax: { text: '', boundedness: 'bounded', magnitude: 'low' },
    upside: { text: '', shape: 'open', magnitude: null },
    harmAccelerates: false,
    gainsFromVariability: true,
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    reliesOnUntestedNovelty: false,
    longStandingAlternativeExists: null,
    addsComplexity: false,
    subtractiveAlternativeExists: null,
    locksIn: false,
    opensOptions: null,
    ...overrides,
  };
}

const facts = (options: OptionFacts[]): DilemmaFacts => ({ options, candidateAssumptions: [], confirmedByUser: true });

// 1: linear Canica with firm Signals (Barbell, Lindy) and by-doubt ones (Via Negativa, Skin in the Game).
// 2: firm Ventana, firm concave. 3 (status quo): Ventana by doubt, concave by doubt, Barbell by doubt.
const MIXED = facts([
  option({
    optionId: 3,
    isStatusQuo: true,
    reversibility: null,
    ruinRisk: null,
    lMax: { text: '', boundedness: null, magnitude: null },
    upside: { text: '', shape: null, magnitude: null },
  }),
  option({
    optionId: 1,
    lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
    upside: { text: '', shape: 'bounded', magnitude: null },
    addsComplexity: null,
    reliesOnUntestedNovelty: true,
    longStandingAlternativeExists: true,
    affectsOthers: null,
  }),
  option({ optionId: 2, reversibility: 'no', lMax: { text: '', boundedness: 'unbounded', magnitude: null } }),
]);

describe('buildEvaluationView (D4)', () => {
  const view = buildEvaluationView(evaluate(MIXED), [{ id: 1 }, { id: 2 }, { id: 3 }]);

  it('Dilemma class: firm Ventana if any Option is a firm Ventana', () => {
    expect(view.dilemmaClass).toBe('ventana');
    expect(view.dilemmaByDoubt).toBe(false);
  });

  it('concave Warnings in the presentation order of the Options, with their doubt', () => {
    expect(view.warnings).toEqual([
      { code: 'concave_profile', optionId: 2, byDoubt: false },
      { code: 'concave_profile', optionId: 3, byDoubt: true },
    ]);
  });

  it('cards in presentation order with class, profile and R1 and R2 reasons', () => {
    expect(view.options.map((o) => [o.optionId, o.class, o.classByDoubt, o.profile, o.profileByDoubt])).toEqual([
      [1, 'canica', false, 'linear', false],
      [2, 'ventana', false, 'concave', false],
      [3, 'ventana', true, 'concave', true],
    ]);
    expect(view.options[1].reversibilityReasons).toEqual(['irreversible']);
    expect(view.options[1].asymmetryReasons).toEqual(['l_max_unbounded']);
    expect(view.options[2].reversibilityReasons).toEqual(['reversibility_unknown', 'ruin_risk_unknown']);
  });

  it('Signals: firm first, then by doubt; within each group R3 -> R8', () => {
    // Option 1 (linear, complexity unknown) against the concave-by-doubt status quo: Iatrogenics by doubt, last.
    expect(view.options[0].signals).toEqual([
      { code: 'barbell', byDoubt: false },
      { code: 'lindy', byDoubt: false },
      { code: 'via_negativa', byDoubt: true },
      { code: 'skin_in_the_game', byDoubt: true },
      { code: 'iatrogenics', byDoubt: true },
    ]);
    expect(view.options[1].signals).toEqual([]);
    expect(view.options[2].signals).toEqual([{ code: 'barbell', byDoubt: true }]);
  });

  it('Canica with no Warnings or Signals', () => {
    const canica = buildEvaluationView(evaluate(facts([option({ optionId: 5 })])), [{ id: 5 }]);
    expect(canica).toEqual({
      dilemmaClass: 'canica',
      dilemmaByDoubt: false,
      warnings: [],
      options: [
        {
          optionId: 5,
          class: 'canica',
          classByDoubt: false,
          reversibilityReasons: ['reversible', 'reversal_cost_low', 'no_ruin_risk'],
          profile: 'convex',
          profileByDoubt: false,
          asymmetryReasons: ['no_ruin_risk', 'l_max_bounded', 'harm_not_accelerating', 'upside_open', 'gains_from_variability'],
          signals: [],
        },
      ],
    });
  });

  it('an Option missing from the Evaluation throws (no content in the error)', () => {
    expect(() => buildEvaluationView(evaluate(MIXED), [{ id: 99 }])).toThrow('evaluation_option_missing: 99');
  });
});

describe('Evaluation texts (D5, D6)', () => {
  const lookup = (catalog: object, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog);

  it('every R1 and R2 reason code has a key in ES and EN', () => {
    const keys = [...Object.values(REVERSIBILITY_REASON_KEYS), ...Object.values(ASYMMETRY_REASON_KEYS)];
    expect(keys).toHaveLength(11 + 22);
    for (const key of keys) {
      expect(typeof lookup(es, key)).toBe('string');
      expect(typeof lookup(en, key)).toBe('string');
    }
    // No leftover keys in the catalog.
    expect(Object.keys(es.evaluation.reasons.reversibility).sort()).toEqual(Object.keys(REVERSIBILITY_REASON_KEYS).sort());
    expect(Object.keys(en.evaluation.reasons.asymmetry).sort()).toEqual(Object.keys(ASYMMETRY_REASON_KEYS).sort());
  });

  it('every Signal, the Ventana class and the concave Warning have distinct firm and by-doubt templates', () => {
    for (const catalog of [es, en]) {
      for (const code of SIGNAL_CODES) {
        const signal = catalog.evaluation.signals[code];
        expect(signal.firm).not.toBe(signal.doubt);
      }
      expect(catalog.evaluation.class.ventana.firm).not.toBe(catalog.evaluation.class.ventana.doubt);
      expect(catalog.evaluation.warnings.concave.firm).not.toBe(catalog.evaluation.warnings.concave.doubt);
    }
  });

  it('Iatrogenics: last Signal code, with ES/EN templates and no digits or %', () => {
    expect(SIGNAL_CODES[SIGNAL_CODES.length - 1]).toBe('iatrogenics');
    expect(es.evaluation.signals.iatrogenics.title).toBe('IATROGENIA');
    expect(en.evaluation.signals.iatrogenics.title).toBe('IATROGENICS');
    for (const catalog of [es, en]) {
      const { title, firm, doubt } = catalog.evaluation.signals.iatrogenics;
      for (const text of [title, firm, doubt]) expect(text).not.toMatch(/\d|%/);
    }
  });

  it('UI templates: "~90/10" in Barbell and "What can you remove first?" in Via Negativa', () => {
    expect(es.evaluation.signals.barbell.firm).toContain('~90/10');
    expect(en.evaluation.signals.barbell.firm).toContain('~90/10');
    expect(es.evaluation.signals.via_negativa.firm).toContain('¿Qué puedes quitar primero?');
    expect(en.evaluation.signals.via_negativa.firm).toContain('What can you remove first?');
  });

  it('engine-upside-magnitude texts exist in ES and EN with no digits or "%"', () => {
    const reasonCodes = [
      'l_max_magnitude_low',
      'l_max_magnitude_medium',
      'l_max_magnitude_high',
      'l_max_magnitude_unknown',
      'upside_much_larger',
      'upside_not_much_larger',
      'upside_magnitude_unknown',
    ] as const;
    for (const catalog of [es, en]) {
      const texts = [
        ...reasonCodes.map((code) => catalog.evaluation.reasons.asymmetry[code]),
        ...Object.values(catalog.facts.questions.upsideMagnitude),
      ];
      expect(texts).toHaveLength(7 + 4);
      for (const text of texts) {
        expect(typeof text).toBe('string');
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/\d|%/);
      }
    }
    expect(Object.keys(es.facts.questions.upsideMagnitude).sort()).toEqual(['hint', 'label', 'much_larger', 'not_much_larger']);
    expect(Object.keys(en.facts.questions.upsideMagnitude).sort()).toEqual(['hint', 'label', 'much_larger', 'not_much_larger']);
  });

  it('no text in the evaluation block contains "%" (no probabilities or system confidence)', () => {
    expect(JSON.stringify(es.evaluation)).not.toContain('%');
    expect(JSON.stringify(en.evaluation)).not.toContain('%');
  });

  it('the keys resolve with i18next in both languages', () => {
    for (const lng of ['es', 'en']) {
      expect(i18n.exists('evaluation.reasons.asymmetry.upside_unknown', { lng })).toBe(true);
      expect(i18n.exists('evaluation.signals.skin_in_the_game.doubt', { lng })).toBe(true);
    }
  });
});

describe('loadEvaluation and listEvaluated', () => {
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

  const full = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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
    reliesOnUntestedNovelty: false,
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    locksIn: false,
    ...overrides,
  });

  async function seed(text: string, own: OptionFactsAnswers | null) {
    const id = await createDraft(db, clock, {
      text,
      archetype: null,
      options: ['B', 'A'],
      language: 'es',
      statusQuoLabel: 'SQ',
    });
    const draft = (await loadDraft(db, id))!;
    if (own) {
      await confirmFacts(db, clock, id, {
        [draft.options[0].id]: own,
        [draft.options[1].id]: full(),
        [draft.statusQuo!.id]: full(),
      });
    }
    return { id, own: draft.options.map((o) => o.id), sq: draft.statusQuo!.id };
  }

  it('loads an evaluated Dilemma: user Options by position, status quo last and a consistent view', async () => {
    const { id, own, sq } = await seed('Text', full({ reversibility: 'no', lMaxBoundedness: 'unbounded' }));
    const loaded = await loadEvaluation(db, id);
    expect(loaded?.dilemma.status).toBe('evaluated');
    expect(loaded?.options.map((o) => o.id)).toEqual([...own, sq]);
    expect(loaded?.view.dilemmaClass).toBe('ventana');
    expect(loaded?.view.warnings).toEqual([{ code: 'concave_profile', optionId: own[0], byDoubt: false }]);
    expect(loaded?.evaluation.engineVersion).toBeTruthy();
    expect(loaded?.view.options.map((o) => o.optionId)).toEqual([...own, sq]);
  });

  it('null if it does not exist, if it is draft, committed or discarded, or if Facts are missing', async () => {
    expect(await loadEvaluation(db, 999)).toBeNull();
    const { id: draftId } = await seed('Draft', null);
    expect(await loadEvaluation(db, draftId)).toBeNull();
    for (const status of ['committed', 'discarded'] as const) {
      const dilemma = await createDilemmaRepository(db, clock).create({ text: 'x', language: 'es', status });
      await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
      expect(await loadEvaluation(db, dilemma.id)).toBeNull();
    }
    // evaluated without Facts rows (inconsistent state).
    const orphan = await createDilemmaRepository(db, clock).create({ text: 'x', language: 'es', status: 'evaluated' });
    await createOptionRepository(db, clock).create({ dilemmaId: orphan.id, position: 1, description: 'A', isStatusQuo: false });
    expect(await loadEvaluation(db, orphan.id)).toBeNull();
  });

  it('listEvaluated: only evaluated, from newest to oldest, with their class', async () => {
    const { id: a } = await seed('Canica', full());
    clock.advanceBy(1000);
    const { id: b } = await seed('Ventana', full({ reversibility: 'no' }));
    clock.advanceBy(1000);
    await seed('Draft', null);
    expect(await listEvaluated(db)).toEqual([
      { id: b, text: 'Ventana', dilemmaClass: 'ventana', updatedAt: NOW + 1000 },
      { id: a, text: 'Canica', dilemmaClass: 'canica', updatedAt: NOW },
    ]);
  });
});
