// blind-review-record: la pestaña Revisión lista las Revisiones a Ciegas Disponibles, Programadas y
// Registradas; `/blind-review/[id]` registra el Resultado Real (Cumplimiento y shocks) tras un diálogo de
// confirmación, sin mostrar el Razonamiento Sellado (salvo el Criterio, D1), con gate de crisis.
// Las pantallas usan `systemClock`: las Decisiones se siembran con `committed_at` relativo a la hora
// real (−31 d, −29 d, −230 d…). Planificador de notificaciones falso; sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, StyleSheet, type AlertButton } from 'react-native';

import { getDatabase, resetDatabaseForTests, type DecisionStatus } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const CRITERION = 'Seguir en Lisboa dentro de un año con trabajo';
const SEALED_SENTINELS = [
  'CENTINELA-LMAX',
  'CENTINELA-PREMORTEM',
  'CENTINELA-CONTENCION',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
  'CENTINELA-SUPUESTO',
  'CENTINELA-HECHO-LMAX',
  'CENTINELA-HECHO-UPSIDE',
  'CENTINELA-JUSTIFICACION',
];
const CRISIS_TEXT = 'Desde entonces pienso en quitarme la vida';

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let fake: FakeNotificationScheduler;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  fake = createFakeNotificationScheduler('granted');
  setNotificationScheduler(fake);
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
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

type SeedOptions = { daysAgo: number; status?: DecisionStatus; option?: string; recorded?: boolean; statusQuo?: boolean };

/** Decisión comprometida hace `daysAgo` días (hora real) con Razonamiento Sellado centinela. */
async function seedDecision({ daysAgo, status = 'active', option = 'Aceptar la oferta de Lisboa', recorded = false, statusQuo = false }: SeedOptions) {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, archetype: 'housing', language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: option, isStatusQuo: statusQuo });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    successCriterion: CRITERION,
    initialConfidence: 87,
    lMax: 'CENTINELA-LMAX',
    preMortem: 'CENTINELA-PREMORTEM',
    containmentPlan: 'CENTINELA-CONTENCION',
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    sealedFacts: { options: [{ lMaxText: 'CENTINELA-HECHO-LMAX', upsideText: 'CENTINELA-HECHO-UPSIDE' }] },
    status,
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'CENTINELA-SUPUESTO', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE id = ?",
      [committedAt + 31 * DAY_MS, review.id],
    );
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

const expectNoSealedContent = () => {
  const texts = allText().join('\n');
  SEALED_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain('87');
  expect(texts).not.toContain('%');
  // Sin Barra Barbell (D2).
  expect(screen.queryByText(/BARBELL/)).toBeNull();
};

