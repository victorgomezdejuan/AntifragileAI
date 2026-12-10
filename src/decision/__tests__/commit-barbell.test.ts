// decision-barbell-structure: estructura Barbell opcional al comprometer (node:sqlite + migraciones
// reales + reloj fijo). Validación pura, sellado en la misma transacción (Canica y Ventana),
// opcionalidad (NULL/NULL, nunca ''), Barbell sin Señal rechazado por el servicio, crisis y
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

/** Canica sin Señal Barbell (L_max pequeña, Upside abierto). */
const plain = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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

/** Término medio (regla 3): L_max acotada media y Upside acotado -> Señal Barbell firme. */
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

describe('validateBarbellInput (pura, D2/D3)', () => {
  const signaled = [1];
  it.each([
    ['sin barbell', undefined],
    ['barbell null', null],
    ['ambas vacías', { safe: '', bet: '' }],
    ['ambas solo espacios', { safe: '   ', bet: ' \n ' }],
  ])('%s -> sin error (opcional)', (_name, barbell) => {
    expect(validateBarbellInput(signaled, { chosenOptionId: 1, barbell })).toBeNull();
    // Vacío nunca exige Señal: tampoco falla sin ella.
    expect(validateBarbellInput([], { chosenOptionId: 1, barbell })).toBeNull();
  });

  const tooLong = (limit: number) => ` ${'x'.repeat(limit + 1)} `;
  it.each<[string, { safe: string; bet: string }, CommitValidationCode]>([
    ['solo parte segura', { safe: SAFE, bet: '  ' }, 'barbell_incomplete'],
    ['solo apuesta', { safe: '', bet: BET }, 'barbell_incomplete'],
    ['parte segura de 301', { safe: tooLong(COMMIT_LIMITS.barbellSafe), bet: BET }, 'barbell_safe_too_long'],
    ['apuesta de 301', { safe: SAFE, bet: tooLong(COMMIT_LIMITS.barbellBet) }, 'barbell_bet_too_long'],
  ])('%s -> %s', (_name, barbell, code) => {
    expect(validateBarbellInput(signaled, { chosenOptionId: 1, barbell })).toEqual({ code });
  });

  it('300 caracteres tras trim es válido', () => {
    const exact = `  ${'x'.repeat(300)}  `;
    expect(validateBarbellInput(signaled, { chosenOptionId: 1, barbell: { safe: exact, bet: exact } })).toBeNull();
  });

  it('con contenido y Opción sin Señal -> barbell_not_signaled (antes que incompleto)', () => {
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

describe('commitTextsHaveCrisisSignal con Barbell (D4)', () => {
  it.each(['safe', 'bet'] as const)('detecta crisis en la parte %s', (part) => {
    const barbell = { safe: SAFE, bet: BET, [part]: CRISIS };
    expect(commitTextsHaveCrisisSignal(canicaInput(1, { barbell }))).toBe(true);
    expect(commitTextsHaveCrisisSignal(canicaInput(1, { barbell: { safe: SAFE, bet: BET } }))).toBe(false);
  });
});

describe('loadCommitForm.barbellSignalByOption (D6)', () => {
  it('firme: solo la Opción término medio, con byDoubt false', async () => {
    const { id, own } = await seed(middle());
    expect((await loadCommitForm(db, id))!.barbellSignalByOption).toEqual({ [own]: { byDoubt: false } });
  });

  it('por duda: magnitud "No lo sé" -> byDoubt true', async () => {
    const { id, own } = await seed(middle({ lMaxMagnitude: UNKNOWN }));
    expect((await loadCommitForm(db, id))!.barbellSignalByOption).toEqual({ [own]: { byDoubt: true } });
  });

  it('sin Señal en ninguna Opción: vacío', async () => {
    const { id } = await seed(plain());
    expect((await loadCommitForm(db, id))!.barbellSignalByOption).toEqual({});
  });
});

describe('commitCanicaDecision con Barbell', () => {
  it('escenario 4: sella ambos textos recortados en la misma transacción', async () => {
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
    ['sin barbell', undefined],
    ['barbell null', null],
    ['ambas vacías', { safe: '', bet: '' }],
    ['ambas solo espacios', { safe: '   ', bet: '\n  ' }],
  ])('escenario 3: %s -> NULL/NULL (nunca cadena vacía)', async (_name, barbell) => {
    const { id, own } = await seed(middle());
    const { decisionId } = await commitCanicaDecision(db, clock, id, canicaInput(own, { barbell }));
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: null, barbell_bet: null });
  });

  it.each<[string, { safe: string; bet: string }, CommitValidationCode]>([
    ['incompleto', { safe: SAFE, bet: '' }, 'barbell_incomplete'],
    ['parte segura larga', { safe: 'x'.repeat(301), bet: BET }, 'barbell_safe_too_long'],
    ['apuesta larga', { safe: SAFE, bet: 'x'.repeat(301) }, 'barbell_bet_too_long'],
  ])('escenario 5: %s -> %s sin escribir', async (_name, barbell, code) => {
    const { id, own } = await seed(middle());
    await expect(commitCanicaDecision(db, clock, id, canicaInput(own, { barbell }))).rejects.toMatchObject({
      name: 'CommitValidationError',
      code,
    });
    await nothingWritten(id);
  });

  it('escenario 7: Barbell con Opción sin Señal en la Evaluación recalculada -> barbell_not_signaled sin escribir', async () => {
    const { id, sq } = await seed(middle());
    const attempt = commitCanicaDecision(db, clock, id, canicaInput(sq, { barbell: { safe: SAFE, bet: BET } }));
    await expect(attempt).rejects.toBeInstanceOf(CommitValidationError);
    await expect(
      commitCanicaDecision(db, clock, id, canicaInput(sq, { barbell: { safe: SAFE, bet: BET } })),
    ).rejects.toMatchObject({ code: 'barbell_not_signaled' });
    await nothingWritten(id);
  });

  it.each(['safe', 'bet'] as const)('escenario 6: crisis en la parte %s -> CrisisSignalError sin escribir', async (part) => {
    const { id, own } = await seed(middle());
    const barbell = { safe: SAFE, bet: BET, [part]: CRISIS };
    await expect(commitCanicaDecision(db, clock, id, canicaInput(own, { barbell }))).rejects.toBeInstanceOf(
      CrisisSignalError,
    );
    await nothingWritten(id);
  });

  it('Señal por duda también permite sellar el Barbell (D1)', async () => {
    const { id, own } = await seed(middle({ lMaxMagnitude: UNKNOWN }));
    const { decisionId } = await commitCanicaDecision(db, clock, id, canicaInput(own, { barbell: { safe: SAFE, bet: BET } }));
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: SAFE, barbell_bet: BET });
  });
});

