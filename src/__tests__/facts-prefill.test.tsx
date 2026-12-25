// llm-facts-prefill: opening the Facts form of a Draft prefills it with the LLM extraction
// (proxy simulated with `setExtractDilemma`); nothing is evaluated without "Confirmar Hechos". No real network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import fs from 'fs';
import path from 'path';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import {
  createExtractDilemma,
  parseExtractionResult,
  setExtractDilemma,
  type ExtractDilemma,
  type ExtractDilemmaResult,
  type ExtractionResult,
} from '@/llm';
import { createFakeProxyFetch, reply, TOKEN_ENDPOINT } from '@/llm/testing/fakeProxyFetch';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const FIXTURES = path.resolve(__dirname, '../../proxy/__tests__/fixtures');
const fixtureText = (name: string) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');
const fixture = (name: string): ExtractionResult => {
  const raw = JSON.parse(fixtureText(name)) as { content: { input: unknown }[] };
  const parsed = parseExtractionResult(raw.content[0].input);
  if (!parsed.ok) throw new Error(`fixture ${name}: ${parsed.code}`);
  return parsed.value;
};
const VALID_ES = fixture('valid-es.json');
const VALID_EN = fixture('valid-en.json');

const CAFE = 'Dejar la consultora y abrir la cafetería de barrio con mi socia';
const MARKET = 'Probar la cafetería solo los fines de semana en un mercado';
const LISBON = 'Move the family to Lisbon for the remote job offer';
const SQ_ES = 'No actuar / mantener la situación actual';
const SQ_EN = 'Do nothing / keep the current situation';
const TEXT_ES = '¿Dejo la consultora para abrir la cafetería con mi socia?';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

const appliedEs = (answered: number, total: number) =>
  `En este análisis la IA propone respuesta a ${answered} de ${total} preguntas: revisa sus propuestas antes de confirmar.`;
const NONE_ES = 'En este análisis la IA no propone respuesta a ninguna pregunta de las Opciones que estaban en blanco.';
const TEXTS_ONLY_ES =
  'En este análisis la IA no propone respuesta a ninguna pregunta de las Opciones que estaban en blanco. Solo propone textos opcionales: revísalos antes de confirmar.';
const TIP_ES =
  'Solo responde lo que tu texto dice con claridad. Para que proponga más, vuelve atrás y añade detalles en el borrador: si podrías dar marcha atrás, cuánto perderías como mucho, a quién más afecta, qué compromisos trae y qué pasa si no haces nada.';
const PARTIAL_ES = 'Alguna Opción no aparece en el análisis: respóndela tú.';
const ERRORS_ES = {
  offline: 'Sin conexión: no se pudo pedir el análisis. Responde tú o inténtalo de nuevo.',
  rateLimited: 'Has pedido muchos análisis seguidos. Espera un rato o responde tú.',
  generic: 'El análisis no está disponible ahora. Responde tú o inténtalo de nuevo.',
};

const URLS = { getEndpoint: () => 'https://proxy.example.test/extract', getIssuanceEndpoint: () => TOKEN_ENDPOINT };

const spies: jest.SpyInstance[] = [];
const spy = <T extends jest.SpyInstance>(instance: T): T => {
  spies.push(instance);
  return instance;
};

const realFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  // The real network is never used: the proxy is always a double.
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  setExtractDilemma();
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

type ExtractMock = jest.Mock<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>;
const fakeProxy = (...results: ExtractDilemmaResult[]): ExtractMock => {
  const queue = [...results];
  const mock = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => queue.shift() ?? results[results.length - 1]);
  setExtractDilemma(mock);
  return mock;
};
const ok = (result: ExtractionResult = VALID_ES): ExtractDilemmaResult => ({ ok: true, result });
/** Same Options with every fact `null`: the text does not answer any question. */
const silent = (result: ExtractionResult, upsideText = ''): ExtractionResult => ({
  ...result,
  options: result.options.map((option) => ({
    ...option,
    facts: {
      ...(Object.fromEntries(Object.keys(option.facts).map((key) => [key, null])) as unknown as typeof option.facts),
      ruinDomains: [],
      lMaxText: '',
      upsideText: option.isStatusQuo ? '' : upsideText,
    },
  })),
});
const progressCounts = () => /^(\d+)\/(\d+)/.exec(progress())!.slice(1).map(Number) as [number, number];

