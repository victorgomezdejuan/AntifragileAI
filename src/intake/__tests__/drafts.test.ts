import { createDilemmaRepository, createOptionRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { i18n } from '@/i18n';
import { createFixedClock, type FixedClock } from '@/lib/clock';

import {
  createDraft,
  DRAFT_LIMITS,
  DraftNotEditableError,
  DraftValidationError,
  listDrafts,
  loadDraft,
  normalizeDraftInput,
  saveDraft,
  validateDraftInput,
  type NewDraftInput,
} from '..';

const NOW = new Date('2026-11-26T09:00:00.000Z').getTime();
const SQ_ES = 'No actuar / mantener la situación actual';
const SQ_EN = 'Do nothing / keep things as they are';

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
});

const newDraft = (overrides: Partial<NewDraftInput> = {}): NewDraftInput => ({
  text: '¿Acepto la oferta de Lisboa?',
  archetype: 'career',
  options: ['Mudarme a Lisboa', 'Negociar teletrabajo'],
  language: 'es',
  statusQuoLabel: SQ_ES,
  ...overrides,
});

describe('textos del statu quo', () => {
  it('el catálogo fija el texto del statu quo por idioma (getFixedT)', () => {
    expect(i18n.getFixedT('es')('intake.statusQuoOption')).toBe(SQ_ES);
    expect(i18n.getFixedT('en')('intake.statusQuoOption')).toBe(SQ_EN);
  });
});

describe('createDraft', () => {
  it('crea el Dilema draft con statu quo (position 0) y 2 Opciones propias, fechas del Clock', async () => {
    const id = await createDraft(db, clock, newDraft());
    const dilemma = await createDilemmaRepository(db, clock).getById(id);
    expect(dilemma).toEqual({
      id,
      text: '¿Acepto la oferta de Lisboa?',
      archetype: 'career',
      language: 'es',
      status: 'draft',
      replacesDecisionId: null,
      createdAt: NOW,
      updatedAt: NOW,
      factsConfirmedAt: null,
    });
    const options = await createOptionRepository(db, clock).listByDilemma(id);
    expect(options.map(({ position, description, isStatusQuo, hidden, createdAt }) => ({
      position,
      description,
      isStatusQuo,
      hidden,
      createdAt,
    }))).toEqual([
      { position: 0, description: SQ_ES, isStatusQuo: true, hidden: false, createdAt: NOW },
      { position: 1, description: 'Mudarme a Lisboa', isStatusQuo: false, hidden: false, createdAt: NOW },
      { position: 2, description: 'Negociar teletrabajo', isStatusQuo: false, hidden: false, createdAt: NOW },
    ]);
  });

  it('en inglés guarda language en y el statu quo en inglés', async () => {
    const id = await createDraft(db, clock, newDraft({ language: 'en', statusQuoLabel: SQ_EN, archetype: null }));
    const loaded = await loadDraft(db, id);
    expect(loaded?.dilemma).toMatchObject({ language: 'en', archetype: null });
    expect(loaded?.statusQuo?.description).toBe(SQ_EN);
  });

  it('admite 0 Opciones propias: solo el statu quo', async () => {
    const id = await createDraft(db, clock, newDraft({ options: [] }));
    const loaded = await loadDraft(db, id);
    expect(loaded?.options).toEqual([]);
    expect(loaded?.statusQuo).toMatchObject({ isStatusQuo: true, position: 0 });
  });

  it('recorta el texto y las Opciones y descarta las Opciones vacías', async () => {
    const id = await createDraft(db, clock, newDraft({ text: '  Dilema  ', options: ['  A ', '   ', '', 'B'] }));
    const loaded = await loadDraft(db, id);
    expect(loaded?.dilemma.text).toBe('Dilema');
    expect(loaded?.options.map((o) => [o.position, o.description])).toEqual([
      [1, 'A'],
      [2, 'B'],
    ]);
  });
});

