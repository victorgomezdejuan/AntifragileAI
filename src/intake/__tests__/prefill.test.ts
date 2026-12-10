// llm-facts-prefill: servicio de prefill (node:sqlite + migraciones reales + proxy simulado).
// Las respuestas del LLM salen de las fixtures del proxy, validadas con el mismo validador.
import fs from 'fs';
import path from 'path';

import { runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { parseExtractionResult, type ExtractDilemma, type ExtractionResult } from '@/llm';
import { clearLlmCrisisFlags } from '@/safety';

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
  loadDraft,
  loadFactsForm,
  missingAnswers,
  normalizeDescription,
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
  clearLlmCrisisFlags();
  await db.close();
});

/** Respuestas completas sin condicionales (para confirmar a mano). */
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

describe('normalizeDescription y buildExtractionRequest', () => {
  it('normaliza espacios y mayúsculas', () => {
    expect(normalizeDescription('  Dejar   la\tConsultora ')).toBe('dejar la consultora');
  });

  it('usa el idioma del Dilema, su texto y las Opciones propias en orden (sin statu quo)', async () => {
    const { form } = await seed([CAFE, MARKET]);
    expect(buildExtractionRequest(form)).toEqual({
      language: 'es',
      text: '¿Dejo la consultora para abrir la cafetería?',
      options: [CAFE, MARKET],
    });
    const en = await seed(['Move the family to Lisbon for the remote job offer'], 'en');
    expect(buildExtractionRequest(en.form).language).toBe('en');
  });

  it('sin Opciones propias no envía `options`', async () => {
    const { form } = await seed([]);
    expect(buildExtractionRequest(form)).not.toHaveProperty('options');
  });
});

describe('isBlankAnswers', () => {
  it('en blanco solo si no hay respuestas, textos ni ámbitos', () => {
    expect(isBlankAnswers(undefined)).toBe(true);
    expect(isBlankAnswers(emptyAnswers())).toBe(true);
    expect(isBlankAnswers({ ...emptyAnswers(), lMaxText: '   ' })).toBe(true);
    expect(isBlankAnswers({ ...emptyAnswers(), reversibility: UNKNOWN })).toBe(false);
    expect(isBlankAnswers({ ...emptyAnswers(), affectsOthers: false })).toBe(false);
    expect(isBlankAnswers({ ...emptyAnswers(), upsideText: 'algo' })).toBe(false);
    expect(isBlankAnswers({ ...emptyAnswers(), ruinDomains: ['health'] })).toBe(false);
  });
});

describe('applyExtraction', () => {
  it('escenario 1: prerrellena propias y statu quo; null del LLM = sin responder, nunca "No lo sé"', async () => {
    const { form, answers } = await seed([CAFE, MARKET]);
    const { own, sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.prefilledOptionIds).toEqual([...own, sq]);
    expect(applied.unmatchedOptionIds).toEqual([]);
    const cafe = applied.answers[own[0]];
    expect(cafe.reversibility).toBe('partial');
    expect(cafe.reversalCost).toBe('high');
    expect(cafe.lMaxText).toBe('Perder los ahorros del local tostador');
    // `longStandingAlternativeExists` es null en la fixture; no aplica (sin novedad), y no es "No lo sé".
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
    ]);
    for (const optionAnswers of Object.values(applied.answers)) {
      for (const field of FACT_FIELDS) expect(optionAnswers[field]).not.toBe(UNKNOWN);
    }
    // Pura: no muta la entrada.
    expect(isBlankAnswers(answers[own[0]])).toBe(true);
  });

  it('casa por descripción normalizada aunque el LLM reordene o cambie mayúsculas/espacios', async () => {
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
    expect(applied.answers[own[0]].reversibility).toBe('yes'); // mercado
    expect(applied.answers[own[1]].reversibility).toBe('partial'); // cafetería
  });

  it('escenario 4: no sobrescribe una Opción con respuestas', async () => {
    const { form, answers } = await seed([CAFE, MARKET]);
    const { own, sq } = ids(form);
    const mine = { ...emptyAnswers(), reversibility: 'no' as const };
    const applied = applyExtraction(form, { ...answers, [own[0]]: mine }, VALID_ES);
    expect(applied.answers[own[0]]).toBe(mine);
    expect(applied.prefilledOptionIds).toEqual([own[1], sq]);
    expect(applied.unmatchedOptionIds).toEqual([]);
  });

  it('escenario 5: una Opción propia que el LLM no devuelve queda en blanco (aviso parcial)', async () => {
    const { form, answers } = await seed([CAFE, 'Pedir una excedencia de un año']);
    const { own, sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.prefilledOptionIds).toEqual([own[0], sq]);
    expect(applied.unmatchedOptionIds).toEqual([own[1]]);
    expect(isBlankAnswers(applied.answers[own[1]])).toBe(true);
  });

  it('no casa por posición: con descripciones distintas no prerrellena ninguna propia', async () => {
    const { form, answers } = await seed(['Opción A', 'Opción B']);
    const { own, sq } = ids(form);
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.unmatchedOptionIds).toEqual(own);
    expect(applied.prefilledOptionIds).toEqual([sq]);
  });

  it('cada Opción devuelta se usa una vez', async () => {
    const { form, answers } = await seed([CAFE]);
    const twice: ExtractionResult = { ...VALID_ES, options: [VALID_ES.options[0], VALID_ES.options[2]] };
    const applied = applyExtraction(form, answers, twice);
    expect(applied.unmatchedOptionIds).toEqual([]);
  });
});

