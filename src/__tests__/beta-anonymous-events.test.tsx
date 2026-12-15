// beta-anonymous-events: consentimiento opt-in en Ajustes y cuatro eventos anónimos emitidos desde
// la UI (Hechos confirmados, Decisión comprometida Canica/Ventana, Check-in con cambios y "Todo sigue
// igual", Revisión revelada). La puerta se sustituye por la real con un endpoint `https://` y un
// `fetch` falsos; el consentimiento es el real de AsyncStorage. `global.fetch` nunca se llama.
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

const ENDPOINT = 'https://events.test/beta';
const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
// Contenido del usuario sembrado: nunca debe aparecer en un cuerpo enviado.
const SECRETS = {
  facts: 'DILEMA-SECRETO-HECHOS',
  canica: 'DILEMA-SECRETO-CANICA',
  ventana: 'DILEMA-SECRETO-VENTANA',
  option: 'OPCION-SECRETA',
  lMax: 'LMAX-SECRETA',
  criterion: 'CRITERIO-SECRETO',
  assumption: 'SUPUESTO-SECRETO',
  premortem: 'PREMORTEM-SECRETO',
  containment: 'CONTENCION-SECRETA',
  checkin: 'DILEMA-SECRETO-CHECKIN',
  review: 'DILEMA-SECRETO-REVISION',
  outcome: 'RESULTADO-SECRETO',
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
  // Se observa la consola sin silenciarla (la base registra su migración con `console.info`).
  (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((method) => spies.push(jest.spyOn(console, method)));
});

afterEach(async () => {
  // Nada de la telemetría ni del contenido del usuario acaba en la consola.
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
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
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
  // Confirmar por el servicio no emite (los servicios de dominio no importan `@/telemetry`).
  await confirmFacts(db(), PAST, seeded.id, { [seeded.own]: kind === 'canica' ? canica() : ventana(), [seeded.sq]: canica() });
  return seeded;
}

/** Decisión en curso (o ya revisada) sembrada con hora real, con un Supuesto y su Revisión. */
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
      "UPDATE blind_review SET recorded_at = ?, actual_outcome = ?, fulfillment = 'met', unforeseen_shocks_json = '[]' WHERE id = ?",
      [committedAt + 30 * DAY_MS, SECRETS.outcome, review.id],
    );
  }
  return { decisionId: decision.id, assumptionId: assumption.id, reviewId: review.id };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

const push = (pathname: '/hechos/[id]' | '/compromiso/[id]' | '/checkin/[id]' | '/revisar/[id]', id: number) =>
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
 * Las acciones del usuario que emiten, en orden: confirmar Hechos, comprometer Canica, comprometer
 * Ventana, Check-in con cambios, "Todo sigue igual", revelar y, por último, revelar una Revisión que
 * ya estaba revelada (no emite). Devuelve los ids de entidades creadas para comprobar los cuerpos.
 */
async function runAllActions() {
  const ids: number[] = [];

  // 1) dilema_evaluado: formulario de Hechos.
  const facts = await seedDraft(SECRETS.facts);
  ids.push(facts.id, facts.own, facts.sq);
  await push('/hechos/[id]', facts.id);
  await screen.findByTestId('facts-form');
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
    ]) {
      await fireEvent.press(screen.getByTestId(`fact-${optionId}-${field}-${key}`));
    }
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Confirmar Hechos' }));
  await waitFor(() => expect(screen).toHavePathname(`/evaluacion/${facts.id}`));
  await waitForResults(1);

  // 2) decision_comprometida (Canica).
  const canicaSeed = await seedEvaluated('canica');
  ids.push(canicaSeed.id, canicaSeed.own);
  await push('/compromiso/[id]', canicaSeed.id);
  await screen.findByTestId('commit-screen');
  await fillCommon(canicaSeed.own);
  await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
  await screen.findByTestId('commit-done');
  await waitForResults(2);

  // 3) decision_comprometida (Ventana), con pulsación larga.
  const ventanaSeed = await seedEvaluated('ventana');
  ids.push(ventanaSeed.id, ventanaSeed.own);
  await push('/compromiso/[id]', ventanaSeed.id);
  await screen.findByTestId('commit-screen');
  await fillCommon(ventanaSeed.own);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-pre-mortem-input'), SECRETS.premortem);
  await fireEvent.changeText(screen.getByTestId('commit-ventana-containment-input'), SECRETS.containment);
  await fireEvent(screen.getByTestId('commit-ventana-submit'), 'longPress');
  await screen.findByTestId('commit-done');
  await waitForResults(3);

  // 4) checkin_completado con cambios y 5) "Todo sigue igual".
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
  await push('/revisar/[id]', review.decisionId);
  await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
  await screen.findByTestId('blind-review-reveal');
  await waitForResults(6);

  // 7) Revelar una Revisión que ya se reveló (p. ej. desde otra pantalla): `revealed: false`, sin evento.
  const again = await seedDecision(`${SECRETS.review}-2`, true);
  await push('/revisar/[id]', again.decisionId);
  const revealButton = await screen.findByTestId('blind-review-reveal-button');
  await db().run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [Date.now(), again.reviewId]);
  await fireEvent.press(revealButton);
  await screen.findByTestId('blind-review-reveal');
  // La puerta registra la llamada de forma síncrona antes de que la pantalla recargue: si se hubiera
  // emitido, ya estaría en `calls`.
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

