// dilemma-draft-capture: the user raises a Dilemma and it is saved as a Draft.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Alert, type AlertButton } from 'react-native';

import { createDilemmaRepository, getDatabase, resetDatabaseForTests } from '@/db';
import { openExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { applyLanguagePreference, i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { createDraft } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const SQ_EN = 'Do nothing / keep things as they are';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

let tmpDir: string | null = null;

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
});

const spies: jest.SpyInstance[] = [];
const spy = <T extends jest.SpyInstance>(instance: T): T => {
  spies.push(instance);
  return instance;
};

afterEach(() => {
  // No `jest.restoreAllMocks()`: it would also clear the global `openExpoSqliteDatabase` mock.
  spies.splice(0).forEach((instance) => instance.mockRestore());
  if (tmpDir) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = null;
  }
});

const count = async (table: string) =>
  (await getDatabase().getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n;

const dilemmaInput = () => screen.getByLabelText('Tu Dilema');
const optionInput = (n: number) => screen.getByLabelText(`Opción ${n}`);
const saveButton = () => screen.getByRole('button', { name: 'Guardar borrador' });
// Title of the native Stack header (rendered as the `title` prop of the header config).
const stackTitles = () =>
  screen.container
    .queryAll((node) => typeof node.props.title === 'string' && node.type === 'RNSScreenStackHeaderConfig')
    .map((node) => node.props.title as string);

async function openNewEditor() {
  await renderRouter('./app', { initialUrl: '/' });
  expect(await screen.findByText('Aún no tienes borradores. Plantea tu primer Dilema.')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Plantear un Dilema' }));
  expect(screen).toHavePathname('/dilemma/new');
  expect(stackTitles()).toContain('Nuevo Dilema');
}

/** Fills in and saves a Draft with the `career` archetype and 2 Options (scenario 1). */
async function createDraftThroughUi(text = '¿Acepto la oferta de Lisboa?') {
  await fireEvent.changeText(dilemmaInput(), text);
  await fireEvent.press(screen.getByRole('radio', { name: 'Carrera' }));
  await fireEvent.changeText(optionInput(1), 'Mudarme a Lisboa');
  await fireEvent.press(screen.getByRole('button', { name: 'Añadir Opción' }));
  await fireEvent.changeText(optionInput(2), 'Negociar teletrabajo');
  await fireEvent.press(saveButton());
  await waitFor(() => expect(screen).toHavePathname('/'));
}

/** Navigates inside the already rendered app (route params are just the numeric id). */
async function openDraft(id: number) {
  await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } }));
  await screen.findByTestId('draft-editor');
}

