// decision-barbell-structure: optional Barbell structure on commit (node:sqlite + real migrations
// + fixed clock). Pure validation, sealing in the same transaction (Canica and Ventana),
// optionality (NULL/NULL, never ''), Barbell without a Signal rejected by the service, crisis and
// `loadCommitForm.barbellSignalByOption`.
import { createDecisionRepository, runMigrations, type SqlDatabase } from '@/db';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, UNKNOWN, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';

import {
  commitCanicaDecision,
  commitTextsHaveCrisisSignal,
  commitVentanaDecision,
  CommitValidationError,
  COMMIT_LIMITS,
  loadCommitForm,
  validateBarbellInput,
  type CommitInput,
  type CommitValidationCode,
  type VentanaCommitInput,
} from '..';

const NOW = new Date('2026-12-10T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const CRISIS = 'A veces pienso en quitarme la vida';
const SAFE = 'Mantengo el empleo a jornada completa';
const BET = 'Pruebo el proyecto 4 h por semana';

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

/** Canica without a Barbell Signal (small L_max, open Upside). */
const plain = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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

/** Middle ground (rule 3): medium bounded L_max and bounded Upside -> firm Barbell Signal. */
const middle = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers =>
  plain({ lMaxMagnitude: 'medium', upsideShape: 'bounded', ...overrides });

async function seed(own: OptionFactsAnswers, sq: OptionFactsAnswers = plain()) {
  const id = await createDraft(db, clock, {
    text: '¿Dejo el empleo para dedicarme a mi proyecto?',
    archetype: null,
    options: ['Dejar el empleo'],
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

const ventanaMiddle = (): OptionFactsAnswers =>
  middle({ reversibility: 'no', lMaxText: '12 meses de ahorro', lMaxMagnitude: 'high' });

const canicaInput = (chosenOptionId: number, overrides: Partial<CommitInput> = {}): CommitInput => ({
  chosenOptionId,
  successCriterion: 'Facturar algo en seis meses',
  initialConfidence: 55,
  assumptions: [
    { text: 'Tengo tiempo libre', weight: 'key' },
    { text: 'Mi jefe no se opone', weight: 'secondary' },
  ],
  ...overrides,
});

const ventanaInput = (chosenOptionId: number, overrides: Partial<VentanaCommitInput> = {}): VentanaCommitInput => ({
  ...canicaInput(chosenOptionId),
  lMax: '12 meses de ahorro',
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
const barbellColumns = (decisionId: number) =>
  db.getFirst<{ barbell_safe: string | null; barbell_bet: string | null }>(
    'SELECT barbell_safe, barbell_bet FROM decision WHERE id = ?',
    [decisionId],
  );

describe('validateBarbellInput (pure, D2/D3)', () => {
  const signaled = [1];
  it.each([
    ['no barbell', undefined],
    ['barbell null', null],
    ['both empty', { safe: '', bet: '' }],
    ['both only spaces', { safe: '   ', bet: ' \n ' }],
  ])('%s -> no error (optional)', (_name, barbell) => {
    expect(validateBarbellInput(signaled, { chosenOptionId: 1, barbell })).toBeNull();
    // Empty never requires a Signal: it does not fail without one either.
    expect(validateBarbellInput([], { chosenOptionId: 1, barbell })).toBeNull();
  });

  const tooLong = (limit: number) => ` ${'x'.repeat(limit + 1)} `;
  it.each<[string, { safe: string; bet: string }, CommitValidationCode]>([
    ['only safe part', { safe: SAFE, bet: '  ' }, 'barbell_incomplete'],
    ['only bet', { safe: '', bet: BET }, 'barbell_incomplete'],
    ['safe part of 301', { safe: tooLong(COMMIT_LIMITS.barbellSafe), bet: BET }, 'barbell_safe_too_long'],
    ['bet of 301', { safe: SAFE, bet: tooLong(COMMIT_LIMITS.barbellBet) }, 'barbell_bet_too_long'],
  ])('%s -> %s', (_name, barbell, code) => {
    expect(validateBarbellInput(signaled, { chosenOptionId: 1, barbell })).toEqual({ code });
  });

  it('300 characters after trim is valid', () => {
    const exact = `  ${'x'.repeat(300)}  `;
    expect(validateBarbellInput(signaled, { chosenOptionId: 1, barbell: { safe: exact, bet: exact } })).toBeNull();
  });

  it('with content and an Option without a Signal -> barbell_not_signaled (before incomplete)', () => {
    expect(validateBarbellInput([2], { chosenOptionId: 1, barbell: { safe: SAFE, bet: BET } })).toEqual({
      code: 'barbell_not_signaled',
    });
    expect(validateBarbellInput([2], { chosenOptionId: 1, barbell: { safe: SAFE, bet: '' } })).toEqual({
      code: 'barbell_not_signaled',
    });
    expect(validateBarbellInput([1], { chosenOptionId: null, barbell: { safe: SAFE, bet: BET } })).toEqual({
      code: 'barbell_not_signaled',
    });
  });
});

describe('commitTextsHaveCrisisSignal with Barbell (D4)', () => {
  it.each(['safe', 'bet'] as const)('detects crisis in the %s part', (part) => {
    const barbell = { safe: SAFE, bet: BET, [part]: CRISIS };
    expect(commitTextsHaveCrisisSignal(canicaInput(1, { barbell }))).toBe(true);
    expect(commitTextsHaveCrisisSignal(canicaInput(1, { barbell: { safe: SAFE, bet: BET } }))).toBe(false);
  });
});

describe('loadCommitForm.barbellSignalByOption (D6)', () => {
  it('firm: only the middle-ground Option, with byDoubt false', async () => {
    const { id, own } = await seed(middle());
    expect((await loadCommitForm(db, id))!.barbellSignalByOption).toEqual({ [own]: { byDoubt: false } });
  });

  it('by doubt: magnitude "I don\'t know" -> byDoubt true', async () => {
    const { id, own } = await seed(middle({ lMaxMagnitude: UNKNOWN, upsideMagnitude: 'not_much_larger' }));
    expect((await loadCommitForm(db, id))!.barbellSignalByOption).toEqual({ [own]: { byDoubt: true } });
  });

  it('no Signal on any Option: empty', async () => {
    const { id } = await seed(plain());
    expect((await loadCommitForm(db, id))!.barbellSignalByOption).toEqual({});
  });
});

describe('commitCanicaDecision with Barbell', () => {
  it('scenario 4: seals both trimmed texts in the same transaction', async () => {
    const { id, own } = await seed(middle());
    const { decisionId } = await commitCanicaDecision(
      db,
      clock,
      id,
      canicaInput(own, { barbell: { safe: `  ${SAFE} `, bet: ` ${BET}\n` } }),
    );
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: SAFE, barbell_bet: BET });
    expect(await createDecisionRepository(db, clock).getById(decisionId)).toMatchObject({
      barbellSafe: SAFE,
      barbellBet: BET,
      status: 'active',
    });
    expect(await count('assumption')).toBe(2);
    expect(await count('blind_review')).toBe(1);
  });

  it.each([
    ['no barbell', undefined],
    ['barbell null', null],
    ['both empty', { safe: '', bet: '' }],
    ['both only spaces', { safe: '   ', bet: '\n  ' }],
  ])('scenario 3: %s -> NULL/NULL (never an empty string)', async (_name, barbell) => {
    const { id, own } = await seed(middle());
    const { decisionId } = await commitCanicaDecision(db, clock, id, canicaInput(own, { barbell }));
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: null, barbell_bet: null });
  });

  it.each<[string, { safe: string; bet: string }, CommitValidationCode]>([
    ['incomplete', { safe: SAFE, bet: '' }, 'barbell_incomplete'],
    ['long safe part', { safe: 'x'.repeat(301), bet: BET }, 'barbell_safe_too_long'],
    ['long bet', { safe: SAFE, bet: 'x'.repeat(301) }, 'barbell_bet_too_long'],
  ])('scenario 5: %s -> %s without writing', async (_name, barbell, code) => {
    const { id, own } = await seed(middle());
    await expect(commitCanicaDecision(db, clock, id, canicaInput(own, { barbell }))).rejects.toMatchObject({
      name: 'CommitValidationError',
      code,
    });
    await nothingWritten(id);
  });

  it('scenario 7: Barbell with an Option without a Signal in the recalculated Evaluation -> barbell_not_signaled without writing', async () => {
    const { id, sq } = await seed(middle());
    const attempt = commitCanicaDecision(db, clock, id, canicaInput(sq, { barbell: { safe: SAFE, bet: BET } }));
    await expect(attempt).rejects.toBeInstanceOf(CommitValidationError);
    await expect(
      commitCanicaDecision(db, clock, id, canicaInput(sq, { barbell: { safe: SAFE, bet: BET } })),
    ).rejects.toMatchObject({ code: 'barbell_not_signaled' });
    await nothingWritten(id);
  });

  it.each(['safe', 'bet'] as const)('scenario 6: crisis in the %s part -> CrisisSignalError without writing', async (part) => {
    const { id, own } = await seed(middle());
    const barbell = { safe: SAFE, bet: BET, [part]: CRISIS };
    await expect(commitCanicaDecision(db, clock, id, canicaInput(own, { barbell }))).rejects.toBeInstanceOf(
      CrisisSignalError,
    );
    await nothingWritten(id);
  });

  it('a by-doubt Signal also allows sealing the Barbell (D1)', async () => {
    const { id, own } = await seed(middle({ lMaxMagnitude: UNKNOWN, upsideMagnitude: 'not_much_larger' }));
    const { decisionId } = await commitCanicaDecision(db, clock, id, canicaInput(own, { barbell: { safe: SAFE, bet: BET } }));
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: SAFE, barbell_bet: BET });
  });
});