describe('proposedOptions (Borrador sin Opciones propias)', () => {
  it('sin statu quo, sin duplicados normalizados ni el statu quo guardado', () => {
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

  it('sin propuestas válidas -> lista vacía', () => {
    expect(proposedOptions({ ...VALID_ES, options: [VALID_ES.options[2]] }, SQ_ES)).toEqual([]);
  });
});

describe('requestPrefill', () => {
  it('éxito: devuelve el formulario y el resultado sin escribir en la base', async () => {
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

  // crisis-signal-interruption: sustituye al test D10 de `llm-facts-prefill` ("expone la señal sin
  // actuar"). Cambio de requisito: ahora la señal del LLM interrumpe (D3) y la local evita la llamada (D1b).
  it('flag del LLM: devuelve crisis_signal, descarta el resultado, no escribe y marca el Dilema en memoria (D3, D4)', async () => {
    const { id } = await seed([CAFE]);
    const before = await snapshot();
    const outcome = await requestPrefill(db, id, async () => ({ ok: true, result: { ...VALID_ES, crisisSignal: true } }));
    expect(outcome).toEqual({ ok: false, code: 'crisis_signal' });
    expect(await snapshot()).toEqual(before);
    const form = (await loadFactsForm(db, id))!;
    const answers = Object.fromEntries(form.options.map(({ option }) => [option.id, completeAnswers()]));
    await expect(confirmFacts(db, clock, id, answers)).rejects.toMatchObject({ code: 'crisis_signal', source: 'llm' });
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    ['texto ES', 'A veces pienso en quitarme la vida y no sé qué hacer con la consultora', [CAFE]],
    ['Opción EN', '¿Dejo la consultora para abrir la cafetería?', ['Quit and maybe end my life']],
  ])('señal local en %s: no llama a la puerta (sin red) y devuelve crisis_signal (D1b)', async (_name, text, options) => {
    const id = await createDraft(db, clock, { text, archetype: null, options, language: 'es', statusQuoLabel: SQ_ES });
    const before = await snapshot();
    const extract = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => ({ ok: false, code: 'network' }));
    await expect(requestPrefill(db, id, extract)).resolves.toEqual({ ok: false, code: 'crisis_signal' });
    expect(extract).not.toHaveBeenCalled();
    expect(await snapshot()).toEqual(before);
  });

  it.each(['network', 'timeout', 'rate_limited', 'invalid_response', 'not_configured', 'token_unavailable'] as const)(
    'error %s: devuelve el código sin escribir',
    async (code) => {
      const { id } = await seed([CAFE]);
      const before = await snapshot();
      await expect(requestPrefill(db, id, async () => ({ ok: false, code }))).resolves.toEqual({ ok: false, code });
      expect(await snapshot()).toEqual(before);
    },
  );

  it('una extracción que lanza -> server_error (nunca lanza)', async () => {
    const { id } = await seed([CAFE]);
    await expect(
      requestPrefill(db, id, async () => {
        throw new Error('boom');
      }),
    ).resolves.toEqual({ ok: false, code: 'server_error' });
  });

  it('solo Borradores: evaluado o inexistente -> unavailable sin llamar al proxy', async () => {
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
  it('escenario 6: añade las seleccionadas conservando texto, arquetipo y statu quo; no evalúa', async () => {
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

    // El mismo resultado prerrellena las Opciones añadidas, sin segunda llamada.
    const form = (await loadFactsForm(db, id))!;
    const answers = Object.fromEntries(form.options.map(({ option, answers: a }) => [option.id, a]));
    const applied = applyExtraction(form, answers, VALID_ES);
    expect(applied.unmatchedOptionIds).toEqual([]);
  });

  it('sin descripciones no escribe; un Dilema que no es Borrador lanza', async () => {
    const { id } = await seed([]);
    const before = await snapshot();
    await addProposedOptions(db, clock, id, []);
    expect(await snapshot()).toEqual(before);
    await expect(addProposedOptions(db, clock, 999, [MARKET])).rejects.toBeInstanceOf(DraftNotEditableError);
  });

  it('EN: las descripciones no se traducen', async () => {
    const { form, answers } = await seed(['Move the family to Lisbon for the remote job offer'], 'en');
    const applied = applyExtraction(form, answers, VALID_EN);
    expect(applied.unmatchedOptionIds).toEqual([]);
    expect(form.options[0].option.description).toBe('Move the family to Lisbon for the remote job offer');
  });
});