const db = () => getDatabase();
const count = async (table: string) => (await db().getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const dilemmaRow = async (id: number) =>
  db().getFirst<{ status: string; facts_confirmed_at: number | null }>(
    'SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?',
    [id],
  );
const expectUntouched = async (id: number) => {
  expect(await dilemmaRow(id)).toEqual({ status: 'draft', facts_confirmed_at: null });
  expect(await count('option_facts')).toBe(0);
};

const pick = (optionId: number, field: string, key: string) => screen.getByTestId(`fact-${optionId}-${field}-${key}`);
const answer = (optionId: number, field: string, key: string) => fireEvent.press(pick(optionId, field, key));
const isChecked = (optionId: number, field: string, key: string) =>
  pick(optionId, field, key).props.accessibilityState?.checked === true;
const anyChecked = (optionId: number, field: string) =>
  screen
    .queryAllByTestId(new RegExp(`^fact-${optionId}-${field}-`))
    .some((node) => node.props.accessibilityState?.checked === true);
const progress = () => screen.getByTestId('facts-progress').props.children as string;
/** The status quo is optional: its questions appear when the user adds it to the comparison. */
const compareStatusQuo = () => fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));

/** The database is opened by the app layout: render before seeding. */
async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function seed(options: string[] = [CAFE], language: 'es' | 'en' = 'es') {
  await start();
  const id = await createDraft(db(), PAST, {
    text: language === 'es' ? TEXT_ES : 'Should we move to Lisbon?',
    archetype: null,
    options,
    language,
    statusQuoLabel: language === 'es' ? SQ_ES : SQ_EN,
  });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options.map((o) => o.id), sq: draft.statusQuo!.id };
}

async function openFacts(id: number, testID = 'facts-form') {
  await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
  await screen.findByTestId(testID);
}

/** Opening requests the analysis on its own; only a failed one can be repeated by hand. */
async function retryAnalysis(name = 'Reintentar') {
  await fireEvent.press(screen.getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByTestId('facts-analyzing')).toBeNull());
}

const full = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'bounded',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  ...overrides,
});

