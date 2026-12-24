// beta-anonymous-events: opt-in consent in Settings and four anonymous events emitted from
// the UI (confirmed Facts, committed Canica/Ventana Decision, Check-in with changes and "Todo sigue
// igual", revealed Review). The gate is replaced by the real one with a fake `https://` endpoint and
// `fetch`; consent is the real AsyncStorage one. `global.fetch` is never called.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import type { ClientFetch } from '@/llm/client';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import {
  BETA_EVENTS_CONSENT_KEY,
  BETA_EVENTS_ID_KEY,
  BETA_ID_PATTERN,
  createRecordBetaEvent,
  grantBetaEventsConsent,
  setRecordBetaEvent,
  type BetaEvent,
  type BetaEventResult,
} from '@/telemetry';
import '@/navigation/testing/preloadRoutes';

const ENDPOINT = 'https://events.test/beta';
const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
// Seeded user content: must never appear in a sent body.
const SECRETS = {
  facts: 'DILEMMA-SECRET-FACTS',
  canica: 'DILEMMA-SECRET-CANICA',
  ventana: 'DILEMMA-SECRET-VENTANA',
  option: 'OPTION-SECRET',
  lMax: 'LMAX-SECRET',
  criterion: 'CRITERION-SECRET',
  assumption: 'ASSUMPTION-SECRET',
  premortem: 'PREMORTEM-SECRET',
  containment: 'CONTAINMENT-SECRET',
  checkin: 'DILEMMA-SECRET-CHECKIN',
  review: 'DILEMMA-SECRET-REVIEW',
  outcome: 'OUTCOME-SECRET',
};

const realFetch = global.fetch;
let globalFetch: jest.Mock;
let fakeFetch: jest.Mock<ReturnType<ClientFetch>, Parameters<ClientFetch>>;
let calls: BetaEvent[];
let results: BetaEventResult[];
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  globalFetch = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = globalFetch;
  setNotificationScheduler(createFakeNotificationScheduler('granted'));
  fakeFetch = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({ status: 204, text: async () => '' }));
  calls = [];
  results = [];
  const real = createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn: fakeFetch });
  setRecordBetaEvent(async (event) => {
    calls.push(event);
    const result = await real(event);
    results.push(result);
    return result;
  });
  // The console is observed without silencing it (the database logs its migration with `console.info`).
  (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((method) => spies.push(jest.spyOn(console, method)));
});

afterEach(async () => {
  // Nothing from telemetry or user content ends up in the console.
  const logged = JSON.stringify(spies.map((spy) => spy.mock.calls));
  spies.splice(0).forEach((spy) => spy.mockRestore());
  setRecordBetaEvent();
  setNotificationScheduler(noopNotificationScheduler);
  expect(globalFetch).not.toHaveBeenCalled();
  Object.values(SECRETS).forEach((secret) => expect(logged).not.toContain(secret));
  expect(logged).not.toMatch(/beta|telemetr|events\.test/i);
  global.fetch = realFetch;
  await i18n.changeLanguage('es');
});

const db = () => getDatabase();
const sentBodies = () => fakeFetch.mock.calls.map(([, init]) => init.body);
const waitForResults = (n: number) => waitFor(() => expect(results).toHaveLength(n));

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
const ventana = (): OptionFactsAnswers =>
  canica({ reversibility: 'no', lMaxText: SECRETS.lMax, lMaxBoundedness: 'bounded', lMaxMagnitude: 'high' });