describe('eventos anónimos de la beta: emisión', () => {
  it('escenario 1: sin consentimiento, ninguna acción envía nada ni crea el identificador', async () => {
    await start();
    await runAllActions();

    expect(calls).toEqual(EXPECTED_EVENTS);
    expect(results).toEqual(EXPECTED_EVENTS.map(() => ({ ok: false, code: 'no_consent' })));
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  }, 90_000);

  it('escenarios 2 y 3: con consentimiento, un POST por acción con el payload cerrado y sin contenido ni ids', async () => {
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
    // Sin ids de entidades: fuera del UUID, el único número es `schema`.
    bodies.forEach((body) => {
      const { betaId: _id, schema, ...rest } = JSON.parse(body) as Record<string, unknown>;
      expect(schema).toBe(1);
      expect(JSON.stringify(rest)).not.toMatch(/\d/);
    });
    expect(ids.length).toBeGreaterThan(0);
  }, 90_000);

  it('escenario 7: si el envío falla (500), el flujo sigue igual', async () => {
    await grantBetaEventsConsent(createFixedClock(new Date('2026-12-15T10:00:00.000Z')));
    fakeFetch.mockImplementation(async () => ({ status: 500, text: async () => 'boom' }));
    await start();
    const canicaSeed = await seedEvaluated('canica');
    await push('/compromiso/[id]', canicaSeed.id);
    await screen.findByTestId('commit-screen');
    await fillCommon(canicaSeed.own);
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    await waitForResults(1);
    expect(results).toEqual([{ ok: false, code: 'server_error' }]);
  });
});

describe('eventos anónimos de la beta: Ajustes', () => {
  const toggle = () => screen.getByRole('switch', { name: 'Enviar eventos anónimos de la beta' });

  async function openSettings() {
    await renderRouter('./app', { initialUrl: '/ajustes' });
    await screen.findByTestId('beta-events-card');
    await waitFor(() => expect(toggle()).toBeEnabled());
  }

  it('escenarios 4 y 5: apagado por defecto con nota de no configurado; activar, reiniciar y desactivar', async () => {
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

    // "Reiniciar": nuevo árbol, el consentimiento se relee del almacenamiento.
    await screen.unmount();
    await openSettings();
    expect(toggle().props.value).toBe(true);

    await fireEvent(toggle(), 'valueChange', false);
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(toggle().props.value).toBe(false);
    expect(await AsyncStorage.getItem(BETA_EVENTS_CONSENT_KEY)).toBeNull();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });

  it('si el guardado falla, el switch vuelve a apagado y se muestra el error', async () => {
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

  it('escenario 6: "Borrar todos mis datos" revoca el consentimiento y borra el identificador', async () => {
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
    await act(async () => router.push('/ajustes'));
    await screen.findByTestId('beta-events-card');
    await waitFor(() => expect(toggle()).toBeEnabled());
    expect(toggle().props.value).toBe(false);
  });

  it('escenario 8: en inglés, la tarjeta y la nota salen traducidas', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/ajustes' });
    await screen.findByTestId('beta-events-card');
    expect(screen.getByRole('header', { name: 'Anonymous beta events' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send anonymous beta events' })).toBeTruthy();
    expect(screen.getByText(/It never sends your text, Dilemmas, Assumptions, dates or figures\./)).toBeTruthy();
    expect(screen.getByTestId('beta-events-not-configured')).toHaveTextContent(
      'This version has no events server: even if you turn this on, nothing is sent.',
    );
  });
});

