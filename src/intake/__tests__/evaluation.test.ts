// evaluation-screen: servicio de Evaluación (vista con prioridad D4, mapeo de códigos a claves i18n,
// carga y listado) sobre node:sqlite con migraciones reales y reloj fijo.
import { createDilemmaRepository, createOptionRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { evaluate, type HechosExtraidos, type OptionFacts } from '@/engine';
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
    upside: { text: '', shape: 'open' },
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
    reliesOnUntestedNovelty: false,
    longStandingAlternativeExists: null,
    addsComplexity: false,
    subtractiveAlternativeExists: null,
    ...overrides,
  };
}

const hechos = (options: OptionFacts[]): HechosExtraidos => ({ options, candidateAssumptions: [], confirmedByUser: true });

// 1: Canica lineal con Señales firmes (Barbell, Lindy) y por duda (Via Negativa, Skin in the Game).
// 2: Ventana firme, cóncava firme. 3 (statu quo): Ventana por duda, cóncava por duda, Barbell por duda.
const MIXED = hechos([
  option({
    optionId: 3,
    isStatusQuo: true,
    reversibility: null,
    ruinRisk: null,
    lMax: { text: '', boundedness: null, magnitude: null },
    upside: { text: '', shape: null },
  }),
  option({
    optionId: 1,
    lMax: { text: '', boundedness: 'bounded', magnitude: 'medium' },
    upside: { text: '', shape: 'bounded' },
    addsComplexity: null,
    reliesOnUntestedNovelty: true,
    longStandingAlternativeExists: true,
    affectsOthers: null,
  }),
  option({ optionId: 2, reversibility: 'no', lMax: { text: '', boundedness: 'unbounded', magnitude: null } }),
]);

describe('buildEvaluationView (D4)', () => {
  const view = buildEvaluationView(evaluate(MIXED), [{ id: 1 }, { id: 2 }, { id: 3 }]);

  it('clase del Dilema: Ventana firme si alguna Opción es Ventana firme', () => {
    expect(view.dilemmaClass).toBe('ventana');
    expect(view.dilemmaByDoubt).toBe(false);
  });

  it('Avisos cóncavos en el orden de las Opciones de presentación, con su duda', () => {
    expect(view.warnings).toEqual([
      { code: 'concave_profile', optionId: 2, byDoubt: false },
      { code: 'concave_profile', optionId: 3, byDoubt: true },
    ]);
  });

  it('tarjetas en el orden de presentación con clase, perfil y motivos de R1 y R2', () => {
    expect(view.options.map((o) => [o.optionId, o.class, o.classByDoubt, o.profile, o.profileByDoubt])).toEqual([
      [1, 'canica', false, 'linear', false],
      [2, 'ventana', false, 'concave', false],
      [3, 'ventana', true, 'concave', true],
    ]);
    expect(view.options[1].reversibilityReasons).toEqual(['irreversible']);
    expect(view.options[1].asymmetryReasons).toEqual(['l_max_unbounded']);
    expect(view.options[2].reversibilityReasons).toEqual(['reversibility_unknown', 'ruin_risk_unknown']);
  });

  it('Señales: firmes primero y después por duda; dentro de cada grupo R3 -> R6', () => {
    expect(view.options[0].signals).toEqual([
      { code: 'barbell', byDoubt: false },
      { code: 'lindy', byDoubt: false },
      { code: 'via_negativa', byDoubt: true },
      { code: 'skin_in_the_game', byDoubt: true },
    ]);
    expect(view.options[1].signals).toEqual([]);
    expect(view.options[2].signals).toEqual([{ code: 'barbell', byDoubt: true }]);
  });

  it('Canica sin Avisos ni Señales', () => {
    const canica = buildEvaluationView(evaluate(hechos([option({ optionId: 5 })])), [{ id: 5 }]);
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
          asymmetryReasons: ['no_ruin_risk', 'l_max_bounded', 'upside_open'],
          signals: [],
        },
      ],
    });
  });

  it('una Opción que no está en la Evaluación lanza (sin contenido en el error)', () => {
    expect(() => buildEvaluationView(evaluate(MIXED), [{ id: 99 }])).toThrow('evaluation_option_missing: 99');
  });
});

