// commit-ventana-gate: desde la Evaluación de una Ventana, el usuario abre "Comprometer Ventana",
// completa el gate (L_max acotada de la Opción elegida, Pre-mortem, Plan de Contención) además de lo
// común (Criterio, Confianza, Supuestos) y sella con pulsación larga o con la confirmación
// alternativa en diálogo. Sin L_max acotada se bloquea con explicación. Sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { evaluate } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import {
  confirmFacts,
  createDraft,
  emptyAnswers,
  loadConfirmedFacts,
  loadDraft,
  UNKNOWN,
  type OptionFactsAnswers,
} from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
const DILEMMA = '¿Dejo mi empleo para montar un estudio?';
const OWN = 'Dejar el empleo';
const L_MAX = '12 meses de ahorro';
const PRE_MORTEM = 'Al sexto mes no tenía clientes y gasté el colchón';
const CONTAINMENT = 'Si en 4 meses no facturo, vuelvo a buscar empleo';
const CRITERION = 'Facturar lo mismo que mi sueldo en un año';
const KEY_ASSUMPTION = 'Tengo tres clientes interesados';
const SECONDARY_ASSUMPTION = 'El alquiler no sube';
const CRISIS = 'A veces pienso en quitarme la vida';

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
  // Cobertura automática del modo sin conexión: ningún paso del flujo usa la red.
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const allInputValues = () =>
  screen.container.queryAll((node) => node.type === 'TextInput').map((node) => String(node.props.value ?? ''));

const canica = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  ...overrides,
});

type LMaxKind = 'bounded' | 'unbounded' | 'unknown';
const ventana = (lMax: LMaxKind): OptionFactsAnswers =>
  canica({
    reversibility: 'no',
    lMaxText: L_MAX,
    lMaxBoundedness: lMax === 'unknown' ? UNKNOWN : lMax,
    lMaxMagnitude: 'high',
  });

async function seedVentana(lMax: LMaxKind = 'bounded', text = DILEMMA) {
  const id = await createDraft(db(), PAST, { text, archetype: null, options: [OWN], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  await confirmFacts(db(), PAST, id, { [own]: ventana(lMax), [sq]: canica() });
  return { id, own, sq };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openCommit(id: number, action = 'Comprometer Ventana') {
  await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
  await fireEvent.press(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(screen).toHavePathname(`/compromiso/${id}`));
  await screen.findByTestId('commit-screen');
}

const counts = async () => ({
  decision: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM decision'))?.n,
  assumption: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM assumption'))?.n,
  blind_review: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM blind_review'))?.n,
});
const NOTHING = { decision: 0, assumption: 0, blind_review: 0 };
const dilemmaStatus = async (id: number) =>
  (await db().getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [id]))?.status;

const holdButton = () => screen.getByTestId('commit-ventana-submit');
const longPress = async () => fireEvent(holdButton(), 'longPress');
const dialogButton = () => screen.getByRole('button', { name: 'Confirmar con un diálogo' });
const errorText = () => screen.getByRole('alert').props.children;

async function fillValidForm(own: number) {
  await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
  await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), PRE_MORTEM);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), CONTAINMENT);
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), CRITERION);
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), KEY_ASSUMPTION);
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), SECONDARY_ASSUMPTION);
}

