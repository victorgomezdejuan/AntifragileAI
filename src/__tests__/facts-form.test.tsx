// facts-manual-form: the user fills in and confirms the Extracted Facts in a form (no network).
// evaluation-screen: confirming evaluates the Dilemma and opens its Evaluation (Intake -> Evaluation).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { createDilemmaRepository, createOptionRepository, getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadConfirmedFacts, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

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
  // Automatic coverage of offline mode: no step of the flow uses the network.
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  // No `jest.restoreAllMocks()`: it would also clear the global `openExpoSqliteDatabase` mock.
  spies.splice(0).forEach((instance) => instance.mockRestore());
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const count = async (table: string) => (await db().getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;
const confirmedAt = async (id: number) =>
  (await db().getFirst<{ facts_confirmed_at: number | null }>('SELECT facts_confirmed_at FROM dilemma WHERE id = ?', [id]))
    ?.facts_confirmed_at;
const stackTitles = () =>
  screen.container
    .queryAll((node) => typeof node.props.title === 'string' && node.type === 'RNSScreenStackHeaderConfig')
    .map((node) => node.props.title as string);

const pick = (optionId: number, field: string, key: string) => screen.getByTestId(`fact-${optionId}-${field}-${key}`);
const answer = (optionId: number, field: string, key: string) => fireEvent.press(pick(optionId, field, key));
const confirmButton = () => screen.getByRole('button', { name: 'Confirmar Hechos' });

/** The 8 base questions with answers that do not open conditionals (some with "No lo sé"). */
const BASE: [string, string][] = [
  ['reversibility', 'no'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'unbounded'],
  ['upsideShape', 'unknown'],
  ['addsComplexity', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'unknown'],
  ['reliesOnAdviceWithoutSkin', 'no'],
  ['locksIn', 'no'],
];

/** The status quo is optional: its questions appear when the user adds it to the comparison. */
const compareStatusQuo = () => fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));

async function answerBase(optionId: number, skip: string[] = []) {
  for (const [field, key] of BASE) {
    if (!skip.includes(field)) await answer(optionId, field, key);
  }
}

