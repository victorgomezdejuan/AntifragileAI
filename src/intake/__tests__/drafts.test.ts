import { createDilemmaRepository, createOptionRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { i18n } from '@/i18n';
import { createFixedClock, type FixedClock } from '@/lib/clock';

import {
  confirmFacts,
  createDraft,
  discardDilemma,
  DRAFT_LIMITS,
  DraftNotEditableError,
  DraftValidationError,
  editEvaluatedDilemma,
  emptyAnswers,
  FACT_FIELDS,
  listDrafts,
  listEvaluated,
  loadDraft,
  loadEditableDilemma,
  loadFactsForm,
  normalizeDraftInput,
  saveDraft,
  validateDraftInput,
  type AnswersByOptionId,
  type NewDraftInput,
  type OptionFactsAnswers,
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

describe('status quo texts', () => {
  it('the catalog fixes the status quo text per language (getFixedT)', () => {
    expect(i18n.getFixedT('es')('intake.statusQuoOption')).toBe(SQ_ES);
    expect(i18n.getFixedT('en')('intake.statusQuoOption')).toBe(SQ_EN);
  });
});

describe('createDraft', () => {
  it('creates the draft Dilemma with a status quo (position 0) and 2 user Options, dates from the Clock', async () => {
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

  it('in English stores language en and the status quo in English', async () => {
    const id = await createDraft(db, clock, newDraft({ language: 'en', statusQuoLabel: SQ_EN, archetype: null }));
    const loaded = await loadDraft(db, id);
    expect(loaded?.dilemma).toMatchObject({ language: 'en', archetype: null });
    expect(loaded?.statusQuo?.description).toBe(SQ_EN);
  });

  it('allows 0 user Options: only the status quo', async () => {
    const id = await createDraft(db, clock, newDraft({ options: [] }));
    const loaded = await loadDraft(db, id);
    expect(loaded?.options).toEqual([]);
    expect(loaded?.statusQuo).toMatchObject({ isStatusQuo: true, position: 0 });
  });

  it('trims the text and the Options and drops empty Options', async () => {
    const id = await createDraft(db, clock, newDraft({ text: '  Dilemma  ', options: ['  A ', '   ', '', 'B'] }));
    const loaded = await loadDraft(db, id);
    expect(loaded?.dilemma.text).toBe('Dilemma');
    expect(loaded?.options.map((o) => [o.position, o.description])).toEqual([
      [1, 'A'],
      [2, 'B'],
    ]);
  });
});

describe('validation (nothing is written on failure)', () => {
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

  it('accepts the exact limits (2000 / 200 / 5), measured after trim', () => {
    expect(
      validateDraftInput(
        newDraft({ text: ` ${long(DRAFT_LIMITS.textMax)} `, options: ['1', '2', '3', '4', long(DRAFT_LIMITS.optionMax)] }),
        SQ_ES,
      ),
    ).toBeNull();
    expect(validateDraftInput(newDraft({ options: ['1', '2', '3', '4', '5', '  '] }), SQ_ES)).toBeNull();
  });

  it('normalizeDraftInput leaves the archetype untouched', () => {
    expect(normalizeDraftInput({ text: ' a ', archetype: 'money', options: [' b ', ''] })).toEqual({
      text: 'a',
      archetype: 'money',
      options: ['b'],
    });
  });

  it('the validation error message does not contain the text', async () => {
    const error = await createDraft(db, clock, newDraft({ options: ['Secret', 'secret'] })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DraftValidationError);
    expect(String((error as Error).message)).not.toMatch(/secret/i);
  });
});

describe('saveDraft', () => {
  it('updates text, archetype and updated_at; keeps created_at, language and the status quo id; updates kept user Options in place', async () => {
    const id = await createDraft(db, clock, newDraft());
    const before = await loadDraft(db, id);
    clock.advanceBy(60_000);
    const kept = before!.options[1]; // 'Negociar teletrabajo', previously at position 2

    await saveDraft(db, clock, id, {
      text: ' New text ',
      archetype: 'money',
      options: [{ id: kept.id, description: ' Negociar teletrabajo ' }, 'Esperar un año', ''],
    });

    const after = await loadDraft(db, id);
    expect(after?.dilemma).toEqual({
      ...before!.dilemma,
      text: 'New text',
      archetype: 'money',
      updatedAt: NOW + 60_000,
    });
    expect(after?.statusQuo).toEqual(before!.statusQuo);
    expect(after?.options.map((o) => [o.position, o.description, o.createdAt])).toEqual([
      [1, 'Negociar teletrabajo', NOW],
      [2, 'Esperar un año', NOW + 60_000],
    ]);
    // Q8 (decided in facts-manual-form): the kept Option keeps its id; the removed one is deleted and
    // the new one (text) gets a new id.
    expect(after?.options[0].id).toBe(kept.id);
    const beforeIds = before!.options.map((o) => o.id);
    expect(beforeIds).not.toContain(after?.options[1].id);
    expect(await count('option')).toBe(3);
  });

  it('validates against the stored status quo and writes nothing on failure', async () => {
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
    'throws DraftNotEditableError on a %s Dilemma without changes',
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
        description: 'Own',
        isStatusQuo: false,
      });
      const before = await snapshot();
      clock.advanceBy(1000);

      await expect(saveDraft(db, clock, dilemma.id, { text: 'Other', archetype: null, options: ['New'] })).rejects.toBeInstanceOf(
        DraftNotEditableError,
      );
      expect(await snapshot()).toEqual(before);
      expect(await loadDraft(db, dilemma.id)).toBeNull();
    },
  );

  it('throws DraftNotEditableError if the id does not exist; the message carries only the id', async () => {
    const error = await saveDraft(db, clock, 4242, { text: 'Private text', archetype: null, options: [] }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DraftNotEditableError);
    expect((error as DraftNotEditableError).code).toBe('draft_not_editable');
    expect((error as Error).message).toBe('draft_not_editable: 4242');
    expect(await count('dilemma')).toBe(0);
  });
});

describe('editEvaluatedDilemma (evaluated-dilemma-edit)', () => {
  const allUnknown = (): OptionFactsAnswers =>
    ({ ...emptyAnswers(), ...Object.fromEntries(FACT_FIELDS.map((field) => [field, 'unknown'])) }) as OptionFactsAnswers;

  /** Draft with Options A and B + status quo, all Facts confirmed ("I don't know"): `evaluated`. */
  async function seedEvaluated() {
    const id = await createDraft(db, clock, newDraft({ options: ['A', 'B'] }));
    const form = await loadFactsForm(db, id);
    const answers: Record<number, OptionFactsAnswers> = {};
    for (const { option } of form!.options) answers[option.id] = allUnknown();
    await confirmFacts(db, clock, id, answers as AnswersByOptionId);
    const loaded = await loadEditableDilemma(db, id);
    expect(loaded?.dilemma.status).toBe('evaluated');
    const [a, b] = loaded!.options;
    return { id, a, b, statusQuo: loaded!.statusQuo!, factsConfirmedAt: loaded!.dilemma.factsConfirmedAt! };
  }

  const factsOf = async (optionId: number) =>
    db.getFirst<Record<string, unknown>>('SELECT * FROM option_facts WHERE option_id = ?', [optionId]);
  const fullSnapshot = async () => ({
    ...(await snapshot()),
    facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
  });

  it('returns it to draft with the new text, clears facts_confirmed_at, keeps A (id + Facts) and the status quo, deletes B and its Facts', async () => {
    const { id, a, b, statusQuo } = await seedEvaluated();
    const factsA = await factsOf(a.id);
    const factsSq = await factsOf(statusQuo.id);
    expect(factsA).not.toBeNull();
    expect(await factsOf(b.id)).not.toBeNull();
    clock.advanceBy(60_000);

    await editEvaluatedDilemma(db, clock, id, { text: 'Texto nuevo', archetype: 'money', options: [{ id: a.id, description: 'A' }] });

    const after = await loadDraft(db, id);
    expect(after?.dilemma).toMatchObject({
      status: 'draft',
      text: 'Texto nuevo',
      archetype: 'money',
      factsConfirmedAt: null,
      updatedAt: NOW + 60_000,
    });
    expect(after?.statusQuo).toEqual(statusQuo);
    expect(after?.options.map((o) => o.id)).toEqual([a.id]);
    expect(await factsOf(a.id)).toEqual(factsA);
    expect(await factsOf(statusQuo.id)).toEqual(factsSq);
    expect(await factsOf(b.id)).toBeNull();
    expect(await count('option')).toBe(2);
    expect(await listEvaluated(db)).toEqual([]);
    expect((await listDrafts(db)).map((d) => [d.id, d.factsConfirmed])).toEqual([[id, false]]);
  });

  it('reorders kept Options and adds a new one in place (ids kept, new id for the new Option)', async () => {
    const { id, a, b } = await seedEvaluated();
    await editEvaluatedDilemma(db, clock, id, {
      text: '¿Acepto la oferta de Lisboa?',
      archetype: 'career',
      options: [{ id: b.id, description: 'B' }, 'C', { id: a.id, description: 'A editada' }],
    });
    const after = await loadDraft(db, id);
    expect(after?.options.map((o) => [o.position, o.description])).toEqual([
      [1, 'B'],
      [2, 'C'],
      [3, 'A editada'],
    ]);
    expect(after?.options[0].id).toBe(b.id);
    expect(after?.options[2].id).toBe(a.id);
    expect([a.id, b.id]).not.toContain(after?.options[1].id);
    expect(await factsOf(after!.options[1].id)).toBeNull();
  });

  it('a stale commit with the old facts_confirmed_at fails after the edit (markCommitted guard)', async () => {
    const { id, a, factsConfirmedAt } = await seedEvaluated();
    await editEvaluatedDilemma(db, clock, id, { text: 'Otro', archetype: null, options: [{ id: a.id, description: 'A' }] });
    await expect(createDilemmaRepository(db, clock).markCommitted(id, factsConfirmedAt)).resolves.toBe(false);
  });

  it('validation errors (incl. unknown_option) write nothing', async () => {
    const { id, a } = await seedEvaluated();
    const before = await fullSnapshot();
    clock.advanceBy(1000);
    await expect(editEvaluatedDilemma(db, clock, id, { text: ' ', archetype: null, options: [] })).rejects.toMatchObject({
      code: 'text_required',
    });
    await expect(
      editEvaluatedDilemma(db, clock, id, { text: 'x', archetype: null, options: [SQ_ES.toUpperCase()] }),
    ).rejects.toMatchObject({ code: 'duplicate_option' });
    await expect(
      editEvaluatedDilemma(db, clock, id, {
        text: 'x',
        archetype: null,
        options: [{ id: a.id, description: 'A' }, { id: a.id, description: 'A2' }],
      }),
    ).rejects.toMatchObject({ code: 'unknown_option' });
    await expect(
      editEvaluatedDilemma(db, clock, id, { text: 'x', archetype: null, options: [{ id: 9999, description: 'Ajena' }] }),
    ).rejects.toMatchObject({ code: 'unknown_option' });
    expect(await fullSnapshot()).toEqual(before);
  });

  it('throws DraftNotEditableError on a draft Dilemma (saveDraft is the Draft path) without changes', async () => {
    const id = await createDraft(db, clock, newDraft());
    const before = await fullSnapshot();
    await expect(editEvaluatedDilemma(db, clock, id, { text: 'Otro', archetype: null, options: [] })).rejects.toBeInstanceOf(
      DraftNotEditableError,
    );
    expect(await fullSnapshot()).toEqual(before);
  });

  it.each(['committed', 'discarded'] as const)('throws DraftNotEditableError on a %s Dilemma without changes', async (status) => {
    const dilemma = await createDilemmaRepository(db, clock).create({ text: 'Original', language: 'es', status });
    await createOptionRepository(db, clock).create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
    const before = await fullSnapshot();
    await expect(
      editEvaluatedDilemma(db, clock, dilemma.id, { text: 'Otro', archetype: null, options: ['Nueva'] }),
    ).rejects.toBeInstanceOf(DraftNotEditableError);
    expect(await fullSnapshot()).toEqual(before);
    expect(await loadEditableDilemma(db, dilemma.id)).toBeNull();
  });

  it('throws DraftNotEditableError if the Dilemma is discarded in the meantime; nothing written', async () => {
    const { id, a } = await seedEvaluated();
    await discardDilemma(db, clock, id);
    const before = await fullSnapshot();
    await expect(
      editEvaluatedDilemma(db, clock, id, { text: 'Otro', archetype: null, options: [{ id: a.id, description: 'A' }] }),
    ).rejects.toBeInstanceOf(DraftNotEditableError);
    expect(await fullSnapshot()).toEqual(before);
  });

  it('rolls back the status change when an Option write fails', async () => {
    const { id, a } = await seedEvaluated();
    const before = await fullSnapshot();
    const failing: SqlDatabase = {
      exec: (sql) => db.exec(sql),
      run: (sql, params) =>
        sql.includes('INSERT INTO option ') ? Promise.reject(new Error('write_failed')) : db.run(sql, params),
      getFirst: (sql, params) => db.getFirst(sql, params),
      getAll: (sql, params) => db.getAll(sql, params),
      close: () => db.close(),
    };
    await expect(
      editEvaluatedDilemma(failing, clock, id, { text: 'Otro', archetype: null, options: [{ id: a.id, description: 'A' }, 'C'] }),
    ).rejects.toThrow('write_failed');
    expect(await fullSnapshot()).toEqual(before);
    expect((await loadEditableDilemma(db, id))?.dilemma.status).toBe('evaluated');
  });
});

describe('loadEditableDilemma', () => {
  it('loads draft and evaluated Dilemmas; null for committed, discarded and unknown ids', async () => {
    const draftId = await createDraft(db, clock, newDraft());
    expect((await loadEditableDilemma(db, draftId))?.options.map((o) => o.description)).toEqual([
      'Mudarme a Lisboa',
      'Negociar teletrabajo',
    ]);
    const repo = createDilemmaRepository(db, clock);
    const evaluated = await repo.create({ text: 'e', language: 'es', status: 'evaluated' });
    expect((await loadEditableDilemma(db, evaluated.id))?.dilemma.status).toBe('evaluated');
    expect(await loadDraft(db, evaluated.id)).toBeNull();
    for (const status of ['committed', 'discarded'] as const) {
      const other = await repo.create({ text: status, language: 'es', status });
      expect(await loadEditableDilemma(db, other.id)).toBeNull();
    }
    expect(await loadEditableDilemma(db, 4242)).toBeNull();
  });
});

describe('listDrafts', () => {
  it('lists only draft, by updated_at desc then id desc, with the user Option count', async () => {
    const a = await createDraft(db, clock, newDraft({ text: 'A', options: [] }));
    const b = await createDraft(db, clock, newDraft({ text: 'B', options: ['x'] }));
    clock.advanceBy(1000);
    const c = await createDraft(db, clock, newDraft({ text: 'C' }));
    await createDilemmaRepository(db, clock).create({ text: 'Discarded', language: 'es', status: 'discarded' });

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

describe('privacy', () => {
  it('no console.* call contains the Dilemma or Option text', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const spies = methods.map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    const secret = 'SECRET-DILEMMA-TEXT';
    const secretOption = 'SECRET-OPTION';

    const id = await createDraft(db, clock, newDraft({ text: secret, options: [secretOption] }));
    await saveDraft(db, clock, id, { text: `${secret} 2`, archetype: null, options: [secretOption, 'other'] });
    await loadDraft(db, id);
    await listDrafts(db);
    await createDraft(db, clock, newDraft({ text: secret, options: [secretOption, secretOption] })).catch(() => undefined);
    await saveDraft(db, clock, 999, { text: secret, archetype: null, options: [] }).catch(() => undefined);

    const calls = spies.flatMap((spy) => spy.mock.calls).map((args) => JSON.stringify(args));
    expect(calls.filter((c) => c.includes(secret) || c.includes(secretOption))).toEqual([]);
    spies.forEach((spy) => spy.mockRestore());
  });
});
