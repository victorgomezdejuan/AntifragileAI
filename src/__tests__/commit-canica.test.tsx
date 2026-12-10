// commit-canica-decision: desde la Evaluación de una Canica, el usuario compromete la Decisión
// (Opción, Criterio de Éxito, Confianza Inicial y 2–4 Supuestos); el Razonamiento queda sellado y
// oculto. Una Ventana no se compromete por esta vía. Sin red.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { createDilemmaRepository, createOptionRepository, getDatabase, resetDatabaseForTests } from '@/db';
import { commitCanicaDecision } from '@/decision';
import { ENGINE_VERSION } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock, DAY_MS } from '@/lib/clock';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const PAST = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));
const CRITERION = 'Haber ido a 6 de las 8 clases';
const KEY_ASSUMPTION = 'Tengo libres las tardes del martes';
const SECONDARY_ASSUMPTION = 'El taller sigue abierto';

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
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
/** Todo el texto visible de la pantalla. */
const allText = () =>
  screen.container.queryAll((node) => node.type === 'Text').map((node) => flatten(node.props.children));
/** Todos los valores de campos de texto montados. */
const allInputValues = () =>
  screen.container
    .queryAll((node) => node.type === 'TextInput')
    .map((node) => String(node.props.value ?? ''));
const stackTitles = () =>
  screen.container
    .queryAll((node) => typeof node.props.title === 'string' && node.type === 'RNSScreenStackHeaderConfig')
    .map((node) => node.props.title as string);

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

async function seedEvaluated(kind: 'canica' | 'ventana' = 'canica', text = '¿Pruebo un curso de cerámica?') {
  const id = await createDraft(db(), PAST, { text, archetype: null, options: ['Apuntarme'], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  const own = draft.options[0].id;
  const sq = draft.statusQuo!.id;
  await confirmFacts(db(), PAST, id, { [own]: kind === 'canica' ? canica() : ventana(), [sq]: canica() });
  return { id, own, sq };
}

async function start() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
}

async function openEvaluation(id: number) {
  await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
}

async function openCommit(id: number) {
  await openEvaluation(id);
  await fireEvent.press(screen.getByRole('button', { name: 'Comprometer Decisión' }));
  await waitFor(() => expect(screen).toHavePathname(`/compromiso/${id}`));
  await screen.findByTestId('commit-screen');
}

const counts = async () => ({
  decision: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM decision'))?.n,
  assumption: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM assumption'))?.n,
  blind_review: (await db().getFirst<{ n: number }>('SELECT COUNT(*) AS n FROM blind_review'))?.n,
});
const dilemmaStatus = async (id: number) =>
  (await db().getFirst<{ status: string }>('SELECT status FROM dilemma WHERE id = ?', [id]))?.status;

async function fillValidForm(own: number) {
  await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
  await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), CRITERION);
  await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
  await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), KEY_ASSUMPTION);
  await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
  await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), SECONDARY_ASSUMPTION);
}

