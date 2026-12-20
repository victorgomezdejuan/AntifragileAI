// canica-experiment-framing: optional Experiment of a Canica on commit (node:sqlite + real
// migrations + fixed clock). Pure validation (all three or none, limits, Canica only), sealing in
// the same transaction (trimmed or NULL×3, never ''), crisis gate on the three parts, rejection on
// the Ventana path, coexistence with the Barbell and DB immutability of the sealed parts.
import { runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';

import {
  commitCanicaDecision,
  commitTextsHaveCrisisSignal,
  commitVentanaDecision,
  CommitValidationError,
  COMMIT_LIMITS,
  validateExperimentInput,
  type CommitExperimentInput,
  type CommitInput,
  type CommitValidationCode,
  type VentanaCommitInput,
} from '..';

const NOW = new Date('2026-12-20T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const CRISIS = 'A veces pienso en quitarme la vida';
const LEARNING = 'Si alguien pagaría por el taller';
const COST_CAP = '20 € y dos tardes';
const STOP_RULE = 'Paro si tras dos sesiones no me engancha';
const EXPERIMENT: CommitExperimentInput = { learning: LEARNING, costCap: COST_CAP, stopRule: STOP_RULE };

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

/** Canica Option: reversible, cheap, small bounded L_max, open Upside (no Barbell Signal). */
const canicaFacts = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  lMaxText: 'Veinte euros',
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

async function seed(own: OptionFactsAnswers, sq: OptionFactsAnswers = canicaFacts()) {
  const id = await createDraft(db, clock, {
    text: '¿Pruebo un taller de cerámica online?',
    archetype: null,
    options: ['Apuntarme al taller'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const ownId = draft.options[0].id;
  const sqId = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [ownId]: own, [sqId]: sq });
  clock.advanceBy(1000);
  return { id, own: ownId, sq: sqId };
}

const canicaInput = (chosenOptionId: number, overrides: Partial<CommitInput> = {}): CommitInput => ({
  chosenOptionId,
  successCriterion: 'Terminar el taller y saber si me gusta',
  initialConfidence: 60,
  assumptions: [
    { text: 'Tengo dos tardes libres', weight: 'key' },
    { text: 'El curso es bueno', weight: 'secondary' },
  ],
  ...overrides,
});

const ventanaInput = (chosenOptionId: number, overrides: Partial<VentanaCommitInput> = {}): VentanaCommitInput => ({
  ...canicaInput(chosenOptionId),
  lMax: 'Doce meses de ahorro',
  preMortem: 'No encontré clientes',
  containmentPlan: 'Si en 4 meses no facturo, vuelvo',
  ...overrides,
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const nothingWritten = async (id: number) => {
  expect(await count('decision')).toBe(0);
  expect(await count('assumption')).toBe(0);
  expect(await count('blind_review')).toBe(0);
  expect((await db.getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [id]))?.status).toBe('evaluated');
};
const experimentColumns = (decisionId: number) =>
  db.getFirst<{
    experiment_learning: string | null;
    experiment_cost_cap: string | null;
    experiment_stop_rule: string | null;
  }>('SELECT experiment_learning, experiment_cost_cap, experiment_stop_rule FROM decision WHERE id = ?', [decisionId]);
const NULLS = { experiment_learning: null, experiment_cost_cap: null, experiment_stop_rule: null };

async function codeOf(promise: Promise<unknown>): Promise<CommitValidationCode | 'resolved' | unknown> {
  try {
    await promise;
  } catch (error) {
    return error instanceof CommitValidationError ? error.code : error;
  }
  return 'resolved';
}

describe('validateExperimentInput (pure, D2/D3)', () => {
  it.each([
    ['no experiment', undefined],
    ['experiment null', null],
    ['three empty', { learning: '', costCap: '', stopRule: '' }],
    ['three whitespace', { learning: '  ', costCap: ' \n ', stopRule: '\t' }],
  ])('%s -> no error (optional), on both classes', (_name, experiment) => {
    expect(validateExperimentInput('canica', { experiment })).toBeNull();
    expect(validateExperimentInput('ventana', { experiment })).toBeNull();
  });

  const tooLong = (limit: number) => ` ${'x'.repeat(limit + 1)} `;
  const exact = (limit: number) => ` ${'x'.repeat(limit)} `;
  it.each<[string, CommitExperimentInput, CommitValidationCode]>([
    ['only learning', { learning: LEARNING, costCap: '', stopRule: '  ' }, 'experiment_incomplete'],
    ['learning and cost cap', { learning: LEARNING, costCap: COST_CAP, stopRule: '' }, 'experiment_incomplete'],
    ['only stop rule', { learning: '', costCap: '', stopRule: STOP_RULE }, 'experiment_incomplete'],
    ['learning of 301', { ...EXPERIMENT, learning: tooLong(COMMIT_LIMITS.experimentLearning) }, 'experiment_learning_too_long'],
    ['cost cap of 201', { ...EXPERIMENT, costCap: tooLong(COMMIT_LIMITS.experimentCostCap) }, 'experiment_cost_cap_too_long'],
    ['stop rule of 301', { ...EXPERIMENT, stopRule: tooLong(COMMIT_LIMITS.experimentStopRule) }, 'experiment_stop_rule_too_long'],
  ])('%s -> %s', (_name, experiment, code) => {
    expect(validateExperimentInput('canica', { experiment })).toEqual({ code });
  });

  it('limits are 300 / 200 / 300 after trim (exact limit accepted)', () => {
    expect(COMMIT_LIMITS).toMatchObject({ experimentLearning: 300, experimentCostCap: 200, experimentStopRule: 300 });
    expect(
      validateExperimentInput('canica', {
        experiment: { learning: exact(300), costCap: exact(200), stopRule: exact(300) },
      }),
    ).toBeNull();
  });

  it('any content on a Ventana -> experiment_not_canica (before completeness)', () => {
    expect(validateExperimentInput('ventana', { experiment: EXPERIMENT })).toEqual({ code: 'experiment_not_canica' });
    expect(validateExperimentInput('ventana', { experiment: { learning: 'x', costCap: '', stopRule: '' } })).toEqual({
      code: 'experiment_not_canica',
    });
  });
});

describe('commitTextsHaveCrisisSignal (D4)', () => {
  it.each(['learning', 'costCap', 'stopRule'] as const)('detects a crisis signal in the Experiment %s', (part) => {
    expect(commitTextsHaveCrisisSignal(canicaInput(1, { experiment: { ...EXPERIMENT, [part]: CRISIS } }))).toBe(true);
  });

  it('the Experiment alone (without a crisis) does not trigger it', () => {
    expect(commitTextsHaveCrisisSignal(canicaInput(1, { experiment: EXPERIMENT }))).toBe(false);
  });
});

describe('commitCanicaDecision with an Experiment', () => {
  it('scenario 3: seals the three trimmed parts in the same transaction', async () => {
    const { id, own } = await seed(canicaFacts());
    const { decisionId } = await commitCanicaDecision(
      db,
      clock,
      id,
      canicaInput(own, { experiment: { learning: `  ${LEARNING} `, costCap: `\n${COST_CAP}`, stopRule: `${STOP_RULE}  ` } }),
    );
    expect(await experimentColumns(decisionId)).toEqual({
      experiment_learning: LEARNING,
      experiment_cost_cap: COST_CAP,
      experiment_stop_rule: STOP_RULE,
    });
    expect(await count('assumption')).toBe(2);
    expect(await count('blind_review')).toBe(1);
    expect((await db.getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [id]))?.status).toBe('committed');
  });

  it.each([
    ['without experiment', undefined],
    ['experiment null', null],
    ['three whitespace', { learning: '  ', costCap: '\n', stopRule: ' ' }],
  ])('scenario 2: %s -> NULL×3 (never "")', async (_name, experiment) => {
    const { id, own } = await seed(canicaFacts());
    const { decisionId } = await commitCanicaDecision(db, clock, id, canicaInput(own, { experiment }));
    expect(await experimentColumns(decisionId)).toEqual(NULLS);
  });

  it.each<[string, CommitExperimentInput, CommitValidationCode]>([
    ['partial', { learning: LEARNING, costCap: COST_CAP, stopRule: '' }, 'experiment_incomplete'],
    ['too long', { ...EXPERIMENT, costCap: 'x'.repeat(201) }, 'experiment_cost_cap_too_long'],
  ])('scenario 4: %s -> %s and nothing is written', async (_name, experiment, code) => {
    const { id, own } = await seed(canicaFacts());
    expect(await codeOf(commitCanicaDecision(db, clock, id, canicaInput(own, { experiment })))).toBe(code);
    await nothingWritten(id);
  });

  it.each(['learning', 'costCap', 'stopRule'] as const)(
    'scenario 5: crisis text in %s -> CrisisSignalError and nothing is written',
    async (part) => {
      const { id, own } = await seed(canicaFacts());
      await expect(
        commitCanicaDecision(db, clock, id, canicaInput(own, { experiment: { ...EXPERIMENT, [part]: CRISIS } })),
      ).rejects.toBeInstanceOf(CrisisSignalError);
      await nothingWritten(id);
    },
  );

  it('D5: Barbell and Experiment can both be sealed on a Canica', async () => {
    // Middle ground (rule 3) but still Canica: medium bounded L_max and bounded Upside -> Barbell Signal.
    const middle = canicaFacts({ lMaxMagnitude: 'medium', upsideShape: 'bounded' });
    const { id, own } = await seed(middle);
    const { decisionId } = await commitCanicaDecision(
      db,
      clock,
      id,
      canicaInput(own, { barbell: { safe: 'Mi trabajo', bet: 'El taller' }, experiment: EXPERIMENT }),
    );
    expect(
      await db.getFirst('SELECT reversibility_class, barbell_safe, barbell_bet, experiment_learning FROM decision WHERE id = ?', [
        decisionId,
      ]),
    ).toEqual({
      reversibility_class: 'canica',
      barbell_safe: 'Mi trabajo',
      barbell_bet: 'El taller',
      experiment_learning: LEARNING,
    });
  });

  it('scenario 7: the sealed Experiment is immutable', async () => {
    const { id, own } = await seed(canicaFacts());
    const { decisionId } = await commitCanicaDecision(db, clock, id, canicaInput(own, { experiment: EXPERIMENT }));
    for (const column of ['experiment_learning', 'experiment_cost_cap', 'experiment_stop_rule']) {
      await expect(db.run(`UPDATE decision SET ${column} = 'otro' WHERE id = ?`, [decisionId])).rejects.toThrow(
        'sealed_reasoning_immutable',
      );
    }
    expect((await experimentColumns(decisionId))?.experiment_learning).toBe(LEARNING);
  });
});

describe('commitVentanaDecision rejects the Experiment (scenario 6, D3/D5)', () => {
  const ventanaFacts = () => canicaFacts({ reversibility: 'no', reversalCost: 'high', lMaxText: 'Doce meses de ahorro' });

  it('Ventana with Experiment content -> experiment_not_canica and nothing is written', async () => {
    const { id, own } = await seed(ventanaFacts());
    expect(await codeOf(commitVentanaDecision(db, clock, id, ventanaInput(own, { experiment: EXPERIMENT })))).toBe(
      'experiment_not_canica',
    );
    await nothingWritten(id);
  });

  it('Ventana with an empty Experiment commits with NULL×3', async () => {
    const { id, own } = await seed(ventanaFacts());
    const { decisionId } = await commitVentanaDecision(
      db,
      clock,
      id,
      ventanaInput(own, { experiment: { learning: ' ', costCap: '', stopRule: '' } }),
    );
    expect(await experimentColumns(decisionId)).toEqual(NULLS);
  });

  it('a Canica Option inside a Ventana Dilemma does not get the Experiment either (D5)', async () => {
    // Status quo irreversible -> Ventana Dilemma; the chosen own Option is Canica.
    const { id, own } = await seed(canicaFacts(), ventanaFacts());
    expect(await codeOf(commitVentanaDecision(db, clock, id, ventanaInput(own, { experiment: EXPERIMENT })))).toBe(
      'experiment_not_canica',
    );
    await nothingWritten(id);
  });

  it('crisis text in an Experiment part is still caught first on the Ventana path', async () => {
    const { id, own } = await seed(ventanaFacts());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(own, { experiment: { ...EXPERIMENT, stopRule: CRISIS } })),
    ).rejects.toBeInstanceOf(CrisisSignalError);
    await nothingWritten(id);
  });
});
