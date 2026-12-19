// commit-ventana-gate: Ventana commit service (node:sqlite + real migrations + fixed clock).
// Gate (one case per field, no writes), sealing, crossed classes, non-committable states,
// atomicity and crisis.
import {
  createAssumptionRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createLlmCrisisFlagRepository,
  runMigrations,
  type SqlDatabase,
  type SqlValue,
} from '@/db';
import { ENGINE_VERSION, evaluate, type Evaluation, type DilemmaFacts } from '@/engine';
import {
  confirmFacts,
  createDraft,
  emptyAnswers,
  loadConfirmedFacts,
  loadDraft,
  loadFactsForm,
  UNKNOWN,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock, DAY_MS, type FixedClock } from '@/lib/clock';
import { crisisFingerprint, CrisisSignalError } from '@/safety';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';

import {
  commitCanicaDecision,
  commitTextsHaveCrisisSignal,
  commitVentanaDecision,
  CommitValidationError,
  COMMIT_LIMITS,
  DecisionNotCommittableError,
  validateVentanaCommitInput,
  type CommitValidationCode,
  type VentanaCommitInput,
} from '..';

const NOW = new Date('2026-12-10T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const SECRET = 'PRIVATE-CONTENT-VENTANA';
const CRISIS = 'A veces pienso en quitarme la vida';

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

const canica = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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

type LMaxKind = 'bounded' | 'unbounded' | 'unknown';
const ventana = (lMax: LMaxKind = 'bounded'): OptionFactsAnswers =>
  canica({
    reversibility: 'no',
    lMaxText: '  12 meses de ahorro ',
    lMaxBoundedness: lMax === 'unknown' ? UNKNOWN : lMax,
    lMaxMagnitude: 'high',
  });

/** `evaluated` Ventana Dilemma: one irreversible own Option and the Canica status quo. */
async function seedVentana(lMax: LMaxKind = 'bounded') {
  const id = await createDraft(db, clock, {
    text: '¿Dejo mi empleo para montar un estudio?',
    archetype: null,
    options: ['Dejar el empleo'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [own]: ventana(lMax), [sq]: canica() });
  clock.advanceBy(1000);
  return { id, own, sq };
}

async function seedCanica() {
  const id = await createDraft(db, clock, {
    text: '¿Pruebo un curso de cerámica?',
    archetype: null,
    options: ['Apuntarme'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [own]: canica(), [sq]: canica() });
  clock.advanceBy(1000);
  return { id, own, sq };
}

const validInput = (chosenOptionId: number | null, overrides: Partial<VentanaCommitInput> = {}): VentanaCommitInput => ({
  chosenOptionId,
  lMax: '  12 meses de ahorro ',
  preMortem: '  Me quedé sin clientes al sexto mes ',
  containmentPlan: ' Si en 4 meses no factura, vuelvo a buscar empleo ',
  successCriterion: ' Facturar lo mismo que mi sueldo en un año ',
  initialConfidence: 60,
  assumptions: [
    { text: ' Tengo tres clientes interesados ', weight: 'key' },
    { text: 'El alquiler no sube', weight: 'secondary' },
  ],
  ...overrides,
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
  decisions: await count('decision'),
  assumptions: await count('assumption'),
  reviews: await count('blind_review'),
});

describe('commitVentanaDecision: happy commit (scenario 1)', () => {
  it('seals the Ventana in one transaction with trimmed Pre-mortem, Containment and L_max', async () => {
    const { id, own } = await seedVentana();
    const confirmedFacts = (await loadConfirmedFacts(db, id))!;
    const committedAt = clock.now().getTime();

    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(own));

    expect(await createDilemmaRepository(db, clock).getById(id)).toMatchObject({ status: 'committed' });
    const decision = await createDecisionRepository(db, clock).getById(decisionId);
    expect(decision).toMatchObject({
      dilemmaId: id,
      chosenOptionId: own,
      reversibilityClass: 'ventana',
      status: 'active',
      successCriterion: 'Facturar lo mismo que mi sueldo en un año',
      initialConfidence: 60,
      lMax: '12 meses de ahorro',
      preMortem: 'Me quedé sin clientes al sexto mes',
      containmentPlan: 'Si en 4 meses no factura, vuelvo a buscar empleo',
      barbellSafe: null,
      barbellBet: null,
      engineVersion: ENGINE_VERSION,
      committedAt,
    });
    expect(decision!.sealedFacts).toEqual(confirmedFacts);
    expect(decision!.sealedEvaluation).toEqual(evaluate(confirmedFacts));
    expect((decision!.sealedEvaluation as Evaluation).reversibility.class).toBe('ventana');
    const assumptions = await createAssumptionRepository(db, clock).listByDecision(decisionId);
    expect(assumptions.map(({ position, text, weight, state }) => ({ position, text, weight, state }))).toEqual([
      { position: 0, text: 'Tengo tres clientes interesados', weight: 'key', state: 'intact' },
      { position: 1, text: 'El alquiler no sube', weight: 'secondary', state: 'intact' },
    ]);
    const review = await db.getFirst<{ scheduled_for: number }>('SELECT scheduled_for FROM blind_review WHERE decision_id = ?', [
      decisionId,
    ]);
    expect(review?.scheduled_for).toBe(committedAt + 30 * DAY_MS);
  });

  it('the sealed L_max text is the one the user types; sealed_facts_json keeps the one from the Facts', async () => {
    const { id, own } = await seedVentana();
    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(own, { lMax: 'Como mucho 10 meses de ahorro' }));
    const decision = await createDecisionRepository(db, clock).getById(decisionId);
    expect(decision!.lMax).toBe('Como mucho 10 meses de ahorro');
    expect((decision!.sealedFacts as DilemmaFacts).options.find((option) => option.optionId === own)!.lMax.text).toBe('12 meses de ahorro');
  });

  it('the status quo (Canica, bounded L_max) inside a Ventana Dilemma also goes through the gate (D1)', async () => {
    const { id, sq } = await seedVentana();
    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(sq));
    expect(await createDecisionRepository(db, clock).getById(decisionId)).toMatchObject({
      chosenOptionId: sq,
      reversibilityClass: 'ventana',
    });
  });
});

