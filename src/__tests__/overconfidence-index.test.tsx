// overconfidence-index: the Calibration tab shows the aggregated Overconfidence Index of the revealed
// Blind Reviews (n, "provisional" if n < 5, two "N de 100" bars, signed I_s in
// points), the empty state with n = 0, and recalculates when returning to the tab after revealing. Never `%`,
// Dilemma/Criterion/Outcome text or anything sealed. Decisions seeded with `committed_at`
// relative to the real time (screens use `systemClock`). Fake scheduler; no network.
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

const DILEMMA = 'SENTINEL-DILEMMA ¿Me mudo a Lisboa?';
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
  'SENTINEL-JUSTIFICATION',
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

/** Ventana Decision committed `daysAgo` days ago (real time) with all of its Sealed Reasoning as sentinels. */
async function seed({ confidence, status = 'reviewed', recorded, revealed = false, daysAgo = 40 }: Seed) {
  const committedAt = Date.now() - daysAgo * DAY_MS;
  const repos = repositories(db(), createFixedClock(new Date(committedAt)));
  const dilemma = await repos.dilemmas.create({ text: DILEMMA, language: 'es', status: 'committed' });
  const option = await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: 'SENTINEL-OPTION', isStatusQuo: false });
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, option.id),
    reversibilityClass: 'ventana',
    successCriterion: 'SENTINEL-CRITERION',
    initialConfidence: confidence,
    lMax: 'SENTINEL-LMAX',
    preMortem: 'SENTINEL-PREMORTEM',
    containmentPlan: 'SENTINEL-CONTAINMENT',
    barbellSafe: 'SENTINEL-SAFE',
    barbellBet: 'SENTINEL-BET',
    status,
  });
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'SENTINEL-ASSUMPTION', weight: 'key' });
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: committedAt + 30 * DAY_MS });
  if (recorded) {
    await db().run(
      "UPDATE blind_review SET recorded_at = ?, actual_loss = 'none', unexpected_gain = 0, actual_outcome = 'SENTINEL-OUTCOME', fulfillment = ?, unforeseen_shocks_json = '[\"SENTINEL-SHOCK\"]' WHERE id = ?",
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

describe('Calibration: Overconfidence Index (overconfidence-index)', () => {
  it('scenario 5: with 0 revealed it shows the empty state without figures; unrevealed ones do not count', async () => {
    await start();
    await seed({ confidence: 99, recorded: 'not_met' }); // recorded, not revealed
    await seed({ confidence: 99, status: 'active', daysAgo: 5 }); // scheduled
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

  it('scenarios 1/5: 3 revealed (one Reverted) -> signed I_s, "N de 100" bars, n and PROVISIONAL; the recorded-but-unrevealed one does not count', async () => {
    await start();
    await seed({ confidence: 80, recorded: 'met', revealed: true });
    await seed({ confidence: 60, recorded: 'partial', revealed: true });
    await seed({ confidence: 40, status: 'reverted', recorded: 'not_met', revealed: true });
    await seed({ confidence: 99, recorded: 'not_met' }); // recorded, not revealed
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
    // No coral or amber in the figure or the direction.
    for (const id of ['calibration-index-value', 'calibration-direction']) {
      const color = StyleSheet.flatten(screen.getByTestId(id).props.style).color;
      expect([semantic.ruin, semantic.heuristic]).not.toContain(color);
    }
    expect(allText().join('\n')).not.toContain('99');
    expect(screen.queryByTestId('calibration-empty')).toBeNull();
    expectNoForbiddenContent();
  });

  it('scenario 5: with 5 revealed there is no PROVISIONAL chip; negative I_s with a minus sign', async () => {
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

  it('scenario 6: revealing at /blind-review/[id] and returning to Calibration recalculates without restarting; deleting the Decision removes it', async () => {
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

    // Deletion (no UI yet): on refocus, the index no longer includes it.
    await repositories(db(), createFixedClock(new Date(0))).decisions.delete(decisionId);
    await fireEvent.press(tabButton('Revisión'));
    await waitFor(() => expect(screen).toHavePathname('/review'));
    await openCalibration();
    await screen.findByTestId('calibration-empty');
  });

  it('scenario 7: in English', async () => {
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
