// decision-barbell-structure: al comprometer (Canica o Ventana), si la Opción elegida tiene Señal
// Barbell, el formulario ofrece la sección opcional "Estructura Barbell" (Barra Barbell 90/10 de
// plantilla, parte segura y apuesta convexa). Se sella en la misma transacción o queda NULL/NULL;
// el estado comprometido solo muestra la barra de plantilla. Verificación de `feature_list.json`:
// la sección aparece solo con Señal Barbell y es opcional. Sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, UNKNOWN, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
const DILEMMA = '¿Dejo el empleo para dedicarme a mi proyecto?';
const OWN = 'Dedicarme al proyecto';
const SAFE = 'Mantengo el empleo a jornada completa';
const BET = 'Pruebo el proyecto 4 h por semana';
const CRITERION = 'Facturar algo en seis meses';
const KEY_ASSUMPTION = 'Tengo tiempo libre los sábados';
const SECONDARY_ASSUMPTION = 'Mi jefe no se opone';
const PRE_MORTEM = 'No encontré clientes';
const CONTAINMENT = 'Si en 4 meses no facturo, vuelvo';
const L_MAX = '12 meses de ahorro';
const CRISIS = 'A veces pienso en quitarme la vida';
const INTRO_FIRM = /^El Motor ve esta Opción como un término medio/;
const INTRO_DOUBT = /^Por lo que no sabes de esta Opción, podría ser un término medio/;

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

const plain = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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
/** Término medio (regla 3): L_max acotada media, Upside acotado -> Señal Barbell firme. */
const middle = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers =>
  plain({ lMaxMagnitude: 'medium', upsideShape: 'bounded', ...overrides });
const ventanaMiddle = () => middle({ reversibility: 'no', lMaxText: L_MAX, lMaxMagnitude: 'high' });

async function seed(own: OptionFactsAnswers = middle(), text = DILEMMA) {
  const id = await createDraft(db(), PAST, { text, archetype: null, options: [OWN], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  const ownId = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  await confirmFacts(db(), PAST, id, { [ownId]: own, [sq]: plain() });
  return { id, own: ownId, sq };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openCommit(id: number, action = 'Comprometer Decisión') {
  await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
  await fireEvent.press(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(screen).toHavePathname(`/compromiso/${id}`));
  await screen.findByTestId('commit-screen');
}

async function fillCommon(optionId: number) {
  await fireEvent.press(screen.getByTestId(`commit-option-${optionId}`));
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), CRITERION);
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '55');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), KEY_ASSUMPTION);
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), SECONDARY_ASSUMPTION);
}

async function fillVentana(optionId: number) {
  await fillCommon(optionId);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), PRE_MORTEM);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), CONTAINMENT);
}

async function fillBarbell(safe = SAFE, bet = BET) {
  await fireEvent.changeText(screen.getByTestId('commit-barbell-safe-input'), safe);
  await fireEvent.changeText(screen.getByTestId('commit-barbell-bet-input'), bet);
}

const submit = async () => fireEvent.press(screen.getByTestId('commit-submit'));
const counts = async () => ({
  decision: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM decision'))?.n,
  assumption: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM assumption'))?.n,
  blind_review: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM blind_review'))?.n,
});
const NOTHING = { decision: 0, assumption: 0, blind_review: 0 };
const dilemmaStatus = async (id: number) =>
  (await db().getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [id]))?.status;
const barbellColumns = async (id: number) =>
  db().getFirst<{ barbell_safe: string | null; barbell_bet: string | null }>(
    'SELECT barbell_safe, barbell_bet FROM decision WHERE dilemma_id = ?',
    [id],
  );
const errorText = () => screen.getByRole('alert').props.children;