async function seed(options: string[] = ['Mudarme a Lisboa']) {
  const id = await createDraft(db(), PAST, {
    text: '¿Acepto la oferta de Lisboa?',
    archetype: null,
    options,
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options.map((o) => o.id), sq: draft.statusQuo!.id };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openEditor(id: number) {
  await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
  await screen.findByTestId('draft-editor');
}

async function openFactsFromEditor(id: number, label = 'Completar Hechos') {
  await openEditor(id);
  await fireEvent.press(screen.getByRole('button', { name: label }));
  expect(screen).toHavePathname(`/facts/${id}`);
  await screen.findByTestId('facts-form');
}

/**
 * Draft with confirmed Facts and `status = 'draft'`: since `evaluation-screen`, confirming moves to
 * `evaluated`, so this state only exists in legacy data (D9); it is simulated by returning the
 * Dilemma to `draft` after confirming.
 */
async function legacyConfirmed(id: number, answers: Record<number, OptionFactsAnswers>) {
  await confirmFacts(db(), PAST, id, answers);
  await db().run("UPDATE dilemma SET status = 'draft' WHERE id = ?", [id]);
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

describe('Facts form', () => {
  it('scenario 1: completes and confirms the Facts; opens the Evaluation and the Dilemma appears under "Evaluados"', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openEditor(id);
    expect(screen.getByText('Pendientes de confirmar')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    expect(screen).toHavePathname(`/facts/${id}`);
    await screen.findByTestId('facts-form');
    expect(stackTitles()).toContain('Hechos');

    // Only the user's Option is asked about; the status quo joins on demand, with its chip.
    expect(screen.getAllByText('Mudarme a Lisboa').length).toBeGreaterThan(0);
    expect(screen.queryByText(SQ_ES)).toBeNull();
    expect(screen.getByTestId('facts-progress').props.children).toBe('0/9 respuestas');
    await compareStatusQuo();
    expect(screen.getAllByText(SQ_ES).length).toBeGreaterThan(0);
    expect(screen.getAllByText('STATU QUO').length).toBeGreaterThan(0);
    expect(screen.getByTestId('facts-progress').props.children).toBe('0/18 respuestas');

    await answerBase(own[0]);
    await fireEvent.changeText(screen.getByTestId(`fact-${own[0]}-lMaxText`), 'Perder la plaza actual');
    await answerBase(sq);
    expect(screen.getByTestId('facts-progress').props.children).toBe('18/18 respuestas');
    expect(pick(own[0], 'affectsOthers', 'unknown')).toBeChecked();

    const before = Date.now();
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    const after = Date.now();
    expect(await screen.findByTestId('evaluation-screen')).toBeTruthy();

    expect(await count('option_facts')).toBe(2);
    const dilemma = await db().getFirst<{ status: string; facts_confirmed_at: number; updated_at: number }>(
      'SELECT status, facts_confirmed_at, updated_at FROM dilemma WHERE id = ?',
      [id],
    );
    expect(dilemma?.status).toBe('evaluated');
    expect(dilemma?.facts_confirmed_at).toBeGreaterThanOrEqual(before);
    expect(dilemma?.facts_confirmed_at).toBeLessThanOrEqual(after);
    expect(dilemma?.updated_at).toBe(dilemma?.facts_confirmed_at);

    const facts = await loadConfirmedFacts(db(), id);
    expect(facts?.confirmedByUser).toBe(true);
    expect(facts?.options.map((o) => [o.optionId, o.isStatusQuo, o.upside.shape, o.affectsOthers])).toEqual([
      [own[0], false, null, null],
      [sq, true, null, null],
    ]);
    expect(facts?.options[0].lMax.text).toBe('Perder la plaza actual');

    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByTestId(`evaluated-row-${id}`)).toBeTruthy();
    expect(screen.queryByTestId(`draft-row-${id}`)).toBeNull();
  });

  it('cannot confirm with empty required fields (scenario 2, component test from the verification)', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openFactsFromEditor(id);

    await compareStatusQuo();
    // Everything empty: accessible summary error, every pending question marked and nothing written.
    await fireEvent.press(confirmButton());
    const error = screen.getByTestId('facts-error');
    expect(error.props.children).toBe('Faltan 18 respuestas. Responde las preguntas marcadas (puedes elegir "No lo sé").');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(error.props.accessibilityRole).toBe('alert');
    for (const optionId of [own[0], sq]) {
      for (const [field] of BASE) {
        expect(screen.getByTestId(`fact-${optionId}-${field}-missing`)).toBeTruthy();
      }
    }
    expect(screen.getAllByText('Responde esta pregunta.')).toHaveLength(18);
    expect(screen).toHavePathname(`/facts/${id}`);
    expect(await count('option_facts')).toBe(0);
    expect(await confirmedAt(id)).toBeNull();

    // All but one question: still blocks and only that one stays marked.
    await answerBase(own[0]);
    await answerBase(sq, ['affectsOthers']);
    await fireEvent.press(confirmButton());
    expect(screen.getByTestId('facts-error').props.children).toBe(
      'Falta 1 respuesta. Responde la pregunta marcada (puedes elegir "No lo sé").',
    );
    expect(screen.getAllByText('Responde esta pregunta.')).toHaveLength(1);
    expect(screen.getByTestId(`fact-${sq}-affectsOthers-missing`)).toBeTruthy();
    expect(await count('option_facts')).toBe(0);
    expect(await confirmedAt(id)).toBeNull();

    // Answering the last one confirms.
    await answer(sq, 'affectsOthers', 'unknown');
    expect(screen.queryByTestId('facts-error')).toBeNull();
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await count('option_facts')).toBe(2);
    expect(await confirmedAt(id)).not.toBeNull();
  });

  it('scenario 3: conditional questions appear only when they apply; hidden ones do not block and are saved as NULL', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openFactsFromEditor(id);
    const o = own[0];
    const shown = (field: string) => screen.queryByTestId(`fact-${o}-${field}`) !== null;

    expect([shown('reversalCost'), shown('lMaxMagnitude'), shown('subtractiveAlternativeExists')]).toEqual([false, false, false]);
    expect([shown('longStandingAlternativeExists'), shown('ruinDomains')]).toEqual([false, false]);

    await answer(o, 'reversibility', 'yes');
    expect(shown('reversalCost')).toBe(true);
    await answer(o, 'reversalCost', 'high');
    await answer(o, 'reversibility', 'no');
    expect(shown('reversalCost')).toBe(false);

    await answer(o, 'lMaxBoundedness', 'bounded');
    expect(shown('lMaxMagnitude')).toBe(true);
    await answer(o, 'lMaxBoundedness', 'unknown');
    expect(shown('lMaxMagnitude')).toBe(true);
    await answer(o, 'lMaxMagnitude', 'low');
    await answer(o, 'lMaxBoundedness', 'unbounded');
    expect(shown('lMaxMagnitude')).toBe(false);

    await answer(o, 'addsComplexity', 'yes');
    expect(shown('subtractiveAlternativeExists')).toBe(true);
    await answer(o, 'addsComplexity', 'no');
    expect(shown('subtractiveAlternativeExists')).toBe(false);

    await answer(o, 'reliesOnUntestedNovelty', 'unknown');
    expect(shown('longStandingAlternativeExists')).toBe(true);
    await answer(o, 'longStandingAlternativeExists', 'yes');

    await answer(o, 'ruinRisk', 'yes');
    expect(shown('ruinDomains')).toBe(true);
    const finances = pick(o, 'ruinDomains', 'finances');
    expect(finances.props.accessibilityRole).toBe('checkbox');
    await fireEvent.press(finances);
    expect(pick(o, 'ruinDomains', 'finances')).toBeChecked();

    await answerBase(o, ['reversibility', 'ruinRisk', 'lMaxBoundedness', 'addsComplexity', 'reliesOnUntestedNovelty']);
    await compareStatusQuo();
    await answerBase(sq);
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));

    expect(
      await db().getFirst(
        `SELECT reversibility, reversal_cost, ruin_risk, ruin_domains_json, l_max_boundedness, l_max_magnitude,
                adds_complexity, subtractive_alternative_exists, relies_on_untested_novelty,
                long_standing_alternative_exists FROM option_facts WHERE option_id = ?`,
        [o],
      ),
    ).toEqual({
      reversibility: 'no',
      reversal_cost: null,
      ruin_risk: 1,
      ruin_domains_json: '["finances"]',
      l_max_boundedness: 'unbounded',
      l_max_magnitude: null,
      adds_complexity: 0,
      subtractive_alternative_exists: null,
      relies_on_untested_novelty: null,
      long_standing_alternative_exists: 1,
    });
  });

  it('guided-dilemma-flow: the user Options alone are enough; the status quo is left out of the Facts and the Engine', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openFactsFromEditor(id);
    await answerBase(own[0]);
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await db().getAll('SELECT option_id FROM option_facts')).toEqual([{ option_id: own[0] }]);
    expect((await loadConfirmedFacts(db(), id))?.options.map((o) => o.optionId)).toEqual([own[0]]);

    // Adding it and taking it out again removes its row.
    await confirmFacts(db(), PAST, id, { [own[0]]: full(), [sq]: full() });
    expect(await count('option_facts')).toBe(2);
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-form');
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar de la comparación' }));
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await db().getAll('SELECT option_id FROM option_facts')).toEqual([{ option_id: own[0] }]);
  });

  it('guided-dilemma-flow: one step per theme; confirming with gaps opens the first step with a pending question', async () => {
    await start();
    const { id, own } = await seed();
    await openFactsFromEditor(id);
    const title = () => screen.getByTestId('facts-steps-title').props.children;
    // The first step says how the analysis went; then the questions of the Option.
    expect(title()).toBe('Análisis');
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));
    expect(title()).toBe('La marcha atrás');
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));
    expect(title()).toBe('Riesgo de Ruina');
    await fireEvent.press(screen.getByRole('button', { name: 'Anterior' }));
    expect(title()).toBe('La marcha atrás');

    await answerBase(own[0], ['locksIn']);
    await fireEvent.press(confirmButton());
    expect(title()).toBe('Margen para cambiar');
    expect(screen.getByTestId(`fact-${own[0]}-locksIn-missing`)).toBeTruthy();
    // With the last answer it offers going straight to the summary.
    expect(screen.queryByRole('button', { name: 'Ir al resumen' })).toBeNull();
    await answer(own[0], 'locksIn', 'no');
    await fireEvent.press(screen.getByRole('button', { name: 'Ir al resumen' }));
    expect(title()).toBe('Resumen');
  });

  it('scenario 4: reopening shows the answers (including "No lo sé") and changing one updates it', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own[0]]: full({ affectsOthers: 'unknown' }), [sq]: full() });

    // An evaluated Dilemma reopens its Facts directly (from "Corregir Hechos").
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-form');
    expect(pick(own[0], 'affectsOthers', 'unknown')).toBeChecked();
    expect(pick(own[0], 'reversibility', 'no')).toBeChecked();
    expect(pick(sq, 'affectsOthers', 'no')).toBeChecked();
    expect(screen.getByTestId('facts-progress').props.children).toBe('18/18 respuestas');

    await answer(own[0], 'affectsOthers', 'yes');
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await db().getFirst('SELECT affects_others FROM option_facts WHERE option_id = ?', [own[0]])).toEqual({
      affects_others: 1,
    });
  });

  it('scenario 5 (Q8): renaming an Option keeps its Facts but forces reconfirmation; with unsaved changes the Facts button saves first', async () => {
    await start();
    const { id, own, sq } = await seed();
    await legacyConfirmed(id, { [own[0]]: full({ affectsOthers: true }), [sq]: full() });

    await openEditor(id);
    expect(screen.getByText('Hechos confirmados')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Opción 1'), 'Mudarme a Oporto');
    // With unsaved changes the Facts button saves them first: the Facts are pending again.
    expect(screen.queryByRole('button', { name: 'Revisar Hechos' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    await waitFor(() => expect(screen).toHavePathname(`/facts/${id}`));

    const draft = await loadDraft(db(), id);
    expect(draft?.options.map((o) => [o.id, o.description])).toEqual([[own[0], 'Mudarme a Oporto']]);
    expect(await confirmedAt(id)).toBeNull();
    expect(await count('option_facts')).toBe(2);

    // Back returns to the saved Draft, not to a blank form.
    await act(async () => router.back());
    expect(screen).toHavePathname(`/dilemma/${id}`);
    expect(await screen.findByText('Pendientes de confirmar')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    await screen.findByTestId('facts-form');
    expect(screen.getAllByText('Mudarme a Oporto').length).toBeGreaterThan(0);
    expect(pick(own[0], 'affectsOthers', 'yes')).toBeChecked();
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await confirmedAt(id)).not.toBeNull();
  });

  it('scenario 6 (Q8): removing an Option deletes its Facts; the new one appears unanswered and blocks', async () => {
    await start();
    const { id, own, sq } = await seed(['A', 'B']);
    await legacyConfirmed(id, { [own[0]]: full(), [own[1]]: full({ affectsOthers: true }), [sq]: full() });

    await openEditor(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar Opción 1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Opción' }));
    await fireEvent.changeText(screen.getByLabelText('Opción 2'), 'C');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar borrador' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    const draft = (await loadDraft(db(), id))!;
    const added = draft.options[1].id;
    expect(draft.options.map((o) => o.id)).toEqual([own[1], added]);
    expect(await db().getAll('SELECT option_id FROM option_facts ORDER BY option_id')).toEqual([
      { option_id: sq },
      { option_id: own[1] },
    ]);

    await openFactsFromEditor(id);
    expect(pick(own[1], 'affectsOthers', 'yes')).toBeChecked();
    expect(screen.getByTestId('facts-progress').props.children).toBe('18/27 respuestas');
    await fireEvent.press(confirmButton());
    expect(screen.getByTestId(`fact-${added}-reversibility-missing`)).toBeTruthy();
    expect(screen.queryByTestId(`fact-${own[1]}-reversibility-missing`)).toBeNull();
    expect(await confirmedAt(id)).toBeNull();

    await answerBase(added);
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    expect(await count('option_facts')).toBe(3);
  });

  it('scenario 7: without own Options shows the notice and "Volver al borrador"; cannot confirm', async () => {
    await start();
    const { id } = await seed([]);
    await openEditor(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    expect(screen).toHavePathname(`/facts/${id}`);
    expect(await screen.findByTestId('facts-needs-options')).toBeTruthy();
    expect(
      screen.getByText(
        'Añade al menos una Opción propia al borrador antes de completar los Hechos. Mantener la situación actual ya está incluido.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirmar Hechos' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver al borrador' }));
    expect(screen).toHavePathname(`/dilemma/${id}`);
    expect(await count('option_facts')).toBe(0);
  });

  it.each(['discarded', 'committed'] as const)(
    'scenario 8: a %s Dilemma does not allow editing Facts (unavailable state)',
    async (status) => {
      await start();
      const dilemma = await createDilemmaRepository(db(), PAST).create({ text: 'x', language: 'es', status });
      await createOptionRepository(db(), PAST).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });

      await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(dilemma.id) } }));
      expect(await screen.findByRole('header', { name: 'Los Hechos de este Dilema no se pueden editar' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Confirmar Hechos' })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
      expect(screen).toHavePathname('/');
      expect(await count('option_facts')).toBe(0);
    },
  );

  it.each(['abc', '0', '-1', '999'])('a /facts/%s route shows the unavailable state', async (id) => {
    await renderRouter('./app', { initialUrl: `/facts/${id}` });
    expect(await screen.findByRole('header', { name: 'Los Hechos de este Dilema no se pueden editar' })).toBeTruthy();
  });

  it('scenario 9: leaving with unconfirmed answers asks for confirmation; "Salir" writes nothing', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seed();
    await openFactsFromEditor(id);

    // Without changes it leaves without a dialog.
    await act(async () => router.back());
    expect(screen).toHavePathname(`/dilemma/${id}`);
    expect(alert).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    await screen.findByTestId('facts-form');
    await answer(own[0], 'reversibility', 'yes');
    await act(async () => router.back());
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Salir sin guardar?');
    expect(screen).toHavePathname(`/facts/${id}`);
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname(`/dilemma/${id}`));
    expect(await count('option_facts')).toBe(0);
    expect(await confirmedAt(id)).toBeNull();
  });

  it('scenario 10: without an accepted disclaimer /facts/1 redirects to /onboarding', async () => {
    await AsyncStorage.clear();
    await renderRouter('./app', { initialUrl: '/facts/1' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(screen.queryByTestId('facts-form')).toBeNull();
  });

  it('scenario 10: in English all form texts are in English and the Options are not translated', async () => {
    await start();
    const { id, own } = await seed();
    await act(async () => applyLanguagePreference('en'));
    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-form');

    expect(stackTitles()).toContain('Facts');
    expect(screen.getByRole('button', { name: 'Confirm Facts' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Compare it too' }));
    expect(screen.getAllByText('Can it be undone if it goes wrong?')).toHaveLength(2);
    expect(screen.getAllByText("I don't know").length).toBeGreaterThan(0);
    expect(screen.getAllByText('STATUS QUO').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Mudarme a Lisboa').length).toBeGreaterThan(0);
    expect(screen.getAllByText(SQ_ES).length).toBeGreaterThan(0);
    expect(screen.queryByText('Confirmar Hechos')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm Facts' }));
    expect(screen.getByTestId('facts-error').props.children).toBe(
      '18 answers are missing. Answer the marked questions (you can choose "I don\'t know").',
    );
    expect(pick(own[0], 'reversibility', 'partial')).toBeTruthy();
    expect(screen.getAllByText('Partly').length).toBe(2);
  });

  it('privacy: the flow writes no content to console.*, AsyncStorage or the route, and does not use the network', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'PRIVATE-CONTENT-456';
    await start();
    const { id, own, sq } = await seed([`${secret} option`]);
    await openFactsFromEditor(id);
    await fireEvent.changeText(screen.getByTestId(`fact-${own[0]}-upsideText`), `${secret} upside`);
    await answerBase(own[0]);
    await compareStatusQuo();
    await answerBase(sq);
    await fireEvent.press(confirmButton());
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
