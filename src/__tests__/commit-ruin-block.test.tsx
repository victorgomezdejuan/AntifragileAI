// commit-ruin-block: on /commit/[id], choosing an Option with a declared or undeclared risk of Ruin
// in the confirmed Facts shows a block with an explanation and "Correct Facts" and disables sealing;
// correcting the Facts to "No" re-evaluates and lets the Option be sealed. ES and EN. No network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, UNKNOWN, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
const SECRET = 'PRIVATE-CONTENT-RUIN';
const DILEMMA = '¿Avalo el préstamo de mi hermano?';
const OPTION_A = 'Avalar todo el préstamo';
const OPTION_B = 'Avalar una parte acotada';

const ES = {
  title: 'No se puede comprometer esta Opción',
  declared: /^En tus Hechos, esta Opción puede llevarte a la Ruina, a ti o a quienes dependen de ti\./,
  unknown: /^En tus Hechos no has indicado si esta Opción puede llevar a la Ruina\./,
  allOptions: /^Todas las Opciones, incluso dejar las cosas como están, tienen riesgo de Ruina/,
  correctFacts: 'Corregir Hechos',
  question: '¿Puede llevarte a ti, o a quienes dependen de ti, a una pérdida de la que no os recuperéis?',
  hint: 'Ruina: salud, solvencia, reputación, relaciones clave o problemas legales graves, tuyos o de quienes dependen de ti.',
};
const EN = {
  title: 'This Option cannot be committed',
  declared: /^In your Facts, this Option could lead you, or the people who depend on you, to Ruin\./,
  unknown: /^In your Facts you have not stated whether this Option could lead to Ruin\./,
  allOptions: /^Every Option, even leaving things as they are, carries a risk of Ruin in your Facts\./,
  correctFacts: 'Correct Facts',
  question: 'Could it lead you, or the people who depend on you, to a loss you would not recover from?',
  hint: 'Ruin: health, solvency, reputation, key relationships or serious legal trouble, for you or for those who depend on you.',
};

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
  Array.isArray(children)
    ? children.map(flatten).join('')
    : typeof children === 'string' || typeof children === 'number'
      ? String(children)
      : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));

type Ruin = boolean | 'unknown';

const canica = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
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
const ruinValue = (ruin: Ruin) => (ruin === 'unknown' ? UNKNOWN : ruin);
/** Irreversible Option with a bounded L_max and the given Ruin answer. */
const ventana = (ruin: Ruin): OptionFactsAnswers =>
  canica({ reversibility: 'no', ruinRisk: ruinValue(ruin), lMaxText: '12 meses de ahorro', lMaxMagnitude: 'high' });

async function seed(ruinA: Ruin, options: { ruinB?: Ruin; sqRuin?: Ruin; text?: string } = {}) {
  const id = await createDraft(db(), PAST, {
    text: options.text ?? DILEMMA,
    archetype: null,
    options: [OPTION_A, OPTION_B],
    language: 'es',
    statusQuoLabel: SQ_ES,
  });
  const draft = (await loadDraft(db(), id))!;
  const a = draft.options[0].id;
  const b = draft.options[1].id;
  const sq = draft.statusQuo!.id;
  await confirmFacts(db(), PAST, id, {
    [a]: ventana(ruinA),
    [b]: ventana(options.ruinB ?? false),
    [sq]: canica({ ruinRisk: ruinValue(options.sqRuin ?? false) }),
  });
  return { id, a, b, sq };
}

const loadDraftOptions = async (id: number) =>
  (await db().getAll<{ id: number }>('SELECT id FROM option WHERE dilemma_id = ? AND is_status_quo = 0', [id])).map((o) => o.id);

async function start(language: 'es' | 'en' = 'es') {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
  if (language === 'en') await act(async () => applyLanguagePreference('en'));
}

const commitWindowLabel = () => (i18n.language === 'en' ? 'Commit Window' : 'Comprometer Ventana');