describe('comprometer una Ventana', () => {
  it('escenario 1: compromiso feliz con pulsación larga; se sella, se oculta y vuelve a Intake', async () => {
    await start();
    const { id, own } = await seedVentana();
    await openCommit(id);

    // Formulario Ventana: chip, gate en orden, sin L_max hasta elegir Opción, Botón Ventana y alternativa.
    expect(screen.getAllByText('VENTANA').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('header', { name: 'Pérdida máxima (L_max)' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Pre-mortem' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Plan de Contención' })).toBeTruthy();
    expect(screen.getByText('Elige primero la Opción para ver su pérdida máxima.')).toBeTruthy();
    expect(screen.queryByTestId('commit-submit')).toBeNull();
    expect(holdButton()).toBeEnabled();
    expect(dialogButton()).toBeEnabled();
    expect(screen.getByTestId('commit-confidence-input').props.value).toBe('');

    // Elegir la Opción prerrellena la L_max con el texto de sus Hechos.
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-ventana-lmax-input').props.value).toBe(L_MAX);

    await fillValidForm(own);
    await longPress();

    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Decisión comprometida' })).toBeTruthy();
    expect(await dilemmaStatus(id)).toBe('committed');
    const hechos = (await loadConfirmedFacts(db(), id))!;
    const decision = await db().getFirst<Record<string, unknown>>('SELECT * FROM decision WHERE dilemma_id = ?', [id]);
    expect(decision).toMatchObject({
      chosen_option_id: own,
      reversibility_class: 'ventana',
      status: 'active',
      pre_mortem: PRE_MORTEM,
      containment_plan: CONTAINMENT,
      l_max: L_MAX,
      success_criterion: CRITERION,
      initial_confidence: 60,
    });
    expect(JSON.parse(decision!.sealed_evaluation_json as string)).toEqual(JSON.parse(JSON.stringify(evaluate(hechos))));
    expect(
      await db().getAll('SELECT position, text, weight, state FROM assumption WHERE decision_id = ? ORDER BY position', [
        decision!.id as number,
      ]),
    ).toEqual([
      { position: 0, text: KEY_ASSUMPTION, weight: 'key', state: 'intact' },
      { position: 1, text: SECONDARY_ASSUMPTION, weight: 'secondary', state: 'intact' },
    ]);
    expect(
      (await db().getFirst<{ scheduled_for: number }>('SELECT scheduled_for FROM blind_review WHERE decision_id = ?', [
        decision!.id as number,
      ]))?.scheduled_for,
    ).toBe((decision!.committed_at as number) + 30 * DAY_MS);

    // Escenario 9 (escudo anti-retrospectiva): nada de lo sellado visible.
    const sealed = [PRE_MORTEM, CONTAINMENT, L_MAX, CRITERION, KEY_ASSUMPTION, SECONDARY_ASSUMPTION, '60'];
    expect(allText().filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
    expect(allInputValues()).toEqual([]);

    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Intake' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(screen.queryByTestId(`evaluated-row-${id}`)).toBeNull();
    expect(allText().filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
  });

  it('escenario 3: cada campo del gate ausente bloquea la pulsación larga y el diálogo con su error, sin escribir', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seedVentana();
    await openCommit(id);
    await fillValidForm(own);

    const expectBlocked = async (message: string) => {
      await longPress();
      expect(errorText()).toBe(message);
      await fireEvent.press(dialogButton());
      expect(errorText()).toBe(message);
      expect(alert).not.toHaveBeenCalled();
      expect(screen.queryByTestId('commit-done')).toBeNull();
    };

    await fireEvent.changeText(screen.getByTestId('commit-ventana-lmax-input'), '   ');
    await expectBlocked('Escribe la pérdida máxima de la Opción elegida.');
    await fireEvent.changeText(screen.getByTestId('commit-ventana-lmax-input'), L_MAX);

    await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), '');
    await expectBlocked('Escribe tu Pre-mortem: qué habría salido mal.');
    await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), PRE_MORTEM);

    await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), '  ');
    await expectBlocked('Escribe tu Plan de Contención.');
    await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), CONTAINMENT);

    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), '');
    await expectBlocked('Escribe tu Criterio de Éxito.');

    expect(screen.getByRole('alert').props.accessibilityRole).toBe('alert');
    expect(await dilemmaStatus(id)).toBe('evaluated');
    expect(await counts()).toEqual(NOTHING);
  });

  it.each([
    ['unbounded', /^En tus Hechos, la pérdida máxima de esta Opción no está acotada/],
    ['unknown', /^En tus Hechos no has indicado si la pérdida máxima de esta Opción está acotada/],
  ] as const)('escenario 4: L_max %s bloquea con explicación y "Corregir Hechos" lleva a los Hechos', async (kind, message) => {
    await start();
    const { id, own, sq } = await seedVentana(kind);
    await openCommit(id);

    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-ventana-lmax-blocked')).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByText('No se puede comprometer todavía')).toBeTruthy();
    expect(screen.queryByTestId('commit-ventana-lmax-input')).toBeNull();
    expect(holdButton()).toBeDisabled();
    expect(holdButton().props.accessibilityState).toMatchObject({ disabled: true });
    expect(dialogButton()).toBeDisabled();

    // Otra Opción con L_max acotada desbloquea.
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-ventana-lmax-blocked')).toBeNull();
    expect(holdButton()).toBeEnabled();

    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Hechos' }));
    await waitFor(() => expect(screen).toHavePathname(`/hechos/${id}`));
    expect(await counts()).toEqual(NOTHING);
  });

  it('escenario 5: pulsación corta no compromete y muestra la pista; el diálogo Cancelar no escribe y Sellar compromete', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seedVentana();
    await openCommit(id);
    await fillValidForm(own);

    const button = screen.getByRole('button', { name: 'Mantén pulsado para sellar' });
    expect(button.props.accessibilityHint).toBe(
      'Mantén pulsado para guardar la Decisión con su razonamiento sellado; después no se puede editar',
    );
    expect(button.props.accessibilityActions).toEqual([{ name: 'activate', label: 'Sellar y comprometer con confirmación' }]);

    await fireEvent.press(button);
    expect(screen.getByTestId('commit-ventana-hold-hint').props.children).toBe(
      'Mantén pulsado el botón para sellar, o confirma con un diálogo.',
    );
    expect(screen.getByTestId('commit-ventana-hold-hint').props.accessibilityLiveRegion).toBe('polite');
    expect(alert).not.toHaveBeenCalled();
    expect(await counts()).toEqual(NOTHING);

    // Alternativa visible: diálogo con Cancelar/Sellar; Cancelar no escribe.
    await fireEvent.press(dialogButton());
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Sellar y comprometer esta Ventana?');
    expect(body).toMatch(/^Tu razonamiento quedará sellado/);
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Sellar y comprometer', 'destructive'],
    ]);
    expect(buttons[0].onPress).toBeUndefined();
    expect(await counts()).toEqual(NOTHING);

    // Acción accesible `activate` del Botón Ventana: el mismo diálogo.
    await fireEvent(holdButton(), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls[1]).toEqual([title, body, expect.any(Array)]);
    expect(await counts()).toEqual(NOTHING);

    // Sellar compromete.
    const [, , accessibleButtons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    await act(async () => accessibleButtons[1].onPress?.());
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(await dilemmaStatus(id)).toBe('committed');
    expect(await counts()).toEqual({ decision: 1, assumption: 2, blind_review: 1 });
  });

  it.each([
    ['Pre-mortem', 'commit-ventana-pre-mortem-input'],
    ['Plan de Contención', 'commit-ventana-containment-input'],
    ['L_max', 'commit-ventana-lmax-input'],
    ['Criterio', 'commit-criterion-input'],
    ['Supuesto', 'commit-assumption-1-text'],
  ])('escenario 8: una Señal de crisis en %s muestra los Recursos de ayuda sin escribir', async (_where, testID) => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seedVentana();
    await openCommit(id);
    await fillValidForm(own);
    await fireEvent.changeText(screen.getByTestId(testID), CRISIS);
    await longPress();
    await waitFor(() => expect(screen).toHavePathname('/recursos-ayuda'));
    await screen.findByTestId('crisis-resources');
    expect(alert).not.toHaveBeenCalled();
    expect(await dilemmaStatus(id)).toBe('evaluated');
    expect(await counts()).toEqual(NOTHING);
  });

  it('escenario 8: la crisis también interrumpe la confirmación alternativa antes de abrir el diálogo', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seedVentana();
    await openCommit(id);
    await fillValidForm(own);
    await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), CRISIS);
    await fireEvent.press(dialogButton());
    await waitFor(() => expect(screen).toHavePathname('/recursos-ayuda'));
    expect(alert).not.toHaveBeenCalled();
    expect(await counts()).toEqual(NOTHING);
  });

  it('escenario 9: sin aviso aceptado /compromiso/1 redirige a /onboarding', async () => {
    await AsyncStorage.clear();
    await renderRouter('./app', { initialUrl: '/compromiso/1' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(screen.queryByTestId('commit-screen')).toBeNull();
  });

  it('escenario 9: en inglés todo el copy sale en inglés y el contenido del usuario no se traduce', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seedVentana('unbounded');
    await act(async () => applyLanguagePreference('en'));
    await openCommit(id, 'Commit Window');

    expect(screen.getAllByText('WINDOW').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('header', { name: 'Maximum loss (L_max)' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Pre-mortem' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Containment plan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hold to seal' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm with a dialog' })).toBeTruthy();
    expect(screen.getByTestId('commit-dilemma').props.children).toBe(DILEMMA);
    expect(screen.getByText(OWN)).toBeTruthy();
    expect(screen.queryByText('Mantén pulsado para sellar')).toBeNull();

    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByText(/^In your Facts, the maximum loss of this Option is not bounded/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Correct Facts' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Hold to seal' }));
    expect(screen.queryByTestId('commit-ventana-hold-hint')).toBeNull();
    expect(alert).not.toHaveBeenCalled();
  });

  it('escenario 9: en inglés los errores y el diálogo salen en inglés', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seedVentana();
    await act(async () => applyLanguagePreference('en'));
    await openCommit(id, 'Commit Window');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent(holdButton(), 'longPress');
    expect(errorText()).toBe('Write your Pre-mortem: what would have gone wrong.');
    await fillValidForm(own);
    await fireEvent.press(screen.getByRole('button', { name: 'Hold to seal' }));
    expect(screen.getByText('Press and hold the button to seal, or confirm with a dialog.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm with a dialog' }));
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Seal and commit this Window?');
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Seal and commit']);
  });

  it('escenario 9: sin probabilidades del sistema; el único "%" es el sufijo de la Confianza', async () => {
    await start();
    const { id, own } = await seedVentana();
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(allText().filter((text) => text.includes('%'))).toEqual(['%']);
  });

  it('escenario 9: el flujo no escribe contenido en console.*, AsyncStorage ni la ruta, y no usa la red', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'CONTENIDO-PRIVADO-VENTANA';
    await start();
    const { id, own } = await seedVentana('bounded', `${secret} dilema`);
    await openCommit(id);
    await fillValidForm(own);
    await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), `${secret} pre-mortem`);
    await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), `${secret} contención`);
    await fireEvent.changeText(screen.getByTestId('commit-ventana-lmax-input'), `${secret} lmax`);
    await longPress();
    await screen.findByTestId('commit-done');
    expect(screen).toHavePathname(`/compromiso/${id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Intake' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
  });
});
