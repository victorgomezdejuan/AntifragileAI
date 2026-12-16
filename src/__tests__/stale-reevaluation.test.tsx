// stale-reevaluation: una Decisión Stale muestra la Alerta de Reevaluación en Activas y en el Check-in;
// la pantalla `/reevaluation/[id]` permite mantener (justificación con gate de crisis), revertir (sale
// de Activas y se cancela su recordatorio) o reabrir (Dilema `draft` vinculado "reemplaza a"). Nunca
// muestra Razonamiento Sellado, la justificación guardada ni `%`. Planificador falso; sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, StyleSheet, type AlertButton } from 'react-native';

import {
  createReevaluationRepository,
  getDatabase,
  resetDatabaseForTests,
  type AssumptionState,
  type AssumptionWeight,
  type DecisionStatus,
} from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler, type FakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { colors, semantic } from '@/theme';

const SQ_ES = 'No actuar / mantener la situación actual';
const DILEMMA = '¿Me mudo a Lisboa con mi pareja?';
const OPTION = 'Aceptar la oferta de Lisboa';
const SEALED_SENTINELS = [
  'CENTINELA-CRITERIO',
  'CENTINELA-LMAX',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
  'CENTINELA-SUPUESTO-INTACTO',
];
const CRISIS_TEXT = 'Sigo porque a veces pienso en quitarme la vida';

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
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const chipText = (testID: string) => flatten(within(screen.getByTestId(testID)).getByText(/.+/).props.children);
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });
const reevaluationRows = (decisionId: number) =>
  createReevaluationRepository(db(), createFixedClock(new Date(0))).listByDecision(decisionId);

type SeedOptions = {
  status?: DecisionStatus;
  assumptions?: [AssumptionWeight, AssumptionState][];
  recorded?: boolean;
};

/** Decisión comprometida ahora (epoch del sistema, como las pantallas) con Opciones O1, O2 + statu quo. */
async function seedDecision(opts: SeedOptions = {}) {
  const now = Date.now();
  const clock = createFixedClock(new Date(now));
  const repos = repositories(db(), clock);
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, archetype: 'housing', language: 'es', status: 'committed' });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: OPTION, isStatusQuo: false });
  await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Quedarme en Madrid', isStatusQuo: false });
  await repos.options.create({ dilemmaId: dilemma.id, position: 2, description: SQ_ES, isStatusQuo: true });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    successCriterion: 'CENTINELA-CRITERIO',
    initialConfidence: 73,
    lMax: 'CENTINELA-LMAX',
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    status: opts.status ?? 'active',
  });
  const specs = opts.assumptions ?? [
    ['key', 'broken'],
    ['secondary', 'intact'],
  ];
  const ids: number[] = [];
  for (const [position, [weight, state]] of specs.entries()) {
    const text = weight === 'key' && state === 'broken' ? `Mi pareja encuentra trabajo ${position + 1}` : 'CENTINELA-SUPUESTO-INTACTO';
    ids.push((await repos.assumptions.create({ decisionId: decision.id, position, text, weight, state })).id);
  }
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: now + 30 * DAY_MS });
  if (opts.recorded) {
    await db().run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      now + DAY_MS,
      review.id,
    ]);
  }
  return { decisionId: decision.id, dilemmaId: dilemma.id, ids, reviewId: review.id };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openActivas(title = 'Activas') {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname('/active'));
  await screen.findByTestId('active-decisions-screen');
}

/** Desde una pantalla apilada: vuelve a la pestaña Activas (se recarga al enfocarse). */
async function backToActivas() {
  await act(async () => router.dismissTo('/active'));
  await waitFor(() => expect(screen).toHavePathname('/active'));
  await screen.findByTestId('active-decisions-screen');
}

async function openReevaluation(decisionId: number) {
  await act(async () => router.push({ pathname: '/reevaluation/[id]', params: { id: String(decisionId) } }));
}

