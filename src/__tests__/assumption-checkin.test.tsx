// assumption-checkin: desde Activas, pulsar una Tarjeta de Decisión abre su Check-in de Supuestos;
// el usuario marca cada Supuesto Intacto/Debilitado/Roto, ve la Validez derivada en vivo (nunca
// editable) y guarda en una transacción con historial. Roto es terminal. Nunca muestra Razonamiento
// Sellado salvo texto/peso/estado de los Supuestos (D3), ni `%`. Sin red ni consola.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import {
  getDatabase,
  resetDatabaseForTests,
  type AssumptionState,
  type AssumptionWeight,
  type DecisionStatus,
  type ReversibilityClass,
} from '@/db';
import { canicaDecision, repositories } from '@/db/testing/fixtures';
import { applyLanguagePreference, i18n } from '@/i18n';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { semantic } from '@/theme';

const SQ_ES = 'No actuar / mantener la situación actual';
const SEALED_SENTINELS = [
  'CENTINELA-CRITERIO',
  'CENTINELA-LMAX',
  'CENTINELA-PREMORTEM',
  'CENTINELA-CONTENCION',
  'CENTINELA-SEGURA',
  'CENTINELA-APUESTA',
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
});

afterEach(() => {
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });
const chipText = (testID: string) => flatten(within(screen.getByTestId(testID)).getByText(/.+/).props.children);
const radio = (id: number, state: AssumptionState) => screen.getByTestId(`checkin-assumption-${id}-${state}`);

const clock = createFixedClock(new Date('2026-03-01T09:00:00.000Z'));

type SeedOptions = {
  klass?: ReversibilityClass;
  status?: DecisionStatus;
  assumptions?: [AssumptionWeight, AssumptionState][];
  recorded?: boolean;
};