describe('Ventana gate (scenario 2): each missing field blocks and writes nothing', () => {
  const tooLong = (limit: number) => 'x'.repeat(limit + 1);
  const cases: [string, (own: number) => VentanaCommitInput, CommitValidationCode][] = [
    ['empty Pre-mortem', (own) => validInput(own, { preMortem: '' }), 'pre_mortem_empty'],
    ['Pre-mortem only spaces', (own) => validInput(own, { preMortem: '   \n ' }), 'pre_mortem_empty'],
    ['Pre-mortem > 600', (own) => validInput(own, { preMortem: tooLong(COMMIT_LIMITS.preMortem) }), 'pre_mortem_too_long'],
    ['empty Containment', (own) => validInput(own, { containmentPlan: '  ' }), 'containment_empty'],
    [
      'Containment > 600',
      (own) => validInput(own, { containmentPlan: tooLong(COMMIT_LIMITS.containmentPlan) }),
      'containment_too_long',
    ],
    ['empty L_max text', (own) => validInput(own, { lMax: '   ' }), 'l_max_empty'],
    ['L_max text > 200', (own) => validInput(own, { lMax: tooLong(COMMIT_LIMITS.lMax) }), 'l_max_too_long'],
    ['missing Option', () => validInput(null), 'option_missing'],
    ['foreign Option', () => validInput(999), 'option_not_in_dilemma'],
    ['empty Criterion', (own) => validInput(own, { successCriterion: ' ' }), 'criterion_empty'],
    ['missing Confidence', (own) => validInput(own, { initialConfidence: null }), 'confidence_missing'],
    [
      '1 Assumption',
      (own) => validInput(own, { assumptions: [{ text: 'Only one', weight: 'key' }] }),
      'assumptions_count',
    ],
    [
      'no Key Assumption',
      (own) =>
        validInput(own, {
          assumptions: [
            { text: 'One', weight: 'secondary' },
            { text: 'Two', weight: 'secondary' },
          ],
        }),
      'assumption_key_missing',
    ],
  ];

  it.each(cases)('%s -> %s', async (_name, build, code) => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, build(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CommitValidationError);
    expect((error as CommitValidationError).code).toBe(code);
    expect(await snapshot()).toEqual(before);
  });

  it('unbounded L_max in the Facts -> l_max_not_bounded without writing', async () => {
    const { id, own } = await seedVentana('unbounded');
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'CommitValidationError',
      code: 'l_max_not_bounded',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('L_max "I don\'t know" in the Facts -> l_max_unknown without writing', async () => {
    const { id, own } = await seedVentana('unknown');
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'CommitValidationError',
      code: 'l_max_unknown',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('with an unbounded L_max, another bounded Option does commit', async () => {
    const { id, sq } = await seedVentana('unbounded');
    await expect(commitVentanaDecision(db, clock, id, validInput(sq))).resolves.toMatchObject({ decisionId: expect.any(Number) });
  });

  it('errors carry no user content', async () => {
    const { id, own } = await seedVentana();
    const error = await commitVentanaDecision(
      db,
      clock,
      id,
      validInput(own, { preMortem: SECRET, containmentPlan: SECRET, lMax: SECRET, successCriterion: '' }),
    ).then(
      () => new Error('did not throw'),
      (caught: Error) => caught,
    );
    expect(error).toBeInstanceOf(CommitValidationError);
    expect(`${error.message} ${JSON.stringify({ ...error })}`).not.toContain(SECRET);
  });
});

describe('validateVentanaCommitInput (D5): validation order = on-screen order', () => {
  const options = [
    { id: 1, lMaxBoundedness: 'bounded' as const },
    { id: 2, lMaxBoundedness: 'unbounded' as const },
    { id: 3, lMaxBoundedness: null },
  ];
  const empty: VentanaCommitInput = {
    chosenOptionId: null,
    lMax: '',
    preMortem: '',
    containmentPlan: '',
    successCriterion: '',
    initialConfidence: null,
    assumptions: [],
  };

  it('returns the first code in order: Option → boundedness → L_max → Pre-mortem → Containment → Criterion', () => {
    expect(validateVentanaCommitInput(options, empty)).toEqual({ code: 'option_missing' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 9 })).toEqual({ code: 'option_not_in_dilemma' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 2 })).toEqual({ code: 'l_max_not_bounded' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 3 })).toEqual({ code: 'l_max_unknown' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1 })).toEqual({ code: 'l_max_empty' });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1, lMax: 'x' })).toEqual({
      code: 'pre_mortem_empty',
    });
    expect(validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1, lMax: 'x', preMortem: 'y' })).toEqual({
      code: 'containment_empty',
    });
    expect(
      validateVentanaCommitInput(options, { ...empty, chosenOptionId: 1, lMax: 'x', preMortem: 'y', containmentPlan: 'z' }),
    ).toEqual({ code: 'criterion_empty' });
  });

  it('accepts the exact limits', () => {
    const input = validInput(1, {
      lMax: 'x'.repeat(COMMIT_LIMITS.lMax),
      preMortem: 'x'.repeat(COMMIT_LIMITS.preMortem),
      containmentPlan: 'x'.repeat(COMMIT_LIMITS.containmentPlan),
    });
    expect(validateVentanaCommitInput(options, input)).toBeNull();
  });
});