describe('commitVentanaDecision con Barbell', () => {
  it('escenario 4: sella el Barbell junto con el gate Ventana', async () => {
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

  it('escenario 3: sin Barbell -> NULL/NULL', async () => {
    const { id, own } = await seed(ventanaMiddle());
    const { decisionId } = await commitVentanaDecision(db, clock, id, ventanaInput(own, { barbell: { safe: ' ', bet: '' } }));
    expect(await barbellColumns(decisionId)).toEqual({ barbell_safe: null, barbell_bet: null });
  });

  it('escenario 7: statu quo sin Señal con Barbell -> barbell_not_signaled sin escribir', async () => {
    const { id, sq } = await seed(ventanaMiddle());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(sq, { barbell: { safe: SAFE, bet: BET } })),
    ).rejects.toMatchObject({ name: 'CommitValidationError', code: 'barbell_not_signaled' });
    await nothingWritten(id);
  });

  it('escenario 5: incompleto -> barbell_incomplete sin escribir', async () => {
    const { id, own } = await seed(ventanaMiddle());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(own, { barbell: { safe: '', bet: BET } })),
    ).rejects.toMatchObject({ code: 'barbell_incomplete' });
    await nothingWritten(id);
  });

  it('escenario 6: crisis en la apuesta -> CrisisSignalError sin escribir', async () => {
    const { id, own } = await seed(ventanaMiddle());
    await expect(
      commitVentanaDecision(db, clock, id, ventanaInput(own, { barbell: { safe: SAFE, bet: CRISIS } })),
    ).rejects.toBeInstanceOf(CrisisSignalError);
    await nothingWritten(id);
  });
});
