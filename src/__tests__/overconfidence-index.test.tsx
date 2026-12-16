// overconfidence-index: la pestaña Calibración muestra el Índice de Sobreconfianza agregado de las
// Revisiones a Ciegas reveladas (n, "provisional" si n < 5, dos barras "N de 100", I_s con signo en
// puntos), el estado vacío con n = 0, y se recalcula al volver a la pestaña tras revelar. Nunca `%`,
// texto de Dilemas/Criterios/Resultados ni nada sellado. Decisiones sembradas con `committed_at`
// relativo a la hora real (las pantallas usan `systemClock`). Planificador falso; sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { getDatabase, resetDatabaseForTests, type DecisionStatus, type Fulfillment } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { colors, semantic } from '@/theme';

const DILEMMA = 'CENTINELA-DILEMA ¿Me mudo a Lisboa?';
const SENTINELS = [
  'CENTINELA-DILEMA',
  'CENTINELA-OPCION',
  'CENTINELA-CRITERIO',
  'CENTINELA-RESULTADO',
  'CENTINELA-SHOCK',
  'CENTINELA-PREMORTEM',
  'CENTINELA-CONTENCION',
  'CENTINELA-LMAX',
  'CENTINELA-SUPUESTO',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
  'CENTINELA-JUSTIFICACION',
];

const realFetch = global.fetch;
let fetchMock: jest.Mock;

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
  setNotificationScheduler(noopNotificationScheduler);
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const textOf = (testID: string) => {
  const element = screen.getByTestId(testID);
  if (element.type === 'Text') return flatten(element.props.children);
  return element
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children))
    .join('\n');
};
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

type Seed = { confidence: number; status?: DecisionStatus; recorded?: Fulfillment; revealed?: boolean; daysAgo?: number };

/** Decisión Ventana comprometida hace `daysAgo` días (hora real) con todo el Razonamiento Sellado centinela. */
async function seed({ confidence, status = 'reviewed', recorded, revealed = false, daysAgo = 40 }: Seed) {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'CENTINELA-OPCION', isStatusQuo: false });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    reversibilityClass: 'ventana',
    successCriterion: 'CENTINELA-CRITERIO',
    initialConfidence: confidence,
    lMax: 'CENTINELA-LMAX',
    preMortem: 'CENTINELA-PREMORTEM',
    containmentPlan: 'CENTINELA-CONTENCION',
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    status,
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'CENTINELA-SUPUESTO', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'CENTINELA-RESULTADO', fulfillment = ?, unforeseen_shocks_json = '[\"CENTINELA-SHOCK\"]' WHERE id = ?",
      [committedAt + 31 * DAY_MS, recorded, review.id],
    );
    if (revealed) await db().run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [committedAt + 32 * DAY_MS, review.id]);
  }
  return decision.id;
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openCalibration(title = 'Calibración') {
  await fireEvent.press(tabButton(title));
  await waitFor(() => expect(screen).toHavePathname('/calibration'));
  await screen.findByTestId('calibration-screen');
}

const expectNoForbiddenContent = () => {
  const texts = allText().join('\n');
  SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain('%');
};