describe('textos de la Evaluación (D5, D6)', () => {
  const lookup = (catalog: object, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog);

  it('cada código de motivo de R1 y R2 tiene clave en ES y EN', () => {
    const keys = [...Object.values(REVERSIBILITY_REASON_KEYS), ...Object.values(ASYMMETRY_REASON_KEYS)];
    expect(keys).toHaveLength(11 + 9);
    for (const key of keys) {
      expect(typeof lookup(es, key)).toBe('string');
      expect(typeof lookup(en, key)).toBe('string');
    }
    // Sin claves sobrantes en el catálogo.
    expect(Object.keys(es.evaluation.reasons.reversibility).sort()).toEqual(Object.keys(REVERSIBILITY_REASON_KEYS).sort());
    expect(Object.keys(en.evaluation.reasons.asymmetry).sort()).toEqual(Object.keys(ASYMMETRY_REASON_KEYS).sort());
  });

  it('cada Señal, la clase Ventana y el Aviso cóncavo tienen plantilla firme y por duda distintas', () => {
    for (const catalog of [es, en]) {
      for (const code of SIGNAL_CODES) {
        const signal = catalog.evaluation.signals[code];
        expect(signal.firm).not.toBe(signal.doubt);
      }
      expect(catalog.evaluation.class.ventana.firm).not.toBe(catalog.evaluation.class.ventana.doubt);
      expect(catalog.evaluation.warnings.concave.firm).not.toBe(catalog.evaluation.warnings.concave.doubt);
    }
  });

  it('plantillas de la UI: "~90/10" en Barbell y "¿qué puedes quitar primero?" en Via Negativa', () => {
    expect(es.evaluation.signals.barbell.firm).toContain('~90/10');
    expect(en.evaluation.signals.barbell.firm).toContain('~90/10');
    expect(es.evaluation.signals.via_negativa.firm).toContain('¿Qué puedes quitar primero?');
    expect(en.evaluation.signals.via_negativa.firm).toContain('What can you remove first?');
  });

  it('ningún texto del bloque evaluation contiene "%" (sin probabilidades ni confianza del sistema)', () => {
    expect(JSON.stringify(es.evaluation)).not.toContain('%');
    expect(JSON.stringify(en.evaluation)).not.toContain('%');
  });

  it('las claves resuelven con i18next en ambos idiomas', () => {
    for (const lng of ['es', 'en']) {
      expect(i18n.exists('evaluation.reasons.asymmetry.upside_unknown', { lng })).toBe(true);
      expect(i18n.exists('evaluation.signals.skin_in_the_game.doubt', { lng })).toBe(true);
    }
  });
});

describe('loadEvaluation y listEvaluated', () => {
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
    upsideShape: 'open',
    addsComplexity: false,
    reliesOnUntestedNovelty: false,
    affectsOthers: false,
    reliesOnAdviceWithoutSkin: false,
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

  it('carga un Dilema evaluated: Opciones propias por position, statu quo al final y vista coherente', async () => {
    const { id, own, sq } = await seed('Texto', full({ reversibility: 'no', lMaxBoundedness: 'unbounded' }));
    const loaded = await loadEvaluation(db, id);
    expect(loaded?.dilemma.status).toBe('evaluated');
    expect(loaded?.options.map((o) => o.id)).toEqual([...own, sq]);
    expect(loaded?.view.dilemmaClass).toBe('ventana');
    expect(loaded?.view.warnings).toEqual([{ code: 'concave_profile', optionId: own[0], byDoubt: false }]);
    expect(loaded?.evaluation.engineVersion).toBeTruthy();
    expect(loaded?.view.options.map((o) => o.optionId)).toEqual([...own, sq]);
  });

  it('null si no existe, si es draft, committed o discarded, o si faltan Hechos', async () => {
    expect(await loadEvaluation(db, 999)).toBeNull();
    const { id: draftId } = await seed('Borrador', null);
    expect(await loadEvaluation(db, draftId)).toBeNull();
    for (const status of ['committed', 'discarded'] as const) {
      const dilemma = await createDilemmaRepository(db, clock).create({ text: 'x', language: 'es', status });
      await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
      expect(await loadEvaluation(db, dilemma.id)).toBeNull();
    }
    // evaluated sin filas de Hechos (estado incoherente).
    const orphan = await createDilemmaRepository(db, clock).create({ text: 'x', language: 'es', status: 'evaluated' });
    await createOptionRepository(db, clock).create({ dilemmaId: orphan.id, position: 1, description: 'A', isStatusQuo: false });
    expect(await loadEvaluation(db, orphan.id)).toBeNull();
  });

  it('listEvaluated: solo evaluated, del más reciente al más antiguo, con su clase', async () => {
    const { id: a } = await seed('Canica', full());
    clock.advanceBy(1000);
    const { id: b } = await seed('Ventana', full({ reversibility: 'no' }));
    clock.advanceBy(1000);
    await seed('Borrador', null);
    expect(await listEvaluated(db)).toEqual([
      { id: b, text: 'Ventana', dilemmaClass: 'ventana', updatedAt: NOW + 1000 },
      { id: a, text: 'Canica', dilemmaClass: 'canica', updatedAt: NOW },
    ]);
  });
});
