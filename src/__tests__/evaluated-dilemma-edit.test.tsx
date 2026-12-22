// evaluated-dilemma-edit: from the Evaluation the user edits the text or the Options of an Evaluated
// Dilemma; saving a change returns it to Draft (facts_confirmed_at cleared) and opens its Facts form.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import {
  confirmFacts,
  createDraft,
  discardDilemma,
  emptyAnswers,
  loadEditableDilemma,
  type AnswersByOptionId,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const SQ_EN = 'Do nothing / keep things as they are';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
const CRISIS_ES = '¿Dejo la consultora? A veces pienso en quitarme la vida';
const CRISIS_EN = 'Sometimes I want to end my life';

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
  // No step of the edit flow uses the network.
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const dilemmaRow = async (id: number) =>
  db().getFirst<{ text: string; status: string; facts_confirmed_at: number | null; updated_at: number }>(
    'SELECT text, status, facts_confirmed_at, updated_at FROM dilemma WHERE id = ?',
    [id],
  );
const factsOf = (optionId: number) =>
  db().getFirst<Record<string, unknown>>('SELECT * FROM option_facts WHERE option_id = ?', [optionId]);
const snapshot = async () => ({
  dilemmas: await db().getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db().getAll('SELECT * FROM option ORDER BY id'),
  facts: await db().getAll('SELECT * FROM option_facts ORDER BY option_id'),
});
const stackTitles = () =>
  screen.container
    .queryAll((node) => typeof node.props.title === 'string' && node.type === 'RNSScreenStackHeaderConfig')
    .map((node) => node.props.title as string);

/** Convex Canica Option without Signals. */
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
const CANICA_UI: [string, string][] = [
  ['reversibility', 'yes'],
  ['reversalCost', 'low'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'bounded'],
  ['lMaxMagnitude', 'low'],
  ['harmAccelerates', 'no'],
  ['upsideShape', 'open'],
  ['gainsFromVariability', 'yes'],
  ['addsComplexity', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'no'],
  ['reliesOnAdviceWithoutSkin', 'no'],
  ['locksIn', 'no'],
];

/** Evaluated Dilemma (Facts confirmed with the past Clock for every Option). */
async function seedEvaluated(language: 'es' | 'en', text: string, options: string[]) {
  const id = await createDraft(db(), PAST, {
    text,
    archetype: null,
    options,
    language,
    statusQuoLabel: language === 'es' ? SQ_ES : SQ_EN,
  });
  const loaded = (await loadEditableDilemma(db(), id))!;
  const all = [loaded.statusQuo!, ...loaded.options];
  await confirmFacts(db(), PAST, id, Object.fromEntries(all.map((o) => [o.id, canica()])) as AnswersByOptionId);
  return { id, own: loaded.options.map((o) => o.id), sq: loaded.statusQuo!.id };
}

async function start(language: 'es' | 'en' = 'es') {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
  if (language === 'en') await act(async () => applyLanguagePreference('en'));
}

async function openEditorFromEvaluation(id: number, editLabel: string) {
  await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
  await fireEvent.press(screen.getByRole('button', { name: editLabel }));
  await screen.findByTestId('draft-editor');
  await screen.findByTestId('edit-evaluated-note');
}

const dilemmaInput = () => screen.getByTestId('dilemma-text-input');