describe('Revisión a Ciegas: registro (blind-review-record)', () => {
  it('escenario 1/3/4: la pestaña lista Disponibles, Programadas y Registradas; promueve a pending_review; nada sellado', async () => {
    await start();
    const available = await seedDecision({ daysAgo: 31, option: 'Opción disponible', statusQuo: true });
    const scheduled = await seedDecision({ daysAgo: 29, option: 'Opción programada' });
    const reverted = await seedDecision({ daysAgo: 230, status: 'reverted', option: 'Opción revertida' });
    const recorded = await seedDecision({ daysAgo: 40, status: 'reviewed', option: 'Opción registrada', recorded: true });
    await seedDecision({ daysAgo: 40, status: 'archived', option: 'Opción archivada' });
    await openReviewTab();

    const availableSection = await screen.findByTestId('review-section-available');
    expect(within(availableSection).getByRole('header', { name: 'Disponibles' })).toBeTruthy();
    // Disponibles por scheduled_for ASC: la Revertida (−230 d) antes que la de −31 d.
    const availableIds = within(availableSection)
      .getAllByTestId(/^review-item-\d+$/)
      .map((node) => node.props.testID);
    expect(availableIds).toEqual([`review-item-${reverted.decisionId}`, `review-item-${available.decisionId}`]);
    expect(screen.getByTestId(`review-item-reverted-${reverted.decisionId}`)).toBeTruthy();
    expect(within(screen.getByTestId(`review-item-${available.decisionId}`)).getByText('STATU QUO')).toBeTruthy();
    expect(screen.getByTestId(`review-item-${available.decisionId}`).props.accessibilityRole).toBe('button');

    const scheduledSection = screen.getByTestId('review-section-scheduled');
    expect(within(scheduledSection).getByTestId(`review-item-${scheduled.decisionId}`).props.accessibilityRole).toBeUndefined();
    expect(flatten(screen.getByTestId(`review-item-days-${scheduled.decisionId}`).props.children)).toBe('Disponible en 1 día');
    expect(within(screen.getByTestId('review-section-recorded')).getByTestId(`review-item-${recorded.decisionId}`)).toBeTruthy();
    expect(screen.queryByText('Opción archivada')).toBeNull();

    // Chip REVERTIDA neutro; el chip de clase Canica no es coral.
    const revertedChip = within(screen.getByTestId(`review-item-reverted-${reverted.decisionId}`)).getByText('REVERTIDA');
    expect(StyleSheet.flatten(revertedChip.props.style).color).not.toBe(semantic.ruin);

    expectNoSealedContent();
    expect(allText().join('\n')).not.toContain(CRITERION);

    // D4: la lista se carga después de `promoteDueReviews`: la de −31 d ya es pending_review; la
    // Revertida y la programada no cambian. (Sin `waitFor` asíncrono: deja act colgados entre tests.)
    expect((await readRepos().decisions.getById(available.decisionId))?.status).toBe('pending_review');
    expect((await readRepos().decisions.getById(reverted.decisionId))?.status).toBe('reverted');
    expect((await readRepos().decisions.getById(scheduled.decisionId))?.status).toBe('active');
  });

  it('escenario 2/4: registro feliz con diálogo: Revisada, sale de Activas, cancela checkin-<id> y aparece en Registradas', async () => {
    await start();
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 30.5 });
    fake.schedule(`checkin-${decisionId}`);
    fake.schedule(`review-${decisionId}`);
    fake.schedule('other-99');
    await openReviewTab();
    await fireEvent.press(await screen.findByTestId(`review-item-${decisionId}`));
    await waitFor(() => expect(screen).toHavePathname(`/blind-review/${decisionId}`));
    await screen.findByTestId('blind-review-screen');

    expect(screen.getByTestId('blind-review-option').props.children).toBe('Aceptar la oferta de Lisboa');
    expect(screen.getByTestId('blind-review-dilemma').props.children).toBe(DILEMMA);
    expect(flatten(within(screen.getByTestId('blind-review-day')).getByText(/.+/).props.children)).toBe('Día 30');
    expect(within(screen.getByTestId('blind-review-shield')).getByText(
      'Tu razonamiento original está oculto hasta que registres lo que ocurrió',
      { exact: false },
    )).toBeTruthy();
    // D1: el Criterio sí se muestra.
    expect(within(screen.getByTestId('blind-review-criterion')).getByText(CRITERION)).toBeTruthy();
    expectNoSealedContent();
    const radios = ['met', 'partial', 'not_met'].map((v) => screen.getByTestId(`blind-review-fulfillment-${v}`));
    radios.forEach((radio) => {
      expect(radio.props.accessibilityRole).toBe('radio');
      expect(radio.props.accessibilityState).toMatchObject({ checked: false });
    });

    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), '  Me mudé y volví a los tres meses  ');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-partial'));
    expect(screen.getByTestId('blind-review-fulfillment-partial').props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId('blind-review-add-shock'));
    await fireEvent.changeText(screen.getByTestId('blind-review-shock-0'), ' La empresa cerró la oficina ');

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(alert).toHaveBeenCalledTimes(1);
    let [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Registrar es definitivo');
    expect(body).not.toContain('Lisboa');
    expect(buttons.map((b) => b.text)).toEqual(['Cancelar', 'Registrar']);
    // Cancelar no escribe nada.
    await act(async () => buttons[0].onPress?.());
    expect((await readRepos().reviews.getById(reviewId))?.recordedAt).toBeNull();

    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    [title, body, buttons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    const done = await screen.findByTestId('blind-review-recorded');
    expect(within(done).getByText(/Resultado Real registrado; ya puedes compararlo/)).toBeTruthy();
    expectNoSealedContent();

    const review = await readRepos().reviews.getById(reviewId);
    expect(review).toMatchObject({
      actualOutcome: 'Me mudé y volví a los tres meses',
      fulfillment: 'partial',
      unforeseenShocks: ['La empresa cerró la oficina'],
      revealedAt: null,
    });
    expect(review?.recordedAt).toEqual(expect.any(Number));
    expect((await readRepos().decisions.getById(decisionId))?.status).toBe('reviewed');
    expect(fake.scheduled()).not.toContain(`checkin-${decisionId}`);
    expect(fake.scheduled()).not.toContain(`review-${decisionId}`);
    expect(fake.scheduled()).toContain('other-99');

    await fireEvent.press(screen.getByTestId('blind-review-back-to-list'));
    await waitFor(() => expect(screen).toHavePathname('/review'));
    const recordedSection = await screen.findByTestId('review-section-recorded');
    expect(within(recordedSection).getByTestId(`review-item-${decisionId}`)).toBeTruthy();
    expect(screen.queryByTestId('review-section-available')).toBeNull();

    await fireEvent.press(tabButton('Activas'));
    await screen.findByTestId('active-decisions-empty');

    // Abrir una Registrada muestra que ya está registrada (sin contenido).
    await openForm(decisionId);
    expect(await screen.findByTestId('blind-review-already-recorded')).toBeTruthy();
    expect(allText().join('\n')).not.toContain('Me mudé');
  });

  it('escenario 3: una Revertida tardía se registra y sigue reverted', async () => {
    await start();
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 230, status: 'reverted' });
    await openForm(decisionId);
    await screen.findByTestId('blind-review-screen');
    expect(screen.getByTestId('blind-review-reverted')).toBeTruthy();
    expect(flatten(within(screen.getByTestId('blind-review-day')).getByText(/.+/).props.children)).toBe('Día 230');
    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'La revertí y salió bien');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-not_met'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await screen.findByTestId('blind-review-recorded');
    expect((await readRepos().decisions.getById(decisionId))?.status).toBe('reverted');
    expect(await readRepos().reviews.getById(reviewId)).toMatchObject({ fulfillment: 'not_met', unforeseenShocks: [] });
  });

  it.each([
    ['el Resultado Real', 'outcome'],
    ['un shock', 'shock'],
  ])('escenario 5: con una Señal de crisis en %s navega a /help-resources sin diálogo ni escritura', async (_n, where) => {
    await start();
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 31 });
    await openForm(decisionId);
    await screen.findByTestId('blind-review-screen');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), where === 'outcome' ? CRISIS_TEXT : 'Todo bien');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-met'));
    if (where === 'shock') {
      await fireEvent.press(screen.getByTestId('blind-review-add-shock'));
      await fireEvent.changeText(screen.getByTestId('blind-review-shock-0'), CRISIS_TEXT);
    }
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    expect(alert).not.toHaveBeenCalled();
    expect((await readRepos().reviews.getById(reviewId))?.recordedAt).toBeNull();
    expect((await readRepos().decisions.getById(decisionId))?.status).toBe('active');
  });

  it('escenario 6: sin Cumplimiento o sin texto muestra el error por código sin diálogo; hasta 3 shocks y se pueden quitar', async () => {
    await start();
    const { decisionId, reviewId } = await seedDecision({ daysAgo: 31 });
    await openForm(decisionId);
    await screen.findByTestId('blind-review-screen');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);

    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(flatten(screen.getByTestId('blind-review-error-message').props.children)).toBe(
      'Escribe el Resultado Real (máximo 1000 caracteres).',
    );
    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'Algo pasó');
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    expect(flatten(screen.getByTestId('blind-review-error-message').props.children)).toBe(
      'Elige si cumpliste tu Criterio de Éxito.',
    );
    expect(alert).not.toHaveBeenCalled();

    for (let i = 0; i < 3; i += 1) await fireEvent.press(screen.getByTestId('blind-review-add-shock'));
    expect(screen.queryByTestId('blind-review-add-shock')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('blind-review-shock-2'), 'tercero');
    await fireEvent.press(screen.getByTestId('blind-review-remove-shock-0'));
    expect(screen.queryByTestId('blind-review-shock-2')).toBeNull();
    expect(screen.getByTestId('blind-review-shock-1').props.value).toBe('tercero');
    expect(screen.getByTestId('blind-review-add-shock')).toBeTruthy();
    expect((await readRepos().reviews.getById(reviewId))?.recordedAt).toBeNull();
  });

  it('escenario 1/7: deep link a una Programada, un id inválido o inexistente no muestra el formulario', async () => {
    await start();
    const { decisionId } = await seedDecision({ daysAgo: 25 });
    await openForm(decisionId);
    const scheduled = await screen.findByTestId('blind-review-scheduled');
    expect(within(scheduled).getByText('Esta Revisión a Ciegas estará disponible en 5 días.')).toBeTruthy();
    expectNoSealedContent();
    expect(allText().join('\n')).not.toContain(CRITERION);

    await act(async () => router.push('/blind-review/abc'));
    expect(await screen.findByTestId('blind-review-unavailable')).toBeTruthy();
    await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: '999' } }));
    expect(await screen.findByTestId('blind-review-unavailable')).toBeTruthy();
  });

  it('escenario 7: en inglés la lista, el formulario y el diálogo salen del catálogo EN; el texto del usuario no se traduce', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const { decisionId } = await seedDecision({ daysAgo: 31 });
    await seedDecision({ daysAgo: 28, option: 'Otra' });
    await openReviewTab('Review');
    expect(within(await screen.findByTestId('review-section-available')).getByRole('header', { name: 'Available' })).toBeTruthy();
    expect(within(screen.getByTestId('review-section-scheduled')).getByText('Available in 2 days')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Review the Decision Aceptar la oferta de Lisboa' }));
    await screen.findByTestId('blind-review-screen');
    expect(screen.getByText('Your original reasoning stays hidden until you record what happened.')).toBeTruthy();
    expect(screen.getByText('YOUR SUCCESS CRITERION')).toBeTruthy();
    expect(screen.getByText(CRITERION)).toBeTruthy();
    expect(screen.getByText('Met')).toBeTruthy();
    expect(screen.getByText('Partial')).toBeTruthy();
    expect(screen.getByText('Not met')).toBeTruthy();
    expect(flatten(within(screen.getByTestId('blind-review-day')).getByText(/.+/).props.children)).toBe('Day 31');
    expectNoSealedContent();

    await fireEvent.changeText(screen.getByTestId('blind-review-outcome'), 'It went fine');
    await fireEvent.press(screen.getByTestId('blind-review-fulfillment-met'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('blind-review-submit'));
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Recording is final');
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Record']);
    await act(async () => buttons[1].onPress?.());
    expect(await screen.findByText('Back to Review')).toBeTruthy();
    expect((await readRepos().decisions.getById(decisionId))?.status).toBe('reviewed');
  });

  it('sin Revisiones muestra el estado vacío con el header Revisión', async () => {
    await start();
    await openReviewTab();
    expect(await screen.findByTestId('review-empty')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Revisión' })).toBeTruthy();
  });
});
