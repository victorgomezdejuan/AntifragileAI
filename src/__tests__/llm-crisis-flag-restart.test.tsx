/// <reference types="node" />
// persist-llm-crisis-flag: a crisis signal detected by the LLM survives an app restart. The database
// is a real file (`node:sqlite`); "restart" = unmount the router, close the handle, forget the
// memoized connection and mount again on the same file (`initDatabase` reopens and migrates). No
// real network: `fetch` always fails and the proxy is a test double (`setExtractDilemma`).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { createLlmCrisisFlagRepository, getDatabase, resetDatabaseForTests } from '@/db';
import { openExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, loadFactsForm, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { setExtractDilemma, type ExtractDilemma, type ExtractDilemmaResult, type ExtractionResult } from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { crisisFingerprint } from '@/safety';
import '@/navigation/testing/preloadRoutes';

const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
/** A valid extraction whose only relevant field is the LLM crisis signal. */
const CRISIS_RESULT: ExtractionResult = { options: [], candidateAssumptions: [], crisisSignal: true };
/** What the gateway answers when the proxy's crisis check flags the Dilemma (`crisis-second-detector`). */
const CHECK_FLAG: ExtractDilemmaResult = { ok: false, code: 'crisis_signal' };

const LANGS = {
  es: {
    text: '¿Dejo la consultora para abrir la cafetería con mi socia?',
    option: 'Dejar la consultora y abrir la cafetería de barrio',
    statusQuo: 'No actuar / mantener la situación actual',
    request: 'Pedir análisis',
    confirm: 'Confirmar Hechos',
    dilemma: 'Tu Dilema',
    extra: 'El local cuesta poco.',
    save: 'Guardar borrador',
  },
  en: {
    text: 'Should I leave the consultancy to open the café with my partner?',
    option: 'Leave the consultancy and open the neighbourhood café',
    statusQuo: 'Do nothing / keep the current situation',
    request: 'Request analysis',
    confirm: 'Confirm Facts',
    dilemma: 'Your Dilemma',
    extra: 'The rent is low.',
    save: 'Save draft',
  },
} as const;
type Lang = keyof typeof LANGS;

let tmpDir: string;
let file: string;
const realFetch = global.fetch;
let fetchMock: jest.Mock;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-llm-flag-'));
  file = path.join(tmpDir, 'antifragile.db');
  jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(file));
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  spies.push(jest.spyOn(console, 'info').mockImplementation(() => undefined));
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(async () => {
  // The router is unmounted by the library's automatic cleanup.
  await getDatabase()
    .close()
    .catch(() => undefined);
  resetDatabaseForTests();
  jest.mocked(openExpoSqliteDatabase).mockImplementation(() => createNodeSqliteDatabase(':memory:'));
  fs.rmSync(tmpDir, { recursive: true, force: true });
  setExtractDilemma();
  spies.splice(0).forEach((instance) => instance.mockRestore());
  await i18n.changeLanguage('es');
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

type ExtractMock = jest.Mock<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>;
const fakeProxy = (outcome: ExtractDilemmaResult): ExtractMock => {
  const mock = jest.fn<ReturnType<ExtractDilemma>, Parameters<ExtractDilemma>>(async () => outcome);
  setExtractDilemma(mock);
  return mock;
};

const db = () => getDatabase();
const count = async (table: string) => (await db().getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

async function start(lang: Lang) {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
  if (lang === 'en') await act(async () => applyLanguagePreference('en'));
}

/** "Close the app" and "reopen" it on the same file, opening `initialUrl` (push does not apply after a remount). */
async function restartApp(initialUrl: string) {
  await screen.unmount();
  await getDatabase().close();
  resetDatabaseForTests();
  await renderRouter('./app', { initialUrl });
}

async function seedDraft(lang: Lang) {
  const L = LANGS[lang];
  const id = await createDraft(db(), PAST, {
    text: L.text,
    archetype: null,
    options: [L.option],
    language: lang,
    statusQuoLabel: L.statusQuo,
  });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options[0].id, sq: draft.statusQuo!.id };
}

async function expectResourcesScreen() {
  await screen.findByTestId('crisis-resources');
  expect(screen).toHavePathname('/help-resources');
}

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

/** Flags a Draft through the UI: "Request analysis" with a proxy that answers with a crisis (by default, the LLM's). */
async function flagThroughAnalysis(lang: Lang, outcome: ExtractDilemmaResult = { ok: true, result: CRISIS_RESULT }) {
  await start(lang);
  const seeded = await seedDraft(lang);
  const proxy = fakeProxy(outcome);
  await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(seeded.id) } }));
  await screen.findByTestId('facts-form');
  await fireEvent.press(screen.getByRole('button', { name: LANGS[lang].request }));
  await expectResourcesScreen();
  expect(proxy).toHaveBeenCalledTimes(1);
  expect(await count('llm_crisis_flag')).toBe(1);
  return seeded;
}