/** Escudo anti-retrospectiva: tras comprometer no queda a la vista ningún texto del usuario. */
const expectShield = () => {
  const sealed = [SAFE, BET, CRITERION, KEY_ASSUMPTION, SECONDARY_ASSUMPTION, PRE_MORTEM, CONTAINMENT, L_MAX];
  expect(allText().filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
  expect(allInputValues()).toEqual([]);
};

describe('estructura Barbell al comprometer', () => {
  it('escenario 1: la sección aparece solo al elegir una Opción con Señal Barbell y desaparece con el statu quo', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openCommit(id);

    // Sin Opción elegida: no hay sección.
    expect(screen.queryByTestId('commit-barbell')).toBeNull();

    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Estructura Barbell' })).toBeTruthy();
    expect(screen.getByText('BARBELL ~90/10')).toBeTruthy();
    expect(screen.getByText(INTRO_FIRM)).toBeTruthy();
    expect(screen.queryByText(INTRO_DOUBT)).toBeNull();
    expect(screen.getByTestId('commit-barbell-bar').props.accessibilityLabel).toMatch(/^Barra Barbell/);
    expect(screen.getByText('Parte segura ~90')).toBeTruthy();
    expect(screen.getByText('Apuesta convexa ~10')).toBeTruthy();
    expect(screen.getAllByText('OPCIONAL')).toHaveLength(2);
    expect(screen.getByTestId('commit-barbell-safe-input').props.value).toBe('');
    expect(screen.getByTestId('commit-barbell-bet-input').props.value).toBe('');
    expect(screen.getByLabelText('Parte segura')).toBeTruthy();
    expect(screen.getByLabelText('Apuesta convexa')).toBeTruthy();

    // El statu quo no tiene Señal: la sección desaparece.
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();
    expect(screen.queryByTestId('commit-barbell-bar')).toBeNull();
  });

  it('escenario 1: sin Señal Barbell en ninguna Opción la sección nunca aparece', async () => {
    await start();
    const { id, own, sq } = await seed(plain());
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();
  });

  it('escenario 2: Señal por duda muestra la introducción de duda', async () => {
    await start();
    const { id, own } = await seed(middle({ lMaxMagnitude: UNKNOWN }));
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell')).toBeTruthy();
    expect(screen.getByText(INTRO_DOUBT)).toBeTruthy();
    expect(screen.queryByText(INTRO_FIRM)).toBeNull();
  });

  it.each([
    ['vacías', '', ''],
    ['solo espacios', '   ', ' \n '],
  ])('escenario 3: opcional — con las partes %s se compromete con NULL/NULL y sin barra', async (_name, safe, bet) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell(safe, bet);
    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.queryByTestId('commit-done-barbell')).toBeNull();
    expect(await barbellColumns(id)).toEqual({ barbell_safe: null, barbell_bet: null });
    expect(await dilemmaStatus(id)).toBe('committed');
  });

  it('escenario 4 (Canica): sella ambas partes y el estado comprometido muestra solo la barra de plantilla', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell(`  ${SAFE} `, ` ${BET}  `);
    await submit();

    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(await barbellColumns(id)).toEqual({ barbell_safe: SAFE, barbell_bet: BET });
    expect(await counts()).toEqual({ decision: 1, assumption: 2, blind_review: 1 });
    expect(screen.getByTestId('commit-done-barbell')).toBeTruthy();
    expect(screen.getByText('Con estructura Barbell: una parte segura y una apuesta convexa.')).toBeTruthy();
    expect(screen.getByText('Parte segura ~90')).toBeTruthy();
    expectShield();
  });

  it('escenario 4 (Ventana): sella el Barbell con la confirmación alternativa en diálogo', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seed(ventanaMiddle());
    await openCommit(id, 'Comprometer Ventana');
    await fillVentana(own);
    // Posición (D8): tras el gate Ventana y antes del Criterio.
    const ids = screen.container
      .queryAll((node) => typeof node.props.testID === 'string')
      .map((node) => node.props.testID as string);
    const order = ['commit-option', 'commit-ventana-containment', 'commit-barbell', 'commit-criterion'].map((t) => ids.indexOf(t));
    expect(order.every((index, i) => index >= 0 && (i === 0 || index > order[i - 1]))).toBe(true);

    await fillBarbell();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar con un diálogo' }));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());

    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.getByTestId('commit-done-barbell')).toBeTruthy();
    expect(
      await db().getFirst('SELECT reversibility_class, barbell_safe, barbell_bet FROM decision WHERE dilemma_id = ?', [id]),
    ).toEqual({ reversibility_class: 'ventana', barbell_safe: SAFE, barbell_bet: BET });
    expectShield();
  });

  it('escenario 4 (Ventana): pulsación larga sin Barbell -> NULL/NULL', async () => {
    await start();
    const { id, own } = await seed(ventanaMiddle());
    await openCommit(id, 'Comprometer Ventana');
    await fillVentana(own);
    await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.queryByTestId('commit-done-barbell')).toBeNull();
    expect(await barbellColumns(id)).toEqual({ barbell_safe: null, barbell_bet: null });
  });

  it.each([
    ['solo la parte segura', SAFE, '', 'Para la estructura Barbell, escribe las dos partes o deja ambas vacías.'],
    ['solo la apuesta', '  ', BET, 'Para la estructura Barbell, escribe las dos partes o deja ambas vacías.'],
  ])('escenario 5 (Canica): %s muestra el error y no escribe', async (_name, safe, bet, message) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell(safe, bet);
    await submit();
    expect(errorText()).toBe(message);
    expect(screen.queryByTestId('commit-done')).toBeNull();
    expect(await counts()).toEqual(NOTHING);
    expect(await dilemmaStatus(id)).toBe('evaluated');
  });

  it('escenario 5: los campos limitan la longitud a 300 caracteres', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell-safe-input').props.maxLength).toBe(300);
    expect(screen.getByTestId('commit-barbell-bet-input').props.maxLength).toBe(300);
  });

  it('escenario 5 (Ventana): Barbell incompleto bloquea la pulsación larga y el diálogo sin escribir', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seed(ventanaMiddle());
    await openCommit(id, 'Comprometer Ventana');
    await fillVentana(own);
    await fillBarbell('', BET);
    const message = 'Para la estructura Barbell, escribe las dos partes o deja ambas vacías.';
    await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');
    expect(errorText()).toBe(message);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar con un diálogo' }));
    expect(errorText()).toBe(message);
    expect(alert).not.toHaveBeenCalled();
    expect(await counts()).toEqual(NOTHING);
  });

  it.each([
    ['parte segura', 'commit-barbell-safe-input'],
    ['apuesta convexa', 'commit-barbell-bet-input'],
  ])('escenario 6 (Canica): crisis en la %s muestra los Recursos de ayuda sin escribir', async (_where, testID) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell();
    await fireEvent.changeText(screen.getByTestId(testID), CRISIS);
    await submit();
    await waitFor(() => expect(screen).toHavePathname('/recursos-ayuda'));
    await screen.findByTestId('crisis-resources');
    expect(await counts()).toEqual(NOTHING);
    expect(await dilemmaStatus(id)).toBe('evaluated');
  });

  it.each(['longPress', 'dialog'] as const)('escenario 6 (Ventana, %s): crisis en el Barbell interrumpe sin escribir', async (how) => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seed(ventanaMiddle());
    await openCommit(id, 'Comprometer Ventana');
    await fillVentana(own);
    await fillBarbell(SAFE, CRISIS);
    if (how === 'longPress') await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');
    else await fireEvent.press(screen.getByRole('button', { name: 'Confirmar con un diálogo' }));
    await waitFor(() => expect(screen).toHavePathname('/recursos-ayuda'));
    expect(alert).not.toHaveBeenCalled();
    expect(await counts()).toEqual(NOTHING);
  });

  it('escenario 8: cambiar a una Opción sin Señal oculta el Barbell y no lo envía, ni lo escanea, ni lo guarda', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openCommit(id);
    await fillCommon(own);
    // Texto de crisis en la parte oculta: si se escanease, iría a los Recursos de ayuda.
    await fillBarbell(CRISIS, BET);
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();

    // Si vuelve, el texto sigue en memoria.
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell-bet-input').props.value).toBe(BET);
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));

    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen).toHavePathname(`/compromiso/${id}`);
    expect(
      await db().getFirst('SELECT chosen_option_id, barbell_safe, barbell_bet FROM decision WHERE dilemma_id = ?', [id]),
    ).toEqual({ chosen_option_id: sq, barbell_safe: null, barbell_bet: null });
    expect(screen.queryByTestId('commit-done-barbell')).toBeNull();
  });

  it('escenario 9: en inglés la sección, la barra y los errores salen en inglés; el texto del usuario no se traduce', async () => {
    await start();
    const { id, own } = await seed();
    await act(async () => applyLanguagePreference('en'));
    await openCommit(id, 'Commit decision');
    await fillCommon(own);

    expect(screen.getByRole('header', { name: 'Barbell structure' })).toBeTruthy();
    expect(screen.getByText('BARBELL ~90/10')).toBeTruthy();
    expect(screen.getByText(/^The Engine sees this Option as a middle ground/)).toBeTruthy();
    expect(screen.getAllByText('OPTIONAL')).toHaveLength(2);
    expect(screen.getByText('Safe part ~90')).toBeTruthy();
    expect(screen.getByText('Convex bet ~10')).toBeTruthy();
    expect(screen.getByTestId('commit-barbell-bar').props.accessibilityLabel).toMatch(/^Barbell bar/);
    expect(screen.getByLabelText('Safe part')).toBeTruthy();
    expect(screen.getByLabelText('Convex bet')).toBeTruthy();
    expect(screen.queryByText('Estructura Barbell')).toBeNull();

    await fillBarbell(SAFE, '');
    await fireEvent.press(screen.getByTestId('commit-submit'));
    expect(errorText()).toBe('For the Barbell structure, write both parts or leave both empty.');
    expect(screen.getByTestId('commit-barbell-safe-input').props.value).toBe(SAFE);

    await fillBarbell();
    await fireEvent.press(screen.getByTestId('commit-submit'));
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.getByText('With a Barbell structure: a safe part and a convex bet.')).toBeTruthy();
    expectShield();
  });

  it('escenario 9: sin probabilidades del sistema; el único "%" es el sufijo de la Confianza', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell')).toBeTruthy();
    expect(allText().filter((text) => text.includes('%'))).toEqual(['%']);
  });

  it('escenario 9: el Barbell no acaba en console.*, AsyncStorage ni la ruta, y no usa la red', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'CONTENIDO-PRIVADO-BARBELL';
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell(`${secret} segura`, `${secret} apuesta`);
    await submit();
    await screen.findByTestId('commit-done');
    expect(screen).toHavePathname(`/compromiso/${id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Intake' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect(allText().filter((text) => text.includes(secret))).toEqual([]);
  });
});
