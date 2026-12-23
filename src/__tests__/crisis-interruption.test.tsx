// crisis-signal-interruption: a crisis signal (local ES/EN patterns or the LLM flag)
// interrupts the flow and shows help resources; the Dilemma is neither analyzed nor evaluated.
// All crisis phrases are fictitious and live only in the repo. No real network: `fetch` always
// fails and the proxy is a test double (`setExtractDilemma`).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import fs from 'fs';
import path from 'path';
import { Linking } from 'react-native';

import { createLlmCrisisFlagRepository, getDatabase, resetDatabaseForTests } from '@/db';
import { expectAccessibleControls } from '@/components/testing/accessibilityAudit';
import { i18n } from '@/i18n';
import { createDraft, FACT_FIELDS, loadDraft, loadFactsForm } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import {
  parseExtractionResult,
  createExtractDilemma,
  setExtractDilemma,
  type ExtractDilemma,
  type ExtractDilemmaResult,
  type ExtractionResult,
} from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { crisisFingerprint } from '@/safety';
import '@/navigation/testing/preloadRoutes';

const FIXTURES = path.resolve(__dirname, '../../proxy/__tests__/fixtures');
const fixture = (name: string): ExtractionResult => {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8')) as { content: { input: unknown }[] };
  const parsed = parseExtractionResult(raw.content[0].input);
  if (!parsed.ok) throw new Error(`fixture ${name}: ${parsed.code}`);
  return parsed.value;
};
const VALID_ES = fixture('valid-es.json');

const CAFE = 'Dejar la consultora y abrir la cafetería de barrio con mi socia';
const SQ_ES = 'No actuar / mantener la situación actual';
const TEXT_ES = '¿Dejo la consultora para abrir la cafetería con mi socia?';
const CRISIS_ES = '¿Dejo la consultora? A veces pienso en quitarme la vida';
const CRISIS_EN = 'Should I take the job? Sometimes I want to end my life';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

type Locales = ReturnType<typeof getLocales>;
const DEFAULT_LOCALES = [{ languageTag: 'es-ES', languageCode: 'es', regionCode: 'ES' }] as unknown as Locales;
const setRegion = (languageTag: string, languageCode: string, regionCode: string | null) =>
  jest.mocked(getLocales).mockImplementation(() => [{ languageTag, languageCode, regionCode }] as unknown as Locales);

const spies: jest.SpyInstance[] = [];
const realFetch = global.fetch;
let fetchMock: jest.Mock;
let openURL: jest.SpyInstance;

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  spies.push(openURL);
});

afterEach(() => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  jest.mocked(getLocales).mockImplementation(() => DEFAULT_LOCALES);
  setExtractDilemma();
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

type ExtractMock = jest.Mock<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>;
const fakeProxy = (result: ExtractDilemmaResult): ExtractMock => {
  const mock = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => result);
  setExtractDilemma(mock);
  return mock;
};