const expectUntouched = async (id: number) => {
  expect(await db().getFirst('SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?', [id])).toEqual({
    status: 'draft',
    facts_confirmed_at: null,
  });
  expect(await count('option_facts')).toBe(0);
};

describe('the LLM crisis flag survives an app restart', () => {
  it.each(['es', 'en'] as const)(
    'scenarios 1-2 (%s): after restarting, answering the Facts by hand and confirming shows the help resources',
    async (lang) => {
      const { id, own, sq } = await flagThroughAnalysis(lang);

      await restartApp(`/facts/${id}`);
      await screen.findByTestId('facts-form');
      expect(await count('llm_crisis_flag')).toBe(1);
      await answerAll(own);
      await answerAll(sq);
      await fireEvent.press(screen.getByRole('button', { name: LANGS[lang].confirm }));
      await expectResourcesScreen();
      await expectUntouched(id);
    },
  );

  it('scenario 3 (es): after restarting, "Pedir análisis" on the same content does not call the proxy again', async () => {
    const { id } = await flagThroughAnalysis('es');

    await restartApp(`/facts/${id}`);
    await screen.findByTestId('facts-form');
    const proxy = fakeProxy({ ok: true, result: { ...CRISIS_RESULT, crisisSignal: false } });
    await fireEvent.press(screen.getByRole('button', { name: LANGS.es.request }));
    await expectResourcesScreen();
    expect(proxy).not.toHaveBeenCalled();
    await expectUntouched(id);
  });

  it.each(['es', 'en'] as const)(
    'crisis-second-detector (%s): a flag of the check blocks analysis and Facts after a restart, until the text is edited',
    async (lang) => {
      const L = LANGS[lang];
      const { id, own, sq } = await flagThroughAnalysis(lang, CHECK_FLAG);

      await restartApp(`/facts/${id}`);
      await screen.findByTestId('facts-form');
      const proxy = fakeProxy({ ok: true, result: { ...CRISIS_RESULT, crisisSignal: false } });
      await fireEvent.press(screen.getByRole('button', { name: L.request }));
      await expectResourcesScreen();
      expect(proxy).not.toHaveBeenCalled();

      await restartApp(`/facts/${id}`);
      await screen.findByTestId('facts-form');
      await answerAll(own);
      await answerAll(sq);
      await fireEvent.press(screen.getByRole('button', { name: L.confirm }));
      await expectResourcesScreen();
      await expectUntouched(id);

      const edited = `${L.text} ${L.extra}`;
      await restartApp(`/dilemma/${id}`);
      await screen.findByTestId('draft-editor');
      await fireEvent.changeText(screen.getByLabelText(L.dilemma), edited);
      await fireEvent.press(screen.getByRole('button', { name: L.save }));
      await waitFor(() => expect(screen).toHavePathname('/'));
      expect((await loadDraft(db(), id))?.dilemma.text).toBe(edited);
      await restartApp(`/facts/${id}`);
      await screen.findByTestId('facts-form');
      await fireEvent.press(screen.getByRole('button', { name: L.request }));
      await waitFor(() => expect(proxy).toHaveBeenCalledTimes(1));
      expect(screen).toHavePathname(`/facts/${id}`);
    },
  );

  it('scenario 5 (es): after restarting, committing a flagged evaluated Dilemma shows the help resources and seals nothing', async () => {
    await start('es');
    const { id, own, sq } = await seedDraft('es');
    const canica = (): OptionFactsAnswers => ({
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
    });
    await confirmFacts(db(), PAST, id, { [own]: canica(), [sq]: canica() });
    // Race of D2: the analysis flagged the content while the Facts were being confirmed by hand.
    const form = (await loadFactsForm(db(), id))!;
    await createLlmCrisisFlagRepository(db()).flag(
      id,
      crisisFingerprint([form.dilemma.text, ...form.options.map(({ option }) => option.description)]),
    );

    await restartApp(`/commit/${id}`);
    await screen.findByTestId('commit-screen');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Haber abierto en seis meses');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'Mi socia sigue dentro');
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'El local sigue libre');
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    expect(await db().getFirst('SELECT status FROM dilemma WHERE id = ?', [id])).toEqual({ status: 'evaluated' });
    expect([await count('decision'), await count('assumption'), await count('blind_review')]).toEqual([0, 0, 0]);
  });
});