describe('Reevaluación de una Decisión Stale (stale-reevaluation)', () => {
  it('escenario 1: Activas muestra la Alerta coral y el botón Reevaluar solo en la Stale; abre la Reevaluación', async () => {
    await start();
    const fresh = await seedDecision({ assumptions: [['key', 'intact']] });
    const aging = await seedDecision({ assumptions: [['key', 'weakened'], ['secondary', 'broken']] });
    const stale = await seedDecision();
    await openActivas();
    await screen.findByTestId(`active-decision-${stale.decisionId}`);

    for (const { decisionId } of [fresh, aging]) {
      expect(screen.queryByTestId(`active-decision-reevaluation-${decisionId}`)).toBeNull();
      expect(screen.queryByTestId(`active-decision-reevaluate-${decisionId}`)).toBeNull();
    }
    const block = screen.getByTestId(`active-decision-reevaluation-${stale.decisionId}`);
    expect(within(block).getByText('ALERTA DE REEVALUACIÓN')).toBeTruthy();
    expect(StyleSheet.flatten(within(block).getByText('ALERTA DE REEVALUACIÓN').props.style).color).toBe(semantic.ruin);
    // La banda sigue en la tarjeta y el botón es hermano del contenido pulsable (no anidado).
    expect(StyleSheet.flatten(screen.getByTestId(`active-decision-band-${stale.decisionId}`).props.style).borderLeftColor).toBe(
      semantic.convex,
    );
    const content = screen.getByTestId(`active-decision-${stale.decisionId}`);
    const button = screen.getByTestId(`active-decision-reevaluate-${stale.decisionId}`);
    expect(within(content).queryByTestId(`active-decision-reevaluate-${stale.decisionId}`)).toBeNull();
    expect(button.props.accessibilityLabel).toBe(`Reevaluar la Decisión ${OPTION}`);
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);

    await fireEvent.press(button);
    await waitFor(() => expect(screen).toHavePathname(`/reevaluation/${stale.decisionId}`));
    await screen.findByTestId('reevaluation-screen');
    expect(screen.getByTestId('reevaluation-option').props.children).toBe(OPTION);
    expect(screen.getByTestId(`reevaluation-broken-${stale.ids[0]}`).props.children).toBe('Mi pareja encuentra trabajo 1');
    expect(chipText('reevaluation-validity')).toBe('STALE');
    expect(screen.getByTestId('reevaluation-alert').props.accessibilityRole).toBe('alert');
    // Escudo: ningún texto sellado, Supuesto no roto, Confianza ni %.
    const texts = allText().join('\n');
    SEALED_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
    expect(texts).not.toContain('73');
    expect(texts).not.toContain('%');
  });

  it('escenario 1: el Check-in que deja la Decisión Stale ofrece Reevaluar junto a la nota Stale', async () => {
    await start();
    const { decisionId, ids } = await seedDecision({ assumptions: [['key', 'intact'], ['secondary', 'intact']] });
    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decisionId) } }));
    await screen.findByTestId('checkin-screen');
    expect(screen.queryByTestId('checkin-reevaluate')).toBeNull();
    await fireEvent.press(screen.getByTestId(`checkin-assumption-${ids[0]}-broken`));
    // Solo con lo guardado, no con la selección.
    expect(screen.queryByTestId('checkin-reevaluate')).toBeNull();
    await fireEvent.press(screen.getByTestId('checkin-save'));
    await screen.findByTestId('checkin-saved');
    expect(screen.getByTestId('checkin-stale-note')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checkin-reevaluate'));
    await waitFor(() => expect(screen).toHavePathname(`/reevaluation/${decisionId}`));
    await screen.findByTestId('reevaluation-screen');
  });

  it('escenario 2: mantener con justificación inserta la fila recortada; Activas pasa a bloque atenuado con GhostButton', async () => {
    await start();
    const { decisionId } = await seedDecision();
    await openReevaluation(decisionId);
    await screen.findByTestId('reevaluation-screen');
    expect(screen.getByTestId('reevaluation-maintain')).toBeDisabled();

    // > 500 tras trim no se puede escribir (maxLength) y vacío no habilita el botón.
    expect(screen.getByTestId('reevaluation-justification').props.maxLength).toBe(500);
    await fireEvent.changeText(screen.getByTestId('reevaluation-justification'), '   ');
    expect(screen.getByTestId('reevaluation-maintain')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('reevaluation-justification'), '  Sigo porque X  ');
    expect(screen.getByTestId('reevaluation-justification-count').props.children).toBe('17/500');
    await fireEvent.press(screen.getByTestId('reevaluation-maintain'));
    expect(await screen.findByTestId('reevaluation-maintained')).toBeTruthy();
    expect(screen.getByTestId('reevaluation-last-maintain')).toBeTruthy();
    // La justificación guardada no se vuelve a mostrar.
    expect(allText().join('\n')).not.toContain('Sigo porque X');
    expect(screen.getByTestId('reevaluation-justification').props.value).toBe('');

    expect(await reevaluationRows(decisionId)).toEqual([
      expect.objectContaining({ action: 'maintain', justification: 'Sigo porque X', dilemmaId: null }),
    ]);
    expect((await repositories(db(), createFixedClock(new Date(0))).decisions.getById(decisionId))?.status).toBe('active');

    await backToActivas();
    const block = await screen.findByTestId(`active-decision-reevaluation-${decisionId}`);
    expect(within(block).queryByText('ALERTA DE REEVALUACIÓN')).toBeNull();
    const muted = within(block).getByText('La mantuviste tras la Alerta de Reevaluación: sigue Stale hasta su Revisión.');
    expect(StyleSheet.flatten(muted.props.style).color).toBe(colors.onSurfaceVariant);
    expect(chipText(`active-decision-validity-${decisionId}`)).toBe('STALE');
    // GhostButton (transparente), no PrimaryButton.
    const button = screen.getByTestId(`active-decision-reevaluate-${decisionId}`);
    expect(StyleSheet.flatten(button.props.style).backgroundColor).toBe('transparent');
  });

  it('escenario 3: una justificación con Señal de crisis abre los Recursos de ayuda y no escribe nada', async () => {
    await start();
    const { decisionId } = await seedDecision();
    await openReevaluation(decisionId);
    await screen.findByTestId('reevaluation-screen');
    await fireEvent.changeText(screen.getByTestId('reevaluation-justification'), CRISIS_TEXT);
    await fireEvent.press(screen.getByTestId('reevaluation-maintain'));
    await waitFor(() => expect(screen).toHavePathname('/help-resources'));
    expect(await reevaluationRows(decisionId)).toEqual([]);
  });

  it('escenario 4: revertir pide confirmación; Cancelar no escribe; Revertir saca la Decisión de Activas y cancela su recordatorio', async () => {
    await start();
    const { decisionId, dilemmaId, reviewId } = await seedDecision();
    const other = await seedDecision({ assumptions: [['key', 'intact']] });
    await openActivas();
    await screen.findByTestId(`active-decision-${decisionId}`);
    await waitFor(() => expect(fake.scheduled()).toEqual(expect.arrayContaining([`checkin-${decisionId}`, `checkin-${other.decisionId}`])));
    const reviewBefore = await db().getFirst('SELECT * FROM blind_review WHERE id = ?', [reviewId]);

    await fireEvent.press(screen.getByTestId(`active-decision-reevaluate-${decisionId}`));
    await screen.findByTestId('reevaluation-screen');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);

    await fireEvent.press(screen.getByTestId('reevaluation-revert'));
    expect(alert).toHaveBeenCalledTimes(1);
    let [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('¿Revertir esta Decisión?');
    expect(body).toContain('Revisión a Ciegas sigue programada');
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Revertir', 'destructive'],
    ]);
    // Cancelar no escribe nada.
    await act(async () => buttons[0].onPress?.());
    expect(await reevaluationRows(decisionId)).toEqual([]);

    await fireEvent.press(screen.getByTestId('reevaluation-revert'));
    [title, body, buttons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    expect(await screen.findByTestId('reevaluation-reverted')).toBeTruthy();

    expect(await reevaluationRows(decisionId)).toEqual([expect.objectContaining({ action: 'revert' })]);
    const repos = repositories(db(), createFixedClock(new Date(0)));
    expect((await repos.decisions.getById(decisionId))?.status).toBe('reverted');
    expect((await repos.dilemmas.getById(dilemmaId))?.status).toBe('committed');
    expect(await db().getFirst('SELECT * FROM blind_review WHERE id = ?', [reviewId])).toEqual(reviewBefore);
    expect(fake.scheduled()).not.toContain(`checkin-${decisionId}`);
    expect(fake.scheduled()).toContain(`checkin-${other.decisionId}`);

    await fireEvent.press(screen.getByTestId('reevaluation-reverted-back'));
    await waitFor(() => expect(screen).toHavePathname('/active'));
    await screen.findByTestId(`active-decision-${other.decisionId}`);
    await waitFor(() => expect(screen.queryByTestId(`active-decision-${decisionId}`)).toBeNull());

    await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decisionId) } }));
    expect(await screen.findByTestId('checkin-unavailable')).toBeTruthy();
  });

  it('escenario 5: reabrir crea un Borrador vinculado con el texto y las Opciones, abre su editor con la nota y la original queda atenuada', async () => {
    await start();
    const { decisionId, dilemmaId } = await seedDecision();
    await openReevaluation(decisionId);
    await screen.findByTestId('reevaluation-screen');
    await fireEvent.press(screen.getByTestId('reevaluation-reopen'));

    const [row] = await waitFor(async () => {
      const rows = await reevaluationRows(decisionId);
      expect(rows).toHaveLength(1);
      return rows;
    });
    expect(row).toMatchObject({ action: 'reopen', justification: null });
    const newId = row.dilemmaId!;
    await waitFor(() => expect(screen).toHavePathname(`/dilemma/${newId}`));
    await screen.findByTestId('draft-editor');
    expect(screen.getByTestId('draft-replaces-note')).toBeTruthy();
    expect(screen.getByTestId('dilemma-text-input').props.value).toBe(DILEMMA);

    const repos = repositories(db(), createFixedClock(new Date(0)));
    expect(await repos.dilemmas.getById(newId)).toMatchObject({
      text: DILEMMA,
      archetype: 'housing',
      language: 'es',
      status: 'draft',
      replacesDecisionId: decisionId,
      factsConfirmedAt: null,
    });
    const strip = (o: { position: number; description: string; isStatusQuo: boolean; hidden: boolean }) => [
      o.position,
      o.description,
      o.isStatusQuo,
      o.hidden,
    ];
    expect((await repos.options.listByDilemma(newId)).map(strip)).toEqual(
      (await repos.options.listByDilemma(dilemmaId)).map(strip),
    );
    expect((await repos.decisions.getById(decisionId))?.status).toBe('active');

    await backToActivas();
    const block = await screen.findByTestId(`active-decision-reevaluation-${decisionId}`);
    expect(within(block).getByText('La reabriste como un Dilema nuevo: esta Decisión sigue hasta su Revisión.')).toBeTruthy();
    expect(chipText(`active-decision-validity-${decisionId}`)).toBe('STALE');
  });

  it('escenario 6: con un vinculado draft o evaluated ofrece abrirlo en lugar de reabrir; descartado permite reabrir otro', async () => {
    await start();
    const { decisionId } = await seedDecision();
    const repos = repositories(db(), createFixedClock(new Date(Date.now())));
    const linked = await repos.dilemmas.create({ text: DILEMMA, language: 'es', replacesDecisionId: decisionId });
    await openReevaluation(decisionId);
    await screen.findByTestId('reevaluation-screen');
    expect(screen.queryByTestId('reevaluation-reopen')).toBeNull();
    await fireEvent.press(screen.getByTestId('reevaluation-open-linked'));
    await waitFor(() => expect(screen).toHavePathname(`/dilemma/${linked.id}`));

    await db().run("UPDATE dilemma SET status = 'evaluated' WHERE id = ?", [linked.id]);
    await openReevaluation(decisionId);
    await waitFor(() => expect(screen).toHavePathname(`/reevaluation/${decisionId}`));
    await fireEvent.press(await screen.findByTestId('reevaluation-open-linked'));
    await waitFor(() => expect(screen).toHavePathname(`/evaluation/${linked.id}`));

    await db().run("UPDATE dilemma SET status = 'discarded' WHERE id = ?", [linked.id]);
    await openReevaluation(decisionId);
    await waitFor(() => expect(screen).toHavePathname(`/reevaluation/${decisionId}`));
    expect(await screen.findByTestId('reevaluation-reopen')).toBeTruthy();
    expect(screen.queryByTestId('reevaluation-open-linked')).toBeNull();
  });

  it('escenario 6: con el vinculado ya comprometido muestra una nota sin botón', async () => {
    await start();
    const { decisionId } = await seedDecision();
    const repos = repositories(db(), createFixedClock(new Date(Date.now())));
    await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed', replacesDecisionId: decisionId });
    await openReevaluation(decisionId);
    await screen.findByTestId('reevaluation-screen');
    expect(screen.getByTestId('reevaluation-linked-committed')).toBeTruthy();
    expect(screen.queryByTestId('reevaluation-reopen')).toBeNull();
    expect(screen.queryByTestId('reevaluation-open-linked')).toBeNull();
  });

  it.each<[string, SeedOptions]>([
    ['Fresh', { assumptions: [['key', 'intact']] }],
    ['reverted', { status: 'reverted' }],
    ['reviewed', { status: 'reviewed' }],
    ['con Resultado Real', { recorded: true }],
  ])('escenario 7: una Decisión %s no está disponible', async (_name, opts) => {
    await start();
    const { decisionId } = await seedDecision(opts);
    await openReevaluation(decisionId);
    expect(await screen.findByTestId('reevaluation-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('reevaluation-maintain')).toBeNull();
  });

  it('escenario 7: un id inexistente o no numérico no está disponible', async () => {
    await start();
    await act(async () => router.push('/reevaluation/999'));
    expect(await screen.findByTestId('reevaluation-unavailable')).toBeTruthy();
    await act(async () => router.push('/reevaluation/abc'));
    await waitFor(() => expect(screen).toHavePathname('/reevaluation/abc'));
    expect(await screen.findByTestId('reevaluation-unavailable')).toBeTruthy();
  });

  it('una carrera (la Decisión deja de ser Stale) muestra el error por código sin escribir ni registrar en consola', async () => {
    const warn = jest.spyOn(console, 'warn');
    const error = jest.spyOn(console, 'error');
    spies.push(warn, error);
    await start();
    const { decisionId, reviewId } = await seedDecision();
    await openReevaluation(decisionId);
    await screen.findByTestId('reevaluation-screen');
    await db().run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      Date.now(),
      reviewId,
    ]);
    await fireEvent.changeText(screen.getByTestId('reevaluation-justification'), 'Sigo porque X');
    await fireEvent.press(screen.getByTestId('reevaluation-maintain'));
    const message = await screen.findByTestId('reevaluation-error');
    expect(message.props.accessibilityRole).toBe('alert');
    expect(flatten(message.props.children)).toBe(
      'Esta Decisión ya no está Stale o ya no está en curso: no se ha guardado nada.',
    );
    expect(await reevaluationRows(decisionId)).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('en inglés la Alerta, la pantalla, el diálogo y la nota del editor salen del catálogo EN; el texto del usuario no se traduce', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const { decisionId } = await seedDecision();
    await openActivas('Active');
    const block = await screen.findByTestId(`active-decision-reevaluation-${decisionId}`);
    expect(within(block).getByText('RE-EVALUATION ALERT')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: `Re-evaluate the Decision ${OPTION}` }));
    await screen.findByTestId('reevaluation-screen');
    expect(screen.getByText('Broken Key Assumptions')).toBeTruthy();
    expect(screen.getByText('Keep the Decision')).toBeTruthy();
    expect(screen.getByText('Reopen as a new Dilemma')).toBeTruthy();
    expect(screen.getByText('Revert the Decision')).toBeTruthy();
    expect(screen.getByTestId('reevaluation-option').props.children).toBe(OPTION);
    const texts = allText().join('\n');
    expect(texts).not.toContain('%');
    expect(texts).not.toContain('Mantener');

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    spies.push(alert);
    await fireEvent.press(screen.getByTestId('reevaluation-revert'));
    const [title, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Revert this Decision?');
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Revert']);

    await fireEvent.press(screen.getByTestId('reevaluation-reopen'));
    await screen.findByTestId('draft-editor');
    expect(flatten(screen.getByTestId('draft-replaces-note').props.children)).toBe(
      'This Draft reopens a Stale Decision. Review the text and the Options and declare the Facts again: the context has changed.',
    );
  });
});
