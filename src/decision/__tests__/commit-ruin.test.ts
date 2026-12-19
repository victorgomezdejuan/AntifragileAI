// commit-ruin-block: Ruin gate of both commit paths (node:sqlite + real migrations + fixed clock).
// The chosen Option is committable only with `ruinRisk === false` in its confirmed Facts; `true`
// and "I don't know" are rejected before the path validation and nothing is written.
import { createLlmCrisisFlagRepository, runMigrations, type SqlDatabase } from '@/db';
import {
  confirmFacts,
  createDraft,
  emptyAnswers,
  loadDraft,
  loadFactsForm,
  UNKNOWN,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { crisisFingerprint, CrisisSignalError } from '@/safety';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';

import {
  commitCanicaDecision,
  commitVentanaDecision,
  CommitValidationError,
  DecisionNotCommittableError,
  loadCommitForm,
  validateRuinGate,
  type CommitInput,
  type VentanaCommitInput,
} from '..';

const NOW = new Date('2026-12-19T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const SECRET = 'PRIVATE-CONTENT-RUIN';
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

type Ruin = boolean | 'unknown';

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

/** Irreversible Option with the given Ruin answer and L_max boundedness. */
const ventana = (ruin: Ruin, lMax: 'bounded' | 'unbounded' = 'bounded'): OptionFactsAnswers =>
  canica({
    reversibility: 'no',
    ruinRisk: ruin === 'unknown' ? UNKNOWN : ruin,
    lMaxText: '12 meses de ahorro',
    lMaxBoundedness: lMax,
    lMaxMagnitude: 'high',
  });

/**
 * `evaluated` Ventana Dilemma with two own Options (A with the given Ruin answer, B without Ruin)
 * and the status quo (Canica by default; with Ruin when `sqRuin` is given).
 */
async function seed(ruinA: Ruin, options: { lMaxA?: 'bounded' | 'unbounded'; sqRuin?: Ruin; ruinB?: Ruin } = {}) {
  const id = await createDraft(db, clock, {
    text: `¿Avalo el préstamo de mi hermano? ${SECRET}`,
    archetype: null,
    options: [`Avalar todo ${SECRET}`, 'Avalar una parte acotada'],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db, id))!;
  const a = draft.options[0].id;
  const b = draft.options[1].id;
  const sq = draft.statusQuo!.id;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, {
    [a]: ventana(ruinA, options.lMaxA),
    [b]: ventana(options.ruinB ?? false),
    [sq]: options.sqRuin === undefined ? canica() : canica({ ruinRisk: options.sqRuin === 'unknown' ? UNKNOWN : options.sqRuin }),
  });
  clock.advanceBy(1000);
  return { id, a, b, sq };
}

const validInput = (chosenOptionId: number | null, overrides: Partial<VentanaCommitInput> = {}): VentanaCommitInput => ({
  chosenOptionId,
  lMax: '12 meses de ahorro',
  preMortem: 'Mi hermano dejó de pagar y respondí con todo',
  containmentPlan: 'Si deja de pagar dos meses, renegociamos',
  successCriterion: 'El préstamo se devuelve sin tocar mis ahorros',
  initialConfidence: 60,
  assumptions: [
    { text: 'Mi hermano tiene ingresos estables', weight: 'key' },
    { text: 'Los tipos no suben', weight: 'secondary' },
  ],
  ...overrides,
});

const count = async (table: string) => (await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
  decisions: await count('decision'),
  assumptions: await count('assumption'),
  reviews: await count('blind_review'),
});

const failure = (promise: Promise<unknown>) => promise.then(() => null, (caught: unknown) => caught);

describe('validateRuinGate (pure)', () => {
  const options = [
    { id: 1, ruinRisk: false },
    { id: 2, ruinRisk: true },
    { id: 3, ruinRisk: null },
  ];

  it('accepts only ruinRisk === false', () => {
    expect(validateRuinGate(options, 1)).toBeNull();
    expect(validateRuinGate(options, 2)).toEqual({ code: 'ruin_risk' });
    expect(validateRuinGate(options, 3)).toEqual({ code: 'ruin_risk_unknown' });
  });

  it('leaves a missing or foreign Option to the path validators', () => {
    expect(validateRuinGate(options, null)).toBeNull();
    expect(validateRuinGate(options, 99)).toBeNull();
  });
});