async function openCommit(id: number) {
  await act(async () => router.push({ pathname: '/evaluation/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
  await fireEvent.press(screen.getByRole('button', { name: commitWindowLabel() }));
  await waitFor(() => expect(screen).toHavePathname(`/commit/${id}`));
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
const dialogButton = () => screen.getByTestId('commit-ventana-dialog');

/** Fills every field except the Option so that, without the Ruin gate, the form would seal. */
async function fillValidForm(optionId: number) {
  await fireEvent.press(screen.getByTestId(`commit-option-${optionId}`));
  await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), 'Mi hermano dejó de pagar');
  await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), 'Renegociar a los dos meses');
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'Se devuelve sin tocar mis ahorros');
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '60');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), 'Tiene ingresos estables');
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), 'Los tipos no suben');
}

describe.each([
  ['es', ES],
  ['en', EN],
] as const)('Ruin block on the commit screen (%s)', (language, copy) => {
  it('scenario 1: declared Ruin with a bounded L_max blocks; actions disabled and pressing writes nothing', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start(language);
    const { id, a } = await seed(true);
    await openCommit(id);
    expect(screen.queryByTestId('commit-ruin-blocked')).toBeNull();

    await fillValidForm(a);
    expect(screen.getByTestId('commit-ruin-blocked')).toBeTruthy();
    expect(screen.getByRole('header', { name: copy.title })).toBeTruthy();
    expect(screen.getByText(copy.declared)).toBeTruthy();
    expect(screen.queryByText(copy.unknown)).toBeNull();
    expect(screen.queryByTestId('commit-ruin-all-options')).toBeNull();
    expect(screen.getByTestId('commit-ruin-correct-facts')).toBeTruthy();
    // The block sits right after "Chosen option"; the L_max of the Option is bounded (no L_max block).
    expect(screen.queryByTestId('commit-ventana-lmax-blocked')).toBeNull();

    expect(holdButton()).toBeDisabled();
    expect(dialogButton()).toBeDisabled();
    await fireEvent(holdButton(), 'longPress');
    await fireEvent.press(dialogButton());
    expect(alert).not.toHaveBeenCalled();
    expect(screen.queryByTestId('commit-done')).toBeNull();
    expect(await counts()).toEqual(NOTHING);
    expect(await dilemmaStatus(id)).toBe('evaluated');

    // No system probability and no "%" on the commit screen (the Confidence suffix reads "de 100").
    expect(allText().filter((text) => text.includes('%'))).toEqual([]);
  });

  it('scenario 2: undeclared Ruin ("I don\'t know") shows the unknown text and blocks', async () => {
    await start(language);
    const { id, a } = await seed('unknown');
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${a}`));
    expect(screen.getByText(copy.unknown)).toBeTruthy();
    expect(screen.queryByText(copy.declared)).toBeNull();
    expect(holdButton()).toBeDisabled();
    expect(dialogButton()).toBeDisabled();
  });

  it('scenario 3: switching to a non-ruinous Option hides the block and commits', async () => {
    await start(language);
    const { id, a, b } = await seed(true);
    await openCommit(id);
    await fillValidForm(a);
    expect(screen.getByTestId('commit-ruin-blocked')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(`commit-option-${b}`));
    expect(screen.queryByTestId('commit-ruin-blocked')).toBeNull();
    expect(holdButton()).toBeEnabled();
    await fireEvent(holdButton(), 'longPress');
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(await db().getFirst('SELECT chosen_option_id FROM decision')).toEqual({ chosen_option_id: b });
  });

  it('scenario 4: every Option with Ruin (status quo included) adds the all-Options note to any choice', async () => {
    await start(language);
    const { id, a, b, sq } = await seed(true, { ruinB: 'unknown', sqRuin: true });
    await openCommit(id);
    for (const optionId of [a, b, sq]) {
      await fireEvent.press(screen.getByTestId(`commit-option-${optionId}`));
      expect(screen.getByTestId('commit-ruin-blocked')).toBeTruthy();
      expect(screen.getByText(copy.allOptions)).toBeTruthy();
      expect(holdButton()).toBeDisabled();
    }
    expect(await counts()).toEqual(NOTHING);
  });

  it('scenarios 5 and 8: Correct Facts -> new Ruin question -> "No" -> re-evaluated -> the Option is sealed', async () => {
    await start(language);
    const { id, a } = await seed(true);
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${a}`));
    await fireEvent.press(screen.getByRole('button', { name: copy.correctFacts }));
    await waitFor(() => expect(screen).toHavePathname(`/facts/${id}`));
    await screen.findByTestId('facts-form');

    // New wording of the Ruin question, once per Option; saved answers are kept.
    expect(screen.getAllByText(copy.question)).toHaveLength(3);
    expect(screen.getAllByText(copy.hint)).toHaveLength(3);
    expect(screen.getByTestId(`fact-${a}-ruinRisk-yes`).props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByTestId(`fact-${a}-ruinRisk-no`));
    // engine-fragility-test: with no Ruin and a bounded loss, the fragility questions now apply.
    await fireEvent.press(screen.getByTestId(`fact-${a}-harmAccelerates-no`));
    await fireEvent.press(screen.getByTestId(`fact-${a}-gainsFromVariability-yes`));
    await fireEvent.press(screen.getByRole('button', { name: language === 'en' ? 'Confirm Facts' : 'Confirmar Hechos' }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${id}`));
    await screen.findByTestId('evaluation-screen');

    await fireEvent.press(screen.getByRole('button', { name: commitWindowLabel() }));
    await waitFor(() => expect(screen).toHavePathname(`/commit/${id}`));
    await screen.findByTestId('commit-screen');
    await fillValidForm(a);
    expect(screen.queryByTestId('commit-ruin-blocked')).toBeNull();
    await fireEvent(holdButton(), 'longPress');
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(await db().getFirst('SELECT chosen_option_id, reversibility_class FROM decision')).toEqual({
      chosen_option_id: a,
      reversibility_class: 'ventana',
    });
    expect(await dilemmaStatus(id)).toBe('committed');
  });
});

describe('privacy (scenario 9)', () => {
  it('the blocked flow writes no content to console.* or AsyncStorage and does not use the network', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    await start();
    const { id, a } = await seed(true, { text: `${SECRET} dilema` });
    await openCommit(id);
    await fillValidForm(a);
    await fireEvent(holdButton(), 'longPress');
    expect(await counts()).toEqual(NOTHING);
    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(SECRET))).toEqual([]);
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).not.toContain(SECRET);
  });

  it('guided-dilemma-flow: a status quo without Facts cannot be committed and offers answering them', async () => {
    await start();
    const { id, a, sq } = await seed(true, { ruinB: true });
    await confirmFacts(db(), PAST, id, Object.fromEntries((await loadDraftOptions(id)).map((o) => [o, ventana(true)])));
    await openCommit(id);

    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    expect(screen.getByTestId('commit-not-compared')).toBeTruthy();
    // It is not reported as Ruin or as an unknown maximum loss: it was simply not asked about.
    expect(screen.queryByText(ES.title)).toBeNull();
    expect(screen.getByTestId('commit-ventana-submit').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId(`commit-option-${a}`));
    expect(screen.queryByTestId('commit-not-compared')).toBeNull();
    expect(screen.getByText(ES.title)).toBeTruthy();

    await fireEvent.press(screen.getByTestId(`commit-option-${sq}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Responder por no actuar' }));
    expect(screen).toHavePathname(`/facts/${id}`);
    await screen.findByTestId('facts-form');
    expect(screen.getByTestId(`fact-${sq}-reversibility-yes`)).toBeTruthy();
    expect((await counts()).decision).toBe(0);
  });
});