describe('Calibración: Índice de Sobreconfianza (overconfidence-index)', () => {
  it('escenario 5: con 0 reveladas muestra el estado vacío sin cifras; lo no revelado no cuenta', async () => {
    await start();
    await seed({ confidence: 99, recorded: 'not_met' }); // registrada sin revelar
    await seed({ confidence: 99, status: 'active', daysAgo: 5 }); // programada
    await openCalibration();
    const empty = await screen.findByTestId('calibration-empty');
    expect(textOf('calibration-empty')).toBe(
      'Aún no hay calibración\nRevela tu primera Revisión a Ciegas para ver tu calibración.',
    );
    expect(empty).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Calibración' })).toBeTruthy();
    expect(screen.queryByTestId('calibration-indicator')).toBeNull();
    expect(screen.queryByTestId('calibration-provisional')).toBeNull();
    expect(screen.queryByText(/puntos?$/)).toBeNull();
    expect(allText().join('\n')).not.toContain('99');
    expectNoForbiddenContent();
  });

  it('escenarios 1/5: 3 reveladas (una Revertida) -> I_s con signo, barras "N de 100", n y PROVISIONAL; la registrada sin revelar no cuenta', async () => {
    await start();
    await seed({ confidence: 80, recorded: 'met', revealed: true });
    await seed({ confidence: 60, recorded: 'partial', revealed: true });
    await seed({ confidence: 40, status: 'reverted', recorded: 'not_met', revealed: true });
    await seed({ confidence: 99, recorded: 'not_met' }); // registrada sin revelar
    await openCalibration();
    await screen.findByTestId('calibration-indicator');

    expect(textOf('calibration-index')).toBe('ÍNDICE DE SOBRECONFIANZA\n+10 puntos\nSobreconfianza');
    expect(screen.getByTestId('calibration-index').props.accessibilityLabel).toBe(
      'Índice de Sobreconfianza: +10 puntos, Sobreconfianza',
    );
    expect(textOf('calibration-confidence')).toBe('Confianza media\n60 de 100');
    expect(textOf('calibration-fulfillment')).toBe('Cumplimiento medio\n50 de 100');
    expect(screen.getByTestId('calibration-confidence').props.accessibilityLabel).toBe('Confianza media: 60 de 100');
    expect(screen.getByTestId('calibration-fulfillment').props.accessibilityLabel).toBe('Cumplimiento medio: 50 de 100');
    const fill = (testID: string) => StyleSheet.flatten(screen.getByTestId(`${testID}-fill`).props.style);
    expect(fill('calibration-confidence')).toMatchObject({ width: '60%', backgroundColor: colors.onSurfaceVariant });
    expect(fill('calibration-fulfillment')).toMatchObject({ width: '50%', backgroundColor: colors.primary });
    expect(textOf('calibration-count')).toBe('Basado en 3 revisiones reveladas');
    expect(textOf('calibration-provisional')).toBe('PROVISIONAL');
    expect(textOf('calibration-provisional-note')).toBe('Con menos de 5 revisiones el índice es orientativo.');
    // Sin coral ni ámbar en la cifra ni en la dirección.
    for (const id of ['calibration-index-value', 'calibration-direction']) {
      const color = StyleSheet.flatten(screen.getByTestId(id).props.style).color;
      expect([semantic.ruin, semantic.heuristic]).not.toContain(color);
    }
    expect(allText().join('\n')).not.toContain('99');
    expect(screen.queryByTestId('calibration-empty')).toBeNull();
    expectNoForbiddenContent();
  });

  it('escenario 5: con 5 reveladas no hay chip PROVISIONAL; I_s negativo con signo menos', async () => {
    await start();
    for (let i = 0; i < 5; i += 1) await seed({ confidence: 30, recorded: 'met', revealed: true });
    await openCalibration();
    await screen.findByTestId('calibration-indicator');
    expect(textOf('calibration-count')).toBe('Basado en 5 revisiones reveladas');
    expect(screen.queryByTestId('calibration-provisional')).toBeNull();
    expect(screen.queryByTestId('calibration-provisional-note')).toBeNull();
    expect(textOf('calibration-index-value')).toBe('−70 puntos');
    expect(textOf('calibration-direction')).toBe('Infraconfianza');
    expectNoForbiddenContent();
  });

  it('escenario 6: revelar en /blind-review/[id] y volver a Calibración recalcula sin reiniciar; borrar la Decisión la saca', async () => {
    await start();
    const decisionId = await seed({ confidence: 70, recorded: 'partial' });
    await openCalibration();
    await screen.findByTestId('calibration-empty');

    await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(decisionId) } }));
    await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    await act(async () => router.back());

    await openCalibration();
    await waitFor(() => expect(screen.getByTestId('calibration-count')).toBeTruthy());
    expect(textOf('calibration-count')).toBe('Basado en 1 revisión revelada');
    expect(textOf('calibration-index-value')).toBe('+20 puntos');
    expect(screen.getByTestId('calibration-provisional')).toBeTruthy();
    expectNoForbiddenContent();

    // Borrado (sin UI todavía): al volver a enfocar, el índice ya no la incluye.
    await repositories(db(), createFixedClock(new Date(0))).decisions.delete(decisionId);
    await fireEvent.press(tabButton('Revisión'));
    await waitFor(() => expect(screen).toHavePathname('/review'));
    await openCalibration();
    await screen.findByTestId('calibration-empty');
  });

  it('escenario 7: en inglés', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    await seed({ confidence: 60, recorded: 'partial', revealed: true });
    await openCalibration('Calibration');
    await screen.findByTestId('calibration-indicator');
    expect(screen.getByRole('header', { name: 'Calibration' })).toBeTruthy();
    expect(textOf('calibration-index')).toBe('OVERCONFIDENCE INDEX\n+10 points\nOverconfidence');
    expect(textOf('calibration-confidence')).toBe('Average confidence\n60 out of 100');
    expect(textOf('calibration-fulfillment')).toBe('Average fulfillment\n50 out of 100');
    expect(textOf('calibration-count')).toBe('Based on 1 revealed review');
    expect(textOf('calibration-provisional')).toBe('PROVISIONAL');
    expectNoForbiddenContent();
  });
});
