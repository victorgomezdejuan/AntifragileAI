// calibration-by-exposure: the Calibration tab shows, from the revealed Blind Reviews only, the
// exposure counts ("N de M", never `%`), the Overconfidence Index per class (Canica, Ventana) with
// its own n and PROVISIONAL chip, the always-visible Canica note, the empty class row, the note for
// Reviews recorded before v11 and the all-legacy empty note, and recomputes after revealing. ES and
// EN. Neutral tones only. Decisions seeded relative to the real time (screens use `systemClock`).
// Fake scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { getDatabase, resetDatabaseForTests, type ActualLoss, type Fulfillment } from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const SENTINELS = [
  'SENTINEL-DILEMMA',
  'SENTINEL-OPTION',
  'SENTINEL-CRITERION',
  'SENTINEL-OUTCOME',
  'SENTINEL-SHOCK',
  'SENTINEL-PREMORTEM',
  'SENTINEL-CONTAINMENT',
  'SENTINEL-LMAX',
  'SENTINEL-ASSUMPTION',
  'SENTINEL-SAFE',
  'SENTINEL-BET',
  'SENTINEL-EXPERIMENT',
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

type Seed = {
  confidence: number;
  reversibilityClass?: 'canica' | 'ventana';
  /** Sealed L_max size of the chosen Option (`null` = not declared). */
  size?: 'low' | 'medium' | 'high' | null;
  recorded?: Fulfillment;
  revealed?: boolean;
  loss?: ActualLoss;
  gain?: boolean;
  /** Recorded before v11: no Actual Loss nor benefit. */
  legacy?: boolean;
};

/** Decision committed 40 days ago (real time) with its Sealed Reasoning as sentinels. */
async function seed({
  confidence,
  reversibilityClass = 'canica',
  size = null,
  recorded,
  revealed = false,
  loss = 'none',
  gain = false,
  legacy = false,
}: Seed) {
  const committedAt = Date.now() - 40 * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: 'SENTINEL-DILEMMA', language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SENTINEL-OPTION', isStatusQuo: false });
  const ventana = reversibilityClass === 'ventana';
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    reversibilityClass,
    successCriterion: 'SENTINEL-CRITERION',
    initialConfidence: confidence,
    lMax: 'SENTINEL-LMAX',
    preMortem: ventana ? 'SENTINEL-PREMORTEM' : null,
    containmentPlan: ventana ? 'SENTINEL-CONTAINMENT' : null,
    sealedFacts: { options: [{ optionId: option.id, lMax: { text: 'SENTINEL-LMAX', boundedness: 'bounded', magnitude: size } }] },
    status: 'reviewed',
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'SENTINEL-ASSUMPTION', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    if (legacy) {
      // Simulates a Review recorded at schema v10 (exposure columns NULL): only this test database.
      await db().run('DROP TRIGGER IF EXISTS blind_review_exposure_shape_update');
      await db().run(
        "UPDATE blind_review SET recorded_at = ?, actual_outcome = 'SENTINEL-OUTCOME', fulfillment = ?, unforeseen_shocks_json = '[\"SENTINEL-SHOCK\"]' WHERE id = ?",
        [committedAt + 31 * DAY_MS, recorded, review.id],
      );
    } else {
      await db().run(
        "UPDATE blind_review SET recorded_at = ?, actual_loss = ?, unexpected_gain = ?, actual_outcome = 'SENTINEL-OUTCOME', fulfillment = ?, unforeseen_shocks_json = '[\"SENTINEL-SHOCK\"]' WHERE id = ?",
        [committedAt + 31 * DAY_MS, loss, gain ? 1 : 0, recorded, review.id],
      );
    }
    if (revealed) await db().run('UPDATE blind_review SET revealed_at = ? WHERE id = ?', [committedAt + 32 * DAY_MS, review.id]);
  }
  return decision.id;
}

/** Scenario 1/2 data: Ventana exceeded + gain, Ventana held, Canica not comparable + gain, Canica held, and an unrevealed one. */
async function seedScenario1() {
  await seed({ confidence: 70, reversibilityClass: 'ventana', size: 'low', recorded: 'met', revealed: true, loss: 'medium', gain: true });
  await seed({ confidence: 50, reversibilityClass: 'ventana', size: 'medium', recorded: 'met', revealed: true, loss: 'small' });
  await seed({ confidence: 80, size: null, recorded: 'not_met', revealed: true, loss: 'small', gain: true });
  await seed({ confidence: 60, recorded: 'partial', revealed: true, loss: 'none' });
  await seed({ confidence: 99, reversibilityClass: 'ventana', size: 'low', recorded: 'not_met', loss: 'unrecoverable', gain: true });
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
  expect(texts).not.toContain('99');
};

const expectNeutral = (testIDs: string[]) => {
  for (const id of testIDs) {
    screen
      .getByTestId(id)
      .queryAll((node) => node.type === 'Text')
      .forEach((node) => {
        const color = StyleSheet.flatten(node.props.style)?.color;
        expect([semantic.ruin, semantic.heuristic, semantic.convex]).not.toContain(color);
      });
  }
};