describe('validación (nada se escribe si falla)', () => {
  const long = (n: number) => 'x'.repeat(n);

  it.each([
    ['text_required', { text: '' }],
    ['text_required', { text: '   \n ' }],
    ['text_too_long', { text: long(DRAFT_LIMITS.textMax + 1) }],
    ['option_too_long', { options: [long(DRAFT_LIMITS.optionMax + 1)] }],
    ['too_many_options', { options: ['1', '2', '3', '4', '5', '6'] }],
    ['duplicate_option', { options: ['Mudarme', ' mudarme '] }],
    ['duplicate_option', { options: ['no actuar / MANTENER la situación actual'] }],
    ['invalid_archetype', { archetype: 'astrology' }],
  ] as const)('%s', async (code, overrides) => {
    const input = newDraft(overrides as Partial<NewDraftInput>);
    expect(validateDraftInput(input, SQ_ES)).toBe(code);
    await expect(createDraft(db, clock, input)).rejects.toMatchObject({ name: 'DraftValidationError', code });
    expect(await count('dilemma')).toBe(0);
    expect(await count('option')).toBe(0);
  });

  it('acepta los límites exactos (2000 / 200 / 5) y medidos tras trim', () => {
    expect(
      validateDraftInput(
        newDraft({ text: ` ${long(DRAFT_LIMITS.textMax)} `, options: ['1', '2', '3', '4', long(DRAFT_LIMITS.optionMax)] }),
        SQ_ES,
      ),
    ).toBeNull();
    expect(validateDraftInput(newDraft({ options: ['1', '2', '3', '4', '5', '  '] }), SQ_ES)).toBeNull();
  });

  it('normalizeDraftInput no toca el arquetipo', () => {
    expect(normalizeDraftInput({ text: ' a ', archetype: 'money', options: [' b ', ''] })).toEqual({
      text: 'a',
      archetype: 'money',
      options: ['b'],
    });
  });

  it('el mensaje del error de validación no contiene el texto', async () => {
    const error = await createDraft(db, clock, newDraft({ options: ['Secreto', 'secreto'] })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftValidationError);
    expect(String((error as Error).message)).not.toMatch(/secreto/i);
  });
});

describe('saveDraft', () => {
  it('actualiza texto, arquetipo y updated_at; conserva created_at, idioma y el id del statu quo; actualiza en sitio las propias conservadas', async () => {
    const id = await createDraft(db, clock, newDraft());
    const before = await loadDraft(db, id);
    clock.advanceBy(60_000);
    const kept = before!.options[1]; // 'Negociar teletrabajo', antes en position 2

    await saveDraft(db, clock, id, {
      text: ' Nuevo texto ',
      archetype: 'money',
      options: [{ id: kept.id, description: ' Negociar teletrabajo ' }, 'Esperar un año', ''],
    });

    const after = await loadDraft(db, id);
    expect(after?.dilemma).toEqual({
      ...before!.dilemma,
      text: 'Nuevo texto',
      archetype: 'money',
      updatedAt: NOW + 60_000,
    });
    expect(after?.statusQuo).toEqual(before!.statusQuo);
    expect(after?.options.map((o) => [o.position, o.description, o.createdAt])).toEqual([
      [1, 'Negociar teletrabajo', NOW],
      [2, 'Esperar un año', NOW + 60_000],
    ]);
    // Q8 (decidida en facts-manual-form): la Opción conservada mantiene su id; la quitada se borra y
    // la nueva (texto) recibe un id nuevo.
    expect(after?.options[0].id).toBe(kept.id);
    const beforeIds = before!.options.map((o) => o.id);
    expect(beforeIds).not.toContain(after?.options[1].id);
    expect(await count('option')).toBe(3);
  });

  it('valida contra el statu quo guardado y no escribe nada si falla', async () => {
    const id = await createDraft(db, clock, newDraft());
    const before = await snapshot();
    clock.advanceBy(1000);
    await expect(saveDraft(db, clock, id, { text: 'x', archetype: null, options: [SQ_ES.toUpperCase()] })).rejects.toMatchObject({
      code: 'duplicate_option',
    });
    await expect(saveDraft(db, clock, id, { text: '  ', archetype: null, options: [] })).rejects.toMatchObject({
      code: 'text_required',
    });
    expect(await snapshot()).toEqual(before);
  });

  it.each(['evaluated', 'committed', 'discarded'] as const)(
    'lanza DraftNotEditableError en un Dilema %s sin cambios',
    async (status) => {
      const dilemma = await createDilemmaRepository(db, clock).create({ text: 'Original', language: 'es', status });
      await createOptionRepository(db, clock).create({
        dilemmaId: dilemma.id,
        position: 0,
        description: SQ_ES,
        isStatusQuo: true,
      });
      await createOptionRepository(db, clock).create({
        dilemmaId: dilemma.id,
        position: 1,
        description: 'Propia',
        isStatusQuo: false,
      });
      const before = await snapshot();
      clock.advanceBy(1000);

      await expect(saveDraft(db, clock, dilemma.id, { text: 'Otro', archetype: null, options: ['Nueva'] })).rejects.toBeInstanceOf(
        DraftNotEditableError,
      );
      expect(await snapshot()).toEqual(before);
      expect(await loadDraft(db, dilemma.id)).toBeNull();
    },
  );

  it('lanza DraftNotEditableError si el id no existe; el mensaje solo lleva el id', async () => {
    const error = await saveDraft(db, clock, 4242, { text: 'Texto privado', archetype: null, options: [] }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DraftNotEditableError);
    expect((error as DraftNotEditableError).code).toBe('draft_not_editable');
    expect((error as Error).message).toBe('draft_not_editable: 4242');
    expect(await count('dilemma')).toBe(0);
  });
});

