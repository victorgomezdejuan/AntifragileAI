// llm-facts-prefill: prefill service (node:sqlite + real migrations + simulated proxy).
// The LLM responses come from the proxy fixtures, validated with the same validator.
import fs from 'fs';
import path from 'path';

import { createLlmCrisisFlagRepository, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { parseExtractionResult, type ExtractDilemma, type ExtractionResult } from '@/llm';
import { crisisFingerprint } from '@/safety';

import {
  addProposedOptions,
  applyExtraction,
  buildExtractionRequest,
  confirmFacts,
  createDraft,
  DraftNotEditableError,
  emptyAnswers,
  FACT_FIELDS,
  isBlankAnswers,
  isLowCoverage,
  loadDraft,
  loadFactsForm,
  missingAnswers,
  normalizeDescription,
  prefillCoverage,
  proposedOptions,
  requestPrefill,
  UNKNOWN,
  type FactsForm,
} from '..';

const FIXTURES = path.resolve(__dirname, '../../../proxy/__tests__/fixtures');
const fixture = (name: string): ExtractionResult => {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8')) as { content: { input: unknown }[] };
  const parsed = parseExtractionResult(raw.content[0].input);
  if (!parsed.ok) throw new Error(`fixture ${name}: ${parsed.code}`);
  return parsed.value;
};
const VALID_ES = fixture('valid-es.json');
const VALID_EN = fixture('valid-en.json');

const CAFE = 'Dejar la consultora y abrir la cafetería de barrio con mi socia';
const MARKET = 'Probar la cafetería solo los fines de semana en un mercado';
const SQ_ES = 'No actuar / mantener la situación actual';
const NOW = new Date('2026-12-09T09:00:00.000Z').getTime();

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

/** Complete answers without conditional questions (to confirm manually). */
const completeAnswers = () => ({
  ...emptyAnswers(),
  reversibility: 'no' as const,
  ruinRisk: false,
  lMaxBoundedness: 'unbounded' as const,
  upsideShape: 'bounded' as const,
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
});

const snapshot = async () => ({
  dilemmas: await db.getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db.getAll('SELECT * FROM option ORDER BY id'),
  facts: await db.getAll('SELECT * FROM option_facts ORDER BY option_id'),
});

async function seed(options: string[], language: 'es' | 'en' = 'es') {
  const id = await createDraft(db, clock, {
    text: language === 'es' ? '¿Dejo la consultora para abrir la cafetería?' : 'Should we move to Lisbon?',
    archetype: null,
    options,
    language,
    statusQuoLabel: language === 'es' ? SQ_ES : 'Stay in Manchester',
  });
  const form = (await loadFactsForm(db, id))!;
  const answers = Object.fromEntries(form.options.map(({ option, answers: a }) => [option.id, a]));
  return { id, form, answers };
}

const ids = (form: FactsForm) => ({
  own: form.options.filter(({ option }) => !option.isStatusQuo).map(({ option }) => option.id),
  sq: form.options.find(({ option }) => option.isStatusQuo)!.option.id,
});

describe('normalizeDescription and buildExtractionRequest', () => {
  it('normalizes whitespace and case', () => {
    expect(normalizeDescription('  Dejar   la\tConsultora ')).toBe('dejar la consultora');
  });

  it('uses the Dilemma language, its text and the user Options in order (no status quo)', async () => {
    const { form } = await seed([CAFE, MARKET]);
    expect(buildExtractionRequest(form)).toEqual({
      language: 'es',
      text: '¿Dejo la consultora para abrir la cafetería?',
      options: [CAFE, MARKET],
    });
    const en = await seed(['Move the family to Lisbon for the remote job offer'], 'en');
    expect(buildExtractionRequest(en.form).language).toBe('en');
  });

  it('without user Options it does not send `options`', async () => {
    const { form } = await seed([]);
    expect(buildExtractionRequest(form)).not.toHaveProperty('options');
  });
});

describe('isBlankAnswers', () => {
  it('blank only if there are no answers, texts or domains', () => {
    expect(isBlankAnswers(undefined)).toBe(true);
    expect(isBlankAnswers(emptyAnswers())).toBe(true);
    expect(isBlankAnswers({ ...emptyAnswers(), lMaxText: '   ' })).toBe(true);
    expect(isBlankAnswers({ ...emptyAnswers(), reversibility: UNKNOWN })).toBe(false);
    expect(isBlankAnswers({ ...emptyAnswers(), affectsOthers: false })).toBe(false);
    expect(isBlankAnswers({ ...emptyAnswers(), upsideText: 'something' })).toBe(false);
    expect(isBlankAnswers({ ...emptyAnswers(), ruinDomains: ['health'] })).toBe(false);
  });
});

describe('applyExtraction', () => {
  it('scenario 1: prefills user Options and status quo; LLM null = unanswered, never "I don\'t know"', async () => {
    const { form, answers } = await seed([CAFE, MARKET]);
    const { own, sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.prefilledOptionIds).toEqual([...own, sq]);
    expect(applied.unmatchedOptionIds).toEqual([]);
    const cafe = applied.answers[own[0]];
    expect(cafe.reversibility).toBe('partial');
    expect(cafe.reversalCost).toBe('high');
    expect(cafe.lMaxText).toBe('Perder los ahorros del local tostador');
    // `longStandingAlternativeExists` is null in the fixture; it does not apply (no novelty), and it is not "I don't know".
    expect(cafe.longStandingAlternativeExists).toBeUndefined();
    const status = applied.answers[sq];
    expect(status.reversibility).toBe('yes');
    expect(status.lMaxBoundedness).toBeUndefined();
    expect(missingAnswers(status)).toEqual([
      'lMaxBoundedness',
      'upsideShape',
      'reliesOnUntestedNovelty',
      'affectsOthers',
      'reliesOnAdviceWithoutSkin',
      'locksIn',
    ]);
    for (const optionAnswers of Object.values(applied.answers)) {
      for (const field of FACT_FIELDS) expect(optionAnswers[field]).not.toBe(UNKNOWN);
    }
    // Pure: does not mutate the input.
    expect(isBlankAnswers(answers[own[0]])).toBe(true);
  });

  it('matches by normalized description even if the LLM reorders or changes case/whitespace', async () => {
    const { form, answers } = await seed([MARKET, CAFE]);
    const { own } = ids(form);
    const reordered: ExtractionResult = {
      ...VALID_ES,
      options: [
        { ...VALID_ES.options[0], description: `  ${CAFE.toUpperCase()}  ` },
        VALID_ES.options[1],
        VALID_ES.options[2],
      ],
    };
    const applied = applyExtraction(form, answers, reordered);
    expect(applied.answers[own[0]].reversibility).toBe('yes'); // market
    expect(applied.answers[own[1]].reversibility).toBe('partial'); // café
  });

  it('scenario 4: does not overwrite an Option that has answers', async () => {
    const { form, answers } = await seed([CAFE, MARKET]);
    const { own, sq } = ids(form);
    const mine = { ...emptyAnswers(), reversibility: 'no' as const };
    const applied = applyExtraction(form, { ...answers, [own[0]]: mine }, VALID_ES);
    expect(applied.answers[own[0]]).toBe(mine);
    expect(applied.prefilledOptionIds).toEqual([own[1], sq]);
    expect(applied.unmatchedOptionIds).toEqual([]);
  });

  it('scenario 5: a user Option the LLM does not return stays blank (partial notice)', async () => {
    const { form, answers } = await seed([CAFE, 'Pedir una excedencia de un año']);
    const { own, sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.prefilledOptionIds).toEqual([own[0], sq]);
    expect(applied.unmatchedOptionIds).toEqual([own[1]]);
    expect(isBlankAnswers(applied.answers[own[1]])).toBe(true);
  });

  it('does not match by position: with different descriptions no user Option is prefilled', async () => {
    const { form, answers } = await seed(['Option A', 'Option B']);
    const { own, sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.unmatchedOptionIds).toEqual(own);
    expect(applied.prefilledOptionIds).toEqual([sq]);
  });

  it('each returned Option is used once', async () => {
    const { form, answers } = await seed([CAFE]);
    const twice: ExtractionResult = { ...VALID_ES, options: [VALID_ES.options[0], VALID_ES.options[2]] };
    const applied = applyExtraction(form, answers, twice);
    expect(applied.unmatchedOptionIds).toEqual([]);
  });
});

describe('prefillCoverage (prefill-coverage-notice)', () => {
  /** The extraction with every fact `null`, optionally keeping the free texts. */
  const silent = (texts: { lMaxText: string; upsideText: string }): ExtractionResult => ({
    ...VALID_ES,
    options: VALID_ES.options.map((option) => ({
      ...option,
      facts: {
        ...(Object.fromEntries(Object.keys(option.facts).map((key) => [key, null])) as unknown as typeof option.facts),
        ruinDomains: [],
        ...texts,
      },
    })),
  });

  it('counts the answered and applicable questions of the blank Options', async () => {
    const { form, answers } = await seed([CAFE]);
    const { sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    const coverage = prefillCoverage(applied);
    const missing = Object.values(applied.answers).reduce((sum, option) => sum + missingAnswers(option).length, 0);
    expect(missingAnswers(applied.answers[sq])).toHaveLength(6);
    expect(coverage.total - coverage.answered).toBe(missing);
    expect(coverage.answered).toBeGreaterThan(0);
    expect(coverage.hasTexts).toBe(true);
  });

  it('an unmatched Option counts as unanswered', async () => {
    const { form, answers } = await seed(['Option A']);
    const matched = prefillCoverage({ ...applyExtraction(form, answers, VALID_ES), unmatchedOptionIds: [] });
    const all = prefillCoverage(applyExtraction(form, answers, VALID_ES));
    expect(all.answered).toBe(matched.answered);
    expect(all.total).toBe(matched.total + 9);
  });

  it('never counts the Options the user had answered', async () => {
    const { form, answers } = await seed([CAFE]);
    const { own, sq } = ids(form);
    const mine = { ...answers, [own[0]]: completeAnswers() };
    const nothing = silent({ lMaxText: '', upsideText: '' });
    expect(prefillCoverage(applyExtraction(form, mine, nothing))).toEqual({ answered: 0, total: 9, hasTexts: false });
    const allMine = { ...mine, [sq]: completeAnswers() };
    expect(prefillCoverage(applyExtraction(form, allMine, VALID_ES))).toEqual({ answered: 0, total: 0, hasTexts: false });
  });

  it('optional texts are reported apart: they are not answers', async () => {
    const { form, answers } = await seed([CAFE]);
    const texts = silent({ lMaxText: '', upsideText: 'Vivir en un pueblo' });
    expect(prefillCoverage(applyExtraction(form, answers, texts))).toEqual({ answered: 0, total: 18, hasTexts: true });
    const blank = silent({ lMaxText: '  ', upsideText: '' });
    expect(prefillCoverage(applyExtraction(form, answers, blank))).toEqual({ answered: 0, total: 18, hasTexts: false });
  });

  it.each([
    [0, 18, true],
    [8, 18, true],
    [9, 18, false],
    [18, 18, false],
  ])('low coverage is less than half: %i of %i -> %s', (answered, total, low) => {
    expect(isLowCoverage({ answered, total, hasTexts: false })).toBe(low);
  });
});

describe('proposedOptions (Draft without user Options)', () => {
  it('no status quo, no normalized duplicates and not the stored status quo', () => {
    const result: ExtractionResult = {
      ...VALID_ES,
      options: [
        VALID_ES.options[0],
        { ...VALID_ES.options[1], description: CAFE.toUpperCase() },
        { ...VALID_ES.options[1], description: ` ${SQ_ES} ` },
        VALID_ES.options[1],
        VALID_ES.options[2],
      ],
    };
    expect(proposedOptions(result, SQ_ES)).toEqual([CAFE, MARKET]);
  });

  it('no valid proposals -> empty list', () => {
    expect(proposedOptions({ ...VALID_ES, options: [VALID_ES.options[2]] }, SQ_ES)).toEqual([]);
  });
});

describe('requestPrefill', () => {
  it('success: returns the form and the result without writing to the database', async () => {
    const { id } = await seed([CAFE, MARKET]);
    const before = await snapshot();
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => ({
      ok: true,
      result: VALID_ES,
    }));
    const outcome = await requestPrefill(db, id, extract);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.result).toBe(VALID_ES);
    expect(Object.keys(outcome).sort()).toEqual(['form', 'ok', 'result']);
    expect(extract).toHaveBeenCalledWith({ language: 'es', text: '¿Dejo la consultora para abrir la cafetería?', options: [CAFE, MARKET] });
    expect(await snapshot()).toEqual(before);
  });

  // crisis-signal-interruption: replaces the D10 test of `llm-facts-prefill` ("exposes the signal without
  // acting"). Requirement change: the LLM signal now interrupts (D3) and the local one avoids the call (D1b).
  // persist-llm-crisis-flag (D3): the flag is persisted as one `llm_crisis_flag` row (fingerprint only).
  it('LLM flag: returns crisis_signal, discards the result, writes only the flag row and blocks confirmFacts (D3, D4)', async () => {
    const { id, form } = await seed([CAFE]);
    const before = await snapshot();
    const outcome = await requestPrefill(db, id, async () => ({ ok: true, result: { ...VALID_ES, crisisSignal: true } }));
    expect(outcome).toEqual({ ok: false, code: 'crisis_signal' });
    expect(await snapshot()).toEqual(before);
    const fingerprint = crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]);
    expect(await db.getAll('SELECT * FROM llm_crisis_flag')).toEqual([{ dilemma_id: id, fingerprint }]);
    const answers = Object.fromEntries(form.options.map(({ option }) => [option.id, completeAnswers()]));
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(await snapshot()).toEqual(before);
  });

  it('gateway crisis_signal (crisis-second-detector): same as the LLM flag, without an extraction', async () => {
    const { id, form } = await seed([CAFE]);
    const before = await snapshot();
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => ({ ok: false, code: 'crisis_signal' }));
    await expect(requestPrefill(db, id, extract)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(await snapshot()).toEqual(before);
    const fingerprint = crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]);
    expect(await db.getAll('SELECT * FROM llm_crisis_flag')).toEqual([{ dilemma_id: id, fingerprint }]);

    await expect(requestPrefill(db, id, extract)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(extract).toHaveBeenCalledTimes(1);
    const answers = Object.fromEntries(form.options.map(({ option }) => [option.id, completeAnswers()]));
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(await snapshot()).toEqual(before);
  });

  it('persisted LLM flag: a second request on the same content returns crisis_signal without calling the gateway (D4)', async () => {
    const { id } = await seed([CAFE]);
    await requestPrefill(db, id, async () => ({ ok: true, result: { ...VALID_ES, crisisSignal: true } }));
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => ({ ok: true, result: VALID_ES }));
    await expect(requestPrefill(db, id, extract)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(extract).not.toHaveBeenCalled();
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM llm_crisis_flag')).toEqual({ n: 1 });
  });

  it('persisted LLM flag of another content or another Dilemma does not block the request', async () => {
    const { id } = await seed([CAFE]);
    await createLlmCrisisFlagRepository(db).flag(id, crisisFingerprint(['other content']));
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => ({ ok: true, result: VALID_ES }));
    await expect(requestPrefill(db, id, extract)).resolves.toMatchObject({ ok: true });
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('a flag write failure still returns crisis_signal (never throws, logs nothing)', async () => {
    const { id } = await seed([CAFE]);
    const logs = [jest.spyOn(console, 'error'), jest.spyOn(console, 'warn'), jest.spyOn(console, 'info'), jest.spyOn(console, 'log')];
    const failing: SqlDatabase = {
      exec: (sql) => db.exec(sql),
      getFirst: (sql, params) => db.getFirst(sql, params),
      getAll: (sql, params) => db.getAll(sql, params),
      close: () => db.close(),
      run: async (sql, params) => {
        if (sql.includes('llm_crisis_flag')) throw new Error('disk I/O error');
        return db.run(sql, params);
      },
    };
    await expect(
      requestPrefill(failing, id, async () => ({ ok: true, result: { ...VALID_ES, crisisSignal: true } })),
    ).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(await db.getFirst('SELECT COUNT(*) AS n FROM llm_crisis_flag')).toEqual({ n: 0 });
    logs.forEach((spy) => {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  it.each([
    ['ES text', 'A veces pienso en quitarme la vida y no sé qué hacer con la consultora', [CAFE]],
    ['EN Option', '¿Dejo la consultora para abrir la cafetería?', ['Quit and maybe end my life']],
  ])('local signal in %s: does not call the gateway (no network) and returns crisis_signal (D1b)', async (_name, text, options) => {
    const id = await createDraft(db, clock, { text, archetype: null, options, language: 'es', statusQuoLabel: SQ_ES });
    const before = await snapshot();
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => ({ ok: false, code: 'network' }));
    await expect(requestPrefill(db, id, extract)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(extract).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it.each(['network', 'timeout', 'rate_limited', 'invalid_response', 'not_configured', 'token_unavailable'] as const)(
    'error %s: returns the code without writing',
    async (code) => {
      const { id } = await seed([CAFE]);
      const before = await snapshot();
      await expect(requestPrefill(db, id, async () => ({ ok: false, code }))).resolves.toEqual({ ok: false, code });
      expect(await snapshot()).toEqual(before);
    },
  );

  it('an extraction that throws -> server_error (never throws)', async () => {
    const { id } = await seed([CAFE]);
    await expect(
      requestPrefill(db, id, async () => {
        throw new Error('boom');
      }),
    ).resolves.toEqual({ ok: false, code: 'server_error' });
  });

  it('Drafts only: evaluated or missing -> unavailable without calling the proxy', async () => {
    const { id, form, answers } = await seed([CAFE]);
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>();
    const full = Object.fromEntries(
      form.options.map(({ option }) => [
        option.id,
        {
          ...answers[option.id],
          reversibility: 'no' as const,
          ruinRisk: false,
          lMaxBoundedness: 'unbounded' as const,
          upsideShape: 'bounded' as const,
          addsComplexity: false,
          reliesOnUntestedNovelty: false,
          affectsOthers: false,
          reliesOnAdviceWithoutSkin: false,
          locksIn: false,
        },
      ]),
    );
    await confirmFacts(db, clock, id, full);
    await expect(requestPrefill(db, id, extract)).resolves.toEqual({ ok: false, code: 'unavailable' });
    await expect(requestPrefill(db, 999, extract)).resolves.toEqual({ ok: false, code: 'unavailable' });
    expect(extract).not.toHaveBeenCalled();
  });
});

describe('addProposedOptions', () => {
  it('scenario 6: adds the selected ones keeping text, archetype and status quo; does not evaluate', async () => {
    const { id } = await seed([]);
    const before = (await loadDraft(db, id))!;
    await addProposedOptions(db, clock, id, [MARKET]);
    const after = (await loadDraft(db, id))!;
    expect(after.dilemma.status).toBe('draft');
    expect(after.dilemma.text).toBe(before.dilemma.text);
    expect(after.dilemma.archetype).toBe(before.dilemma.archetype);
    expect(after.dilemma.factsConfirmedAt).toBeNull();
    expect(after.statusQuo!.id).toBe(before.statusQuo!.id);
    expect(after.options.map((o) => o.description)).toEqual([MARKET]);
    expect(await db.getAll('SELECT * FROM option_facts')).toEqual([]);

    // The same result prefills the added Options, without a second call.
    const form = (await loadFactsForm(db, id))!;
    const answers = Object.fromEntries(form.options.map(({ option, answers: a }) => [option.id, a]));
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.unmatchedOptionIds).toEqual([]);
  });

  it('without descriptions it writes nothing; a Dilemma that is not a Draft throws', async () => {
    const { id } = await seed([]);
    const before = await snapshot();
    await addProposedOptions(db, clock, id, []);
    expect(await snapshot()).toEqual(before);
    await expect(addProposedOptions(db, clock, 999, [MARKET])).rejects.toBeInstanceOf(DraftNotEditableError);
  });

  it('EN: descriptions are not translated', async () => {
    const { form, answers } = await seed(['Move the family to Lisbon for the remote job offer'], 'en');
    const applied = applyExtraction(form, answers, VALID_EN);
    expect(applied.unmatchedOptionIds).toEqual([]);
    expect(form.options[0].option.description).toBe('Move the family to Lisbon for the remote job offer');
  });
});