async function seedDraft(text: string) {
  const id = await createDraft(db(), PAST, { text, archetype: null, options: [SECRETS.option], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options[0].id, sq: draft.statusQuo!.id };
}

async function seedEvaluated(kind: 'canica' | 'ventana') {
  const seeded = await seedDraft(kind === 'canica' ? SECRETS.canica : SECRETS.ventana);
  // Confirming through the service does not emit (domain services do not import `@/telemetry`).
  await confirmFacts(db(), PAST, seeded.id, { [seeded.own]: kind === 'canica' ? canica() : ventana(), [seeded.sq]: canica() });
  return seeded;
}

/** In-flight (or already reviewed) Decision seeded with real time, with one Assumption and its Review. */
async function seedDecision(text: string, recorded = false) {
  const committedAt = Date.now() - (recorded ? 31 : 1) * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text, language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: SECRETS.option, isStatusQuo: false });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    successCriterion: SECRETS.criterion,
    status: recorded ? 'reviewed' : 'active',
  });
  const assumption = await repos.assumptions.create({ decisionId: decision.id, position: 0, text: SECRETS.assumption, weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = ?, fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE id = ?",
      [committedAt + 30 * DAY_MS, SECRETS.outcome, review.id],
    );
  }
  return { decisionId: decision.id, assumptionId: assumption.id, reviewId: review.id };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

const push = (pathname: '/facts/[id]' | '/commit/[id]' | '/checkin/[id]' | '/blind-review/[id]', id: number) =>
  act(async () => router.push({ pathname, params: { id: String(id) } }));

async function fillCommon(own: number) {
  await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), SECRETS.criterion);
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), SECRETS.assumption);
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), `${SECRETS.assumption}-2`);
}

/**
 * The user actions that emit, in order: confirm Facts, commit Canica, commit Ventana,
 * Check-in with changes, "Todo sigue igual", reveal and, finally, reveal a Review that was
 * already revealed (does not emit). Returns the created entity ids to check the bodies.
 */
async function runAllActions() {
  const ids: number[] = [];

  // 1) dilema_evaluado: Facts form.
  const facts = await seedDraft(SECRETS.facts);
  ids.push(facts.id, facts.own, facts.sq);
  await push('/facts/[id]', facts.id);
  await screen.findByTestId('facts-form');
  await fireEvent.press(screen.getByTestId('facts-status-quo-toggle'));
  for (const optionId of [facts.own, facts.sq]) {
    for (const [field, key] of [
      ['reversibility', 'no'],
      ['ruinRisk', 'no'],
      ['lMaxBoundedness', 'unbounded'],
      ['upsideShape', 'unknown'],
      ['addsComplexity', 'no'],
      ['reliesOnUntestedNovelty', 'no'],
      ['affectsOthers', 'unknown'],
      ['reliesOnAdviceWithoutSkin', 'no'],
      ['locksIn', 'no'],
    ]) {
      await fireEvent.press(screen.getByTestId(`fact-${optionId}-${field}-${key}`));
    }
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Confirmar Hechos' }));
  await waitFor(() => expect(screen).toHavePathname(`/evaluation/${facts.id}`));
  await waitForResults(1);

  // 2) decision_comprometida (Canica).
  const canicaSeed = await seedEvaluated('canica');
  ids.push(canicaSeed.id, canicaSeed.own);
  await push('/commit/[id]', canicaSeed.id);
  await screen.findByTestId('commit-screen');
  await fillCommon(canicaSeed.own);
  await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
  await screen.findByTestId('commit-done');
  await waitForResults(2);

  // 3) decision_comprometida (Ventana), with a long press.
  const ventanaSeed = await seedEvaluated('ventana');
  ids.push(ventanaSeed.id, ventanaSeed.own);
  await push('/commit/[id]', ventanaSeed.id);
  await screen.findByTestId('commit-screen');
  await fillCommon(ventanaSeed.own);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), SECRETS.premortem);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), SECRETS.containment);
  await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');
  await screen.findByTestId('commit-done');
  await waitForResults(3);

  // 4) checkin_completado with changes and 5) "Todo sigue igual".
  const checkin = await seedDecision(SECRETS.checkin);
  ids.push(checkin.decisionId, checkin.assumptionId);
  await push('/checkin/[id]', checkin.decisionId);
  await screen.findByTestId('checkin-screen');
  await fireEvent.press(screen.getByTestId(`checkin-assumption-${checkin.assumptionId}-weakened`));
  await fireEvent.press(screen.getByRole('button', { name: 'Guardar Check-in' }));
  await screen.findByTestId('checkin-saved');
  await waitForResults(4);
  await fireEvent.press(screen.getByRole('button', { name: 'Todo sigue igual' }));
  await screen.findByTestId('checkin-saved-unchanged');
  await waitForResults(5);

  // 6) revision_revelada.
  const review = await seedDecision(SECRETS.review, true);
  ids.push(review.decisionId, review.reviewId);
  await push('/blind-review/[id]', review.decisionId);
  await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
  await screen.findByTestId('blind-review-reveal');
  await waitForResults(6);

  // 7) Reveal a Review that was already revealed (e.g. from another screen): `revealed: false`, no event.
  const again = await seedDecision(`${SECRETS.review}-2`, true);
  await push('/blind-review/[id]', again.decisionId);
  const revealButton = await screen.findByTestId('blind-review-reveal-button');
  await db().run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [Date.now(), again.reviewId]);
  await fireEvent.press(revealButton);
  await screen.findByTestId('blind-review-reveal');
  // The gate records the call synchronously before the screen reloads: had it been
  // emitted, it would already be in `calls`.
  expect(calls).toHaveLength(6);
  expect(results).toHaveLength(6);

  return ids;
}

