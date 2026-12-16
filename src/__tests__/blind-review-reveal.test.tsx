// blind-review-reveal: tras registrar el Resultado Real, `/blind-review/[id]` ofrece revelar (sin diálogo)
// y muestra "Lo que pensabas · Día 0" junto a "Lo que ocurrió · Día N", de solo lectura; la lista
// gana la sección Reveladas, que abre directamente la comparación. Antes de revelar no aparece nada
// sellado salvo el Criterio en el formulario. Las pantallas usan `systemClock`: las Decisiones se
// siembran con `committed_at` relativo a la hora real. Planificador de notificaciones falso; sin red.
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
const CONTAINMENT = 'CONTENCION-VISIBLE mantener el piso de Madrid';
const HIDDEN_SENTINELS = [
  'CENTINELA-LMAX',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
  'CENTINELA-SUPUESTO',
  'CENTINELA-HECHO-LMAX',
  'CENTINELA-HECHO-UPSIDE',
  'CENTINELA-JUSTIFICACION',
  'CENTINELA-ENGINE',
];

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
  lMax: { text: 'CENTINELA-HECHO-LMAX', boundedness: null, magnitude: 'low' },
  upside: { text: 'CENTINELA-HECHO-UPSIDE', shape: 'bounded' },
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  reliesOnUntestedNovelty: true,
  longStandingAlternativeExists: true,
  addsComplexity: false,
  subtractiveAlternativeExists: false,
});

type SeedOptions = {
  daysAgo: number;
  status?: DecisionStatus;
  option?: string;
  canica?: boolean;
  /** Registra por SQL el día 31 con este Cumplimiento. */
  recorded?: Fulfillment;
  revealed?: boolean;
};

/**
 * Decisión comprometida hace `daysAgo` días (hora real). Ventana con Evaluación sellada real
 * (Opción elegida Ventana firme, cóncava por duda, Lindy firme), Pre-mortem y Contención; o Canica
 * con la Evaluación del fixture (no válida). Centinelas en todo lo que nunca debe mostrarse.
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
      ? { sealedFacts: { options: [{ lMaxText: 'CENTINELA-HECHO-LMAX', upsideText: 'CENTINELA-HECHO-UPSIDE' }] } }
      : {
          reversibilityClass: 'ventana' as const,
          preMortem: PREMORTEM,
          containmentPlan: CONTAINMENT,
          sealedFacts,
          sealedEvaluation: { ...evaluate(sealedFacts), engineVersion: 'CENTINELA-ENGINE' },
        }),
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: 'CENTINELA-LMAX',
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    engineVersion: 'CENTINELA-ENGINE',
    status,
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'CENTINELA-SUPUESTO', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'Volvimos a Madrid', fulfillment = ?, unforeseen_shocks_json = '[]' WHERE id = ?",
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

/** Antes de revelar: sin Confianza, Pre-mortem, Contención ni centinelas (el Criterio, aparte). */
const expectNothingSealed = () => {
  const texts = allText().join('\n');
  HIDDEN_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain('87');
  expect(texts).not.toContain('PREMORTEM-VISIBLE');
  expect(texts).not.toContain('CONTENCION-VISIBLE');
  expect(texts).not.toContain('%');
};

/** Tras revelar: siguen sin aparecer L_max, Supuestos, Barbell, Hechos, justificación, engineVersion ni `%`. */
const expectOnlyAllowedContent = () => {
  const texts = allText().join('\n');
  HIDDEN_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain('%');
};

const noEditableFields = () => expect(screen.container.queryAll((node) => node.type === 'TextInput')).toHaveLength(0);

describe('Revisión a Ciegas: revelado (blind-review-reveal)', () => {
  it('escenarios 1/4/6: registrar → Revelar → comparación de solo lectura; Reveladas abre directamente la comparación', async () => {
    await start();
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 30.5 });
    await openForm(decisionId);
    await screen.findByTestId('blind-review-screen');
    // Formulario: solo el Criterio (D1 de blind-review-record).
    expectNothingSealed();

    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Me mudé y volví a los tres meses');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
    await fireEvent.press(screen.getByTestId('blind-review-add-shock'));
    await fireEvent.changeText(screen.getByTestId('blind-review-shock-0'), 'La empresa cerró la oficina');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());

    // Registrado: botón Revelar con su nota, sin nada sellado (ni el Criterio).
    const recorded = await screen.findByTestId('blind-review-recorded');
    expect(within(recorded).getByText('El Resultado Real queda fijado: no podrás cambiarlo.')).toBeTruthy();
    expect(within(recorded).getByText('Revelar mi razonamiento original')).toBeTruthy();
    expectNothingSealed();
    expect(allText().join('\n')).not.toContain(CRITERION);
    expect((await readRepos().reviews.getById(reviewId))?.revealedAt).toBeNull();

    // D2: sin diálogo de confirmación.
    await fireEvent.press(screen.getByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    expect(alert).toHaveBeenCalledTimes(1);
    expect((await readRepos().reviews.getById(reviewId))?.revealedAt).toEqual(expect.any(Number));
    expect((await readRepos().decisions.getById(decisionId))?.status).toBe('reviewed');

    // D7: dos bloques apilados, original arriba.
    const original = textOf('blind-review-reveal-original');
    expect(original).toContain('Lo que pensabas · Día 0');
    expect(textOf('blind-review-reveal-criterion')).toContain(CRITERION);
    expect(textOf('blind-review-reveal-confidence')).toBe('Tu Confianza Inicial (la escribiste tú)\n87 de 100');
    expect(textOf('blind-review-reveal-premortem')).toContain(PREMORTEM);
    expect(textOf('blind-review-reveal-containment')).toContain(CONTAINMENT);
    // D5: Evaluación sellada como chips de plantilla.
    const evaluation = textOf('blind-review-reveal-evaluation');
    expect(evaluation).toContain('VENTANA');
    expect(evaluation).toContain('CÓNCAVO');
    expect(evaluation).toContain('POR DUDA');
    expect(evaluation).toContain('AVISO CÓNCAVO');
    expect(evaluation).toContain('LINDY');
    expect(screen.getByTestId('blind-review-reveal-eval-profile-doubt')).toBeTruthy();
    expect(screen.getByTestId('blind-review-reveal-eval-signal-lindy')).toBeTruthy();
    // Coral solo en la clase Ventana y en el perfil cóncavo.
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
    expect(textOf('blind-review-reveal-locked')).toBe('El Resultado Real es definitivo y ya no se puede editar.');
    expectOnlyAllowedContent();
    noEditableFields();

    // Lista: pasa a Reveladas (sale de Registradas) y abre directamente la comparación.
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

  it('escenario 1: una Registrada abierta desde la lista se revela desde "ya registrado"', async () => {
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

  it('escenarios 5/6: Canica sin Pre-mortem ni Contención y Evaluación sellada no reconocible; Revertida sigue reverted', async () => {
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

  it('error de revelado: se muestra el código como alerta sin revelar nada', async () => {
    await start();
    // Registrada pero la Decisión sigue `active` (estado imposible por la app): la guarda no escribe.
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

  it('escenario 7: en inglés el botón, los encabezados, las etiquetas y la sección Revealed salen del catálogo EN', async () => {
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
    // El texto del usuario no se traduce.
    expect(textOf('blind-review-reveal-criterion')).toContain(CRITERION);
    expectOnlyAllowedContent();
  });
});
