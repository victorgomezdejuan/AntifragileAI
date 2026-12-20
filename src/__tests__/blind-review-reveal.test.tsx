// blind-review-reveal: after recording the Actual Outcome, `/blind-review/[id]` offers to reveal (no dialog)
// and shows "Lo que pensabas · Día 0" next to "Lo que ocurrió · Día N", read-only; the list
// gains the Revealed section, which opens the comparison directly. Before revealing nothing sealed
// appears except the Criterion in the form. Screens use `systemClock`: Decisions are
// seeded with `committed_at` relative to real time. Fake notification scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, StyleSheet, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests, type DecisionStatus, type Fulfillment } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const CRITERION = 'Seguir en Lisboa dentro de un año con trabajo';
const PREMORTEM = 'PREMORTEM-VISIBLE no encontramos piso';
const CONTAINMENT = 'CONTAINMENT-VISIBLE mantener el piso de Madrid';
const HIDDEN_SENTINELS = [
  'SENTINEL-LMAX',
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-ASSUMPTION',
  'SENTINEL-FACT-LMAX',
  'SENTINEL-FACT-UPSIDE',
  'SENTINEL-JUSTIFICATION',
  'SENTINEL-ENGINE',
];

/** Hidden even after revealing (the sealed L_max text is shown once revealed: `review-exposure-outcome` D6). */
const REVEALED_HIDDEN_SENTINELS = HIDDEN_SENTINELS.filter((sentinel) => sentinel !== 'SENTINEL-LMAX');

const realFetch = global.fetch;
let fetchMock: jest.Mock;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  setNotificationScheduler(createFakeNotificationScheduler('granted'));
});

afterEach(() => {
  spies.splice(0).forEach((spy) => spy.mockRestore());
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const readRepos = () => repositories(db(), createFixedClock(new Date(0)));
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const textOf = (testID: string) =>
  screen
    .getByTestId(testID)
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children))
    .join('\n');
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

const facts = (optionId: number): OptionFacts => ({
  optionId,
  isStatusQuo: false,
  reversibility: 'no',
  reversalCost: 'high',
  ruinRisk: false,
  ruinDomains: [],
  lMax: { text: 'SENTINEL-FACT-LMAX', boundedness: null, magnitude: 'low' },
  upside: { text: 'SENTINEL-FACT-UPSIDE', shape: 'bounded', magnitude: null },
  harmAccelerates: false,
  gainsFromVariability: true,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  reliesOnUntestedNovelty: true,
  longStandingAlternativeExists: true,
  addsComplexity: false,
  subtractiveAlternativeExists: false,
  locksIn: false,
  opensOptions: null,
});

type SeedOptions = {
  daysAgo: number;
  status?: DecisionStatus;
  option?: string;
  canica?: boolean;
  /** Records via SQL on day 31 with this Fulfillment. */
  recorded?: Fulfillment;
  revealed?: boolean;
};

/**
 * Decision committed `daysAgo` days ago (real time). Ventana with a real sealed Evaluation
 * (chosen Option firm Ventana, concave by doubt, firm Lindy), Pre-mortem and Containment; or Canica
 * with the fixture Evaluation (invalid). Sentinels in everything that must never be shown.
 */
async function seedDecision({ daysAgo, status = 'active', option = 'Aceptar la oferta de Lisboa', canica = false, recorded, revealed = false }: SeedOptions) {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, archetype: 'housing', language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: option, isStatusQuo: false });
  const sealedFacts = { options: [facts(own.id)], candidateAssumptions: [], confirmedByUser: true };
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    ...(canica
      ? { sealedFacts: { options: [{ lMaxText: 'SENTINEL-FACT-LMAX', upsideText: 'SENTINEL-FACT-UPSIDE' }] } }
      : {
          reversibilityClass: 'ventana' as const,
          preMortem: PREMORTEM,
          containmentPlan: CONTAINMENT,
          sealedFacts,
          sealedEvaluation: { ...evaluate(sealedFacts), engineVersion: 'SENTINEL-ENGINE' },
        }),
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: 'SENTINEL-LMAX',
    barbellSafe: 'SENTINEL-SAFE',
    barbellBet: 'SENTINEL-BET',
    engineVersion: 'SENTINEL-ENGINE',
    status,
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'SENTINEL-ASSUMPTION', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'Volvimos a Madrid', fulfillment = ?, unforeseen_shocks_json = '[]' WHERE id = ?",
      [committedAt + 31 * DAY_MS, recorded, review.id],
    );
    if (revealed) {
      await db().run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [committedAt + 32 * DAY_MS, review.id]);
    }
  }
  return { decisionId: decision.id, reviewId: review.id };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openReviewTab(title = 'Revisión') {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname('/review'));
  await screen.findByTestId('review-screen');
}