/** Decisión con Razonamiento Sellado centinela, Supuestos con estado y Revisión programada. */
async function seedDecision(opts: SeedOptions = {}) {
  const repos = repositories(db(), clock);
  const dilemma = await repos.dilemmas.create({ text: 'Mi Dilema', language: 'es', status: 'committed' });
  await repos.options.create({ dilemmaId: dilemma.id, position: 0, description: SQ_ES, isStatusQuo: true });
  const own = await repos.options.create({ dilemmaId: dilemma.id, position: 1, description: 'Mi Opción', isStatusQuo: false });
  const ventana = opts.klass === 'ventana';
  const decision = await repos.decisions.create({
    ...canicaDecision(dilemma.id, own.id),
    reversibilityClass: opts.klass ?? 'canica',
    successCriterion: 'CENTINELA-CRITERIO',
    initialConfidence: 73,
    lMax: 'CENTINELA-LMAX',
    preMortem: ventana ? 'CENTINELA-PREMORTEM' : null,
    containmentPlan: ventana ? 'CENTINELA-CONTENCION' : null,
    barbellSafe: 'CENTINELA-SEGURA',
    barbellBet: 'CENTINELA-APUESTA',
    status: opts.status ?? 'active',
  });
  const specs = opts.assumptions ?? [
    ['key', 'intact'],
    ['secondary', 'intact'],
  ];
  const ids: number[] = [];
  for (const [position, [weight, state]] of specs.entries()) {
    const created = await repos.assumptions.create({
      decisionId: decision.id,
      position,
      text: `Supuesto del usuario ${position + 1}`,
      weight,
      state,
    });
    ids.push(created.id);
  }
  const review = await repos.reviews.create({ decisionId: decision.id, scheduledFor: clock.now().getTime() + 30 * DAY_MS });
  if (opts.recorded) {
    await db().run("UPDATE blind_review SET recorded_at = ?, actual_outcome = 'x', fulfillment = 'met' WHERE id = ?", [
      clock.now().getTime() + DAY_MS,
      review.id,
    ]);
  }
  return { decisionId: decision.id, ids };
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

async function openCheckin(decisionId: number) {
  await act(async () => router.push({ pathname: '/checkin/[id]', params: { id: String(decisionId) } }));
}

describe('Check-in de Supuestos (assumption-checkin)', () => {
  it('escenario 2: Activas -> tarjeta -> marcar Clave Roto (STALE en vivo) -> guardar -> nota Stale -> volver: tarjeta STALE', async () => {
    await start();
    const { decisionId, ids } = await seedDecision();
    await openActivas();
    await screen.findByTestId(`active-decision-${decisionId}`);
    expect(chipText(`active-decision-validity-${decisionId}`)).toBe('FRESH');

    const card = screen.getByRole('button', { name: 'Abrir el Check-in de Supuestos de Mi Opción' });
    await fireEvent.press(card);
    await waitFor(() => expect(screen).toHavePathname(`/checkin/${decisionId}`));
    await screen.findByTestId('checkin-screen');

    expect(chipText('checkin-validity')).toBe('FRESH');
    expect(screen.getByTestId('checkin-option').props.children).toBe('Mi Opción');
    expect(screen.getByTestId('checkin-dilemma').props.children).toBe('Mi Dilema');
    expect(screen.getByText('Supuesto del usuario 1')).toBeTruthy();
    expect(screen.getByText('Supuesto del usuario 2')).toBeTruthy();
    expect(screen.getByText('Clave')).toBeTruthy();
    expect(screen.getByText('Secundario')).toBeTruthy();
    const group = screen.getByTestId(`checkin-assumption-${ids[0]}-states`);
    expect(group.props.accessibilityRole).toBe('radiogroup');
    expect(group.props.accessibilityLabel).toBe('Estado del Supuesto 1');
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    expect(radio(ids[0], 'intact')).toBeChecked();
    expect(radio(ids[0], 'broken')).not.toBeChecked();
    expect(screen.getByTestId('checkin-save')).toBeDisabled();
    expect(screen.getByTestId('checkin-no-changes')).toBeTruthy();
    for (const state of ['intact', 'weakened', 'broken'] as const) {
      expect(StyleSheet.flatten(radio(ids[0], state).props.style).minHeight).toBeGreaterThanOrEqual(44);
    }

    await fireEvent.press(radio(ids[0], 'broken'));
    expect(radio(ids[0], 'broken')).toBeChecked();
    expect(chipText('checkin-validity')).toBe('STALE');
    expect(screen.getByText('Roto es definitivo: después no podrás volver a marcarlo Intacto ni Debilitado.')).toBeTruthy();
    expect(screen.queryByTestId('checkin-saved')).toBeNull();
    expect(screen.getByTestId('checkin-save')).toBeEnabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar Check-in' }));
    expect(await screen.findByTestId('checkin-saved')).toBeTruthy();
    expect(screen.getByText('Check-in guardado.')).toBeTruthy();
    const staleNote = screen.getByTestId('checkin-stale-note');
    expect(StyleSheet.flatten(staleNote.props.style).color).toBe(semantic.ruin);
    expect(chipText('checkin-validity')).toBe('STALE');
    // Tras recargar, el Supuesto Roto queda bloqueado.
    expect(screen.getByTestId(`checkin-assumption-${ids[0]}-final`)).toBeTruthy();
    expect(radio(ids[0], 'intact')).toBeDisabled();

    const rows = await db().getAll<{ assumption_id: number; from_state: string; to_state: string; source: string }>(
      'SELECT assumption_id, from_state, to_state, source FROM assumption_change',
    );
    expect(rows).toEqual([{ assumption_id: ids[0], from_state: 'intact', to_state: 'broken', source: 'checkin' }]);

    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Activas' }));
    await waitFor(() => expect(screen).toHavePathname('/active'));
    await waitFor(() => expect(chipText(`active-decision-validity-${decisionId}`)).toBe('STALE'));
  });

  it('escenario 1: la Validez en vivo sigue la tabla (deriveValidity), incluido Secundario Roto -> AGING', async () => {
    await start();
    const { decisionId, ids } = await seedDecision();
    await openCheckin(decisionId);
    await screen.findByTestId('checkin-screen');
    const [key, secondary] = ids;

    const steps: [number, AssumptionState, number, AssumptionState, string][] = [
      [key, 'intact', secondary, 'weakened', 'AGING'],
      [key, 'weakened', secondary, 'intact', 'AGING'],
      [key, 'intact', secondary, 'broken', 'AGING'],
      [key, 'broken', secondary, 'intact', 'STALE'],
      [key, 'broken', secondary, 'weakened', 'STALE'],
      [key, 'intact', secondary, 'intact', 'FRESH'],
    ];
    for (const [a, aState, b, bState, expected] of steps) {
      await fireEvent.press(radio(a, aState));
      await fireEvent.press(radio(b, bState));
      expect(chipText('checkin-validity')).toBe(expected);
    }
    // Volver al estado guardado deja el botón deshabilitado otra vez.
    expect(screen.getByTestId('checkin-save')).toBeDisabled();
  });

  it('escenario 3: varios cambios se guardan juntos; AGING tras guardar y sin nota Stale', async () => {
    await start();
    const { decisionId, ids } = await seedDecision({
      assumptions: [
        ['key', 'intact'],
        ['secondary', 'intact'],
        ['secondary', 'weakened'],
      ],
    });
    await openCheckin(decisionId);
    await screen.findByTestId('checkin-screen');
    await fireEvent.press(radio(ids[0], 'weakened'));
    await fireEvent.press(radio(ids[2], 'intact'));
    await fireEvent.press(screen.getByTestId('checkin-save'));
    await screen.findByTestId('checkin-saved');
    expect(chipText('checkin-validity')).toBe('AGING');
    expect(screen.queryByTestId('checkin-stale-note')).toBeNull();
    const rows = await db().getAll<{ assumption_id: number; changed_at: number }>(
      'SELECT assumption_id, changed_at FROM assumption_change ORDER BY id',
    );
    expect(rows.map((r) => r.assumption_id)).toEqual([ids[0], ids[2]]);
    expect(new Set(rows.map((r) => r.changed_at)).size).toBe(1);
  });

  it('escenario 4: un Supuesto Roto tiene el selector entero deshabilitado y la nota de definitivo', async () => {
    await start();
    const { decisionId, ids } = await seedDecision({ assumptions: [['key', 'broken'], ['secondary', 'weakened']] });
    await openCheckin(decisionId);
    await screen.findByTestId('checkin-screen');
    expect(chipText('checkin-validity')).toBe('STALE');
    for (const state of ['intact', 'weakened', 'broken'] as const) {
      expect(radio(ids[0], state)).toBeDisabled();
    }
    expect(radio(ids[0], 'broken')).toBeChecked();
    expect(screen.getByText('Este Supuesto está Roto: es definitivo y ya no se puede cambiar.')).toBeTruthy();
    // El Debilitado admite volver a Intacto o pasar a Roto.
    for (const state of ['intact', 'weakened', 'broken'] as const) {
      expect(radio(ids[1], state)).toBeEnabled();
    }
    await fireEvent.press(radio(ids[0], 'intact'));
    expect(radio(ids[0], 'broken')).toBeChecked();
    expect(screen.getByTestId('checkin-save')).toBeDisabled();
  });

  it.each([
    ['reviewed', false],
    ['archived', false],
    ['reverted', false],
    ['pending_review', true],
  ] as const)('escenario 6: una Decisión %s (Resultado Real: %s) no admite Check-in', async (status, recorded) => {
    await start();
    const { decisionId } = await seedDecision({ status, recorded });
    await openCheckin(decisionId);
    expect(await screen.findByTestId('checkin-unavailable')).toBeTruthy();
    expect(
      screen.getByText('Esta Decisión no admite Check-in: no está en curso o ya tiene su Resultado Real.'),
    ).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(allText().join('\n')).not.toContain('Supuesto del usuario');
  });

  it('escenario 6: un id inexistente o no numérico no está disponible', async () => {
    await start();
    await openCheckin(999);
    expect(await screen.findByTestId('checkin-unavailable')).toBeTruthy();
    await act(async () => router.push('/checkin/abc'));
    await waitFor(() => expect(screen.getAllByTestId('checkin-unavailable').length).toBeGreaterThan(0));
  });

  it('escenarios 8 y 9: el chip de Validez no es un control; ningún texto sellado, Confianza ni %', async () => {
    await start();
    const { decisionId } = await seedDecision({ klass: 'ventana' });
    await openCheckin(decisionId);
    await screen.findByTestId('checkin-screen');

    const chip = screen.getByTestId('checkin-validity');
    expect(chip.props.accessibilityRole).toBeUndefined();
    expect(chip.props.onPress).toBeUndefined();
    expect(within(chip).queryAllByRole('button')).toHaveLength(0);
    expect(within(chip).queryAllByRole('radio')).toHaveLength(0);
    // Los únicos controles: 3 radios por Supuesto, Guardar y Volver.
    expect(screen.getAllByRole('radio')).toHaveLength(6);

    const texts = allText().join('\n');
    SEALED_SENTINELS.forEach((sentinel) => expect(texts).not.toContain(sentinel));
    expect(texts).not.toContain('%');
    expect(texts).not.toContain('73');
  });

  it('un error de guardado muestra el mensaje del código, sin escribir ni registrar en consola', async () => {
    await start();
    const { decisionId, ids } = await seedDecision();
    await openCheckin(decisionId);
    await screen.findByTestId('checkin-screen');
    await fireEvent.press(radio(ids[1], 'weakened'));
    // Otra vía cierra la Decisión entre la carga y el guardado.
    await db().run("UPDATE decision SET status = 'archived' WHERE id = ?", [decisionId]);
    const consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
    try {
      await fireEvent.press(screen.getByTestId('checkin-save'));
      const alert = await screen.findByRole('alert');
      expect(flatten(alert.props.children)).toBe('Esta Decisión ya no está en curso: no se ha guardado el Check-in.');
      expect(screen.queryByTestId('checkin-saved')).toBeNull();
      consoleSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    } finally {
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
    expect(await db().getAll('SELECT * FROM assumption_change')).toEqual([]);
  });

  it('un error de carga muestra un aviso sin selectores ni registro en consola', async () => {
    await start();
    const { decisionId } = await seedDecision();
    const getFirst = jest.spyOn(db(), 'getFirst').mockRejectedValueOnce(new Error('CENTINELA-ERROR'));
    const consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((level) => jest.spyOn(console, level));
    try {
      await openCheckin(decisionId);
      expect(await screen.findByTestId('checkin-load-error')).toBeTruthy();
      expect(screen.getByRole('alert')).toBeTruthy();
      expect(screen.getByText('No se pudo cargar el Check-in. Vuelve a abrirlo desde Activas.')).toBeTruthy();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      consoleSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
    } finally {
      getFirst.mockRestore();
      consoleSpies.forEach((spy) => spy.mockRestore());
    }
  });

  it('escenario 10: en inglés títulos, estados, botones y notas salen del catálogo EN; el texto del usuario no se traduce', async () => {
    await start();
    await act(async () => applyLanguagePreference('en'));
    const { decisionId, ids } = await seedDecision();
    await openActivas('Active');
    await screen.findByTestId(`active-decision-${decisionId}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Open the Assumption Check-in for Mi Opción' }));
    await screen.findByTestId('checkin-screen');

    expect(screen.getByText('VALIDITY AFTER CHECK-IN')).toBeTruthy();
    expect(screen.getByText('Your Assumptions')).toBeTruthy();
    expect(screen.getAllByText('Intact')).toHaveLength(2);
    expect(screen.getAllByText('Weakened')).toHaveLength(2);
    expect(screen.getAllByText('Broken')).toHaveLength(2);
    expect(screen.getByText('Key')).toBeTruthy();
    expect(screen.getByText('Secondary')).toBeTruthy();
    expect(screen.getByText('Mark at least one Assumption with a different state to save.')).toBeTruthy();
    expect(screen.getByText('Supuesto del usuario 1')).toBeTruthy();
    expect(screen.getByText('Mi Opción')).toBeTruthy();
    expect(screen.getByTestId(`checkin-assumption-${ids[1]}-states`).props.accessibilityLabel).toBe('State of Assumption 2');

    await fireEvent.press(radio(ids[0], 'broken'));
    expect(screen.getByText('Broken is final: you will not be able to mark it Intact or Weakened again.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save Check-in' }));
    expect(await screen.findByText('Check-in saved.')).toBeTruthy();
    expect(
      screen.getByText('A Key Assumption is Broken: the Decision is Stale. Consider whether it still makes sense.'),
    ).toBeTruthy();
    expect(screen.getByText('This Assumption is Broken: it is final and can no longer change.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Active' })).toBeTruthy();
  });
});