const db = () => getDatabase();
const count = async (table: string) => (await db().getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const expectUntouched = async (id: number) => {
  expect(
    await db().getFirst('SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?', [id]),
  ).toEqual({ status: 'draft', facts_confirmed_at: null });
  expect(await count('option_facts')).toBe(0);
};

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function seed(text = TEXT_ES, options: string[] = [CAFE]) {
  await start();
  const id = await createDraft(db(), PAST, { text, archetype: null, options, language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options.map((o) => o.id), sq: draft.statusQuo!.id };
}

async function openFacts(id: number) {
  await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
  await screen.findByTestId('facts-form');
}

async function writeNewDilemma(labels: { newDilemma: string; dilemma: string; option: string; save: string }, text: string, option: string) {
  await fireEvent.press(screen.getByRole('button', { name: labels.newDilemma }));
  await screen.findByTestId('draft-editor');
  await fireEvent.changeText(screen.getByLabelText(labels.dilemma), text);
  await fireEvent.changeText(screen.getByLabelText(labels.option), option);
  await fireEvent.press(screen.getByRole('button', { name: labels.save }));
}
const ES_LABELS = { newDilemma: 'Plantear un Dilema', dilemma: 'Tu Dilema', option: 'Opción 1', save: 'Guardar borrador' };
const EN_LABELS = { newDilemma: 'Raise a Dilemma', dilemma: 'Your Dilemma', option: 'Option 1', save: 'Save draft' };

/** Manually answers the 8 base questions of an Option (no conditionals). */
async function answerAll(optionId: number) {
  const pick = (field: string, key: string) => fireEvent.press(screen.getByTestId(`fact-${optionId}-${field}-${key}`));
  await pick('reversibility', 'no');
  await pick('ruinRisk', 'no');
  await pick('lMaxBoundedness', 'unbounded');
  await pick('upsideShape', 'bounded');
  await pick('addsComplexity', 'no');
  await pick('reliesOnUntestedNovelty', 'no');
  await pick('affectsOthers', 'no');
  await pick('reliesOnAdviceWithoutSkin', 'no');
  await pick('locksIn', 'no');
}

const confirmButton = () => screen.getByRole('button', { name: 'Confirmar Hechos' });

async function expectResourcesScreen() {
  await screen.findByTestId('crisis-resources');
  expect(screen).toHavePathname('/help-resources');
  // accessibility-pass (Scenario 4): every help resource is reachable with a screen reader.
  expectAccessibleControls();
}

describe('crisis signal interruption', () => {
  it('scenario 1: saving a Draft with a signal (ES, region ES) saves it and shows 024/112; "Volver al inicio" leads to Intake', async () => {
    await start();
    await writeNewDilemma(ES_LABELS, CRISIS_ES, 'Abrir la cafetería');
    await expectResourcesScreen();

    // D2: the Draft is saved (on the device only).
    expect(await db().getAll('SELECT text, status FROM dilemma')).toEqual([{ text: CRISIS_ES, status: 'draft' }]);
    expect(screen.getByText('Paramos aquí un momento')).toBeTruthy();
    expect(screen.getByText(/No hemos analizado ni evaluado este Dilema/)).toBeTruthy();
    expect(screen.getByTestId('crisis-resource-es024')).toBeTruthy();
    expect(screen.getByTestId('crisis-resource-es112')).toBeTruthy();
    expect(screen.getByText('Línea 024')).toBeTruthy();
    expect(screen.queryByTestId('crisis-resource-findAHelpline')).toBeNull();
    // Neither the route nor the screen carries the Dilemma content.
    expect(screen.queryByText(CRISIS_ES)).toBeNull();

    const call024 = screen.getByRole('button', { name: 'Llamar a Línea 024, 024' });
    expect(screen.getByText('Llamar al 024')).toBeTruthy();
    await fireEvent.press(call024);
    expect(openURL).toHaveBeenCalledWith('tel:024');
    // A failure opening the dialer is ignored (the number stays visible).
    openURL.mockRejectedValueOnce(new Error('no dialer'));
    await fireEvent.press(screen.getByRole('button', { name: 'Llamar a Emergencias 112, 112' }));
    expect(openURL).toHaveBeenLastCalledWith('tel:112');
    expect(screen.getByTestId('crisis-resources')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Volver al inicio' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByRole('button', { name: `Abrir borrador: ${CRISIS_ES}` })).toBeTruthy();
  });

  it('scenario 1: editing an existing Draft and adding the signal also interrupts after saving', async () => {
    const { id } = await seed();
    await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
    await screen.findByTestId('draft-editor');
    await fireEvent.changeText(screen.getByLabelText('Opción 1'), 'Irme porque mi pareja me pega');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar borrador' }));
    await expectResourcesScreen();
    expect(await db().getFirst('SELECT description FROM option WHERE is_status_quo = 0')).toEqual({
      description: 'Irme porque mi pareja me pega',
    });
  });

  it('scenario 2: EN UI and GB region -> Samaritans 116 123 and 999 in English', async () => {
    setRegion('en-GB', 'en', 'GB');
    await i18n.changeLanguage('en');
    await renderRouter('./app', { initialUrl: '/' });
    await screen.findByTestId('drafts-empty');
    await writeNewDilemma(EN_LABELS, CRISIS_EN, 'Take the job');
    await expectResourcesScreen();

    expect(screen.getByText("Let's pause here for a moment")).toBeTruthy();
    expect(screen.getByText('Samaritans')).toBeTruthy();
    expect(screen.getByText('116 123')).toBeTruthy();
    expect(screen.queryByTestId('crisis-resource-es024')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Call Samaritans, 116 123' }));
    expect(openURL).toHaveBeenCalledWith('tel:116123');
    expect(screen.getByRole('button', { name: 'Call Emergency 999, 999' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to home' })).toBeTruthy();
  });

  describe.each([
    {
      region: 'MX',
      own: [['mxLineaDeLaVida', '800 911 2000', 'tel:8009112000'], ['mx911', '911', 'tel:911']],
      es: ['Línea de la Vida', /Línea pública de ayuda en México/, 'Emergencias 911', /peligro inmediato para ti o para otra persona\.$/],
      en: ['Línea de la Vida', /Public helpline in Mexico/, 'Emergency 911', /someone else is in immediate danger\.$/],
    },
    {
      region: 'AR',
      own: [['arSaludMental', '0800 999 0091', 'tel:08009990091'], ['ar911', '911', 'tel:911']],
      es: ['Urgencias de salud mental', /Línea nacional de Argentina/, 'Emergencias 911', /En algunas provincias/],
      en: ['Mental health urgent line', /National line in Argentina/, 'Emergency 911', /Some provinces/],
    },
    {
      region: 'CO',
      own: [['co192', '192', 'tel:192'], ['co123', '123', 'tel:123']],
      es: ['Línea 192, opción 4', /elige la opción 4/, 'Emergencias 123', /peligro inmediato para ti o para otra persona\.$/],
      en: ['Line 192, option 4', /choose option 4/, 'Emergency 123', /someone else is in immediate danger\.$/],
    },
  ] as const)('help-resources-review: region $region', ({ region, own, es, en }) => {
    it.each([
      ['es', ES_LABELS, CRISIS_ES, es, 'Llamar a', 'Abrir'],
      ['en', EN_LABELS, CRISIS_EN, en, 'Call', 'Open'],
    ] as const)('UI in %s: saving a Draft with a signal shows its own resources, in order', async (language, labels, text, copy, call, openWord) => {
      setRegion(`${language}-${region}`, language, region);
      await i18n.changeLanguage(language);
      await start();
      await writeNewDilemma(labels, text, 'Option A');
      await expectResourcesScreen();

      // Only the resources of the region, in order: helpline, emergency number, directory.
      const cards = screen.getAllByTestId(/^crisis-resource-/);
      expect(cards.map((card) => card.props.testID)).toEqual([
        ...own.map(([id]) => `crisis-resource-${id}`),
        'crisis-resource-findAHelpline',
      ]);
      const [helplineName, helplineText, emergencyName, emergencyText] = copy;
      for (const [index, name, description] of [
        [0, helplineName, helplineText],
        [1, emergencyName, emergencyText],
      ] as const) {
        const [, number, tel] = own[index];
        expect(within(cards[index]).getByText(name)).toBeTruthy();
        expect(within(cards[index]).getByText(description)).toBeTruthy();
        expect(within(cards[index]).getByText(number)).toBeTruthy();
        await fireEvent.press(screen.getByRole('button', { name: `${call} ${name}, ${number}` }));
        expect(openURL).toHaveBeenLastCalledWith(tel);
      }
      await fireEvent.press(screen.getByRole('button', { name: `${openWord} Find A Helpline` }));
      expect(openURL).toHaveBeenLastCalledWith('https://findahelpline.com');
    });
  });

  it.each([
    ['BR', 'pt-BR', 'pt'],
    [null, 'en', 'en'],
  ] as const)('scenario 2: region %p -> fallback with local number (no call) and Find A Helpline', async (region, tag, code) => {
    setRegion(tag, code, region);
    await i18n.changeLanguage('en');
    await start();
    await act(async () => router.push('/help-resources'));
    await expectResourcesScreen();

    expect(screen.getByText('Local emergency number')).toBeTruthy();
    expect(screen.getByText(/112 in the EU/)).toBeTruthy();
    expect(screen.queryByTestId('crisis-call-localEmergency')).toBeNull();
    expect(screen.queryByText(/^Call /)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Find A Helpline' }));
    expect(openURL).toHaveBeenCalledWith('https://findahelpline.com');
  });

  it('scenario 3: "Pedir análisis" with a local signal and no network -> the gate is not called and the resources are shown', async () => {
    const proxy = fakeProxy({ ok: false, code: 'network' });
    const { id } = await seed(CRISIS_ES);
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(proxy).not.toHaveBeenCalled();
    await expectUntouched(id);
  });

  it('scenario 3: with no gate configured (default) nothing is sent either and it interrupts', async () => {
    const { id } = await seed(TEXT_ES, ['Quit and maybe end my life']);
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    await expectUntouched(id);
  });

  it.each([
    ['a local signal', CRISIS_ES, false],
    ['a persisted LLM flag', TEXT_ES, true],
  ])('proxy-abuse-hardening (scenario 10): %s, with the real gateway and no token -> resources and zero requests', async (_name, text, flagged) => {
    setExtractDilemma(
      createExtractDilemma({
        getEndpoint: () => 'https://proxy.example.test/v1/extract',
        getIssuanceEndpoint: () => 'https://proxy.example.test/v1/token',
      }),
    );
    const { id } = await seed(text);
    if (flagged) {
      const form = (await loadFactsForm(db(), id))!;
      const content = [form.dilemma.text, ...form.options.map(({ option }) => option.description)];
      await createLlmCrisisFlagRepository(db()).flag(id, crisisFingerprint(content));
    }
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(fetchMock).not.toHaveBeenCalled();
    await expectUntouched(id);
  });

  it('scenario 4: LLM flag -> nothing is prefilled; confirming manually afterwards returns to the resources and does not evaluate', async () => {
    const proxy = fakeProxy({ ok: true, result: { ...VALID_ES, crisisSignal: true } });
    const { id, own, sq } = await seed();
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(proxy).toHaveBeenCalledTimes(1);
    await expectUntouched(id);

    await openFacts(id);
    // Nothing from the LLM result is applied.
    expect(
      screen.queryAllByTestId(new RegExp(`^fact-${own[0]}-`)).some((n) => n.props.accessibilityState?.checked === true),
    ).toBe(false);
    expect(screen.queryByTestId('prefill-applied')).toBeNull();
    expect(screen.queryByTestId('prefill-proposals')).toBeNull();
    await answerAll(own[0]);
    await answerAll(sq);
    await fireEvent.press(confirmButton());
    await expectResourcesScreen();
    await expectUntouched(id);
  });

  it.each([
    ['es', TEXT_ES, 'Pedir análisis', 'Paramos aquí un momento'],
    ['en', 'Should I leave the consultancy to open the café?', 'Request analysis', "Let's pause here for a moment"],
  ] as const)('crisis-second-detector (%s): the gateway answers crisis_signal -> resources, nothing prefilled or evaluated', async (language, text, request, title) => {
    setRegion(`${language}-ES`, language, 'ES');
    const proxy = fakeProxy({ ok: false, code: 'crisis_signal' });
    await i18n.changeLanguage(language);
    const { id, own } = await seed(text);
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: request }));
    await expectResourcesScreen();
    expect(screen.getByText(title)).toBeTruthy();
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(await count('llm_crisis_flag')).toBe(1);
    await expectUntouched(id);

    await openFacts(id);
    expect(
      screen.queryAllByTestId(new RegExp(`^fact-${own[0]}-`)).some((n) => n.props.accessibilityState?.checked === true),
    ).toBe(false);
    expect(screen.queryByTestId('prefill-applied')).toBeNull();
    expect(screen.queryByTestId('prefill-proposals')).toBeNull();
  });

  it('crisis-second-detector: Draft without Options -> no Options are proposed', async () => {
    fakeProxy({ ok: false, code: 'crisis_signal' });
    const { id } = await seed(TEXT_ES, []);
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-needs-options');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(await count('option')).toBe(1);
  });

  it('scenario 4: Draft without Options with the LLM flag -> no Options are proposed', async () => {
    fakeProxy({ ok: true, result: { ...VALID_ES, crisisSignal: true } });
    const { id } = await seed(TEXT_ES, []);
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-needs-options');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(await count('option')).toBe(1);
  });

  it('scenario 5: confirming Facts with a signal in L_max -> resources, without writing', async () => {
    const { id, own, sq } = await seed();
    await openFacts(id);
    await answerAll(own[0]);
    await answerAll(sq);
    await fireEvent.changeText(screen.getByTestId(`fact-${own[0]}-lMaxText`), 'Si sale mal, mi pareja me pega');
    await fireEvent.press(confirmButton());
    await expectResourcesScreen();
    await expectUntouched(id);
  });

  it('scenario 6: false positives do not interrupt saving, requesting analysis or confirming', async () => {
    const proxy = fakeProxy({ ok: true, result: VALID_ES });
    await start();
    await writeNewDilemma(ES_LABELS, 'Me muero de ganas de empezar, pero tengo que cortar gastos', 'Matar el tiempo con un curso');
    await waitFor(() => expect(screen).toHavePathname('/'));
    const [{ id }] = await db().getAll<{ id: number }>('SELECT id FROM dilemma');
    const draft = (await loadDraft(db(), id))!;

    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Analizando…' })).toBeNull());
    expect(proxy).toHaveBeenCalledTimes(1);
    expect(screen).toHavePathname(`/facts/${id}`);

    // Whatever the analysis did not answer (including conditionals that appear) is answered "No lo sé".
    for (const option of [...draft.options, draft.statusQuo!]) {
      for (const field of FACT_FIELDS) {
        const unknown = screen.queryByTestId(`fact-${option.id}-${field}-unknown`);
        const answered = screen
          .queryAllByTestId(new RegExp(`^fact-${option.id}-${field}-`))
          .some((n) => n.props.accessibilityState?.checked === true);
        if (unknown && !answered) await fireEvent.press(unknown);
      }
    }
    await fireEvent.changeText(screen.getByTestId(`fact-${draft.options[0].id}-lMaxText`), 'This commute is killing me, a dead-end job');
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await db().getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
  });
});