const EXPECTED_EVENTS: BetaEvent[] = [
  { name: 'dilema_evaluado' },
  { name: 'decision_comprometida', decisionClass: 'canica' },
  { name: 'decision_comprometida', decisionClass: 'ventana' },
  { name: 'checkin_completado' },
  { name: 'checkin_completado' },
  { name: 'revision_revelada' },
];

describe('anonymous beta events: emission', () => {
  it('scenario 1: without consent, no action sends anything or creates the identifier', async () => {
    await start();
    await runAllActions();

    expect(calls).toEqual(EXPECTED_EVENTS);
    expect(results).toEqual(EXPECTED_EVENTS.map(() => ({ ok: false, code: 'no_consent' })));
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  }, 90_000);

  it('scenarios 2 and 3: with consent, one POST per action with the closed payload and no content or ids', async () => {
    await grantBetaEventsConsent(createFixedClock(new Date('2026-12-15T10:00:00.000Z')));
    const betaId = await AsyncStorage.getItem(BETA_EVENTS_ID_KEY);
    expect(betaId).toMatch(BETA_ID_PATTERN);
    await start();
    const ids = await runAllActions();

    expect(results).toEqual(EXPECTED_EVENTS.map(() => ({ ok: true, code: 'sent' })));
    expect(fakeFetch).toHaveBeenCalledTimes(6);
    fakeFetch.mock.calls.forEach(([url, init]) => {
      expect(url).toBe(ENDPOINT);
      expect(init.headers).toEqual({ 'content-type': 'application/json' });
    });
    const bodies = sentBodies();
    expect(bodies.map((body) => JSON.parse(body) as unknown)).toEqual([
      { schema: 1, event: 'dilema_evaluado', betaId },
      { schema: 1, event: 'decision_comprometida', betaId, decisionClass: 'canica' },
      { schema: 1, event: 'decision_comprometida', betaId, decisionClass: 'ventana' },
      { schema: 1, event: 'checkin_completado', betaId },
      { schema: 1, event: 'checkin_completado', betaId },
      { schema: 1, event: 'revision_revelada', betaId },
    ]);
    const joined = bodies.join('\n');
    Object.values(SECRETS).forEach((secret) => expect(joined).not.toContain(secret));
    expect(joined).not.toContain(SQ_ES);
    // No entity ids: apart from the UUID, the only number is `schema`.
    bodies.forEach((body) => {
      const { betaId: _id, schema, ...rest } = JSON.parse(body) as Record<string, unknown>;
      expect(schema).toBe(1);
      expect(JSON.stringify(rest)).not.toMatch(/\d/);
    });
    expect(ids.length).toBeGreaterThan(0);
  }, 90_000);

  it('scenario 7: if sending fails (500), the flow continues unchanged', async () => {
    await grantBetaEventsConsent(createFixedClock(new Date('2026-12-15T10:00:00.000Z')));
    fakeFetch.mockImplementation(async () => ({ status: 500, text: async () => 'boom' }));
    await start();
    const canicaSeed = await seedEvaluated('canica');
    await push('/commit/[id]', canicaSeed.id);
    await screen.findByTestId('commit-screen');
    await fillCommon(canicaSeed.own);
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    await waitForResults(1);
    expect(results).toEqual([{ ok: false, code: 'server_error' }]);
  });
});