describe('Calibration: exposure and classes (calibration-by-exposure)', () => {
  it('scenarios 1/2: exposure "N de M" counts, class rows with their own n and PROVISIONAL, Canica note (ES)', async () => {
    await start();
    await seedScenario1();
    await openCalibration();
    await screen.findByTestId('calibration-exposure');

    expect(textOf('calibration-exposure-held')).toBe('Pérdida dentro de tu L_max\n2 de 4');
    expect(textOf('calibration-exposure-exceeded')).toBe('Pérdida por encima de tu L_max\n1 de 4');
    expect(textOf('calibration-exposure-not-comparable')).toBe('Sin tamaño de L_max para comparar\n1 de 4');
    expect(textOf('calibration-exposure-unexpected-gain')).toBe('Con un beneficio inesperado\n2 de 4');
    expect(screen.getByTestId('calibration-exposure-held').props.accessibilityLabel).toBe('Pérdida dentro de tu L_max: 2 de 4');
    expect(textOf('calibration-exposure-count')).toBe('Basado en 4 revisiones con la pérdida registrada');
    expect(textOf('calibration-exposure-provisional')).toBe('PROVISIONAL');
    expect(screen.queryByTestId('calibration-exposure-not-recorded')).toBeNull();
    expect(screen.queryByTestId('calibration-exposure-empty')).toBeNull();
    expect(allText()).toContain('EXPOSICIÓN');
    expect(allText()).toContain('Lo que cuenta es cuánto pierdes, no cuántas veces aciertas.');

    // Overall I_s unchanged: (70+50+80+60)/4 = 65, (100+100+0+50)/4 = 63 -> +2.
    expect(textOf('calibration-index-value')).toBe('+2 puntos');
    expect(textOf('calibration-count')).toBe('Basado en 4 revisiones reveladas');

    expect(textOf('calibration-class-canica-index-value')).toBe('+45 puntos');
    expect(textOf('calibration-class-canica-direction')).toBe('Sobreconfianza');
    expect(textOf('calibration-class-canica-means')).toBe('Confianza 70 de 100 · Cumplimiento 25 de 100');
    expect(textOf('calibration-class-canica-count')).toBe('2 revisiones reveladas');
    expect(textOf('calibration-class-canica-provisional')).toBe('PROVISIONAL');
    expect(textOf('calibration-class-ventana-index-value')).toBe('−40 puntos');
    expect(textOf('calibration-class-ventana-direction')).toBe('Infraconfianza');
    expect(textOf('calibration-class-ventana-means')).toBe('Confianza 60 de 100 · Cumplimiento 100 de 100');
    expect(textOf('calibration-class-ventana-count')).toBe('2 revisiones reveladas');
    expect(textOf('calibration-class-canica')).toContain('CANICA');
    expect(textOf('calibration-class-ventana')).toContain('VENTANA');
    expect(textOf('calibration-canica-note')).toBe(
      'En una Canica es normal fallar a menudo: es una apuesta pequeña con la pérdida acotada. Fallar muchas Canicas no es un defecto si la pérdida queda dentro de tu L_max.',
    );
    expect(allText()).toContain('POR TIPO DE DECISIÓN');

    // Order (D7): exposure, indicator, classes, history link.
    const order = ['calibration-exposure', 'calibration-indicator', 'calibration-by-class', 'calibration-history-link'];
    const ids = screen.container
      .queryAll((node) => typeof node.props.testID === 'string' && order.includes(node.props.testID) && typeof node.type === 'string')
      .map((node) => node.props.testID as string);
    expect([...new Set(ids)]).toEqual(order);

    expectNeutral(['calibration-exposure', 'calibration-by-class']);
    expectNoForbiddenContent();
  });

  it('scenarios 3/5: only Ventanas revealed -> Canica empty row and note; 5 recorded -> no exposure chip', async () => {
    await start();
    for (let i = 0; i < 5; i += 1) {
      await seed({ confidence: 50, reversibilityClass: 'ventana', size: 'high', recorded: 'met', revealed: true, loss: 'large' });
    }
    await openCalibration();
    await screen.findByTestId('calibration-exposure');
    expect(textOf('calibration-exposure-held')).toBe('Pérdida dentro de tu L_max\n5 de 5');
    expect(screen.queryByTestId('calibration-exposure-provisional')).toBeNull();
    expect(textOf('calibration-class-canica-empty')).toBe('Aún no has revelado ninguna Canica');
    expect(screen.queryByTestId('calibration-class-canica-index-value')).toBeNull();
    expect(textOf('calibration-class-ventana-count')).toBe('5 revisiones reveladas');
    expect(screen.queryByTestId('calibration-class-ventana-provisional')).toBeNull();
    expect(screen.getByTestId('calibration-canica-note')).toBeTruthy();
    expectNoForbiddenContent();
  });

  it('scenario 4: legacy Reviews -> not-recorded note; all legacy -> exposure empty note, I_s and class still shown', async () => {
    await start();
    await seed({ confidence: 80, recorded: 'met', revealed: true, legacy: true });
    await openCalibration();
    await screen.findByTestId('calibration-exposure');
    expect(textOf('calibration-exposure-empty')).toBe(
      'Ninguna de tus revisiones reveladas registró aún la pérdida. Las nuevas Revisiones a Ciegas la piden.',
    );
    expect(screen.queryByTestId('calibration-exposure-held')).toBeNull();
    expect(screen.queryByTestId('calibration-exposure-count')).toBeNull();
    expect(textOf('calibration-exposure-not-recorded')).toBe('1 revisión anterior no registró la pérdida');
    expect(textOf('calibration-count')).toBe('Basado en 1 revisión revelada');
    expect(textOf('calibration-class-canica-count')).toBe('1 revisión revelada');
    expect(textOf('calibration-class-ventana-empty')).toBe('Aún no has revelado ninguna Ventana');

    await seed({ confidence: 40, recorded: 'not_met', revealed: true, legacy: true });
    await seed({ confidence: 40, reversibilityClass: 'ventana', size: 'low', recorded: 'not_met', revealed: true, loss: 'medium' });
    // Refocus through Active (empty: these Decisions are reviewed), so no Dilemma text is mounted.
    await fireEvent.press(tabButton('Activas'));
    await waitFor(() => expect(screen).toHavePathname('/active'));
    await openCalibration();
    await waitFor(() => expect(screen.getByTestId('calibration-exposure-held')).toBeTruthy());
    expect(textOf('calibration-exposure-held')).toBe('Pérdida dentro de tu L_max\n0 de 1');
    expect(textOf('calibration-exposure-exceeded')).toBe('Pérdida por encima de tu L_max\n1 de 1');
    expect(textOf('calibration-exposure-count')).toBe('Basado en 1 revisión con la pérdida registrada');
    expect(textOf('calibration-exposure-not-recorded')).toBe('2 revisiones anteriores no registraron la pérdida');
    expectNoForbiddenContent();
  });

  it('scenario 6: revealing at /blind-review/[id] and returning updates the counts without restarting', async () => {
    await start();
    await seed({ confidence: 60, recorded: 'met', revealed: true, loss: 'none' });
    const pending = await seed({ confidence: 70, reversibilityClass: 'ventana', size: 'low', recorded: 'partial', loss: 'large', gain: true });
    await openCalibration();
    await screen.findByTestId('calibration-exposure');
    expect(textOf('calibration-exposure-held')).toBe('Pérdida dentro de tu L_max\n1 de 1');
    expect(textOf('calibration-class-ventana-empty')).toBe('Aún no has revelado ninguna Ventana');

    await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(pending) } }));
    await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    await act(async () => router.back());

    await openCalibration();
    await waitFor(() => expect(textOf('calibration-exposure-held')).toBe('Pérdida dentro de tu L_max\n1 de 2'));
    expect(textOf('calibration-exposure-exceeded')).toBe('Pérdida por encima de tu L_max\n1 de 2');
    expect(textOf('calibration-exposure-unexpected-gain')).toBe('Con un beneficio inesperado\n1 de 2');
    expect(textOf('calibration-class-ventana-count')).toBe('1 revisión revelada');
    expectNoForbiddenContent();
  });

  it('empty overall (n = 0): no exposure or class cards', async () => {
    await start();
    await seed({ confidence: 99, recorded: 'not_met', loss: 'large' }); // recorded, not revealed
    await openCalibration();
    await screen.findByTestId('calibration-empty');
    expect(screen.queryByTestId('calibration-exposure')).toBeNull();
    expect(screen.queryByTestId('calibration-by-class')).toBeNull();
    expectNoForbiddenContent();
  });

  it('scenario 8: in English', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    await seedScenario1();
    await openCalibration('Calibration');
    await screen.findByTestId('calibration-exposure');
    expect(allText()).toContain('EXPOSURE');
    expect(allText()).toContain('What counts is how much you lose, not how often you are right.');
    expect(textOf('calibration-exposure-held')).toBe('Loss within your L_max\n2 of 4');
    expect(textOf('calibration-exposure-exceeded')).toBe('Loss above your L_max\n1 of 4');
    expect(textOf('calibration-exposure-not-comparable')).toBe('No L_max size to compare\n1 of 4');
    expect(textOf('calibration-exposure-unexpected-gain')).toBe('With an unexpected benefit\n2 of 4');
    expect(textOf('calibration-exposure-count')).toBe('Based on 4 reviews with the loss recorded');
    expect(allText()).toContain('BY DECISION TYPE');
    expect(textOf('calibration-class-canica')).toContain('MARBLE');
    expect(textOf('calibration-class-canica-index-value')).toBe('+45 points');
    expect(textOf('calibration-class-canica-means')).toBe('Confidence 70 out of 100 · Fulfillment 25 out of 100');
    expect(textOf('calibration-class-ventana')).toContain('WINDOW');
    expect(textOf('calibration-class-ventana-index-value')).toBe('−40 points');
    expect(textOf('calibration-class-ventana-count')).toBe('2 revealed reviews');
    expect(textOf('calibration-canica-note')).toBe(
      'On a Marble it is normal to fail often: it is a small bet with a bounded loss. Failing many Marbles is not a defect if the loss stays within your L_max.',
    );
    expectNoForbiddenContent();
  });
});