describe('crossed classes (scenario 6)', () => {
  it('commitVentanaDecision on a Canica throws not_ventana without writing', async () => {
    const { id, own } = await seedCanica();
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, validInput(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DecisionNotCommittableError);
    expect(error).toMatchObject({ reason: 'not_ventana', dilemmaId: id });
    expect(await snapshot()).toEqual(before);
  });

  it('commitCanicaDecision on a Ventana throws not_canica without writing', async () => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    await expect(commitCanicaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({ reason: 'not_canica' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('non-committable states (scenario 7)', () => {
  it.each(['draft', 'discarded', 'committed'] as const)('a %s Dilemma throws not_evaluated without writing', async (status) => {
    const { id, own } = await seedVentana();
    if (status === 'committed') await commitVentanaDecision(db, clock, id, validInput(own));
    else await db.run('UPDATE dilemma SET status = ? WHERE id = ?', [status, id]);
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      name: 'DecisionNotCommittableError',
      reason: 'not_evaluated',
    });
    expect(await snapshot()).toEqual(before);
  });

  it('a nonexistent id throws not_evaluated', async () => {
    await expect(commitVentanaDecision(db, clock, 999, validInput(1))).rejects.toMatchObject({ reason: 'not_evaluated' });
  });

  it('Facts reconfirmed between the load and the transaction -> not_evaluated and ROLLBACK', async () => {
    const { id, own } = await seedVentana();
    const exec = db.exec.bind(db);
    let done = false;
    db.exec = async (statement: string) => {
      if (!done && statement === 'BEGIN IMMEDIATE') {
        done = true;
        await db.run('UPDATE dilemma SET facts_confirmed_at = facts_confirmed_at + 1 WHERE id = ?', [id]);
      }
      return exec(statement);
    };
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({ reason: 'not_evaluated' });
    expect((await createDilemmaRepository(db, clock).getById(id))?.status).toBe('evaluated');
    expect(await count('decision')).toBe(0);
    expect(await count('assumption')).toBe(0);
    expect(await count('blind_review')).toBe(0);
  });
});

describe('atomicity', () => {
  it('if inserting the Blind Review fails no Decision or Assumptions remain and the Dilemma stays evaluated', async () => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    const run = db.run.bind(db);
    db.run = async (sql: string, params?: readonly SqlValue[]) => {
      if (sql.trim().startsWith('INSERT INTO blind_review')) throw new Error('disk_full');
      return run(sql, params);
    };
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toThrow('disk_full');
    db.run = run;
    expect(await snapshot()).toEqual(before);
  });
});

describe('crisis gate (scenario 8)', () => {
  it.each([
    ['Pre-mortem', (own: number) => validInput(own, { preMortem: CRISIS })],
    ['Containment Plan', (own: number) => validInput(own, { containmentPlan: CRISIS })],
    ['L_max', (own: number) => validInput(own, { lMax: CRISIS })],
    ['Criterion', (own: number) => validInput(own, { successCriterion: CRISIS })],
    [
      'an Assumption',
      (own: number) =>
        validInput(own, {
          assumptions: [
            { text: 'Tengo clientes', weight: 'key' },
            { text: CRISIS, weight: 'secondary' },
          ],
        }),
    ],
  ])('crisis text in %s -> CrisisSignalError(local) without writing', async (_where, build) => {
    const { id, own } = await seedVentana();
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, build(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ source: 'local' });
    expect(await snapshot()).toEqual(before);
  });

  it('crisis comes before validation (it also interrupts with an unbounded L_max)', async () => {
    const { id, own } = await seedVentana('unbounded');
    await expect(commitVentanaDecision(db, clock, id, validInput(own, { preMortem: CRISIS }))).rejects.toBeInstanceOf(
      CrisisSignalError,
    );
  });

  it('commitTextsHaveCrisisSignal checks all free texts (ES and EN) and nothing else', () => {
    expect(commitTextsHaveCrisisSignal(validInput(1))).toBe(false);
    expect(commitTextsHaveCrisisSignal(validInput(1, { containmentPlan: 'Sometimes I want to end my life' }))).toBe(true);
    const { lMax: _l, preMortem: _p, containmentPlan: _c, ...canicaInput } = validInput(1, { successCriterion: CRISIS });
    expect(commitTextsHaveCrisisSignal(canicaInput)).toBe(true);
  });
});

// persist-llm-crisis-flag (scenario 5): flagged `evaluated` Ventana (race of D2).
describe('persisted LLM crisis flag when committing a Ventana (persist-llm-crisis-flag, D4)', () => {

  /** Persists the LLM crisis flag for the Dilemma's current content (as `requestPrefill` would). */
  async function flagCurrentContent(dilemmaId: number, fingerprintOf = (texts: string[]) => crisisFingerprint(texts)) {
    const form = (await loadFactsForm(db, dilemmaId))!;
    await createLlmCrisisFlagRepository(db).flag(
      dilemmaId,
      fingerprintOf([form.dilemma.text, ...form.options.map(({ option }) => option.description)]),
    );
  }

  it('throws CrisisSignalError(llm) without writing; the Dilemma stays evaluated', async () => {
    const { id, own } = await seedVentana();
    await flagCurrentContent(id);
    const before = await snapshot();
    const error = await commitVentanaDecision(db, clock, id, validInput(own)).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(await snapshot()).toEqual(before);
    expect(await count('decision')).toBe(0);
    expect(await count('assumption')).toBe(0);
    expect(await count('blind_review')).toBe(0);
    expect(await db.getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
  });

  it('the LLM flag interrupts before the Ventana gate (unbounded L_max still gets CrisisSignalError)', async () => {
    const { id, own } = await seedVentana('unbounded');
    await flagCurrentContent(id);
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).rejects.toMatchObject({
      code: 'crisis_signal',
      source: 'llm',
    });
  });

  it('a flag for another content of the same Dilemma does not block the commit', async () => {
    const { id, own } = await seedVentana();
    await flagCurrentContent(id, (texts) => crisisFingerprint([...texts, 'previous Option']));
    await expect(commitVentanaDecision(db, clock, id, validInput(own))).resolves.toEqual({ decisionId: expect.any(Number) });
  });
});
