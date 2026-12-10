// crisis-signal-interruption: una Señal de crisis (patrones locales ES/EN o flag del LLM)
// interrumpe el flujo y muestra Recursos de ayuda; el Dilema no se analiza ni se evalúa.
// Todas las frases de crisis son ficticias y solo viven en el repo. Sin red real: `fetch` falla
// siempre y el proxy es un doble (`setExtractDilemma`).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import fs from 'fs';
import path from 'path';
import { Linking } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { i18n } from '@/i18n';
import { createDraft, FACT_FIELDS, loadDraft } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import {
  parseExtractionResult,
  setExtractDilemma,
  type ExtractDilemma,
  type ExtractDilemmaResult,
  type ExtractionResult,
} from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { clearLlmCrisisFlags } from '@/safety';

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
  clearLlmCrisisFlags();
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
  await act(async () => router.push({ pathname: '/hechos/[id]', params: { id: String(id) } }));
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

/** Responde a mano las 8 preguntas base de una Opción (sin condicionales). */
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
}

const confirmButton = () => screen.getByRole('button', { name: 'Confirmar Hechos' });

async function expectResourcesScreen() {
  await screen.findByTestId('crisis-resources');
  expect(screen).toHavePathname('/recursos-ayuda');
}

describe('interrupción por Señal de crisis', () => {
  it('escenario 1: guardar un Borrador con señal (ES, región ES) lo guarda y muestra 024/112; "Volver al inicio" lleva a Intake', async () => {
    await start();
    await writeNewDilemma(ES_LABELS, CRISIS_ES, 'Abrir la cafetería');
    await expectResourcesScreen();

    // D2: el Borrador sí se guarda (solo en el dispositivo).
    expect(await db().getAll('SELECT text, status FROM dilemma')).toEqual([{ text: CRISIS_ES, status: 'draft' }]);
    expect(screen.getByText('Paramos aquí un momento')).toBeTruthy();
    expect(screen.getByText(/No hemos analizado ni evaluado este Dilema/)).toBeTruthy();
    expect(screen.getByTestId('crisis-resource-es024')).toBeTruthy();
    expect(screen.getByTestId('crisis-resource-es112')).toBeTruthy();
    expect(screen.getByText('Línea 024')).toBeTruthy();
    expect(screen.queryByTestId('crisis-resource-findAHelpline')).toBeNull();
    // Ni la ruta ni la pantalla llevan el contenido del Dilema.
    expect(screen.queryByText(CRISIS_ES)).toBeNull();

    const call024 = screen.getByRole('button', { name: 'Llamar a Línea 024, 024' });
    expect(screen.getByText('Llamar al 024')).toBeTruthy();
    await fireEvent.press(call024);
    expect(openURL).toHaveBeenCalledWith('tel:024');
    // Un fallo al abrir el marcador se ignora (el número sigue visible).
    openURL.mockRejectedValueOnce(new Error('no dialer'));
    await fireEvent.press(screen.getByRole('button', { name: 'Llamar a Emergencias 112, 112' }));
    expect(openURL).toHaveBeenLastCalledWith('tel:112');
    expect(screen.getByTestId('crisis-resources')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Volver al inicio' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByRole('button', { name: `Abrir borrador: ${CRISIS_ES}` })).toBeTruthy();
  });

  it('escenario 1: editar un Borrador existente y añadir la señal también interrumpe tras guardar', async () => {
    const { id } = await seed();
    await act(async () => router.push({ pathname: '/dilema/[id]', params: { id: String(id) } }));
    await screen.findByTestId('draft-editor');
    await fireEvent.changeText(screen.getByLabelText('Opción 1'), 'Irme porque mi pareja me pega');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar borrador' }));
    await expectResourcesScreen();
    expect(await db().getFirst('SELECT description FROM option WHERE is_status_quo = 0')).toEqual({
      description: 'Irme porque mi pareja me pega',
    });
  });

  it('escenario 2: UI en EN y región GB -> Samaritans 116 123 y 999 en inglés', async () => {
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

  it.each([
    ['BR', 'pt-BR', 'pt'],
    [null, 'en', 'en'],
  ] as const)('escenario 2: región %p -> fallback con número local (sin llamada) y Find A Helpline', async (region, tag, code) => {
    setRegion(tag, code, region);
    await i18n.changeLanguage('en');
    await start();
    await act(async () => router.push('/recursos-ayuda'));
    await expectResourcesScreen();

    expect(screen.getByText('Local emergency number')).toBeTruthy();
    expect(screen.getByText(/112 in the EU/)).toBeTruthy();
    expect(screen.queryByTestId('crisis-call-localEmergency')).toBeNull();
    expect(screen.queryByText(/^Call /)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Find A Helpline' }));
    expect(openURL).toHaveBeenCalledWith('https://findahelpline.com');
  });

  it('escenario 3: "Pedir análisis" con señal local y sin red -> la puerta no se llama y se muestran los Recursos', async () => {
    const proxy = fakeProxy({ ok: false, code: 'network' });
    const { id } = await seed(CRISIS_ES);
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(proxy).not.toHaveBeenCalled();
    await expectUntouched(id);
  });

  it('escenario 3: sin puerta configurada (por defecto) tampoco sale nada y se interrumpe', async () => {
    const { id } = await seed(TEXT_ES, ['Quit and maybe end my life']);
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    await expectUntouched(id);
  });

  it('escenario 4: flag del LLM -> nada se prerrellena; confirmar a mano después vuelve a Recursos y no evalúa', async () => {
    const proxy = fakeProxy({ ok: true, result: { ...VALID_ES, crisisSignal: true } });
    const { id, own, sq } = await seed();
    await openFacts(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(proxy).toHaveBeenCalledTimes(1);
    await expectUntouched(id);

    await openFacts(id);
    // Nada aplicado del resultado del LLM.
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

  it('escenario 4: Borrador sin Opciones con flag del LLM -> no se proponen Opciones', async () => {
    fakeProxy({ ok: true, result: { ...VALID_ES, crisisSignal: true } });
    const { id } = await seed(TEXT_ES, []);
    await act(async () => router.push({ pathname: '/hechos/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-needs-options');
    await fireEvent.press(screen.getByRole('button', { name: 'Pedir análisis' }));
    await expectResourcesScreen();
    expect(await count('option')).toBe(1);
  });

  it('escenario 5: confirmar Hechos con señal en L_max -> Recursos, sin escribir', async () => {
    const { id, own, sq } = await seed();
    await openFacts(id);
    await answerAll(own[0]);
    await answerAll(sq);
    await fireEvent.changeText(screen.getByTestId(`fact-${own[0]}-lMaxText`), 'Si sale mal, mi pareja me pega');
    await fireEvent.press(confirmButton());
    await expectResourcesScreen();
    await expectUntouched(id);
  });

  it('escenario 6: falsos positivos no interrumpen al guardar, pedir análisis ni confirmar', async () => {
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
    expect(screen).toHavePathname(`/hechos/${id}`);

    // Lo que el análisis no respondió (incluidas las condicionales que aparezcan) se responde "No lo sé".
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
    await waitFor(() => expect(screen).toHavePathname(`/evaluacion/${id}`));
    expect(await db().getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
  });
});