async function openForm(decisionId: number) {
  await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(decisionId) } }));
}

/** Before revealing: no Confidence, Pre-mortem, Containment or sentinels (the Criterion aside). */
const expectNothingSealed = () => {
  const texts = allText().join('\n');
  HIDDEN_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain('87');
  expect(texts).not.toContain('PREMORTEM-VISIBLE');
  expect(texts).not.toContain('CONTAINMENT-VISIBLE');
  expect(texts).not.toContain('%');
};

/**
 * After revealing: Assumptions, Barbell, Facts, justification, engineVersion and `%` still do not
 * appear; the sealed L_max text only inside its own field (`review-exposure-outcome` D6).
 */
const expectOnlyAllowedContent = () => {
  const texts = allText().join('\n');
  REVEALED_HIDDEN_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(textOf('blind-review-reveal-lmax')).toContain('SENTINEL-LMAX');
  expect(texts).not.toContain('%');
};

const noEditableFields = () => expect(screen.container.queryAll((node) => node.type === 'TextInput')).toHaveLength(0);

describe('Blind Review: reveal (blind-review-reveal)', () => {
  it('scenarios 1/4/6: record → Reveal → read-only comparison; Revealed opens the comparison directly', async () => {
    await start();
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 30.5 });
    await openForm(decisionId);
    await screen.findByTestId('blind-review-screen');
    // Form: only the Criterion (D1 of blind-review-record).
    expectNothingSealed();

    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Me mudé y volví a los tres meses');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
    await fireEvent.press(screen.getByTestId('blind-review-loss-small'));
    await fireEvent.press(screen.getByTestId('blind-review-gain-yes'));
    await fireEvent.press(screen.getByTestId('blind-review-add-shock'));
    await fireEvent.changeText(screen.getByTestId('blind-review-shock-0'), 'La empresa cerró la oficina');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());

    // Recorded: Reveal button with its note, nothing sealed (not even the Criterion).
    const recorded = await screen.findByTestId('blind-review-recorded');
    expect(within(recorded).getByText('El Resultado Real queda fijado: no podrás cambiarlo.')).toBeTruthy();
    expect(within(recorded).getByText('Revelar mi razonamiento original')).toBeTruthy();
    expectNothingSealed();
    expect(allText().join('\n')).not.toContain(CRITERION);
    expect((await readRepos().reviews.getById(reviewId))?.revealedAt).toBeNull();

    // D2: no confirmation dialog.
    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(alert).toHaveBeenCalledTimes(1);
    expect((await readRepos().reviews.getById(reviewId))?.revealedAt).toEqual(expect.any(Number));
    expect((await readRepos().decisions.getById(decisionId))?.status).toBe('reviewed');

    // D7: two stacked blocks, original on top.
    const original = textOf('blind-review-reveal-original');
    expect(original).toContain('Lo que pensabas · Día 0');
    expect(textOf('blind-review-reveal-criterion')).toContain(CRITERION);
    expect(textOf('blind-review-reveal-confidence')).toBe('Tu Confianza Inicial (la escribiste tú)\n87 de 100');
    expect(textOf('blind-review-reveal-premortem')).toContain(PREMORTEM);
    expect(textOf('blind-review-reveal-containment')).toContain(CONTAINMENT);
    // D5: sealed Evaluation as template chips.
    const evaluation = textOf('blind-review-reveal-evaluation');
    expect(evaluation).toContain('VENTANA');
    expect(evaluation).toContain('CÓNCAVO');
    expect(evaluation).toContain('POR DUDA');
    expect(evaluation).toContain('AVISO CÓNCAVO');
    expect(evaluation).toContain('LINDY');
    expect(screen.getByTestId('blind-review-reveal-eval-profile-doubt')).toBeTruthy();
    expect(screen.getByTestId('blind-review-reveal-eval-signal-lindy')).toBeTruthy();
    // Coral only on the Ventana class and the concave profile.
    const tone = (testID: string, label: string) =>
      StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(label).props.style).color;
    expect(tone('blind-review-reveal-eval-class', 'VENTANA')).toBe(semantic.ruin);
    expect(tone('blind-review-reveal-eval-profile', 'CÓNCAVO')).toBe(semantic.ruin);
    expect(tone('blind-review-reveal-eval-warning', 'AVISO CÓNCAVO')).not.toBe(semantic.ruin);

    const outcome = textOf('blind-review-reveal-outcome');
    expect(outcome).toContain('Lo que ocurrió · Día 30');
    expect(textOf('blind-review-reveal-outcome-text')).toContain('Me mudé y volví a los tres meses');
    expect(textOf('blind-review-reveal-fulfillment')).toContain('Parcial');
    expect(textOf('blind-review-reveal-shocks')).toContain('La empresa cerró la oficina');
    // review-exposure-outcome (D8): sealed L_max text and size, loss, benefit and Downside Check.
    expect(textOf('blind-review-reveal-lmax')).toBe('TU L_MAX (PÉRDIDA MÁXIMA)\nSENTINEL-LMAX');
    expect(textOf('blind-review-reveal-lmax-size')).toBe('TAMAÑO DE TU L_MAX\nPequeña');
    expect(textOf('blind-review-reveal-loss')).toBe('PÉRDIDA REAL\nPequeña');
    expect(textOf('blind-review-reveal-gain')).toBe('BENEFICIO INESPERADO\nSí apareció');
    expect(textOf('blind-review-reveal-downside-held')).toContain('DENTRO DE TU L_MAX');
    expect(textOf('blind-review-reveal-locked')).toBe('El Resultado Real es definitivo y ya no se puede editar.');
    expectOnlyAllowedContent();
    noEditableFields();

    // List: moves to Revealed (leaves Recorded) and opens the comparison directly.
    await fireEvent.press(screen.getByTestId('blind-review-back-to-list'));
    await waitFor(() => expect(screen).toHavePathname('/review'));
    const revealedSection = await screen.findByTestId('review-section-revealed');
    expect(within(revealedSection).getByRole('header', { name: 'Reveladas' })).toBeTruthy();
    expect(screen.queryByTestId('review-section-recorded')).toBeNull();
    const card = within(revealedSection).getByTestId(`review-item-${decisionId}`);
    expect(card.props.accessibilityRole).toBe('button');
    expect(within(card).getByText('Revelada: vuelve a ver tu razonamiento original junto a lo que ocurrió.')).toBeTruthy();
    expectNothingSealed();
    await fireEvent.press(card);
    await waitFor(() => expect(screen).toHavePathname(`/blind-review/${decisionId}`));
    await screen.findByTestId('blind-review-reveal');
    expect(screen.queryByTestId('blind-review-reveal-button')).toBeNull();
    expect(textOf('blind-review-reveal-confidence')).toContain('87 de 100');
  });

  it('scenario 1: a Recorded one opened from the list is revealed from "already recorded"', async () => {
    await start();
    const { decisionId } = await seedDecision({ daysAgo: 40, status: 'reviewed', recorded: 'met', option: 'Opción registrada' });
    await openReviewTab();
    const recordedSection = await screen.findByTestId('review-section-recorded');
    await fireEvent.press(within(recordedSection).getByTestId(`review-item-${decisionId}`));
    const already = await screen.findByTestId('blind-review-already-recorded');
    expect(within(already).getByText('El Resultado Real de esta Decisión ya está registrado.')).toBeTruthy();
    expectNothingSealed();
    expect(allText().join('\n')).not.toContain('Volvimos a Madrid');
    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-outcome')).toContain('Lo que ocurrió · Día 31');
    expect(textOf('blind-review-reveal-fulfillment')).toContain('Cumplido');
    expect(textOf('blind-review-reveal-shocks')).toContain('Sin shocks imprevistos.');
    expectOnlyAllowedContent();
  });

  it('scenarios 5/6: Canica without Pre-mortem or Containment and an unrecognizable sealed Evaluation; Reverted stays reverted', async () => {
    await start();
    const canica = await seedDecision({ daysAgo: 40, status: 'reviewed', recorded: 'not_met', canica: true });
    const reverted = await seedDecision({ daysAgo: 200, status: 'reverted', recorded: 'partial', option: 'Opción revertida' });

    await openForm(canica.decisionId);
    await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(screen.queryByTestId('blind-review-reveal-premortem')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-containment')).toBeNull();
    expect(screen.queryByTestId('blind-review-reveal-evaluation')).toBeNull();
    expect(textOf('blind-review-reveal-evaluation-unavailable')).toContain(
      'La Evaluación sellada de esta Decisión no se puede mostrar.',
    );
    expect(textOf('blind-review-reveal-confidence')).toContain('87 de 100');
    expect(textOf('blind-review-reveal-fulfillment')).toContain('No cumplido');
    expectOnlyAllowedContent();

    await openForm(reverted.decisionId);
    await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal-reverted');
    expect((await readRepos().decisions.getById(reverted.decisionId))?.status).toBe('reverted');
    expect((await readRepos().reviews.getById(reverted.reviewId))?.revealedAt).toEqual(expect.any(Number));
  });

  it('reveal error: the code is shown as an alert without revealing anything', async () => {
    await start();
    // Recorded but the Decision is still `active` (a state the app cannot produce): the guard does not write.
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 40, recorded: 'met' });
    await openForm(decisionId);
    await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
    const error = await screen.findByTestId('blind-review-error-message');
    expect(error.props.accessibilityRole).toBe('alert');
    expect(flatten(error.props.children)).toBe('La Decisión ha cambiado mientras tanto. Vuelve a abrir la Revisión.');
    expect(screen.queryByTestId('blind-review-reveal')).toBeNull();
    expect((await readRepos().reviews.getById(reviewId))?.revealedAt).toBeNull();
    expectNothingSealed();
  });

  it('scenario 7: in English, the button, headings, labels and the Revealed section come from the EN catalog', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const { decisionId } = await seedDecision({ daysAgo: 40, status: 'reviewed', recorded: 'partial' });
    const revealed = await seedDecision({ daysAgo: 50, status: 'reviewed', recorded: 'met', revealed: true, option: 'Otra' });
    await openReviewTab('Review');
    expect(within(await screen.findByTestId('review-section-revealed')).getByRole('header', { name: 'Revealed' })).toBeTruthy();
    expect(within(screen.getByTestId(`review-item-${revealed.decisionId}`)).getByText(/^Revealed: see your original/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`review-item-${decisionId}`));
    await screen.findByTestId('blind-review-already-recorded');
    expect(screen.getByText('Reveal my original reasoning')).toBeTruthy();
    expect(screen.getByText('The Actual Outcome is locked: you will not be able to change it.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-original')).toContain('What you thought · Day 0');
    expect(textOf('blind-review-reveal-confidence')).toBe('Your Initial Confidence (you wrote it)\n87 out of 100');
    expect(textOf('blind-review-reveal-premortem')).toContain('YOUR PRE-MORTEM');
    expect(textOf('blind-review-reveal-containment')).toContain('YOUR CONTAINMENT PLAN');
    expect(textOf('blind-review-reveal-evaluation')).toContain('CONCAVE WARNING');
    expect(textOf('blind-review-reveal-outcome')).toContain('What happened · Day 31');
    expect(textOf('blind-review-reveal-fulfillment')).toContain('Partial');
    expect(textOf('blind-review-reveal-locked')).toBe('The Actual Outcome is final and can no longer be edited.');
    expect(screen.getByText('Back to Review')).toBeTruthy();
    // User text is not translated.
    expect(textOf('blind-review-reveal-criterion')).toContain(CRITERION);
    expectOnlyAllowedContent();
  });
});
