// dilemma-discard: the user discards a Draft from its editor (or an Evaluated one from its Evaluation) and deletes discarded ones from Intake.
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
  FACT_FIELDS,
  loadFactsForm,
  type AnswersByOptionId,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
const SECRET = 'PRIVATE-CONTENT-DISCARD';

const originalFetch = global.fetch;
const fetchMock = jest.fn();

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

const spies: jest.SpyInstance[] = [];
const spy = <T extends jest.SpyInstance>(instance: T): T => {
  spies.push(instance);
  return instance;
};

afterEach(() => {
  // No `jest.restoreAllMocks()`: it would also clear the global `openExpoSqliteDatabase` mock.
  spies.splice(0).forEach((instance) => instance.mockRestore());
  global.fetch = originalFetch;
});

const db = () => getDatabase();
const rowsOf = async (dilemmaId: number) => ({
  dilemma: (await db().getAll('SELECT id FROM dilemma WHERE id = ?', [dilemmaId])).length,
  option: (await db().getAll('SELECT id FROM option WHERE dilemma_id = ?', [dilemmaId])).length,
  facts: (
    await db().getAll('SELECT f.option_id FROM option_facts f JOIN option o ON o.id = f.option_id WHERE o.dilemma_id = ?', [
      dilemmaId,
    ])
  ).length,
});
const snapshot = async () => ({
  dilemmas: await db().getAll('SELECT * FROM dilemma ORDER BY id'),
  options: await db().getAll('SELECT * FROM option ORDER BY id'),
  facts: await db().getAll('SELECT * FROM option_facts ORDER BY option_id'),
});

const seedDraft = (text = '¿Acepto la oferta de Lisboa?') =>
  createDraft(db(), PAST, { text, archetype: null, options: ['Mudarme a Lisboa'], language: 'es', statusQuoLabel: SQ_ES });

async function confirmAllUnknown(id: number) {
  const form = await loadFactsForm(db(), id);
  const answers: Record<number, OptionFactsAnswers> = {};
  for (const { option } of form!.options) {
    answers[option.id] = {
      ...emptyAnswers(),
      ...Object.fromEntries(FACT_FIELDS.map((field) => [field, 'unknown'])),
    } as OptionFactsAnswers;
  }
  await confirmFacts(db(), PAST, id, answers as AnswersByOptionId);
}

/** Opens Intake and seeds Dilemmas once the database is ready. */
async function start(seed: () => Promise<void> = async () => undefined) {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('draft-list');
  await act(async () => seed());
  // Refocusing Intake refreshes the lists with the seeded data.
  await act(async () => router.navigate('/active'));
  await act(async () => router.navigate('/'));
}

async function openDraft(id: number) {
  await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
  await screen.findByTestId('draft-editor');
}

const discardButton = () => screen.getByRole('button', { name: 'Descartar Dilema' });