describe('editing an evaluated Dilemma (ES)', () => {
  it('scenario 1: edit text and remove an Option -> Facts form; Draft with facts_confirmed_at NULL; kept Facts kept, removed Facts gone', async () => {
    await start();
    const { id, own, sq } = await seedEvaluated('es', '¿Dejo mi empleo?', ['Emprender', 'Pedir excedencia']);
    const [a, b] = own;
    const factsA = await factsOf(a);
    const factsSq = await factsOf(sq);
    expect(await factsOf(b)).not.toBeNull();

    await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
    await screen.findByTestId('evaluation-screen');
    const edit = screen.getByRole('button', { name: 'Editar Dilema' });
    expect(edit.props.accessibilityHint).toBe(
      'Abre el texto y las Opciones de este Dilema; al guardar cambios vuelve a Borrador',
    );
    await fireEvent.press(edit);
    await screen.findByTestId('draft-editor');
    expect(screen).toHavePathname(`/dilemma/${id}`);

    // Evaluated mode: own title and note; no Facts or Discard cards.
    expect(await screen.findByText(/^Si guardas cambios, este Dilema vuelve a Borrador/)).toBeTruthy();
    expect(stackTitles()).toContain('Editar Dilema');
    expect(screen.queryByTestId('draft-facts')).toBeNull();
    expect(screen.queryByTestId('draft-discard')).toBeNull();
    expect(dilemmaInput().props.value).toBe('¿Dejo mi empleo?');
    expect(screen.getByTestId('option-input-2').props.value).toBe('Pedir excedencia');

    await fireEvent.changeText(dilemmaInput(), '¿Dejo mi empleo este año?');
    await fireEvent.press(screen.getByTestId('option-remove-2'));
    await fireEvent.press(screen.getByTestId('save-draft'));

    await waitFor(() => expect(screen).toHavePathname(`/facts/${id}`));
    await screen.findByTestId('facts-form');
    // A and the status quo are prefilled with their stored answers; nothing is confirmed.
    expect(screen.getByTestId(`fact-${a}-reversibility-yes`).props.accessibilityState).toMatchObject({ checked: true });

    expect(await dilemmaRow(id)).toMatchObject({
      text: '¿Dejo mi empleo este año?',
      status: 'draft',
      facts_confirmed_at: null,
    });
    expect((await db().getAll<{ id: number }>('SELECT id FROM option WHERE dilemma_id = ? ORDER BY position', [id])).map(
      (row) => row.id,
    )).toEqual([sq, a]);
    expect(await factsOf(a)).toEqual(factsA);
    expect(await factsOf(sq)).toEqual(factsSq);
    expect(await factsOf(b)).toBeNull();

    // The Facts form's back goes to Intake: listed under Drafts (Facts pending), not under Evaluated.
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByTestId(`draft-row-${id}`)).toBeTruthy();
    expect(screen.queryByTestId(`draft-facts-confirmed-${id}`)).toBeNull();
    expect(screen.queryByTestId(`evaluated-row-${id}`)).toBeNull();
  });

  it('scenario 3: saving without changes writes nothing and shows the Evaluation again', async () => {
    await start();
    const { id } = await seedEvaluated('es', '¿Dejo mi empleo?', ['Emprender']);
    const before = await snapshot();

    await openEditorFromEvaluation(id, 'Editar Dilema');
    await fireEvent.press(screen.getByTestId('save-draft'));

    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');
    expect(await snapshot()).toEqual(before);
  });

  it('scenario 4: crisis text in the edited Dilemma -> help resources; the edit is stored on device as a Draft', async () => {
    await start();
    const { id } = await seedEvaluated('es', '¿Dejo mi empleo?', ['Emprender']);

    await openEditorFromEvaluation(id, 'Editar Dilema');
    await fireEvent.changeText(dilemmaInput(), CRISIS_ES);
    await fireEvent.press(screen.getByTestId('save-draft'));

    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    await screen.findByTestId('crisis-resources');
    expect(await dilemmaRow(id)).toMatchObject({ text: CRISIS_ES, status: 'draft', facts_confirmed_at: null });
  });

  it('scenario 6: leaving with unsaved edits and confirming "Salir" keeps the Dilemma evaluated with its Evaluation', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id } = await seedEvaluated('es', '¿Dejo mi empleo?', ['Emprender']);
    const before = await snapshot();

    await openEditorFromEvaluation(id, 'Editar Dilema');
    await fireEvent.changeText(dilemmaInput(), 'Texto sin guardar');
    await act(async () => router.back());

    expect(alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Salir sin guardar?');
    await act(async () => buttons[1].onPress?.());

    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');
    expect(await snapshot()).toEqual(before);
    expect((await dilemmaRow(id))?.status).toBe('evaluated');
  });
});

describe('editing an evaluated Dilemma (EN)', () => {
  it('scenario 2: add an Option, reconfirm the Facts (kept ones prefilled) -> new Evaluation with the new Option', async () => {
    await start('en');
    const { id, own, sq } = await seedEvaluated('en', 'Should I quit my job?', ['Start a company']);
    const [a] = own;
    const oldConfirmedAt = (await dilemmaRow(id))!.facts_confirmed_at!;

    await openEditorFromEvaluation(id, 'Edit Dilemma');
    expect(stackTitles()).toContain('Edit Dilemma');
    expect(screen.getByText(/^If you save changes, this Dilemma goes back to Draft/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Add Option' }));
    await fireEvent.changeText(screen.getByTestId('option-input-2'), 'Take a sabbatical');
    await fireEvent.press(screen.getByTestId('save-draft'));

    await waitFor(() => expect(screen).toHavePathname(`/facts/${id}`));
    await screen.findByTestId('facts-form');
    const c = (await db().getFirst<{ id: number }>('SELECT id FROM option WHERE dilemma_id = ? AND position = 2', [id]))!.id;
    expect([a, sq]).not.toContain(c);
    expect(screen.getByTestId(`fact-${a}-reversibility-yes`).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId(`fact-${sq}-reversibility-yes`).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId(`fact-${c}-reversibility-yes`).props.accessibilityState).toMatchObject({ checked: false });

    for (const [field, key] of CANICA_UI) await fireEvent.press(screen.getByTestId(`fact-${c}-${field}-${key}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm Facts' }));

    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');
    expect(screen.getByTestId(`evaluation-option-${c}`)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Take a sabbatical' })).toBeTruthy();
    const row = await dilemmaRow(id);
    expect(row?.status).toBe('evaluated');
    expect(row?.facts_confirmed_at).toBeGreaterThan(oldConfirmedAt);
  });

  it('scenario 4 (EN): crisis text only in an Option is also scanned -> help resources', async () => {
    await start('en');
    const { id } = await seedEvaluated('en', 'Should I quit my job?', ['Start a company']);

    await openEditorFromEvaluation(id, 'Edit Dilemma');
    await fireEvent.changeText(screen.getByTestId('option-input-1'), CRISIS_EN);
    await fireEvent.press(screen.getByTestId('save-draft'));

    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    await screen.findByTestId('crisis-resources');
    expect(await dilemmaRow(id)).toMatchObject({ status: 'draft', facts_confirmed_at: null });
  });

  it('scenario 5: the Dilemma is discarded while the editor is open -> unavailable; nothing changes', async () => {
    await start('en');
    const { id } = await seedEvaluated('en', 'Should I quit my job?', ['Start a company']);

    await openEditorFromEvaluation(id, 'Edit Dilemma');
    await act(async () => discardDilemma(db(), PAST, id));
    const before = await snapshot();
    await fireEvent.changeText(dilemmaInput(), 'Changed meanwhile');
    await fireEvent.press(screen.getByTestId('save-draft'));

    expect(await screen.findByTestId('draft-unavailable')).toBeTruthy();
    expect(await snapshot()).toEqual(before);
    expect((await dilemmaRow(id))?.status).toBe('discarded');
  });
});
