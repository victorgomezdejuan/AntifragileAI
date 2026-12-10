// evaluation-screen: al confirmar los Hechos el Dilema pasa a Evaluado y se muestra su Evaluación
// (clase, Avisos cóncavos, Perfil de Asimetría y Señales con textos de plantilla, sin red ni cifras).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import { createDilemmaRepository, createOptionRepository, getDatabase, resetDatabaseForTests } from '@/db';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

const spies: jest.SpyInstance[] = [];
const spy = <T extends jest.SpyInstance>(instance: T): T => {
  spies.push(instance);
  return instance;
};

const realFetch = global.fetch;
let fetchMock: jest.Mock;

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await saveDisclaimerAcceptance(0);
  await i18n.changeLanguage('es');
  // Cobertura automática del modo sin conexión: ningún paso del flujo usa la red.
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
});

afterEach(() => {
  spies.splice(0).forEach((instance) => instance.mockRestore());
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const dilemmaRow = async (id: number) =>
  db().getFirst<{ status: string; facts_confirmed_at: number | null }>(
    'SELECT status, facts_confirmed_at FROM dilemma WHERE id = ?',
    [id],
  );
const stackTitles = () =>
  screen.container
    .queryAll((node) => typeof node.props.title === 'string' && node.type === 'RNSScreenStackHeaderConfig')
    .map((node) => node.props.title as string);
/** testIDs `evaluation-*` en orden de árbol (sin duplicados de componentes compuestos). */
const evaluationIds = () => [
  ...new Set(
    screen.container
      .queryAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('evaluation-'))
      .map((node) => node.props.testID as string),
  ),
];
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' ? children : '';
/** Todo el texto visible de la pantalla. */
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
const within = (testID: string) => flatten(
  screen.container
    .queryAll((node) => node.type === 'Text')
    .filter((node) => {
      let current: typeof node | null = node;
      while (current) {
        if (current.props.testID === testID) return true;
        current = current.parent;
      }
      return false;
    })
    .map((node) => flatten(node.props.children)),
);

const answer = (optionId: number, field: string, key: string) =>
  fireEvent.press(screen.getByTestId(`fact-${optionId}-${field}-${key}`));

async function answerAll(optionId: number, pairs: [string, string][]) {
  for (const [field, key] of pairs) await answer(optionId, field, key);
}

/** Opción irreversible con L_max no acotada: Ventana firme y Aviso cóncavo firme, sin Señales. */
const VENTANA_UI: [string, string][] = [
  ['reversibility', 'no'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'unbounded'],
  ['upsideShape', 'open'],
  ['addsComplexity', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'no'],
  ['reliesOnAdviceWithoutSkin', 'no'],
];
/** Opción Canica convexa sin Señales. */
const CANICA_UI: [string, string][] = [
  ['reversibility', 'yes'],
  ['reversalCost', 'low'],
  ['ruinRisk', 'no'],
  ['lMaxBoundedness', 'bounded'],
  ['lMaxMagnitude', 'low'],
  ['upsideShape', 'open'],
  ['addsComplexity', 'no'],
  ['reliesOnUntestedNovelty', 'no'],
  ['affectsOthers', 'no'],
  ['reliesOnAdviceWithoutSkin', 'no'],
];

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
const ventana = (): OptionFactsAnswers => canica({ reversibility: 'no', lMaxBoundedness: 'unbounded' });

async function seed(text = '¿Dejo mi empleo?', options: string[] = ['Emprender']) {
  const id = await createDraft(db(), PAST, { text, archetype: null, options, language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  return { id, own: draft.options.map((o) => o.id), sq: draft.statusQuo!.id };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openEvaluation(id: number) {
  await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
}

describe('pantalla de Evaluación', () => {
  it('escenario 1 (verificación): Hechos de una Ventana producen la pantalla con clase Ventana y Aviso cóncavo', async () => {
    await start();
    const { id, own, sq } = await seed();
    await act(async () => router.push({ pathname: '/dilema/[id]', params: { id: String(id) } }));
    await screen.findByTestId('draft-editor');
    await fireEvent.press(screen.getByRole('button', { name: 'Completar Hechos' }));
    await screen.findByTestId('facts-form');
    await answerAll(own[0], VENTANA_UI);
    await answerAll(sq, CANICA_UI);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar Hechos' }));

    await waitFor(() => expect(screen).toHavePathname(`/evaluacion/${id}`));
    await screen.findByTestId('evaluation-screen');
    expect(stackTitles()).toContain('Evaluación');
    expect(screen.getByTestId('evaluation-dilemma').props.children).toBe('¿Dejo mi empleo?');

    // Clase del Dilema con su explicación firme y la nota de "corrige los Hechos".
    expect(within('evaluation-class')).toContain('VENTANA');
    expect(screen.getByText(/^Es una Ventana: al menos una Opción no se puede deshacer/)).toBeTruthy();
    expect(screen.getByText('La clase la calcula el Motor con tus Hechos. Para cambiarla, corrige los Hechos.')).toBeTruthy();
    expect(screen.queryByTestId('evaluation-class-doubt')).toBeNull();

    // Aviso cóncavo firme de "Emprender" antes de las tarjetas de Opción.
    expect(screen.getByText(/^«Emprender» tiene un perfil cóncavo/)).toBeTruthy();
    const ids = evaluationIds();
    expect(ids.indexOf(`evaluation-warning-${own[0]}`)).toBeGreaterThan(ids.indexOf('evaluation-class'));
    expect(ids.indexOf(`evaluation-warning-${own[0]}`)).toBeLessThan(ids.indexOf(`evaluation-option-${own[0]}`));
    expect(ids.indexOf(`evaluation-option-${own[0]}`)).toBeLessThan(ids.indexOf(`evaluation-option-${sq}`));
    expect(ids.some((testID) => testID.startsWith(`evaluation-warning-${sq}`))).toBe(false);

    // Tarjeta de "Emprender": VENTANA + motivos, CÓNCAVO + motivos; statu quo Canica convexo.
    const emprender = within(`evaluation-option-${own[0]}`);
    expect(emprender).toContain('Emprender');
    expect(within(`evaluation-option-${own[0]}-class`)).toContain('VENTANA');
    expect(within(`evaluation-option-${own[0]}-class`)).toContain('• No se puede deshacer.');
    expect(within(`evaluation-option-${own[0]}-profile`)).toContain('CÓNCAVO');
    expect(within(`evaluation-option-${own[0]}-profile`)).toContain('• La pérdida máxima no está acotada.');
    expect(within(`evaluation-option-${sq}-class`)).toContain('CANICA');
    expect(within(`evaluation-option-${sq}-profile`)).toContain('CONVEXO');
    expect(within(`evaluation-option-${sq}`)).toContain('STATU QUO');
    expect(screen.queryByText('Señales Heurísticas')).toBeNull();

    // commit-ventana-gate (D9): una Ventana no ofrece "Comprometer Decisión" sino la entrada al gate.
    expect(screen.queryByRole('button', { name: 'Comprometer Decisión' })).toBeNull();
    expect(screen.queryByTestId('evaluation-commit-ventana-pending')).toBeNull();
    expect(screen.getByRole('button', { name: 'Comprometer Ventana' })).toBeTruthy();

    expect((await dilemmaRow(id))?.status).toBe('evaluated');

    // Atrás vuelve a Intake, que lista el Dilema en "Evaluados" con VENTANA.
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByTestId(`evaluated-row-${id}`)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Evaluados' })).toBeTruthy();
    expect(within(`evaluated-row-${id}`)).toContain('EVALUADO');
    expect(within(`evaluated-class-${id}`)).toBe('VENTANA');
    expect(screen.queryByTestId(`draft-row-${id}`)).toBeNull();

    // Pulsar la fila abre la Evaluación.
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir Evaluación: ¿Dejo mi empleo?' }));
    expect(screen).toHavePathname(`/evaluacion/${id}`);
    await screen.findByTestId('evaluation-screen');
  });

  it('escenario 2: Canica sin Avisos ni Señales, perfiles convexos', async () => {
    await start();
    expect(screen.queryByTestId('evaluated-list')).toBeNull();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own[0]]: canica(), [sq]: canica() });
    await openEvaluation(id);

    expect(within('evaluation-class')).toContain('CANICA');
    expect(screen.getByText(/^Es una Canica/)).toBeTruthy();
    expect(screen.queryByTestId('evaluation-warnings')).toBeNull();
    expect(screen.queryByText('Avisos')).toBeNull();
    expect(screen.queryByText('Señales Heurísticas')).toBeNull();
    expect(screen.getAllByText('CONVEXO')).toHaveLength(2);
    expect(screen.queryByText('POR DUDA')).toBeNull();
    expect(screen.queryByText('VENTANA')).toBeNull();

    // commit-canica-decision: una Canica ofrece "Comprometer Decisión" y no la nota de Ventana.
    expect(screen.getByRole('button', { name: 'Comprometer Decisión' })).toBeTruthy();
    expect(screen.queryByTestId('evaluation-commit-ventana-pending')).toBeNull();
    expect(screen.queryByTestId('evaluation-commit-ventana')).toBeNull();
  });

  it('escenario 3: por duda usa las plantillas de duda y el chip POR DUDA; Señales firmes antes que por duda', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, {
      [own[0]]: canica({
        reversibility: 'unknown',
        ruinRisk: 'unknown',
        lMaxBoundedness: 'unknown',
        lMaxMagnitude: 'unknown',
        upsideShape: 'unknown',
        addsComplexity: true,
        subtractiveAlternativeExists: true,
        reliesOnUntestedNovelty: 'unknown',
        longStandingAlternativeExists: 'unknown',
        affectsOthers: 'unknown',
      }),
      [sq]: canica(),
    });
    await openEvaluation(id);

    expect(within('evaluation-class')).toContain('VENTANA');
    expect(screen.getByTestId('evaluation-class-doubt')).toBeTruthy();
    expect(screen.getByText(/^Se trata como Ventana porque faltan hechos/)).toBeTruthy();
    expect(screen.queryByText(/^Es una Ventana/)).toBeNull();

    expect(screen.getByTestId(`evaluation-warning-${own[0]}-doubt`)).toBeTruthy();
    expect(
      screen.getByText(
        'No has declarado si la pérdida máxima de «Emprender» está acotada o si hay riesgo de Ruina; mientras no lo hagas, se trata como cóncava.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/tiene un perfil cóncavo/)).toBeNull();

    const signals = evaluationIds().filter((testID) => testID.startsWith(`evaluation-signal-${own[0]}-`));
    expect(signals).toEqual([
      `evaluation-signal-${own[0]}-via_negativa`,
      `evaluation-signal-${own[0]}-barbell-doubt`,
      `evaluation-signal-${own[0]}-lindy-doubt`,
      `evaluation-signal-${own[0]}-skin_in_the_game-doubt`,
    ]);
    expect(within(`evaluation-signal-${own[0]}-via_negativa`)).toContain('¿Qué puedes quitar primero?');
    expect(within(`evaluation-signal-${own[0]}-via_negativa`)).not.toContain('POR DUDA');
    expect(within(`evaluation-signal-${own[0]}-barbell-doubt`)).toContain('POR DUDA');
    expect(within(`evaluation-signal-${own[0]}-barbell-doubt`)).toContain('Podría ser un término medio');
    expect(within(`evaluation-signal-${own[0]}-skin_in_the_game-doubt`)).toContain(
      'No has declarado si las consecuencias recaen sobre otros',
    );
    expect(within(`evaluation-option-${own[0]}-class`)).toContain('• No has declarado si se puede deshacer.');
    expect(screen.getByText('Señales Heurísticas')).toBeTruthy();

    // Escenario 6: ningún texto de la pantalla (salvo el contenido del usuario) contiene "%".
    expect(allText().filter((text) => text.includes('%'))).toEqual([]);
  });

  it('escenario 4: "Corregir Hechos" reabre el formulario y reconfirmar re-evalúa; "Salir" no cambia nada', async () => {
    const alert = spy(jest.spyOn(Alert, 'alert').mockImplementation(() => undefined));
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own[0]]: ventana(), [sq]: canica() });
    const firstConfirmedAt = (await dilemmaRow(id))?.facts_confirmed_at;
    await openEvaluation(id);
    expect(within('evaluation-class')).toContain('VENTANA');

    // Salir sin confirmar: nada cambia.
    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Hechos' }));
    expect(screen).toHavePathname(`/hechos/${id}`);
    await screen.findByTestId('facts-form');
    await answer(own[0], 'reversibility', 'yes');
    await act(async () => router.back());
    const [, , buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
    await act(async () => buttons[1].onPress?.());
    await waitFor(() => expect(screen).toHavePathname(`/evaluacion/${id}`));
    expect(await dilemmaRow(id)).toEqual({ status: 'evaluated', facts_confirmed_at: firstConfirmedAt });
    expect(await db().getFirst('SELECT reversibility FROM option_facts WHERE option_id = ?', [own[0]])).toEqual({
      reversibility: 'no',
    });
    expect(within('evaluation-class')).toContain('VENTANA');

    // Corregir a Canica y confirmar.
    await fireEvent.press(screen.getByRole('button', { name: 'Corregir Hechos' }));
    await screen.findByTestId('facts-form');
    await answerAll(own[0], CANICA_UI);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar Hechos' }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluacion/${id}`));
    await waitFor(() => expect(within('evaluation-class')).toContain('CANICA'));
    expect(screen.queryByTestId('evaluation-warnings')).toBeNull();
    const row = await dilemmaRow(id);
    expect(row?.status).toBe('evaluated');
    expect(row?.facts_confirmed_at).toBeGreaterThan(firstConfirmedAt!);

    // La pila queda Intake -> Evaluación.
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(within(`evaluated-class-${id}`)).toBe('CANICA');
  });

  it.each(['abc', '0', '999'])('escenario 5: /evaluacion/%s muestra el estado no disponible', async (raw) => {
    await renderRouter('./app', { initialUrl: `/evaluacion/${raw}` });
    expect(await screen.findByRole('header', { name: 'Esta Evaluación no está disponible' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(screen).toHavePathname('/');
  });

  it.each(['draft', 'committed', 'discarded'] as const)(
    'escenario 5: un Dilema %s no tiene Evaluación disponible',
    async (status) => {
      await start();
      const dilemma = await createDilemmaRepository(db(), PAST).create({ text: 'x', language: 'es', status });
      await createOptionRepository(db(), PAST).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
      await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(dilemma.id) } }));
      expect(await screen.findByRole('header', { name: 'Esta Evaluación no está disponible' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Corregir Hechos' })).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
      expect(screen).toHavePathname('/');
    },
  );

  it('escenario 7: sin aviso aceptado /evaluacion/1 redirige a /onboarding', async () => {
    await AsyncStorage.clear();
    await renderRouter('./app', { initialUrl: '/evaluacion/1' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(screen.queryByTestId('evaluation-screen')).toBeNull();
  });

  it('escenario 7: en inglés todos los textos salen en inglés; el Dilema y las Opciones no se traducen', async () => {
    await start();
    const { id, own, sq } = await seed();
    await confirmFacts(db(), PAST, id, { [own[0]]: ventana(), [sq]: canica({ affectsOthers: 'unknown' }) });
    await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);

    expect(stackTitles()).toContain('Evaluation');
    expect(within('evaluation-class')).toContain('WINDOW');
    expect(screen.getByText(/^This is a Window/)).toBeTruthy();
    expect(screen.getByText(/^"Emprender" has a concave profile/)).toBeTruthy();
    expect(screen.getAllByText('CONCAVE').length).toBeGreaterThan(0);
    expect(screen.getByText('CONVEX')).toBeTruthy();
    expect(screen.getByText('BY DOUBT')).toBeTruthy();
    expect(screen.getByText('SKIN IN THE GAME')).toBeTruthy();
    expect(screen.getByText('STATUS QUO')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Correct Facts' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Commit Window' }).props.accessibilityHint).toBe(
      'Before sealing it will ask for a bounded maximum loss, a Pre-mortem and a Containment Plan',
    );
    expect(screen.queryByRole('button', { name: 'Commit decision' })).toBeNull();
    expect(screen.getByTestId('evaluation-dilemma').props.children).toBe('¿Dejo mi empleo?');
    expect(screen.getByRole('header', { name: 'Emprender' })).toBeTruthy();
    expect(screen.getByRole('header', { name: SQ_ES })).toBeTruthy();
    expect(screen.queryByText('VENTANA')).toBeNull();
    expect(screen.queryByText('Corregir Hechos')).toBeNull();
    expect(allText().filter((text) => text.includes('%'))).toEqual([]);

    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(await screen.findByRole('header', { name: 'Evaluated' })).toBeTruthy();
    expect(within(`evaluated-row-${id}`)).toContain('EVALUATED');
    expect(within(`evaluated-class-${id}`)).toBe('WINDOW');
  });

  it('escenario 8: el flujo no escribe contenido en console.*, AsyncStorage ni la ruta, y no usa la red', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'CONTENIDO-PRIVADO-789';
    await start();
    const { id, own, sq } = await seed(`${secret} dilema`, [`${secret} opción`]);
    await act(async () => router.push({ pathname: '/hechos/[id]', params: { id: String(id) } }));
    await screen.findByTestId('facts-form');
    await answerAll(own[0], VENTANA_UI);
    await answerAll(sq, CANICA_UI);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar Hechos' }));
    await waitFor(() => expect(screen).toHavePathname(`/evaluacion/${id}`));
    await screen.findByTestId('evaluation-screen');
    expect(screen.getByText(new RegExp(`«${secret} opción» tiene un perfil cóncavo`))).toBeTruthy();
    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    await screen.findByTestId(`evaluated-row-${id}`);

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