describe('discarding and deleting a Dilemma', () => {
  it('scenario 1: discarding a Draft removes it from Drafts and shows it in Discarded; the database keeps the content', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    // Without confirming Facts: confirming them evaluates the Dilemma (`evaluation-screen`) and it stops being a Draft.
    await start(async () => {
      id = await seedDraft();
    });
    // With no discarded Dilemmas, the section is not shown.
    expect(await screen.findByRole('button', { name: 'Abrir borrador: ¿Acepto la oferta de Lisboa?' })).toBeTruthy();
    expect(screen.queryByTestId('discarded-list')).toBeNull();
    const before = await snapshot();

    await openDraft(id);
    expect(screen.getByTestId('draft-discard')).toBeTruthy();
    const startedAt = Date.now();
    await fireEvent.press(discardButton());

    expect(alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Descartar este Dilema?');
    expect(body).toBe(
      'Dejará de estar entre tus Borradores y no podrás volver a editarlo. Los cambios sin guardar se perderán. Después podrás borrarlo desde la pestaña Dilemas.',
    );
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Descartar', 'destructive'],
    ]);
    // Without confirming nothing has been written.
    expect(await snapshot()).toEqual(before);

    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    const finishedAt = Date.now();

    expect(await screen.findByTestId('discarded-list')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Descartados' })).toBeTruthy();
    expect(screen.getByTestId(`discarded-row-${id}`)).toBeTruthy();
    expect(screen.getByText('DESCARTADO')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Abrir borrador:/ })).toBeNull();
    expect(screen.getByTestId('drafts-empty')).toBeTruthy();
    expect(alert).toHaveBeenCalledTimes(1);

    const after = await snapshot();
    const [dilemma] = after.dilemmas as Record<string, number | string | null>[];
    const [dilemmaBefore] = before.dilemmas as Record<string, number | string | null>[];
    expect(dilemma).toEqual({ ...dilemmaBefore, status: 'discarded', updated_at: dilemma.updated_at });
    expect(dilemma.updated_at as number).toBeGreaterThanOrEqual(startedAt);
    expect(dilemma.updated_at as number).toBeLessThanOrEqual(finishedAt);
    expect(after.options).toEqual(before.options);
    expect(after.facts).toEqual(before.facts);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('scenario 2: "Cancelar" leaves the editor open and the database unchanged', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    await start(async () => {
      id = await seedDraft();
    });
    const before = await snapshot();
    await openDraft(id);
    await fireEvent.press(discardButton());
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    // "Cancelar" (cancel style) has no action.
    expect(buttons[0].onPress).toBeUndefined();
    expect(screen).toHavePathname(`/dilemma/${id}`);
    expect(screen.getByTestId('draft-editor')).toBeTruthy();
    expect(await snapshot()).toEqual(before);
  });

  it('scenario 5: with unsaved changes, discarding shows a single dialog and does not persist the text', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    await start(async () => {
      id = await seedDraft();
    });
    await openDraft(id);
    await fireEvent.changeText(screen.getByLabelText('Tu Dilema'), 'Unsaved text');
    await fireEvent.press(discardButton());
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Descartar este Dilema?');

    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    // "¿Salir sin guardar?" never appears.
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls.map(([t]) => t)).not.toContain('¿Salir sin guardar?');
    expect(await db().getFirst('SELECT text, status FROM dilemma WHERE id = ?', [id])).toEqual({
      text: '¿Acepto la oferta de Lisboa?',
      status: 'discarded',
    });
    expect(await screen.findByTestId(`discarded-row-${id}`)).toBeTruthy();
  });

  it('the editor of a new Dilemma does not offer discarding', async () => {
    await start();
    await fireEvent.press(screen.getByRole('button', { name: 'Plantear un Dilema' }));
    await screen.findByTestId('draft-editor');
    expect(screen.queryByTestId('draft-discard')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Descartar Dilema' })).toBeNull();
  });

  it('scenario 6: deleting a discarded Dilemma removes the Dilemma, Options and Facts; "Cancelar" does not delete; the section disappears', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    let other = 0;
    await start(async () => {
      id = await seedDraft('Descartado con Hechos');
      await confirmAllUnknown(id);
      await discardDilemma(db(), PAST, id);
      other = await seedDraft('Sigue en borrador');
    });
    expect(await screen.findByTestId(`discarded-row-${id}`)).toBeTruthy();
    expect(await rowsOf(id)).toEqual({ dilemma: 1, option: 2, facts: 2 });
    const otherBefore = await rowsOf(other);

    const deleteButton = screen.getByRole('button', { name: 'Borrar Dilema descartado: Descartado con Hechos' });
    await fireEvent.press(deleteButton);
    expect(alert).toHaveBeenCalledTimes(1);
    let [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Borrar este Dilema?');
    expect(body).toBe('Se borrará de este dispositivo con sus Opciones y Hechos. No se puede deshacer.');
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Borrar', 'destructive'],
    ]);
    // "Cancelar" deletes nothing.
    expect(buttons[0].onPress).toBeUndefined();
    expect(await rowsOf(id)).toEqual({ dilemma: 1, option: 2, facts: 2 });

    await fireEvent.press(deleteButton);
    [title, body, buttons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());

    await waitFor(() => expect(screen.queryByTestId('discarded-list')).toBeNull());
    expect(screen.queryByTestId(`discarded-row-${id}`)).toBeNull();
    expect(await rowsOf(id)).toEqual({ dilemma: 0, option: 0, facts: 0 });
    expect(await rowsOf(other)).toEqual(otherBefore);
    expect(screen.getByRole('button', { name: 'Abrir borrador: Sigue en borrador' })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('scenario 6 (bis): with two discarded Dilemmas, deleting one keeps the other and the section', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let a = 0;
    let b = 0;
    await start(async () => {
      a = await seedDraft('A');
      b = await seedDraft('B');
      await discardDilemma(db(), PAST, a);
      await discardDilemma(db(), PAST, b);
    });
    await screen.findByTestId(`discarded-row-${a}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar Dilema descartado: A' }));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen.queryByTestId(`discarded-row-${a}`)).toBeNull());
    expect(screen.getByTestId('discarded-list')).toBeTruthy();
    expect(screen.getByTestId(`discarded-row-${b}`)).toBeTruthy();
  });

  it('scenario 8: after discarding, /dilemma/<id> and /facts/<id> show the unavailable state', async () => {
    let id = 0;
    await start(async () => {
      id = await seedDraft();
      await discardDilemma(db(), PAST, id);
    });
    await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
    expect(await screen.findByRole('header', { name: 'Este Dilema ya no está disponible' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Descartar Dilema' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Dilemas' }));
    expect(screen).toHavePathname('/');

    await act(async () => router.push({ pathname: '/facts/[id]', params: { id: String(id) } }));
    expect(await screen.findByRole('header', { name: 'Los Hechos de este Dilema no se pueden editar' })).toBeTruthy();
  });

  it('if the Dilemma stops being discardable while the editor is open, shows unavailable', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    await start(async () => {
      id = await seedDraft();
    });
    await openDraft(id);
    // Another path discards it before confirming.
    await discardDilemma(db(), PAST, id);
    await fireEvent.press(discardButton());
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    expect(await screen.findByRole('header', { name: 'Este Dilema ya no está disponible' })).toBeTruthy();
  });

  it('scenario 9: in English the new copy is in English and the content is not translated', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    let discarded = 0;
    await start(async () => {
      id = await seedDraft('Texto en español');
      discarded = await seedDraft('Ya descartado');
      await discardDilemma(db(), PAST, discarded);
      await applyLanguagePreference('en');
    });
    expect(await screen.findByRole('header', { name: 'Discarded' })).toBeTruthy();
    expect(screen.getByText('DISCARDED')).toBeTruthy();
    expect(screen.getByText('Ya descartado')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete discarded Dilemma: Ya descartado' }));
    let [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect([title, body, buttons.map((b) => b.text)]).toEqual([
      'Delete this Dilemma?',
      'It will be deleted from this device with its Options and Facts. This cannot be undone.',
      ['Cancel', 'Delete'],
    ]);

    await openDraft(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Discard Dilemma' }));
    [title, body, buttons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    expect([title, body, buttons.map((b) => b.text)]).toEqual([
      'Discard this Dilemma?',
      "It will leave your Drafts and you won't be able to edit it again. Unsaved changes will be lost. You can delete it later from Intake.",
      ['Cancel', 'Discard'],
    ]);
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByText('Texto en español')).toBeTruthy();
    expect(screen.getAllByText('DISCARDED')).toHaveLength(2);
  });

  it('privacy: discarding and deleting through the UI writes no content to console.*, AsyncStorage or the network', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    let id = 0;
    await start(async () => {
      id = await seedDraft(SECRET);
    });
    await openDraft(id);
    await fireEvent.press(discardButton());
    await act(async () => (alert.mock.calls[0][2] as AlertButton[])[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    await fireEvent.press(await screen.findByRole('button', { name: `Borrar Dilema descartado: ${SECRET}` }));
    await act(async () => (alert.mock.calls[1][2] as AlertButton[])[1].onPress?.());
    await waitFor(() => expect(screen.queryByTestId('discarded-list')).toBeNull());
    expect(screen).toHavePathname('/');

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(SECRET))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(SECRET))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await rowsOf(id)).toEqual({ dilemma: 0, option: 0, facts: 0 });
  });
});

// Integration with `evaluation-screen`: confirming Facts leaves the Dilemma `evaluated`, so
// discarding an Evaluated one is offered from its Evaluation (`/evaluation/<id>`).
describe('discarding an Evaluated Dilemma from its Evaluation', () => {
  async function openEvaluation(id: number, name: string) {
    await fireEvent.press(await screen.findByRole('button', { name }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');
  }

  it('discarding removes it from Evaluated and shows it in Discarded; Facts stay intact; "Cancelar" does not write', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    await start(async () => {
      id = await seedDraft();
      await confirmAllUnknown(id);
    });
    expect(await screen.findByTestId('evaluated-list')).toBeTruthy();
    expect(screen.queryByTestId('discarded-list')).toBeNull();
    const before = await snapshot();
    expect((await rowsOf(id)).facts).toBe(2);

    await openEvaluation(id, 'Abrir Evaluación: ¿Acepto la oferta de Lisboa?');
    expect(screen.getByTestId('evaluation-discard-dilemma')).toBeTruthy();

    // "Cancelar": the dialog closes without writing anything and the Evaluation stays open.
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar Dilema' }));
    expect(alert).toHaveBeenCalledTimes(1);
    let [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Descartar este Dilema?');
    expect(body).toBe(
      'Dejará de estar entre tus Evaluados y no podrás volver a corregir sus Hechos. Después podrás borrarlo desde la pestaña Dilemas.',
    );
    expect(body).not.toMatch(/Borradores/);
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Descartar', 'destructive'],
    ]);
    await act(async () => buttons[0].onPress?.());
    expect(screen).toHavePathname(`/evaluation/${id}`);
    expect(await snapshot()).toEqual(before);

    // "Descartar": returns to Intake; the Dilemma moves from Evaluated to Discarded.
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar Dilema' }));
    [title, body, buttons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));

    expect(await screen.findByTestId('discarded-list')).toBeTruthy();
    expect(screen.getByTestId(`discarded-row-${id}`)).toBeTruthy();
    expect(screen.queryByTestId('evaluated-list')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Abrir Evaluación:/ })).toBeNull();

    const after = await snapshot();
    const [dilemma] = after.dilemmas as Record<string, number | string | null>[];
    const [dilemmaBefore] = before.dilemmas as Record<string, number | string | null>[];
    expect(dilemmaBefore.status).toBe('evaluated');
    expect(dilemma).toEqual({ ...dilemmaBefore, status: 'discarded', updated_at: dilemma.updated_at });
    expect(after.options).toEqual(before.options);
    expect(after.facts).toEqual(before.facts);
    expect(await rowsOf(id)).toEqual({ dilemma: 1, option: 2, facts: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('if the Dilemma stops being discardable with the Evaluation open, shows unavailable', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    await start(async () => {
      id = await seedDraft();
      await confirmAllUnknown(id);
    });
    await openEvaluation(id, 'Abrir Evaluación: ¿Acepto la oferta de Lisboa?');
    await discardDilemma(db(), PAST, id);
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar Dilema' }));
    await act(async () => (alert.mock.calls[0][2] as AlertButton[])[1].onPress?.());
    expect(await screen.findByTestId('evaluation-unavailable')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('in English the button and the dialog are in English', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    let id = 0;
    await start(async () => {
      id = await seedDraft('Texto en español');
      await confirmAllUnknown(id);
      await applyLanguagePreference('en');
    });
    await openEvaluation(id, 'Open Evaluation: Texto en español');
    await fireEvent.press(screen.getByRole('button', { name: 'Discard Dilemma' }));
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect([title, body, buttons.map((b) => b.text)]).toEqual([
      'Discard this Dilemma?',
      "It will leave your Evaluated list and you won't be able to correct its Facts again. You can delete it later from Intake.",
      ['Cancel', 'Discard'],
    ]);
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByRole('header', { name: 'Discarded' })).toBeTruthy();
    expect(screen.getByText('Texto en español')).toBeTruthy();
    expect(screen.queryByTestId('evaluated-list')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