describe('Facts form prefill', () => {
  it('scenario 1: success prefills both Options (null = unanswered) without writing or evaluating', async () => {
    const proxy = fakeProxy(ok());
    const { id, own, sq } = await seed();
    await openFacts(id);
    expect(screen.getByTestId('prefill-card')).toBeTruthy();
    // Requested once, on opening, without any button.
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(proxy).toHaveBeenCalledWith({ language: 'es', text: TEXT_ES, options: [CAFE] });

    // Own Option (matched by description): LLM values; the LLM's extra Option is ignored.
    expect(isChecked(own[0], 'reversibility', 'partial')).toBe(true);
    expect(isChecked(own[0], 'reversalCost', 'high')).toBe(true);
    expect(isChecked(own[0], 'addsComplexity', 'yes')).toBe(true);
    expect(screen.getByTestId(`fact-${own[0]}-lMaxText`).props.value).toBe('Perder los ahorros del local tostador');
    // Status quo: not part of the count until it is compared; its suggestions were kept.
    const [answered, total] = progressCounts();
    expect(screen.getByTestId('prefill-applied').props.children).toBe(appliedEs(answered, total));
    await compareStatusQuo();
    const before = progressCounts()[0];
    expect(before).toBeGreaterThan(answered);
    // Status quo: matched by `isStatusQuo`; `null` values stay unanswered, never "No lo sé".
    expect(isChecked(sq, 'reversibility', 'yes')).toBe(true);
    expect(anyChecked(sq, 'lMaxBoundedness')).toBe(false);
    expect(anyChecked(sq, 'affectsOthers')).toBe(false);
    expect(screen.queryAllByTestId(/-unknown$/).filter((node) => node.props.accessibilityState?.checked)).toEqual([]);
    expect(screen.getByTestId('prefill-applied').props.accessibilityLiveRegion).toBe('polite');
    expect(answered * 2).toBeGreaterThanOrEqual(total);
    expect(screen.queryByTestId('prefill-tip')).toBeNull();
    // Answering afterwards does not attribute the user's answers to the AI.
    await answer(sq, 'affectsOthers', 'no');
    expect(progressCounts()[0]).toBe(before + 1);
    expect(screen.getByTestId('prefill-applied').props.children).toBe(appliedEs(answered, total));
    expect(screen.queryByTestId('prefill-partial')).toBeNull();
    expect(screen.queryByTestId('prefill-error')).toBeNull();

    expect(screen).toHavePathname(`/facts/${id}`);
    await expectUntouched(id);
  });

  it.each([
    ['network', ERRORS_ES.offline],
    ['timeout', ERRORS_ES.offline],
    ['rate_limited', ERRORS_ES.rateLimited],
    ['invalid_response', ERRORS_ES.generic],
    ['server_error', ERRORS_ES.generic],
    ['daily_cap_reached', ERRORS_ES.generic],
    ['token_unavailable', ERRORS_ES.generic],
  ] as const)('scenario 2: error %s leaves the form empty with its notice; retrying prefills', async (code, text) => {
    const proxy = fakeProxy({ ok: false, code }, ok());
    const { id, own } = await seed();
    await openFacts(id);
    expect(screen.getByTestId('prefill-error').props.children).toBe(text);
    expect(screen.getByTestId('prefill-error').props.accessibilityLiveRegion).toBe('polite');
    expect(progress()).toBe('0/9 respuestas');
    expect(anyChecked(own[0], 'reversibility')).toBe(false);
    expect(screen.queryByTestId('prefill-applied')).toBeNull();
    await expectUntouched(id);

    await retryAnalysis();
    expect(proxy).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('prefill-error')).toBeNull();
    expect(isChecked(own[0], 'reversibility', 'partial')).toBe(true);
    await expectUntouched(id);
  });

  it('scenario 2: off-schema body through the real requestExtraction -> generic notice, no content in console', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      spy(jest.spyOn(console, m).mockImplementation(() => undefined)),
    );
    const { fetchFn, content } = createFakeProxyFetch(async () => {
      const raw = JSON.parse(fixtureText('invalid-extra-field.json')) as { content: { input: unknown }[] };
      return reply(200, { result: raw.content[0].input });
    });
    setExtractDilemma(createExtractDilemma({ ...URLS, fetchFn }));
    const { id, own } = await seed();
    await openFacts(id);
    expect(content).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('prefill-error').props.children).toBe(ERRORS_ES.generic);
    expect(anyChecked(own[0], 'reversibility')).toBe(false);
    await expectUntouched(id);
    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes('consultora') || line.includes('cafetería'))).toEqual([]);
  });

  it.each([
    ['the daily cap is reached', undefined, 429, '{"error":"daily_cap_reached"}', ERRORS_ES.generic],
    ['the proxy issues no token (404)', async () => reply(404, ''), 200, '', ERRORS_ES.generic],
    ['the token request has no connection', async () => Promise.reject(new Error('offline')), 200, '', ERRORS_ES.offline],
  ])('proxy-abuse-hardening: %s, through the real gateway -> notice and an empty, usable form', async (_name, issue, status, body, text) => {
    const { fetchFn } = createFakeProxyFetch(async () => reply(status, body), issue);
    setExtractDilemma(createExtractDilemma({ ...URLS, fetchFn }));
    const { id, own } = await seed();
    await openFacts(id);
    expect(screen.getByTestId('prefill-error').props.children).toBe(text);
    expect(progress()).toBe('0/9 respuestas');
    await answer(own[0], 'reversibility', 'no');
    expect(isChecked(own[0], 'reversibility', 'no')).toBe(true);
    await expectUntouched(id);
  });

  it.each([
    ['no answers', '', NONE_ES],
    ['only optional texts', 'Vivir en un pueblo', TEXTS_ONLY_ES],
  ])('prefill-coverage-notice: %s -> says so and suggests what to add', async (_name, upsideText, text) => {
    fakeProxy(ok(silent(VALID_ES, upsideText)));
    const { id, own } = await seed();
    await openFacts(id);
    expect(progress()).toBe('0/9 respuestas');
    expect(screen.getByTestId(`fact-${own[0]}-upsideText`).props.value).toBe(upsideText);
    expect(screen.getByTestId('prefill-applied').props.children).toBe(text);
    expect(screen.getByTestId('prefill-tip').props.children).toBe(TIP_ES);
    expect(screen.queryByTestId('prefill-error')).toBeNull();
    // It worked: there is nothing to retry.
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    await expectUntouched(id);
  });

  it('prefill-coverage-notice: few answers -> the count and the suggestion', async () => {
    const few = silent(VALID_ES);
    fakeProxy(ok({ ...few, options: few.options.map((o) => ({ ...o, facts: { ...o.facts, affectsOthers: false } })) }));
    const { id } = await seed();
    await openFacts(id);
    expect(screen.getByTestId('prefill-applied').props.children).toBe(appliedEs(1, 9));
    expect(screen.getByTestId('prefill-tip').props.children).toBe(TIP_ES);
    await expectUntouched(id);
  });

  it('prefill-coverage-notice: no notice if the user answered every Option during the analysis (D4)', async () => {
    const { id, own } = await seed();
    let finish!: (result: ExtractDilemmaResult) => void;
    const proxy = jest.fn(() => new Promise<ExtractDilemmaResult>((resolve) => (finish = resolve)));
    setExtractDilemma(proxy);
    // The progress is shown alone, with a way to answer without waiting.
    await openFacts(id, 'facts-analyzing');
    expect(screen.getByText('Analizando tu Dilema…')).toBeTruthy();
    expect(screen.queryByTestId('facts-form')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Responder sin esperar' }));
    await waitFor(() => expect(proxy).toHaveBeenCalledTimes(1));
    await answer(own[0], 'reversibility', 'no');
    const confirmDisabled = () =>
      screen.getByRole('button', { name: 'Confirmar Hechos' }).props.accessibilityState?.disabled;
    expect(confirmDisabled()).toBe(true);
    await act(async () => finish(ok()));
    // "Confirmar Hechos" is enabled again when the analysis ends.
    await waitFor(() => expect(confirmDisabled()).toBe(false));
    expect(isChecked(own[0], 'reversibility', 'no')).toBe(true);
    expect(anyChecked(own[0], 'ruinRisk')).toBe(false);
    expect(screen.queryByTestId('prefill-applied')).toBeNull();
    expect(screen.queryByTestId('prefill-tip')).toBeNull();
    await expectUntouched(id);
  });

  it('prefill-coverage-notice: in English', async () => {
    fakeProxy(ok(silent(VALID_EN)), ok(silent(VALID_EN, 'Live by the sea')));
    const { id } = await seed([LISBON], 'en');
    await act(async () => applyLanguagePreference('en'));
    await openFacts(id);
    expect(screen.getByTestId('prefill-applied').props.children).toBe('In this analysis the AI suggests no answers for the Options that were blank.');
    expect(screen.getByTestId('prefill-tip').props.children).toMatch(/^It only answers what your text clearly says\./);
    // Suggestions are not unsaved work: leaving asks nothing, and opening again analyzes again.
    await act(async () => router.back());
    await openFacts(id);
    expect(screen.getByTestId('prefill-applied').props.children).toBe(
      'In this analysis the AI suggests no answers for the Options that were blank. It only suggests optional texts: review them before confirming.',
    );
    await expectUntouched(id);
  });

  it('scenario 3: never evaluates without confirmation; leaving writes nothing; only "Confirmar Hechos" evaluates', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    fakeProxy(ok());
    const { id, own } = await seed();
    await openFacts(id);

    // Waiting and re-rendering changes nothing.
    for (let i = 0; i < 5; i += 1) await act(async () => undefined);
    expect(screen).toHavePathname(`/facts/${id}`);
    await expectUntouched(id);

    // Suggestions alone leave without asking; with an answer of the user, it asks.
    await answer(own[0], 'affectsOthers', 'unknown');
    await act(async () => router.back());
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Salir sin guardar?');
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    await expectUntouched(id);

    // Again: completing what is pending and confirming evaluates and opens the Evaluation.
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-form');
    expect(isChecked(own[0], 'reversibility', 'partial')).toBe(true);
    // Confirming with unanswered questions only marks them (does not evaluate); they are answered with "No lo sé".
    for (let round = 0; round < 4; round += 1) {
      await fireEvent.press(screen.getByRole('button', { name: 'Confirmar Hechos' }));
      if (!screen.queryByTestId('facts-form')) break;
      const missing = screen
        .queryAllByTestId(/^fact-\d+-\w+-missing$/)
        .map((node) => /^fact-(\d+)-(\w+)-missing$/.exec(node.props.testID as string)!);
      if (missing.length === 0) break;
      expect(screen).toHavePathname(`/facts/${id}`);
      await expectUntouched(id);
      for (const [, optionId, field] of missing) await answer(Number(optionId), field, 'unknown');
    }
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect((await dilemmaRow(id))?.status).toBe('evaluated');
    expect(await count('option_facts')).toBe(1);
  });

  it('scenario 4: does not overwrite an Option with answers; only changes the blank Option', async () => {
    fakeProxy({ ok: false, code: 'network' }, ok());
    const { id, own, sq } = await seed([CAFE, MARKET]);
    await openFacts(id);
    await answer(own[0], 'reversibility', 'no');

    await retryAnalysis();
    await compareStatusQuo();
    expect(isChecked(own[0], 'reversibility', 'no')).toBe(true);
    expect(anyChecked(own[0], 'ruinRisk')).toBe(false);
    expect(screen.getByTestId(`fact-${own[0]}-lMaxText`).props.value).toBe('');
    expect(isChecked(own[1], 'reversibility', 'yes')).toBe(true);
    expect(isChecked(sq, 'reversibility', 'yes')).toBe(true);
    await expectUntouched(id);
  });

  it('scenario 4: Options with saved answers (edited Draft) are not touched', async () => {
    fakeProxy(ok());
    const { id, own, sq } = await seed([CAFE, MARKET]);
    // Facts confirmed and then the Draft is edited (answers kept, unconfirmed).
    await confirmFacts(db(), PAST, id, { [own[0]]: full(), [own[1]]: full(), [sq]: full() });
    await db().run("UPDATE dilemma SET status = 'draft', facts_confirmed_at = NULL WHERE id = ?", [id]);
    await db().run('DELETE FROM option_facts WHERE option_id = ?', [own[1]]);
    await openFacts(id);
    expect(isChecked(own[0], 'reversibility', 'no')).toBe(true);
    expect(isChecked(sq, 'reversibility', 'no')).toBe(true);
    expect(isChecked(own[1], 'reversibility', 'yes')).toBe(true);
    expect(await count('option_facts')).toBe(2);
    expect((await dilemmaRow(id))?.status).toBe('draft');
  });

  it('scenario 5: an Option the LLM does not return stays blank with a partial notice; the status quo is prefilled', async () => {
    fakeProxy(ok());
    const { id, own, sq } = await seed([CAFE, 'Pedir una excedencia de un año']);
    await openFacts(id);
    expect(isChecked(own[0], 'reversibility', 'partial')).toBe(true);
    expect(anyChecked(own[1], 'reversibility')).toBe(false);
    await compareStatusQuo();
    expect(isChecked(sq, 'reversibility', 'yes')).toBe(true);
    expect(screen.getByTestId('prefill-partial').props.children).toBe(PARTIAL_ES);
    await expectUntouched(id);
  });

  it('scenario 6: without own Options it proposes Options; adding the selected ones prefills them without another call', async () => {
    const proxy = fakeProxy(ok());
    const { id, sq } = await seed([]);
    await openFacts(id, 'facts-needs-options');
    await screen.findByTestId('prefill-proposals');
    expect(proxy).toHaveBeenCalledWith({ language: 'es', text: TEXT_ES });
    expect(screen.getByTestId('prefill-proposals-0').props.accessibilityState?.checked).toBe(true);
    expect(screen.getByTestId('prefill-proposals-1').props.accessibilityState?.checked).toBe(true);
    expect(screen.getByText(CAFE)).toBeTruthy();
    expect(screen.getByText(MARKET)).toBeTruthy();
    // The LLM's status quo is not proposed.
    expect(screen.queryByText('Seguir como ahora en la consultora')).toBeNull();
    await expectUntouched(id);
    expect(await count('option')).toBe(1);

    await fireEvent.press(screen.getByTestId('prefill-proposals-1'));
    expect(screen.getByTestId('prefill-proposals-1').props.accessibilityState?.checked).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir al Borrador' }));
    await screen.findByTestId('facts-form');

    const draft = (await loadDraft(db(), id))!;
    expect(draft.options.map((o) => o.description)).toEqual([CAFE]);
    expect(draft.statusQuo!.id).toBe(sq);
    expect(draft.dilemma.text).toBe(TEXT_ES);
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(isChecked(draft.options[0].id, 'reversibility', 'partial')).toBe(true);
    expect(screen.getByTestId('prefill-applied')).toBeTruthy();
    await compareStatusQuo();
    expect(isChecked(sq, 'reversibility', 'yes')).toBe(true);
    expect(screen).toHavePathname(`/facts/${id}`);
    await expectUntouched(id);
  });

  it.each(['Completar Hechos', 'Guardar borrador'])(
    'guided-dilemma-flow: going back after adding proposed Options and pressing "%s" keeps them (new Dilemma)',
    async (button) => {
      const proxy = fakeProxy(ok());
      await start();
      await act(async () => router.push('/dilemma/new'));
      await fireEvent.changeText(await screen.findByTestId('dilemma-text-input'), TEXT_ES);
      await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
      await screen.findByTestId('prefill-proposals');
      await fireEvent.press(screen.getByRole('button', { name: 'Añadir al Borrador' }));
      await screen.findByTestId('facts-form');
      const { id } = (await db().getFirst<{ id: number }>('SELECT id FROM dilemma'))!;
      const saved = (await loadDraft(db(), id))!.options;
      expect(saved.map((o) => o.description)).toEqual([CAFE, MARKET]);

      await act(async () => router.back());
      expect(screen).toHavePathname(`/dilemma/${id}`);
      await screen.findByDisplayValue(CAFE);
      expect(screen.getByDisplayValue(MARKET)).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('¿Qué puede salir mal?'), 'Pierdo los ahorros');
      await fireEvent.press(screen.getByRole('button', { name: button }));
      if (button === 'Completar Hechos') {
        await screen.findByTestId('facts-form');
        expect(screen.queryByTestId('prefill-proposals')).toBeNull();
        // The Options are the same but still blank: analyzed again with the new detail.
        expect(proxy).toHaveBeenCalledTimes(2);
      } else {
        await waitFor(() => expect(screen).toHavePathname('/'));
      }
      const after = (await loadDraft(db(), id))!;
      expect(after.options.map((o) => o.id)).toEqual(saved.map((o) => o.id));
      expect(after.dilemma.text).toContain('Pierdo los ahorros');
    },
  );

  it('guided-dilemma-flow: an existing Draft without Options keeps the added ones after going back', async () => {
    fakeProxy(ok());
    const { id } = await seed([]);
    await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
    await screen.findByTestId('draft-editor');
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    await screen.findByTestId('prefill-proposals');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir al Borrador' }));
    await screen.findByTestId('facts-form');
    const ids = (await loadDraft(db(), id))!.options.map((o) => o.id);
    await act(async () => router.back());
    await screen.findByDisplayValue(CAFE);
    await fireEvent.changeText(screen.getByTestId('dilemma-text-input'), 'Otro texto');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    const after = (await loadDraft(db(), id))!;
    expect(after.dilemma.text).toBe('Otro texto');
    expect(after.options.map((o) => o.id)).toEqual(ids);
  });

  it('guided-dilemma-flow: unsaved changes are kept when another screen opens on top and closes', async () => {
    const { id } = await seed();
    await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
    await fireEvent.changeText(await screen.findByTestId('dilemma-text-input'), 'Texto sin guardar');
    await act(async () => router.push('/settings'));
    expect(screen).toHavePathname('/settings');
    await act(async () => router.back());
    // The Draft is read again on focus: time for that read to finish.
    await act(async () => void (await loadDraft(db(), id)));
    expect(screen.getByTestId('dilemma-text-input').props.value).toBe('Texto sin guardar');
    expect((await loadDraft(db(), id))!.dilemma.text).toBe(TEXT_ES);
  });

  it('guided-dilemma-flow: two quick taps on "Completar Hechos" open one form with one request', async () => {
    const proxy = fakeProxy(ok());
    const { id } = await seed();
    await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
    await screen.findByTestId('draft-editor');
    const tap = screen.getByTestId('open-facts');
    await fireEvent.press(tap);
    await fireEvent.press(tap);
    await screen.findByTestId('facts-form');
    expect(proxy).toHaveBeenCalledTimes(1);
    // Back once is the Draft again, and its button works again.
    await act(async () => router.back());
    expect(screen).toHavePathname(`/dilemma/${id}`);
    await fireEvent.press(screen.getByTestId('open-facts'));
    await screen.findByTestId('facts-form');
    expect(screen).toHavePathname(`/facts/${id}`);
  });

  it('guided-dilemma-flow: two presses at once on a new Dilemma create only one', async () => {
    const proxy = fakeProxy(ok());
    await start();
    await act(async () => router.push('/dilemma/new'));
    await fireEvent.changeText(await screen.findByTestId('dilemma-text-input'), TEXT_ES);
    const tap = screen.getByTestId('open-facts');
    await act(async () => {
      void fireEvent.press(tap);
      void fireEvent.press(tap);
    });
    await screen.findByTestId('prefill-proposals');
    expect(await count('dilemma')).toBe(1);
    expect(proxy).toHaveBeenCalledTimes(1);
  });

  it('scenario 6: without valid proposals it shows the notice and writes nothing', async () => {
    fakeProxy(ok({ ...VALID_ES, options: [VALID_ES.options[2]] }));
    const { id } = await seed([]);
    await openFacts(id, 'facts-needs-options');
    await screen.findByTestId('prefill-error');
    expect(screen.getByTestId('prefill-error').props.children).toBe(
      'El análisis no propuso Opciones nuevas. Añádelas tú en el borrador.',
    );
    expect(screen.queryByTestId('prefill-proposals')).toBeNull();
    expect(await count('option')).toBe(1);
  });

  it('scenario 8: without a configured endpoint (real extraction by default) -> generic notice, no fetch', async () => {
    const { id, own } = await seed();
    await openFacts(id);
    expect(screen.getByTestId('prefill-error').props.children).toBe(ERRORS_ES.generic);
    expect(anyChecked(own[0], 'reversibility')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    await expectUntouched(id);
  });

  it('an evaluated Dilemma ("Corregir Hechos") does not offer the analysis', async () => {
    const proxy = fakeProxy(ok());
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own[0]]: full(), [sq]: full() });
    await openFacts(id);
    expect(screen.queryByTestId('prefill-card')).toBeNull();
    expect(proxy).not.toHaveBeenCalled();
  });

  it('scenario 9: in English the request uses the Dilemma language and the new texts are in English', async () => {
    const proxy = fakeProxy({ ok: false, code: 'rate_limited' }, ok(VALID_EN));
    const { id, own, sq } = await seed([LISBON], 'en');
    await act(async () => applyLanguagePreference('en'));
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-form');

    expect(screen.getByRole('header', { name: 'Analysis of your text' })).toBeTruthy();
    expect(screen.getByTestId('prefill-error').props.children).toBe(
      'You have requested many analyses in a row. Wait a while or answer yourself.',
    );
    await retryAnalysis('Try again');
    expect(proxy).toHaveBeenLastCalledWith({ language: 'en', text: 'Should we move to Lisbon?', options: [LISBON] });
    expect(screen.getByTestId('prefill-applied').props.children).toMatch(
      /^In this analysis the AI suggests answers to [1-9]\d* of \d+ questions: review its suggestions before confirming\.$/,
    );
    expect(isChecked(own[0], 'reversibility', 'partial')).toBe(true);
    await compareStatusQuo();
    expect(isChecked(sq, 'reversibility', 'yes')).toBe(true);
    // Option descriptions are not translated.
    expect(screen.getAllByText(LISBON).length).toBeGreaterThan(0);
    expect(screen.getAllByText(SQ_EN).length).toBeGreaterThan(0);
    expect(screen.queryByText('Reintentar')).toBeNull();
    await expectUntouched(id);
  });

  it('privacy: the prefill writes no content to console.*, AsyncStorage or the route', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) =>
      spy(jest.spyOn(console, m).mockImplementation(() => undefined)),
    );
    const secret = 'PRIVATE-CONTENT-789';
    fakeProxy(
      ok({
        ...VALID_ES,
        options: [{ ...VALID_ES.options[0], description: `${secret} option` }, VALID_ES.options[2]],
      }),
      { ok: false, code: 'invalid_response' },
    );
    const { id } = await seed([`${secret} option`]);
    await openFacts(id);
    expect(screen.getByTestId('prefill-applied')).toBeTruthy();

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret) || line.includes('tostador'))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret) || value?.includes('tostador'))).toEqual([]);
    expect(screen).toHavePathname(`/facts/${id}`);
  });
});
