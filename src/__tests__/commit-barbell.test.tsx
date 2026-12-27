// decision-barbell-structure: when committing (Canica or Ventana), if the chosen Option has a Barbell
// Signal, the form offers the optional "Estructura Barbell" section (template 90/10 Barbell Bar,
// safe part and convex bet). It is sealed in the same transaction or left NULL/NULL;
// the committed state only shows the template bar. `feature_list.json` verification:
// the section appears only with a Barbell Signal and is optional. No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, UNKNOWN, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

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
  harmAccelerates: false,
  upsideShape: 'open',
  gainsFromVariability: true,
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  ...overrides,
});
/** Middle ground (rule 3): medium bounded L_max, bounded Upside -> firm Barbell Signal. */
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
  await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
  await fireEvent.press(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(screen).toHavePathname(`/commit/${id}`));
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

/** Hindsight shield: after committing no user text remains visible. */
const expectShield = () => {
  const sealed = [SAFE, BET, CRITERION, KEY_ASSUMPTION, SECONDARY_ASSUMPTION, PRE_MORTEM, CONTAINMENT, L_MAX];
  expect(allText().filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
  expect(allInputValues()).toEqual([]);
};

describe('Barbell structure when committing', () => {
  it('scenario 1: the section appears only when choosing an Option with a Barbell Signal and disappears with the status quo', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openCommit(id);

    // No chosen Option: no section.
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
    // Scoped to the Barbell card: the Canica commit also shows the Experiment card (`canica-experiment-framing`).
    expect(within(screen.getByTestId('commit-barbell')).getAllByText('OPCIONAL')).toHaveLength(2);
    expect(screen.getByTestId('commit-barbell-safe-input').props.value).toBe('');
    expect(screen.getByTestId('commit-barbell-bet-input').props.value).toBe('');
    expect(screen.getByLabelText('Parte segura')).toBeTruthy();
    expect(screen.getByLabelText('Apuesta convexa')).toBeTruthy();

    // The status quo has no Signal: the section disappears.
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();
    expect(screen.queryByTestId('commit-barbell-bar')).toBeNull();
  });

  it('scenario 1: with no Barbell Signal on any Option the section never appears', async () => {
    await start();
    const { id, own, sq } = await seed(plain());
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();
  });

  it('scenario 2: a doubt Signal shows the doubt introduction', async () => {
    await start();
    // engine-upside-magnitude (D5): with an unknown L_max magnitude and a bounded Upside the Upside
    // magnitude question applies; "not far larger" keeps R2 linear without doubt.
    const { id, own } = await seed(middle({ lMaxMagnitude: UNKNOWN, upsideMagnitude: 'not_much_larger' }));
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell')).toBeTruthy();
    expect(screen.getByText(INTRO_DOUBT)).toBeTruthy();
    expect(screen.queryByText(INTRO_FIRM)).toBeNull();
  });

  it.each([
    ['empty', '', ''],
    ['whitespace only', '   ', ' \n '],
  ])('scenario 3: optional — with %s parts it commits with NULL/NULL and no bar', async (_name, safe, bet) => {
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

  it('scenario 4 (Canica): seals both parts and the committed state shows only the template bar', async () => {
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

  it('scenario 4 (Ventana): seals the Barbell with the alternative dialog confirmation', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seed(ventanaMiddle());
    await openCommit(id, 'Comprometer Ventana');
    await fillVentana(own);
    // Position (D8): after the Ventana gate and before the Criterion.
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

  it('scenario 4 (Ventana): long press without Barbell -> NULL/NULL', async () => {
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
    ['only the safe part', SAFE, '', 'Para la estructura Barbell, escribe las dos partes o deja ambas vacías.'],
    ['only the bet', '  ', BET, 'Para la estructura Barbell, escribe las dos partes o deja ambas vacías.'],
  ])('scenario 5 (Canica): %s shows the error and does not write', async (_name, safe, bet, message) => {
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

  it('scenario 5: the fields limit the length to 300 characters', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell-safe-input').props.maxLength).toBe(300);
    expect(screen.getByTestId('commit-barbell-bet-input').props.maxLength).toBe(300);
  });

  it('scenario 5 (Ventana): an incomplete Barbell blocks the long press and the dialog without writing', async () => {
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
    ['safe part', 'commit-barbell-safe-input'],
    ['convex bet', 'commit-barbell-bet-input'],
  ])('scenario 6 (Canica): crisis in the %s shows the help resources without writing', async (_where, testID) => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell();
    await fireEvent.changeText(screen.getByTestId(testID), CRISIS);
    await submit();
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    await screen.findByTestId('crisis-resources');
    expect(await counts()).toEqual(NOTHING);
    expect(await dilemmaStatus(id)).toBe('evaluated');
  });

  it.each(['longPress', 'dialog'] as const)('scenario 6 (Ventana, %s): crisis in the Barbell interrupts without writing', async (how) => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own } = await seed(ventanaMiddle());
    await openCommit(id, 'Comprometer Ventana');
    await fillVentana(own);
    await fillBarbell(SAFE, CRISIS);
    if (how === 'longPress') await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');
    else await fireEvent.press(screen.getByRole('button', { name: 'Confirmar con un diálogo' }));
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    expect(alert).not.toHaveBeenCalled();
    expect(await counts()).toEqual(NOTHING);
  });

  it('scenario 8: switching to an Option without a Signal hides the Barbell and does not send, scan or save it', async () => {
    await start();
    const { id, own, sq } = await seed();
    await openCommit(id);
    await fillCommon(own);
    // Crisis text in the hidden part: if it were scanned, it would go to the help resources.
    await fillBarbell(CRISIS, BET);
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.queryByTestId('commit-barbell')).toBeNull();

    // If the user goes back, the text is still in memory.
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell-bet-input').props.value).toBe(BET);
    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));

    await submit();
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen).toHavePathname(`/commit/${id}`);
    expect(
      await db().getFirst('SELECT chosen_option_id, barbell_safe, barbell_bet FROM decision WHERE dilemma_id = ?', [id]),
    ).toEqual({ chosen_option_id: sq, barbell_safe: null, barbell_bet: null });
    expect(screen.queryByTestId('commit-done-barbell')).toBeNull();
  });

  it('scenario 9: in English the section, the bar and the errors are in English; user text is not translated', async () => {
    await start();
    const { id, own } = await seed();
    await act(async () => applyLanguagePreference('en'));
    await openCommit(id, 'Commit decision');
    await fillCommon(own);

    expect(screen.getByRole('header', { name: 'Barbell structure' })).toBeTruthy();
    expect(screen.getByText('BARBELL ~90/10')).toBeTruthy();
    expect(screen.getByText(/^The Engine sees this Option as a middle ground/)).toBeTruthy();
    expect(within(screen.getByTestId('commit-barbell')).getAllByText('OPTIONAL')).toHaveLength(2);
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

  it('scenario 9: no system probabilities and no "%" on the commit screen', async () => {
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    expect(screen.getByTestId('commit-barbell')).toBeTruthy();
    expect(allText().filter((text) => text.includes('%'))).toEqual([]);
  });

  it('scenario 9: the Barbell does not end up in console.*, AsyncStorage or the route, and does not use the network', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'PRIVATE-CONTENT-BARBELL';
    await start();
    const { id, own } = await seed();
    await openCommit(id);
    await fillCommon(own);
    await fillBarbell(`${secret} safe`, `${secret} bet`);
    await submit();
    await screen.findByTestId('commit-done');
    expect(screen).toHavePathname(`/commit/${id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Dilemas' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect(allText().filter((text) => text.includes(secret))).toEqual([]);
  });
});