describe('Draft capture', () => {
  it('scenario 1: creates a Draft with an archetype and 2 Options and returns to Intake', async () => {
    const before = Date.now();
    await openNewEditor();
    await createDraftThroughUi();
    const after = Date.now();

    expect(await screen.findByRole('button', { name: 'Abrir borrador: ¿Acepto la oferta de Lisboa?' })).toBeTruthy();
    expect(screen.getByText('2 Opciones + statu quo')).toBeTruthy();
    expect(screen.getByText('BORRADOR')).toBeTruthy();
    expect(screen.queryByText('Aún no tienes borradores. Plantea tu primer Dilema.')).toBeNull();

    const db = getDatabase();
    const dilemmas = await db.getAll<Record<string, unknown>>('SELECT * FROM dilemma');
    expect(dilemmas).toHaveLength(1);
    expect(dilemmas[0]).toMatchObject({
      text: '¿Acepto la oferta de Lisboa?',
      status: 'draft',
      archetype: 'career',
      language: 'es',
    });
    const createdAt = dilemmas[0].created_at as number;
    expect(createdAt).toBeGreaterThanOrEqual(before);
    expect(createdAt).toBeLessThanOrEqual(after);
    expect(dilemmas[0].updated_at).toBe(createdAt);
    expect(
      await db.getAll('SELECT position, description, is_status_quo, hidden FROM option ORDER BY position'),
    ).toEqual([
      { position: 0, description: SQ_ES, is_status_quo: 1, hidden: 0 },
      { position: 1, description: 'Mudarme a Lisboa', is_status_quo: 0, hidden: 0 },
      { position: 2, description: 'Negociar teletrabajo', is_status_quo: 0, hidden: 0 },
    ]);
  });

  it('scenario 2: the status quo always appears, with a chip and no remove button, even with no own Options', async () => {
    await openNewEditor();

    expect(screen.getByText(SQ_ES)).toBeTruthy();
    expect(screen.getByText('STATU QUO')).toBeTruthy();
    // A single empty Option row invites typing; only it has a remove button.
    expect(screen.getAllByRole('button', { name: /^Quitar Opción/ })).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar Opción 1' }));
    expect(screen.queryAllByRole('button', { name: /^Quitar Opción/ })).toHaveLength(0);
    expect(screen.getByText(SQ_ES)).toBeTruthy();
    expect(screen.getByTestId('status-quo-row')).toBeTruthy();

    // It can be saved with 0 own Options (Q5): only the status quo.
    await fireEvent.changeText(dilemmaInput(), 'Dilema sin Opciones');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByText('0 Opciones + statu quo')).toBeTruthy();
    expect(await count('option')).toBe(1);
  });

  it('scenario 3: the Draft persists after closing and reopening the app (file database, real migrations)', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-draft-'));
    const file = path.join(tmpDir, 'antifragile.db');
    jest.mocked(openExpoSqliteDatabase).mockImplementationOnce(() => createNodeSqliteDatabase(file));
    const info = spy(jest.spyOn(console, 'info').mockImplementation(() => undefined));

    await openNewEditor();
    await createDraftThroughUi();
    await screen.findByText('2 Opciones + statu quo');
    expect(info).toHaveBeenCalledWith('[db] schema v0 -> v12');

    const draftId = (await getDatabase().getFirst<{ id: number }>('SELECT id FROM dilemma'))!.id;

    // "Close the app": unmount, close the connection and forget the memoized one; "reopen": mount again
    // on the same file (initDatabase reopens and migrates v1 -> v1).
    const restartApp = async (initialUrl: string) => {
      await screen.unmount();
      await getDatabase().close();
      resetDatabaseForTests();
      jest.mocked(openExpoSqliteDatabase).mockImplementationOnce(() => createNodeSqliteDatabase(file));
      await renderRouter('./app', { initialUrl });
    };

    // After reopening, Intake lists the Draft.
    await restartApp('/');
    expect(await screen.findByRole('button', { name: 'Abrir borrador: ¿Acepto la oferta de Lisboa?' })).toBeTruthy();
    expect(info).toHaveBeenCalledWith('[db] schema v12 -> v12');
    expect(screen.getByText('2 Opciones + statu quo')).toBeTruthy();

    // After reopening again, the Draft editor shows all its content. It is opened by URL: after
    // unmounting and remounting within the same test, the expo-router test router does not apply
    // `push` (opening by pressing the row is tested in scenario 4 and in the privacy one).
    await restartApp(`/dilemma/${draftId}`);
    await screen.findByTestId('draft-editor');
    expect(stackTitles()).toContain('Borrador');
    expect(dilemmaInput().props.value).toBe('¿Acepto la oferta de Lisboa?');
    expect(screen.getByRole('radio', { name: 'Carrera' })).toBeChecked();
    expect(optionInput(1).props.value).toBe('Mudarme a Lisboa');
    expect(optionInput(2).props.value).toBe('Negociar teletrabajo');
    expect(screen.getByText(SQ_ES)).toBeTruthy();
    expect(screen.getByText('STATU QUO')).toBeTruthy();
    await screen.unmount();
    await getDatabase().close();
  });

  it('scenario 4: editing changes the content, advances updated_at, keeps the status quo and moves the Draft to the top', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    await screen.findByTestId('drafts-empty');
    const db = getDatabase();
    const olderId = await createDraft(db, PAST, {
      text: 'Borrador antiguo',
      archetype: null,
      options: ['Opción A', 'Opción B'],
      language: 'es',
      statusQuoLabel: SQ_ES,
    });
    PAST.advanceBy(1000);
    await createDraft(db, PAST, { text: 'Borrador reciente', archetype: null, options: [], language: 'es', statusQuoLabel: SQ_ES });
    const statusQuoBefore = await db.getFirst<{ id: number }>(
      'SELECT id FROM option WHERE dilemma_id = ? AND is_status_quo = 1',
      [olderId],
    );

    await openDraft(olderId);
    expect(dilemmaInput().props.value).toBe('Borrador antiguo');
    await fireEvent.changeText(dilemmaInput(), 'Borrador editado');
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar Opción 1' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Opción' }));
    await fireEvent.changeText(optionInput(2), 'Opción C');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(screen).toHavePathname('/'));

    const rows = await screen.findAllByRole('button', { name: /^Abrir borrador:/ });
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
      'Abrir borrador: Borrador editado',
      'Abrir borrador: Borrador reciente',
    ]);
    const dilemma = await createDilemmaRepository(db, PAST).getById(olderId);
    expect(dilemma).toMatchObject({ text: 'Borrador editado', language: 'es', status: 'draft' });
    expect(dilemma!.updatedAt).toBeGreaterThan(dilemma!.createdAt);
    expect(
      await db.getAll('SELECT id, position, description, is_status_quo FROM option WHERE dilemma_id = ? ORDER BY position', [
        olderId,
      ]),
    ).toEqual([
      { id: statusQuoBefore!.id, position: 0, description: SQ_ES, is_status_quo: 1 },
      expect.objectContaining({ position: 1, description: 'Opción B', is_status_quo: 0 }),
      expect.objectContaining({ position: 2, description: 'Opción C', is_status_quo: 0 }),
    ]);
  });

  it.each([
    ['empty text', '', [], 'Escribe el Dilema antes de guardar.'],
    ['whitespace only', '   \n  ', [], 'Escribe el Dilema antes de guardar.'],
    [
      'two identical Options',
      'Dilema',
      ['Mudarme', ' mudarme '],
      'Hay dos Opciones iguales (o una igual al statu quo). Cambia una de ellas.',
    ],
    [
      'an Option equal to the status quo',
      'Dilema',
      ['no actuar / mantener la situación actual'],
      'Hay dos Opciones iguales (o una igual al statu quo). Cambia una de ellas.',
    ],
  ])('scenario 5: with %s shows an accessible inline error and writes nothing', async (_name, text, options, message) => {
    await openNewEditor();
    await fireEvent.changeText(dilemmaInput(), text);
    for (const [i, value] of options.entries()) {
      if (i > 0) await fireEvent.press(screen.getByRole('button', { name: 'Añadir Opción' }));
      await fireEvent.changeText(optionInput(i + 1), value);
    }
    await fireEvent.press(saveButton());

    const error = screen.getByTestId('draft-error');
    expect(error.props.children).toBe(message);
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(error.props.accessibilityRole).toBe('alert');
    expect(screen).toHavePathname('/dilemma/new');
    expect(await count('dilemma')).toBe(0);
    expect(await count('option')).toBe(0);

    // Editing clears the error.
    await fireEvent.changeText(dilemmaInput(), 'Otro texto');
    expect(screen.queryByTestId('draft-error')).toBeNull();
  });

  it('scenario 6: with 5 own Options "Añadir Opción" is disabled; the fields have maxLength', async () => {
    await openNewEditor();
    const add = () => screen.getByRole('button', { name: 'Añadir Opción' });
    expect(add()).toBeEnabled();
    for (let i = 0; i < 4; i += 1) await fireEvent.press(add());
    expect(screen.getAllByRole('button', { name: /^Quitar Opción/ })).toHaveLength(5);
    expect(add()).toBeDisabled();
    expect(add().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(add());
    expect(screen.getAllByRole('button', { name: /^Quitar Opción/ })).toHaveLength(5);

    expect(dilemmaInput().props.maxLength).toBe(2000);
    expect(optionInput(5).props.maxLength).toBe(200);
    expect(screen.getByText('0/2000')).toBeTruthy();
    await fireEvent.changeText(dilemmaInput(), 'Hola');
    expect(screen.getByText('4/2000')).toBeTruthy();
  });

  it('scenario 7: the archetype inserts its template only when the text is empty; pressing it again deselects it', async () => {
    await openNewEditor();
    const template = i18n.t('intake.archetypes.money.template');
    expect(screen.getAllByRole('radio')).toHaveLength(5);

    await fireEvent.press(screen.getByRole('radio', { name: 'Dinero' }));
    expect(dilemmaInput().props.value).toBe(template);
    expect(screen.getByRole('radio', { name: 'Dinero' })).toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: 'Vivienda' }));
    expect(dilemmaInput().props.value).toBe(template);
    expect(screen.getByRole('radio', { name: 'Vivienda' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Dinero' })).not.toBeChecked();

    await fireEvent.changeText(dilemmaInput(), 'Mi texto');
    await fireEvent.press(screen.getByRole('radio', { name: 'Formación' }));
    expect(dilemmaInput().props.value).toBe('Mi texto');

    await fireEvent.press(screen.getByRole('radio', { name: 'Formación' }));
    expect(screen.getAllByRole('radio').every((radio) => radio.props.accessibilityState?.checked === false)).toBe(true);
  });

  it('scenario 8: leaving with changes asks for confirmation; "Seguir editando" stays and "Salir" goes back without writing', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await openNewEditor();

    // Without changes it leaves without a dialog.
    await act(async () => router.back());
    expect(screen).toHavePathname('/');
    expect(alert).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Plantear un Dilema' }));
    await fireEvent.changeText(dilemmaInput(), 'Texto sin guardar');
    await act(async () => router.back());
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Salir sin guardar?');
    expect(body).toBe('Los cambios que no has guardado se perderán.');
    expect(buttons.map((b) => b.text)).toEqual(['Seguir editando', 'Salir']);
    expect(screen).toHavePathname('/dilemma/new');

    // "Seguir editando" (cancel) does nothing: the editor keeps the text.
    expect(buttons[0].onPress).toBeUndefined();
    expect(dilemmaInput().props.value).toBe('Texto sin guardar');

    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await count('dilemma')).toBe(0);
    expect(await screen.findByTestId('drafts-empty')).toBeTruthy();
  });

  it('scenario 9: a discarded Dilemma is not editable: unavailable state and saveDraft changes nothing', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    await screen.findByTestId('drafts-empty');
    const discarded = await createDilemmaRepository(getDatabase(), PAST).create({
      text: 'Descartado',
      language: 'es',
      status: 'discarded',
    });

    await act(async () => router.push({ pathname: '/dilemma/[id]', params: { id: String(discarded.id) } }));
    expect(await screen.findByRole('header', { name: 'Este Dilema ya no está disponible' })).toBeTruthy();
    expect(screen.queryByTestId('draft-editor')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Guardar borrador' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Dilemas' }));
    expect(screen).toHavePathname('/');
    // It does not appear in Intake (only `draft` ones are listed).
    expect(screen.queryByRole('button', { name: /^Abrir borrador:/ })).toBeNull();
  });

  it.each(['abc', '0', '-1', '1.5', '999'])('a non-editable /dilemma/%s route shows the unavailable state', async (id) => {
    await renderRouter('./app', { initialUrl: `/dilemma/${id}` });
    expect(await screen.findByRole('header', { name: 'Este Dilema ya no está disponible' })).toBeTruthy();
  });

  it('scenario 10: without an accepted disclaimer, /dilemma/new and /dilemma/1 redirect to /onboarding', async () => {
    await AsyncStorage.clear();
    await renderRouter('./app', { initialUrl: '/dilemma/new' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(screen.queryByTestId('draft-editor')).toBeNull();

    await screen.unmount();
    resetDatabaseForTests();
    await renderRouter('./app', { initialUrl: '/dilemma/1' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
  });

  it('scenario 11: in English the UI is in English and saved content is not translated', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    await screen.findByTestId('drafts-empty');
    const id = await createDraft(getDatabase(), PAST, {
      text: 'Texto en español',
      archetype: 'career',
      options: ['Mudarme'],
      language: 'es',
      statusQuoLabel: SQ_ES,
    });
    await act(async () => applyLanguagePreference('en'));
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe('en');

    // Refocusing Intake (switching tabs) refreshes the list with the seeded Draft.
    await act(async () => router.navigate('/active'));
    await act(async () => router.navigate('/'));
    expect(await screen.findByRole('header', { name: 'Drafts' })).toBeTruthy();
    expect(await screen.findByText('1 Option + status quo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
    expect(screen.getByText('1 Option + status quo')).toBeTruthy();
    expect(screen.getByText('DRAFT')).toBeTruthy();

    await openDraft(id);
    expect(stackTitles()).toContain('Draft');
    expect(screen.getByRole('header', { name: 'Your Dilemma' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Career' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Add Option' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Option 1' })).toBeTruthy();
    expect(screen.getByText('STATUS QUO')).toBeTruthy();
    // User content and saved status quo: as is, in Spanish.
    expect(screen.getByLabelText('Your Dilemma').props.value).toBe('Texto en español');
    expect(screen.getByText(SQ_ES)).toBeTruthy();
    expect(screen.queryByText(SQ_EN)).toBeNull();

  });

  it('scenario 11 (bis): a new Dilemma created with the UI in English saves language and status quo in English', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/' });
    expect(await screen.findByText('You have no drafts yet. Raise your first Dilemma.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Raise a Dilemma' }));
    expect(stackTitles()).toContain('New Dilemma');
    expect(screen.getByText(SQ_EN)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Your Dilemma'), 'English dilemma');
    await fireEvent.press(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByText('0 Options + status quo')).toBeTruthy();

    expect(await getDatabase().getFirst('SELECT text, language FROM dilemma')).toEqual({
      text: 'English dilemma',
      language: 'en',
    });
    expect(await getDatabase().getFirst('SELECT description FROM option WHERE is_status_quo = 1')).toEqual({
      description: SQ_EN,
    });
  });

  it('guided-dilemma-flow: saves and goes to the Facts in one tap; the sections are stored in the text and restored', async () => {
    await openNewEditor();
    await fireEvent.changeText(dilemmaInput(), 'Acepto la oferta');
    await fireEvent.changeText(optionInput(1), 'Mudarme');
    await fireEvent.changeText(screen.getByLabelText('¿Qué puede salir mal?'), 'Pierdo los ahorros');
    await fireEvent.changeText(screen.getByLabelText('¿De quién y de qué depende?'), 'De mi pareja');
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    const row = async () => (await getDatabase().getFirst<{ id: number; text: string }>('SELECT id, text FROM dilemma'))!;
    await waitFor(() => expect(screen).toHavePathname(expect.stringMatching(/^\/facts\/\d+$/)));
    const { id, text } = await row();
    expect(text).toBe('Acepto la oferta\n\nQué puede salir mal:\nPierdo los ahorros\n\nDe quién y de qué depende:\nDe mi pareja');
    await screen.findByTestId('facts-form');

    // Back: the Draft, with each text in its box and no second copy.
    await act(async () => router.back());
    expect(screen).toHavePathname(`/dilemma/${id}`);
    await screen.findByTestId('draft-editor');
    expect(dilemmaInput().props.value).toBe('Acepto la oferta');
    expect(screen.getByLabelText('¿Qué puede salir mal?').props.value).toBe('Pierdo los ahorros');
    expect(screen.getByLabelText('¿Qué puedes ganar?').props.value).toBe('');
    expect(screen.getByLabelText('¿De quién y de qué depende?').props.value).toBe('De mi pareja');
    await act(async () => router.back());
    expect(screen).toHavePathname('/');
    expect(await count('dilemma')).toBe(1);
  });

  it('guided-dilemma-flow: an error opens its step', async () => {
    await openNewEditor();
    const title = () => screen.getByTestId('draft-steps-title').props.children;
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));
    expect(title()).toBe('Qué está en juego');
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    expect(title()).toBe('Tu situación');
    expect(screen.getByTestId('draft-error')).toBeTruthy();
    expect(screen).toHavePathname('/dilemma/new');
  });

  it('privacy: creating and editing through the UI writes no content to console.* or AsyncStorage', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'PRIVATE-CONTENT-123';

    await openNewEditor();
    await createDraftThroughUi(secret);
    await fireEvent.press(await screen.findByRole('button', { name: `Abrir borrador: ${secret}` }));
    await screen.findByTestId('draft-editor');
    expect(screen).toHavePathname(expect.stringMatching(/^\/dilemma\/\d+$/));
    await fireEvent.changeText(dilemmaInput(), `${secret} edited`);
    await fireEvent.press(saveButton());
    await waitFor(() => expect(screen).toHavePathname('/'));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect([...keys].sort()).toEqual(['antifragile.disclaimerAcceptance']);
  });
});