describe('commitVentanaDecision: Ruin gate (scenarios 1-3)', () => {
  it.each([
    [true, 'ruin_risk'],
    ['unknown', 'ruin_risk_unknown'],
  ] as const)('ruinRisk %s with a bounded L_max -> %s and nothing is written', async (ruin, code) => {
    const { id, a } = await seed(ruin);
    const before = await snapshot();
    const error = await failure(commitVentanaDecision(db, clock, id, validInput(a)));
    expect(error).toBeInstanceOf(CommitValidationError);
    expect(error).toMatchObject({ code, index: null });
    // Codes only: no user content in the message.
    expect((error as Error).message).toBe(`commit_invalid: ${code}`);
    expect((error as Error).message).not.toContain(SECRET);
    expect(await snapshot()).toEqual(before);
    expect(await count('decision')).toBe(0);
    expect(await count('assumption')).toBe(0);
    expect(await count('blind_review')).toBe(0);
    expect(await db.getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
  });

  it('a non-ruinous Option of the same Dilemma still commits (scenario 3)', async () => {
    const { id, b } = await seed(true);
    const { decisionId } = await commitVentanaDecision(db, clock, id, validInput(b));
    expect(await db.getFirst('SELECT chosen_option_id, reversibility_class FROM decision WHERE id = ?', [decisionId])).toEqual({
      chosen_option_id: b,
      reversibility_class: 'ventana',
    });
    expect(await db.getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'committed' });
  });

  it('a status quo with Ruin does not block a non-ruinous chosen Option', async () => {
    const { id, b } = await seed(false, { sqRuin: true });
    await expect(commitVentanaDecision(db, clock, id, validInput(b))).resolves.toMatchObject({
      decisionId: expect.any(Number),
    });
  });

  it('every Option with Ruin (status quo included): no Option can be committed (scenario 4)', async () => {
    const { id, a, b, sq } = await seed(true, { ruinB: 'unknown', sqRuin: true });
    const before = await snapshot();
    await expect(commitVentanaDecision(db, clock, id, validInput(a))).rejects.toMatchObject({ code: 'ruin_risk' });
    await expect(commitVentanaDecision(db, clock, id, validInput(b))).rejects.toMatchObject({ code: 'ruin_risk_unknown' });
    await expect(commitVentanaDecision(db, clock, id, validInput(sq))).rejects.toMatchObject({ code: 'ruin_risk' });
    expect(await snapshot()).toEqual(before);
  });

  it('the gate reads the confirmed Facts, not what the form loaded', async () => {
    const { id, a, b, sq } = await seed(false);
    const form = await loadCommitForm(db, id);
    expect(form!.ruinRiskByOption[a]).toBe(false);
    // The user reconfirms A with Ruin while the commit form is open.
    clock.advanceBy(1000);
    await confirmFacts(db, clock, id, { [a]: ventana(true), [b]: ventana(false), [sq]: canica() });
    await expect(commitVentanaDecision(db, clock, id, validInput(a))).rejects.toMatchObject({ code: 'ruin_risk' });
    expect(await count('decision')).toBe(0);
  });
});

describe('order (scenario 6)', () => {
  it('Ruin comes before L_max: Ruin with an unbounded L_max -> ruin_risk', async () => {
    const { id, a } = await seed(true, { lMaxA: 'unbounded' });
    await expect(commitVentanaDecision(db, clock, id, validInput(a))).rejects.toMatchObject({ code: 'ruin_risk' });
  });

  it('Ruin comes before the other gate fields (empty Pre-mortem)', async () => {
    const { id, a } = await seed('unknown');
    await expect(commitVentanaDecision(db, clock, id, validInput(a, { preMortem: '' }))).rejects.toMatchObject({
      code: 'ruin_risk_unknown',
    });
  });

  it('option_missing comes before Ruin', async () => {
    const { id } = await seed(true);
    await expect(commitVentanaDecision(db, clock, id, validInput(null))).rejects.toMatchObject({ code: 'option_missing' });
  });

  it('a local crisis signal comes before Ruin', async () => {
    const { id, a } = await seed(true);
    const before = await snapshot();
    const error = await failure(commitVentanaDecision(db, clock, id, validInput(a, { successCriterion: CRISIS })));
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ source: 'local' });
    expect(await snapshot()).toEqual(before);
  });

  it('the persisted LLM crisis flag comes before Ruin', async () => {
    const { id, a } = await seed(true);
    const form = (await loadFactsForm(db, id))!;
    await createLlmCrisisFlagRepository(db).flag(
      id,
      crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]),
    );
    const before = await snapshot();
    const error = await failure(commitVentanaDecision(db, clock, id, validInput(a)));
    expect(error).toBeInstanceOf(CrisisSignalError);
    expect(error).toMatchObject({ source: 'llm' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('commitCanicaDecision with Ruin (scenario 7, without mocks)', () => {
  it('R1 makes a Dilemma with Ruin Ventana, so the Canica path rejects it with not_canica and writes nothing', async () => {
    const { id, a } = await seed(true);
    const before = await snapshot();
    const input: CommitInput = { ...validInput(a) };
    const error = await failure(commitCanicaDecision(db, clock, id, input));
    expect(error).toBeInstanceOf(DecisionNotCommittableError);
    expect(error).toMatchObject({ reason: 'not_canica' });
    expect(await snapshot()).toEqual(before);
  });
});

describe('loadCommitForm', () => {
  it('exposes ruinRiskByOption from the confirmed Facts (true, null, false)', async () => {
    const { id, a, b, sq } = await seed('unknown', { ruinB: true });
    const form = await loadCommitForm(db, id);
    expect(form!.ruinRiskByOption).toEqual({ [a]: null, [b]: true, [sq]: false });
  });
});