describe('comprometer una Canica', () => {
  it('escenario 1: compromiso feliz desde la Evaluación; se sella, se oculta y vuelve a Intake', async () => {
    await start();
    const { id, own } = await seedEvaluated();
    await openCommit(id);
    expect(stackTitles()).toContain('Comprometer Decisión');

    // Formulario: Opciones (incluido el statu quo), Confianza vacía, 2 Supuestos Secundarios, 30 DÍAS.
    expect(screen.getByTestId('commit-dilemma').props.children).toBe('¿Pruebo un curso de cerámica?');
    expect(screen.getAllByRole('radio', { checked: true }).map((node) => node.props.testID)).toEqual([
      'commit-assumption-0-secondary',
      'commit-assumption-1-secondary',
    ]);
    expect(screen.getByText(SQ_ES)).toBeTruthy();
    expect(screen.getByText('STATU QUO')).toBeTruthy();
    expect(screen.getByTestId('commit-confidence-input').props.value).toBe('');
    expect(screen.getByText('30 DÍAS')).toBeTruthy();
    expect(screen.getByText('CONFIANZA INICIAL')).toBeTruthy();

    await fillValidForm(own);
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));

    expect(await screen.findByTestId('commit-done')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Decisión comprometida' })).toBeTruthy();
    expect(screen).toHavePathname(`/compromiso/${id}`);

    // Base: Dilema committed, Decisión sellada, 2 Supuestos intact en orden, Revisión al día 30.
    expect(await dilemmaStatus(id)).toBe('committed');
    const decision = await db().getFirst<{
      id: number;
      chosen_option_id: number;
      reversibility_class: string;
      status: string;
      initial_confidence: number;
      success_criterion: string;
      engine_version: string;
      committed_at: number;
    }>('SELECT * FROM decision WHERE dilemma_id = ?', [id]);
    expect(decision).toMatchObject({
      chosen_option_id: own,
      reversibility_class: 'canica',
      status: 'active',
      initial_confidence: 70,
      success_criterion: CRITERION,
      engine_version: ENGINE_VERSION,
    });
    expect(
      await db().getAll('SELECT position, text, weight, state FROM assumption WHERE decision_id = ? ORDER BY position', [
        decision!.id,
      ]),
    ).toEqual([
      { position: 0, text: KEY_ASSUMPTION, weight: 'key', state: 'intact' },
      { position: 1, text: SECONDARY_ASSUMPTION, weight: 'secondary', state: 'intact' },
    ]);
    expect(
      (await db().getFirst<{ scheduled_for: number }>('SELECT scheduled_for FROM blind_review WHERE decision_id = ?', [
        decision!.id,
      ]))?.scheduled_for,
    ).toBe(decision!.committed_at + 30 * DAY_MS);

    // Escenario 7: el estado final no muestra nada de lo sellado.
    const sealed = [CRITERION, KEY_ASSUMPTION, SECONDARY_ASSUMPTION, '70'];
    expect(allText().filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
    expect(allInputValues()).toEqual([]);

    // "Volver a Intake": el Dilema ya no está en Borradores, Evaluados ni Descartados.
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Intake' }));
    await waitFor(() => expect(screen).toHavePathname('/'));
    await screen.findByTestId('drafts-empty');
    expect(screen.queryByTestId(`draft-row-${id}`)).toBeNull();
    expect(screen.queryByTestId(`evaluated-row-${id}`)).toBeNull();
    expect(screen.queryByTestId(`discarded-row-${id}`)).toBeNull();
    expect(allText().filter((text) => sealed.some((value) => text.includes(value)))).toEqual([]);
  });

  it('escenario 1 (D8): "Atrás" desde el estado comprometido también vuelve a Intake', async () => {
    await start();
    const { id, own } = await seedEvaluated();
    await openCommit(id);
    await fillValidForm(own);
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');

    await act(async () => router.back());
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(screen.queryByTestId('evaluation-unavailable')).toBeNull();
  });

  it('escenario 3: con el formulario incompleto muestra el error del primer código y no compromete', async () => {
    await start();
    const { id, own } = await seedEvaluated();
    await openCommit(id);

    const submit = () => fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    const errorText = () => screen.getByRole('alert').props.children;

    await submit();
    expect(errorText()).toBe('Elige la Opción que vas a llevar a cabo.');
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await submit();
    expect(errorText()).toBe('Escribe tu Criterio de Éxito.');
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), '   ');
    await submit();
    expect(errorText()).toBe('Escribe tu Criterio de Éxito.');
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), CRITERION);
    await submit();
    expect(errorText()).toBe('Escribe tu Confianza Inicial, de 0 a 100.');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '101');
    await submit();
    expect(errorText()).toBe('La Confianza Inicial debe ser un número entero de 0 a 100.');
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
    await submit();
    expect(errorText()).toBe('Completa todos los Supuestos o quita los que sobren.');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), KEY_ASSUMPTION);
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), SECONDARY_ASSUMPTION);
    await submit();
    expect(errorText()).toBe('Marca al menos un Supuesto como Clave.');

    // "Quitar" deshabilitado con 2; "Añadir Supuesto" hasta 4 y desaparece.
    expect(screen.getByRole('button', { name: 'Quitar el Supuesto 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Quitar el Supuesto 2' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Supuesto' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir Supuesto' }));
    expect(screen.getByTestId('commit-assumption-3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Añadir Supuesto' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Quitar el Supuesto 1' })).toBeEnabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar el Supuesto 4' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar el Supuesto 3' }));
    expect(screen.queryByTestId('commit-assumption-2')).toBeNull();
    expect(screen.getByRole('button', { name: 'Quitar el Supuesto 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Añadir Supuesto' })).toBeTruthy();

    expect(screen).toHavePathname(`/compromiso/${id}`);
    expect(await dilemmaStatus(id)).toBe('evaluated');
    expect(await counts()).toEqual({ decision: 0, assumption: 0, blind_review: 0 });

    // Al marcar la Clave, compromete.
    await fireEvent.press(screen.getByTestId('commit-assumption-1-key'));
    await submit();
    await screen.findByTestId('commit-done');
    expect(await counts()).toEqual({ decision: 1, assumption: 2, blind_review: 1 });
  });

  it('escenario 4 (actualizado por commit-ventana-gate): una Ventana no ofrece "Comprometer Decisión" ni el botón de Canica; entra al gate', async () => {
    await start();
    const { id } = await seedEvaluated('ventana');
    await openEvaluation(id);
    expect(screen.queryByRole('button', { name: 'Comprometer Decisión' })).toBeNull();
    expect(screen.queryByTestId('evaluation-commit-ventana-pending')).toBeNull();
    expect(screen.getByRole('button', { name: 'Comprometer Ventana' })).toBeTruthy();

    await act(async () => router.push({ pathname: '/compromiso/[id]', params: { id: String(id) } }));
    await screen.findByTestId('commit-screen');
    expect(screen.queryByRole('button', { name: 'Sellar y comprometer' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mantén pulsado para sellar' })).toBeTruthy();
    expect(await counts()).toEqual({ decision: 0, assumption: 0, blind_review: 0 });
  });

  it('commit-ventana-gate (D7): una Señal de crisis en el Criterio muestra los Recursos de ayuda y no compromete', async () => {
    await start();
    const { id, own } = await seedEvaluated();
    await openCommit(id);
    await fillValidForm(own);
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), 'A veces pienso en quitarme la vida');
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await waitFor(() => expect(screen).toHavePathname('/recursos-ayuda'));
    expect(await dilemmaStatus(id)).toBe('evaluated');
    expect(await counts()).toEqual({ decision: 0, assumption: 0, blind_review: 0 });
  });

  it.each(['abc', '0', '999'])('escenario 5: /compromiso/%s no está disponible', async (raw) => {
    await renderRouter('./app', { initialUrl: `/compromiso/${raw}` });
    expect(await screen.findByRole('header', { name: 'Este Dilema no se puede comprometer aquí' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    expect(screen).toHavePathname('/');
  });

  it.each(['draft', 'discarded', 'committed'] as const)('escenario 5: un Dilema %s no se puede comprometer', async (status) => {
    await start();
    let id: number;
    if (status === 'committed') {
      const seeded = await seedEvaluated();
      id = seeded.id;
      await commitCanicaDecision(db(), PAST, id, {
        chosenOptionId: seeded.own,
        successCriterion: CRITERION,
        initialConfidence: 70,
        assumptions: [
          { text: KEY_ASSUMPTION, weight: 'key' },
          { text: SECONDARY_ASSUMPTION, weight: 'secondary' },
        ],
      });
    } else {
      const dilemma = await createDilemmaRepository(db(), PAST).create({ text: 'x', language: 'es', status });
      await createOptionRepository(db(), PAST).create({ dilemmaId: dilemma.id, position: 1, description: 'A', isStatusQuo: false });
      id = dilemma.id;
    }
    await act(async () => router.push({ pathname: '/compromiso/[id]', params: { id: String(id) } }));
    expect(await screen.findByRole('header', { name: 'Este Dilema no se puede comprometer aquí' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sellar y comprometer' })).toBeNull();
  });

  it('escenario 6 (UI): tras comprometer, la Evaluación y los Hechos del Dilema no están disponibles', async () => {
    await start();
    const { id, own } = await seedEvaluated();
    await openCommit(id);
    await fillValidForm(own);
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Intake' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(id) } }));
    expect(await screen.findByRole('header', { name: 'Esta Evaluación no está disponible' })).toBeTruthy();
    expect(allText().filter((text) => [CRITERION, KEY_ASSUMPTION, '70'].some((v) => text.includes(v)))).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Volver' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    await act(async () => router.push({ pathname: '/hechos/[id]', params: { id: String(id) } }));
    await waitFor(() => expect(screen).toHavePathname(`/hechos/${id}`));
    await screen.findByTestId('facts-unavailable');
    expect(screen.queryByTestId('facts-form')).toBeNull();
  });

  it('escenario 9: sin aviso aceptado /compromiso/1 redirige a /onboarding', async () => {
    await AsyncStorage.clear();
    await renderRouter('./app', { initialUrl: '/compromiso/1' });
    await waitFor(() => expect(screen).toHavePathname('/onboarding'));
    expect(screen.queryByTestId('commit-screen')).toBeNull();
  });

  it('escenario 9: en inglés todo el copy sale en inglés y el contenido del usuario no se traduce', async () => {
    await start();
    const { id, own } = await seedEvaluated();
    await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    await fireEvent.press(screen.getByRole('button', { name: 'Commit decision' }));
    await screen.findByTestId('commit-screen');

    expect(stackTitles()).toContain('Commit decision');
    expect(screen.getByText('MARBLE')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Chosen Option' })).toBeTruthy();
    expect(screen.getByText('Success criterion')).toBeTruthy();
    expect(screen.getByText('INITIAL CONFIDENCE')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Assumptions' })).toBeTruthy();
    expect(screen.getAllByText('Key')).toHaveLength(2);
    expect(screen.getAllByText('Secondary')).toHaveLength(2);
    expect(screen.getByText('30 DAYS')).toBeTruthy();
    expect(screen.getByText('STATUS QUO')).toBeTruthy();
    expect(screen.getByTestId('commit-dilemma').props.children).toBe('¿Pruebo un curso de cerámica?');
    expect(screen.getByText('Apuntarme')).toBeTruthy();
    expect(screen.getByText(SQ_ES)).toBeTruthy();
    expect(screen.queryByText('Sellar y comprometer')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Seal and commit' }));
    expect(screen.getByRole('alert').props.children).toBe('Choose the Option you will carry out.');

    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), CRITERION);
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), KEY_ASSUMPTION);
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), SECONDARY_ASSUMPTION);
    await fireEvent.press(screen.getByRole('button', { name: 'Seal and commit' }));
    await screen.findByTestId('commit-done');
    expect(screen.getByRole('header', { name: 'Decision committed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to Intake' })).toBeTruthy();
  });

  it('escenario 9: el flujo no escribe contenido en console.*, AsyncStorage ni la ruta, y no usa la red', async () => {
    const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
    const consoleSpies = methods.map((m) => spy(jest.spyOn(console, m).mockImplementation(() => undefined)));
    const secret = 'CONTENIDO-PRIVADO-COMPROMISO';
    await start();
    const { id, own } = await seedEvaluated('canica', `${secret} dilema`);
    await openCommit(id);
    await fireEvent.press(screen.getByTestId(`commit-option-${own}`));
    await fireEvent.changeText(screen.getByTestId('commit-criterion-input'), `${secret} criterio`);
    await fireEvent.changeText(screen.getByTestId('commit-confidence-input'), '70');
    await fireEvent.changeText(screen.getByTestId('commit-assumption-0-text'), `${secret} supuesto`);
    await fireEvent.press(screen.getByTestId('commit-assumption-0-key'));
    await fireEvent.changeText(screen.getByTestId('commit-assumption-1-text'), `${secret} otro`);
    await fireEvent.press(screen.getByRole('button', { name: 'Sellar y comprometer' }));
    await screen.findByTestId('commit-done');
    expect(screen).toHavePathname(`/compromiso/${id}`);
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a Intake' }));
    await waitFor(() => expect(screen).toHavePathname('/'));

    const logged = consoleSpies.flatMap((s) => s.mock.calls).map((args) => JSON.stringify(args));
    expect(logged.filter((line) => line.includes(secret))).toEqual([]);
    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.filter(([, value]) => value?.includes(secret))).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