describe('anonymous beta events: Settings', () => {
  const toggle = () => screen.getByRole('switch', { name: 'Enviar eventos anónimos de la beta' });

  async function openSettings() {
    await renderRouter('./app', { initialUrl: '/settings' });
    await screen.findByTestId('beta-events-card');
    await waitFor(() => expect(toggle()).toBeEnabled());
  }

  it('scenarios 4 and 5: off by default with a not-configured note; enable, restart and disable', async () => {
    await openSettings();
    expect(screen.getByRole('header', { name: 'Eventos anónimos de la beta' })).toBeTruthy();
    expect(screen.getByText(/Nunca envía texto tuyo, Dilemas, Supuestos, fechas ni cifras\./)).toBeTruthy();
    expect(screen.getByTestId('beta-events-not-configured')).toHaveTextContent(
      'Esta versión no tiene servidor de eventos: aunque lo actives, no se envía nada.',
    );
    expect(toggle().props.value).toBe(false);
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();

    const before = Date.now();
    await fireEvent(toggle(), 'valueChange', true);
    await waitFor(() => expect(toggle()).toBeEnabled());
    const after = Date.now();
    expect(toggle().props.value).toBe(true);
    const consent = JSON.parse((await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)) ?? 'null') as { decidedAt: number };
    expect(consent).toEqual({ version: 1, granted: true, decidedAt: expect.any(Number) });
    expect(consent.decidedAt).toBeGreaterThanOrEqual(before);
    expect(consent.decidedAt).toBeLessThanOrEqual(after);
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toMatch(BETA_ID_PATTERN);

    // "Restart": new tree, consent is re-read from storage.
    await screen.unmount();
    await openSettings();
    expect(toggle().props.value).toBe(true);

    await fireEvent(toggle(), 'valueChange', false);
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(toggle().props.value).toBe(false);
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });

  it('if saving fails, the switch goes back to off and the error is shown', async () => {
    await openSettings();
    const setItem = jest.mocked(AsyncStorage.setItem);
    const original = setItem.getMockImplementation();
    setItem.mockImplementation(async (key, value) => {
      if (key === BETA_EVENTS_CONSENT_KEY) throw new Error('boom');
      return original?.(key, value);
    });
    try {
      await fireEvent(toggle(), 'valueChange', true);
      await waitFor(() => expect(toggle()).toBeEnabled());
    } finally {
      if (original) setItem.mockImplementation(original);
    }
    expect(toggle().props.value).toBe(false);
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo guardar tu elección. Inténtalo de nuevo.');
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });

  it('scenario 6: "Borrar todos mis datos" revokes consent and deletes the identifier', async () => {
    await openSettings();
    await fireEvent(toggle(), 'valueChange', true);
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).not.toBeNull();

    await fireEvent.press(screen.getByRole('link', { name: 'Borrar todos mis datos' }));
    await screen.findByTestId('delete-data-screen');
    expect(screen.getByText('Tu preferencia de idioma, la aceptación del aviso y tu elección sobre los eventos anónimos.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar todo' }));
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));

    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Entiendo y acepto' }));
    await act(async () => router.push('/settings'));
    await screen.findByTestId('beta-events-card');
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(toggle().props.value).toBe(false);
  });

  it('scenario 8: in English, the card and the note are translated', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/settings' });
    await screen.findByTestId('beta-events-card');
    expect(screen.getByRole('header', { name: 'Anonymous beta events' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send anonymous beta events' })).toBeTruthy();
    expect(screen.getByText(/It never sends your text, Dilemmas, Assumptions, dates or figures\./)).toBeTruthy();
    expect(screen.getByTestId('beta-events-not-configured')).toHaveTextContent(
      'This version has no events server: even if you turn this on, nothing is sent.',
    );
  });
});