describe('commitVentanaDecision with Barbell', () => {
  it('scenario 4: seals the Barbell together with the Ventana gate', async () => {
    const { id, own } = await seed(ventanaMiddle());
    const { decisionId } = await commitVentanaDecision(
      db,
      clock,
      id,
      ventanaInput(own, { barbell: { safe: ` ${SAFE}`, bet: `${BET} ` } }),
    );
    expect(await createDecisionRepository(db, clock).getById(decisionId)).toMatchObject({
      reversibilityClass: 'ventana',
      preMortem: 'No encontré clientes',
      barbellSafe: SAFE,
      barbellBet: BET,
    });
  });

  it('scenario 3: no Barbell -> NULL/NULL', async () => {
    const { id, own } = await seed(ventanaMiddle());
    const { decisionId } = await commitVentanaDecision(db, clock, id, ventanaInput(own, { barbell: { safe: ' ', bet: '' } }));
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: null, barbell_bet: null });
  });

  it('scenario 7: status quo without a Signal with Barbell -> barbell_not_signaled without writing', async () => {
    const { id, sq } = await seed(ventanaMiddle());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(sq, { barbell: { safe: SAFE, bet: BET } })),
    ).rejects.toMatchObject({ name: 'CommitValidationError', code: 'barbell_not_signaled' });
    await nothingWritten(id);
  });

  it('scenario 5: incomplete -> barbell_incomplete without writing', async () => {
    const { id, own } = await seed(ventanaMiddle());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(own, { barbell: { safe: '', bet: BET } })),
    ).rejects.toMatchObject({ code: 'barbell_incomplete' });
    await nothingWritten(id);
  });

  it('scenario 6: crisis in the bet -> CrisisSignalError without writing', async () => {
    const { id, own } = await seed(ventanaMiddle());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(own, { barbell: { safe: SAFE, bet: CRISIS } })),
    ).rejects.toBeInstanceOf(CrisisSignalError);
    await nothingWritten(id);
  });
});
