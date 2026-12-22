// decision-history: Calibration → "Historial de decisiones" lists every Decision (current and
// archived sections, lifecycle chips), the unrevealed detail shows only the header and the shield
// note, the revealed detail is the read-only comparison plus "Archivar Decisión", archiving (with a
// confirmation dialog) moves it to Archived, removes it from the Review tab, keeps the Reverted chip
// and keeps Calibration's n. ES and EN. Decisions seeded relative to the real time (screens use
// `systemClock`). Fake scheduler; no network.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, StyleSheet, type AlertButton } from 'react-native';

import { expectAccessibleControls } from '@/components/testing/accessibilityAudit';
import { getDatabase, resetDatabaseForTests } from '@/db';
import { repositories } from '@/db/testing/fixtures';
import { evaluate, type OptionFacts } from '@/engine';
import {
  NEVER_SHOWN_SENTINELS,
  SEALED_SENTINELS,
  SEEDED_CONFIDENCE,
  seedHistoryDecision,
  type HistorySeedState,
} from '@/history/testing/seedHistory';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { noopNotificationScheduler, setNotificationScheduler } from '@/notifications';
import { createFakeNotificationScheduler } from '@/notifications/testing/fakeNotificationScheduler';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';
import '@/navigation/testing/preloadRoutes';
import { tabButton } from '@/navigation/testing/tabs';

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
/** Texts inside one screen (the tabs stay mounted under the stack, e.g. Calibration's averages). */
const textsWithin = (testID: string) =>
  screen
    .getByTestId(testID)
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children));
const textOf = (testID: string) => {
  const element = screen.getByTestId(testID);
  if (element.type === 'Text') return flatten(element.props.children);
  return element
    .queryAll((node) => node.type === 'Text')
    .map((node) => flatten(node.props.children))
    .join('\n');
};
const noEditableFields = (testID: string) =>
  expect(screen.getByTestId(testID).queryAll((node) => node.type === 'TextInput')).toHaveLength(0);