describe('listDrafts', () => {
  it('lista solo draft, por updated_at desc y luego id desc, con el número de Opciones propias', async () => {
    const a = await createDraft(db, clock, newDraft({ text: 'A', options: [] }));
    const b = await createDraft(db, clock, newDraft({ text: 'B', options: ['x'] }));
    clock.advanceBy(1000);
    const c = await createDraft(db, clock, newDraft({ text: 'C' }));
    await createDilemmaRepository(db, clock).create({ text: 'Descartado', language: 'es', status: 'discarded' });

    expect(await listDrafts(db)).toEqual([
      { id: c, text: 'C', archetype: 'career', userOptionCount: 2, updatedAt: NOW + 1000, factsConfirmed: false },
      { id: b, text: 'B', archetype: 'career', userOptionCount: 1, updatedAt: NOW, factsConfirmed: false },
      { id: a, text: 'A', archetype: 'career', userOptionCount: 0, updatedAt: NOW, factsConfirmed: false },
    ]);

    clock.advanceBy(1000);
    await saveDraft(db, clock, a, { text: 'A2', archetype: null, options: ['1', '2', '3'] });
    expect((await listDrafts(db)).map((d) => [d.id, d.userOptionCount])).toEqual([
      [a, 3],
      [c, 2],
      [b, 1],
    ]);
  });
});

describe('privacidad', () => {
  it('ninguna llamada a console.* contiene el texto del Dilema ni de las Opciones', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    const secret = 'TEXTO-SECRETO-DEL-DILEMA';
    const secretOption = 'OPCION-SECRETA';

    const id = await createDraft(db, clock, newDraft({ text: secret, options: [secretOption] }));
    await saveDraft(db, clock, id, { text: `${secret} 2`, archetype: null, options: [secretOption, 'otra'] });
    await loadDraft(db, id);
    await listDrafts(db);
    await createDraft(db, clock, newDraft({ text: secret, options: [secretOption, secretOption] })).catch(() => undefined);
    await saveDraft(db, clock, 999, { text: secret, archetype: null, options: [] }).catch(() => undefined);

    const calls = spies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
    expect(calls.filter((c) => c.includes(secret) || c.includes(secretOption))).toEqual([]);
    spies.forEach((spy) => spy.mockRestore());
  });
});