const facts = (optionId: number): OptionFacts => ({
  optionId,
  isStatusQuo: false,
  reversibility: 'no',
  reversalCost: 'high',
  ruinRisk: false,
  ruinDomains: [],
  lMax: { text: 'SENTINEL-LMAX', boundedness: null, magnitude: 'low' },
  upside: { text: 'SENTINEL-LMAX', shape: 'bounded', magnitude: null },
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

/** Ventana seal with a real Engine Evaluation; the chosen Option id is the next one inserted. */
async function ventanaSeal() {
  const row = await db().getFirst<{ n: number }>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM option');
  const sealedFacts = { options: [facts(row!.n)], candidateAssumptions: [], confirmedByUser: true };
  return { sealedFacts, sealedEvaluation: { ...evaluate(sealedFacts), engineVersion: 'SENTINEL-ENGINE' } };
}

/** Seeds a Decision committed `daysAgo` days ago (real time). */
async function seed(state: HistorySeedState, opts: { daysAgo?: number; ventana?: boolean; fulfillment?: 'met' | 'partial' | 'not_met' } = {}) {
  return seedHistoryDecision(db(), {
    state,
    committedAt: Date.now() - (opts.daysAgo ?? 60) * DAY_MS,
    dilemma: `Dilema ${state}`,
    option: `Opción ${state}`,
    ventana: opts.ventana ? await ventanaSeal() : undefined,
    fulfillment: opts.fulfillment,
  });
}

/** One Decision per state; `active` is the newest (5 days ago) so its Review is still scheduled. */
async function seedAll() {
  const states: [HistorySeedState, number][] = [
    ['archived', 100],
    ['reverted_revealed', 90],
    ['revealed', 80],
    ['reviewed', 70],
    ['reverted', 60],
    ['pending_review', 50],
    ['active', 5],
  ];
  const ids: Partial<Record<HistorySeedState, number>> = {};
  for (const [state, daysAgo] of states) ids[state] = await seed(state, { daysAgo });
  return ids as Record<HistorySeedState, number>;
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

async function openHistory(title = 'Calibración') {
  await openCalibration(title);
  await fireEvent.press(screen.getByTestId('calibration-history-link'));
  await waitFor(() => expect(screen).toHavePathname('/history'));
  await screen.findByTestId('history-screen');
}

/** Back to the tabs (the history and its details are stack screens on top of them). */
async function backToTabs() {
  await act(async () => router.dismissAll());
}

async function openDetail(id: number) {
  await act(async () => router.push({ pathname: '/history/[id]', params: { id: String(id) } }));
  await waitFor(() => expect(screen).toHavePathname(`/history/${id}`));
}

/** No sealed sentinel, no Confidence figure and no `%` in the given screen. */
const expectNothingSealed = (testID: string) => {
  const texts = textsWithin(testID).join('\n');
  [...SEALED_SENTINELS, ...NEVER_SHOWN_SENTINELS].forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain(String(SEEDED_CONFIDENCE));
  expect(texts).not.toContain('%');
};

/** After revealing: L_max, Assumptions, Barbell, justification, engineVersion and `%` still never appear. */
const expectOnlyAllowedContent = () => {
  const texts = textsWithin('blind-review-reveal').join('\n');
  NEVER_SHOWN_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
  expect(texts).not.toContain('%');
};

const cardIds = (sectionTestID: string) =>
  screen
    .getByTestId(sectionTestID)
    .queryAll((node) => typeof node.props.testID === 'string' && /^history-item-\d+$/.test(node.props.testID))
    .map((node) => Number(String(node.props.testID).slice('history-item-'.length)))
    .filter((id, i, all) => all.indexOf(id) === i);

const mockAlert = () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  spies.push(alert);
  return alert;
};

describe('Decision history (decision-history)', () => {
  it('the link is visible in the empty Calibration state; with no Decisions the history shows its empty state', async () => {
    await start();
    await openCalibration();
    await screen.findByTestId('calibration-empty');
    expect(textOf('calibration-history-link')).toBe('Historial de decisiones');
    expect(screen.getByTestId('calibration-history-link').props.accessibilityRole).toBe('link');
    await fireEvent.press(screen.getByTestId('calibration-history-link'));
    await waitFor(() => expect(screen).toHavePathname('/history'));
    await screen.findByTestId('history-empty');
    expect(textOf('history-empty')).toBe(
      'Aún no hay Decisiones\nCuando comprometas tu primera Decisión aparecerá aquí.',
    );
    expect(screen.queryByTestId('history-section-current')).toBeNull();
    expect(screen.queryByTestId('history-section-archived')).toBeNull();
  });

  it('scenario 1: lists every Decision (current newest first, archived apart) with lifecycle, Reverted and Archived chips', async () => {
    await start();
    const ids = await seedAll();
    await openHistory();
    await screen.findByTestId('history-section-current');
    expect(within(screen.getByTestId('history-section-current')).getByRole('header', { name: 'Decisiones' })).toBeTruthy();
    expect(within(screen.getByTestId('history-section-archived')).getByRole('header', { name: 'Archivadas' })).toBeTruthy();
    expect(cardIds('history-section-current')).toEqual([
      ids.active,
      ids.pending_review,
      ids.reverted,
      ids.reviewed,
      ids.revealed,
      ids.reverted_revealed,
    ]);
    expect(cardIds('history-section-archived')).toEqual([ids.archived]);
    const lifecycle = (id: number) => textOf(`history-item-lifecycle-${id}`);
    expect(lifecycle(ids.active)).toBe('En curso');
    expect(lifecycle(ids.pending_review)).toBe('En curso');
    expect(lifecycle(ids.reverted)).toBe('Revertida');
    expect(lifecycle(ids.reviewed)).toBe('Revisada');
    expect(lifecycle(ids.revealed)).toBe('Revelada');
    expect(lifecycle(ids.reverted_revealed)).toBe('Revelada');
    expect(lifecycle(ids.archived)).toBe('Revelada');
    for (const state of ['reverted', 'reverted_revealed'] as const) {
      expect(textOf(`history-item-reverted-${ids[state]}`)).toBe('REVERTIDA');
    }
    for (const state of ['active', 'pending_review', 'reviewed', 'revealed', 'archived'] as const) {
      expect(screen.queryByTestId(`history-item-reverted-${ids[state]}`)).toBeNull();
    }
    expect(textOf(`history-item-archived-${ids.archived}`)).toBe('ARCHIVADA');
    expect(screen.queryByTestId(`history-item-archived-${ids.revealed}`)).toBeNull();
    const card = screen.getByTestId(`history-item-${ids.reviewed}`);
    expect(card.props.accessibilityRole).toBe('button');
    expect(card.props.accessibilityLabel).toBe('Abrir la Decisión Opción reviewed');
    expect(within(card).getByText('Opción reviewed')).toBeTruthy();
    expect(within(card).getByText('Dilema reviewed')).toBeTruthy();
    // Neutral lifecycle chip (no coral, no amber); coral only on a Ventana class chip.
    const chipColor = (testID: string, label: string) =>
      StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(label).props.style).color;
    expect([semantic.ruin, semantic.heuristic]).not.toContain(chipColor(`history-item-lifecycle-${ids.revealed}`, 'Revelada'));
    expect(chipColor(`history-item-class-${ids.revealed}`, 'CANICA')).not.toBe(semantic.ruin);
    expectNothingSealed('history-screen');

    expectAccessibleControls();
    // Opens the detail with only the numeric id in the route.
    await fireEvent.press(card);
    await waitFor(() => expect(screen).toHavePathname(`/history/${ids.reviewed}`));
    await screen.findByTestId('history-detail-sealed');
    expectAccessibleControls();
  });

  it('scenario 2: unrevealed details (in progress, reverted, reviewed) show only the header and the shield note', async () => {
    await start();
    const ids = {
      active: await seed('active', { daysAgo: 5, ventana: true }),
      reverted: await seed('reverted', { ventana: true }),
      reviewed: await seed('reviewed', { ventana: true }),
    };
    for (const [state, lifecycle] of [
      ['active', 'En curso'],
      ['reverted', 'Revertida'],
      ['reviewed', 'Revisada'],
    ] as const) {
      const id = ids[state];
      await openDetail(id);
      await screen.findByTestId('history-detail-sealed');
      expect(textOf(`history-detail-lifecycle-${id}`)).toBe(lifecycle);
      expect(textOf('history-detail-option')).toBe(`Opción ${state}`);
      expect(textOf('history-detail-sealed')).toBe(
        'Escudo anti-retrospectiva\nTu razonamiento original está sellado y oculto hasta que reveles su Revisión a Ciegas.',
      );
      expect(screen.queryByTestId('blind-review-reveal')).toBeNull();
      expect(screen.queryByTestId('history-archive-button')).toBeNull();
      expect(screen.queryByTestId('history-detail-go-to-review') !== null).toBe(state === 'reviewed');
      expect(screen.queryByTestId(`history-detail-reverted-${id}`) !== null).toBe(state === 'reverted');
      expectNothingSealed('history-detail-screen');
      noEditableFields('history-detail-screen');
      if (state !== 'reviewed') await backToTabs();
    }

    // A reviewed one links to its Blind Review, where it is revealed.
    await fireEvent.press(screen.getByTestId('history-detail-go-to-review'));
    await waitFor(() => expect(screen).toHavePathname(`/blind-review/${ids.reviewed}`));
    await fireEvent.press(await screen.findByTestId('blind-review-reveal-button'));
    await screen.findByTestId('blind-review-reveal');
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname(`/history/${ids.reviewed}`));
    // Back in the history detail it is reloaded on focus: now revealed.
    await screen.findByTestId('history-archive-button');
  });

  it('invalid or missing id → unavailable without content', async () => {
    await start();
    await act(async () => router.push('/history/abc'));
    expect(await screen.findByTestId('history-detail-unavailable')).toBeTruthy();
    expect(screen.getByText('Esta Decisión no está disponible.')).toBeTruthy();
    await act(async () => router.push('/history/999'));
    await waitFor(() => expect(screen).toHavePathname('/history/999'));
    expect(await screen.findByTestId('history-detail-unavailable')).toBeTruthy();
  });

  it('scenarios 3/4/6: revealed detail is read-only; archiving (Cancel writes nothing) moves it to Archived, out of Review, keeps Calibration n', async () => {
    await start();
    const id = await seed('revealed', { ventana: true, daysAgo: 80, fulfillment: 'met' });
    const reverted = await seed('reverted_revealed', { daysAgo: 90, fulfillment: 'not_met' });
    await openCalibration();
    await screen.findByTestId('calibration-indicator');
    expect(textOf('calibration-count')).toBe('Basado en 2 revisiones reveladas');
    const indexBefore = textOf('calibration-index-value');

    await openDetail(id);
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-original')).toContain('Lo que pensabas · Día 0');
    expect(textOf('blind-review-reveal-criterion')).toContain('SENTINEL-CRITERION');
    expect(textOf('blind-review-reveal-confidence')).toBe(`Tu Confianza Inicial (la escribiste tú)\n${SEEDED_CONFIDENCE} de 100`);
    expect(textOf('blind-review-reveal-premortem')).toContain('SENTINEL-PREMORTEM');
    expect(textOf('blind-review-reveal-containment')).toContain('SENTINEL-CONTAINMENT');
    const evaluation = textOf('blind-review-reveal-evaluation');
    expect(evaluation).toContain('VENTANA');
    expect(evaluation).toContain('LINDY');
    expect(textOf('blind-review-reveal-outcome-text')).toContain('SENTINEL-OUTCOME');
    expect(textOf('blind-review-reveal-fulfillment')).toContain('Cumplido');
    expect(textOf('blind-review-reveal-shocks')).toContain('SENTINEL-SHOCK');
    expectOnlyAllowedContent();
    noEditableFields('blind-review-reveal');
    expect(screen.getByText('Archivar la saca de la pestaña Revisión; sigue en el historial y cuenta en tu calibración.')).toBeTruthy();
    const archiveButton = screen.getByTestId('history-archive-button');
    expect(within(archiveButton).getByText('Archivar Decisión')).toBeTruthy();
    expect(StyleSheet.flatten(within(archiveButton).getByText('Archivar Decisión').props.style).color).not.toBe(semantic.ruin);

    const alert = mockAlert();
    const before = await readRepos().decisions.getById(id);
    await fireEvent.press(archiveButton);
    expect(alert).toHaveBeenCalledTimes(1);
    let [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Archivar esta Decisión');
    expect(body).toBe('Pasará a Archivadas. No se puede desarchivar.');
    expect(buttons.map((b) => [b.text, b.style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Archivar', undefined],
    ]);
    await act(async () => buttons[0].onPress?.());
    expect(await readRepos().decisions.getById(id)).toEqual(before);

    await fireEvent.press(screen.getByTestId('history-archive-button'));
    [title, body, buttons] = alert.mock.calls[1] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await screen.findByTestId('history-detail-archived');
    expect(textOf('history-detail-archived')).toBe('ARCHIVADA');
    expect(screen.queryByTestId('history-archive-button')).toBeNull();
    const after = await readRepos().decisions.getById(id);
    expect(after).toEqual({ ...before, status: 'archived', updatedAt: expect.any(Number) });
    expect(after!.updatedAt).toBeGreaterThanOrEqual(before!.updatedAt);
    // The comparison is still there.
    expect(textOf('blind-review-reveal-confidence')).toContain(`${SEEDED_CONFIDENCE} de 100`);

    // The reverted one keeps its Reverted chip after archiving (D4).
    await backToTabs();
    await openDetail(reverted);
    await screen.findByTestId('history-archive-button');
    await fireEvent.press(screen.getByTestId('history-archive-button'));
    [, , buttons] = alert.mock.calls[2] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await screen.findByTestId('history-detail-archived');
    expect(screen.getByTestId('blind-review-reveal-reverted')).toBeTruthy();
    expect((await readRepos().decisions.getById(reverted))?.status).toBe('archived');

    // List: both in Archived, the reverted one with its chip.
    await backToTabs();
    await openHistory();
    await screen.findByTestId('history-section-archived');
    expect(screen.queryByTestId('history-section-current')).toBeNull();
    expect(cardIds('history-section-archived')).toEqual([id, reverted]);
    expect(textOf(`history-item-reverted-${reverted}`)).toBe('REVERTIDA');
    expect(textOf(`history-item-archived-${id}`)).toBe('ARCHIVADA');

    // Review tab no longer lists them.
    await backToTabs();
    await fireEvent.press(tabButton('Revisión'));
    await waitFor(() => expect(screen).toHavePathname('/review'));
    await screen.findByTestId('review-empty');
    expect(screen.queryByTestId(`review-item-${id}`)).toBeNull();

    // /blind-review/[id] still opens the comparison.
    await act(async () => router.push({ pathname: '/blind-review/[id]', params: { id: String(id) } }));
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-confidence')).toContain(`${SEEDED_CONFIDENCE} de 100`);

    // Calibration keeps counting them.
    await act(async () => router.back());
    await openCalibration();
    await waitFor(() => expect(textOf('calibration-count')).toBe('Basado en 2 revisiones reveladas'));
    expect(textOf('calibration-index-value')).toBe(indexBefore);
  });

  it('archive error: the code is shown as an alert and nothing changes', async () => {
    await start();
    const id = await seed('revealed');
    await openDetail(id);
    await screen.findByTestId('history-archive-button');
    // The Decision changes behind the screen (a state the app cannot produce): the guard does not write.
    await db().run("UPDATE decision SET status = 'active' WHERE id = ?", [id]);
    const alert = mockAlert();
    await fireEvent.press(screen.getByTestId('history-archive-button'));
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    const error = await screen.findByTestId('history-detail-error-message');
    expect(error.props.accessibilityRole).toBe('alert');
    expect(flatten(error.props.children)).toBe(
      'Solo se puede archivar una Decisión con su Revisión a Ciegas revelada: no se ha cambiado nada.',
    );
    expect((await readRepos().decisions.getById(id))?.status).toBe('active');
  });

  it('scenario 7: in English the link, sections, chips, detail, dialog and notes come from the EN catalog; user text is not translated', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const ids = await seedAll();
    await openHistory('Calibration');
    expect(within(await screen.findByTestId('history-section-current')).getByRole('header', { name: 'Decisions' })).toBeTruthy();
    expect(within(screen.getByTestId('history-section-archived')).getByRole('header', { name: 'Archived' })).toBeTruthy();
    expect(screen.getByText('All your committed Decisions. Your original reasoning stays hidden until you reveal its Blind Review.')).toBeTruthy();
    expect(textOf(`history-item-lifecycle-${ids.active}`)).toBe('In progress');
    expect(textOf(`history-item-lifecycle-${ids.reverted}`)).toBe('Reverted');
    expect(textOf(`history-item-lifecycle-${ids.reviewed}`)).toBe('Reviewed');
    expect(textOf(`history-item-lifecycle-${ids.revealed}`)).toBe('Revealed');
    expect(textOf(`history-item-reverted-${ids.reverted}`)).toBe('REVERTED');
    expect(textOf(`history-item-archived-${ids.archived}`)).toBe('ARCHIVED');
    expect(screen.getByTestId(`history-item-${ids.reviewed}`).props.accessibilityLabel).toBe('Open the Decision Opción reviewed');
    expectNothingSealed('history-screen');

    await openDetail(ids.reviewed);
    await screen.findByTestId('history-detail-sealed');
    expect(textOf('history-detail-sealed')).toBe(
      'Anti-hindsight shield\nYour original reasoning is sealed and hidden until you reveal its Blind Review.',
    );
    expect(screen.getByText('Go to its Blind Review')).toBeTruthy();
    expectNothingSealed('history-detail-screen');

    await backToTabs();
    await openDetail(ids.revealed);
    await screen.findByTestId('blind-review-reveal');
    expect(textOf('blind-review-reveal-original')).toContain('What you thought · Day 0');
    expect(textOf('blind-review-reveal-confidence')).toContain(`${SEEDED_CONFIDENCE} out of 100`);
    expect(screen.getByText('Archiving removes it from the Review tab; it stays in the history and counts in your calibration.')).toBeTruthy();
    expect(screen.getByText('Opción revealed')).toBeTruthy();
    const alert = mockAlert();
    await fireEvent.press(screen.getByTestId('history-archive-button'));
    const [title, body, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    expect([title, body, buttons.map((b) => b.text)]).toEqual([
      'Archive this Decision',
      'It will move to Archived. It cannot be unarchived.',
      ['Cancel', 'Archive'],
    ]);
    await act(async () => buttons[1].onPress?.());
    await screen.findByTestId('history-detail-archived');
    expect(textOf('history-detail-archived')).toBe('ARCHIVED');
    expectOnlyAllowedContent();
  });
});
