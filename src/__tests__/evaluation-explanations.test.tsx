// llm-explanations: la Evaluación sustituye el cuerpo de Avisos y Señales por explicaciones del LLM
// (puerta doble con respuestas grabadas; sin red ni key) y vuelve a las plantillas si el LLM falla.
// El LLM no puede alterar clase, perfil, Avisos ni Señales: el árbol de chips y testIDs no cambia.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import { getDatabase, resetDatabaseForTests } from '@/db';
import { ENGINE_VERSION } from '@/engine';
import { applyLanguagePreference, i18n } from '@/i18n';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';
import {
  notConfiguredExplainEvaluation,
  setExplainEvaluation,
  type ExplainEvaluation,
  type ExplainEvaluationErrorCode,
  type ExplanationRequest,
} from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';

const SQ_ES = 'No actuar / mantener la situación actual';
const TEXT = '¿Dejo la consultora para abrir una cafetería con Marta?';
const OPTION = 'Abrir la cafetería';
const clock = createFixedClock(new Date('2026-01-01T00:00:00.000Z'));

/** Ventana firme, cóncava firme y Via Negativa firme. */
const CAFE: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'open',
  addsComplexity: true,
  subtractiveAlternativeExists: true,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
};
/** Canica convexa con Lindy por duda. */
const STATUS_QUO: OptionFactsAnswers = {
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  upsideShape: 'open',
  addsComplexity: false,
  reliesOnUntestedNovelty: 'unknown',
  longStandingAlternativeExists: true,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
};

// Respuestas grabadas (mismas que las fixtures del proxy): Aviso y Via Negativa de o1; Lindy de o2 se omite.
const LLM = {
  es: {
    warning: 'Abrir la cafetería con Marta puede costarte más de lo que te devuelve: la pérdida no tiene un techo claro.',
    via: 'Abrir la cafetería suma un local, un préstamo y una sociedad. Pregúntate qué podrías quitar primero.',
  },
  en: {
    warning: 'Opening the café with Marta could cost more than it returns: the loss has no clear ceiling.',
    via: 'Opening the café adds premises, a loan and a partnership. Ask what you could remove first.',
  },
} as const;
const NOTE = {
  es: 'Explicaciones redactadas por IA a partir de las conclusiones del Motor Heurístico; las conclusiones no cambian.',
  en: "Explanations written by AI from the Heuristic Engine's conclusions; the conclusions do not change.",
} as const;
const TEMPLATE = {
  warning: `«${OPTION}» tiene un perfil cóncavo: la pérdida máxima no está acotada o hay riesgo de Ruina. Lo que puedes perder pesa más que lo que puedes ganar.`,
  via: 'Esta Opción añade complejidad y hay una vía por sustracción. ¿Qué puedes quitar primero?',
  lindyDoubt:
    'No has declarado si depende de algo nuevo sin historial o si hay una práctica longeva equivalente. Compruébalo antes de apostar por lo nuevo.',
};

type Outcome = Awaited<ReturnType<ExplainEvaluation>>;
type Gateway = jest.Mock<Promise<Outcome>, [ExplanationRequest]>;
const gateway = (outcome: (request: ExplanationRequest) => Outcome | Promise<Outcome>): Gateway =>
  jest.fn<Promise<Outcome>, [ExplanationRequest]>(async (request) => outcome(request));
const recorded = (): Gateway =>
  gateway((request) => ({
    ok: true,
    result: {
      explanations: [
        { id: 'warning:o1', text: LLM[request.language].warning },
        { id: 'signal:o1:via_negativa', text: LLM[request.language].via },
      ],
    },
  }));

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
  setExplainEvaluation(notConfiguredExplainEvaluation);
  // Ni la puerta por defecto ni los dobles usan la red.
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
});

const db = () => getDatabase();
const flatten = (children: unknown): string =>
  Array.isArray(children) ? children.map(flatten).join('') : typeof children === 'string' ? children : '';
const insideEvaluation = (node: { props: { testID?: unknown }; parent: unknown }) => {
  let current = node as { props: { testID?: unknown }; parent: unknown } | null;
  while (current) {
    if (current.props.testID === 'evaluation-screen') return true;
    current = current.parent as typeof current;
  }
  return false;
};
/** Todo el texto de la pantalla de Evaluación (sin Intake, que queda debajo en la pila). */
const allText = () =>
  screen.container
    .queryAll((node) => node.type === 'Text' && insideEvaluation(node))
    .map((node) => flatten(node.props.children));
const evaluationIds = () => [
  ...new Set(
    screen.container
      .queryAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('evaluation-'))
      .map((node) => node.props.testID as string),
  ),
];
const within = (testID: string) =>
  flatten(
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
// `renderRouter` activa los temporizadores falsos: avanzar el reloj también vacía las promesas pendientes.
const settle = () =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(100);
  });
const explanationRow = (id: number) =>
  db().getFirst<{ state: string; language: string }>('SELECT state, language FROM evaluation_explanation WHERE dilemma_id = ?', [id]);

async function seed() {
  await renderRouter('./app', { initialUrl: '/' });
  await screen.findByTestId('drafts-empty');
  const id = await createDraft(db(), clock, { text: TEXT, archetype: null, options: [OPTION], language: 'es', statusQuoLabel: SQ_ES });
  const draft = (await loadDraft(db(), id))!;
  const ids = { cafe: draft.options[0].id, sq: draft.statusQuo!.id };
  await confirmFacts(db(), clock, id, { [ids.cafe]: CAFE, [ids.sq]: STATUS_QUO });
  return { id, ...ids };
}

async function openEvaluation(id: number) {
  await act(async () => router.push({ pathname: '/evaluacion/[id]', params: { id: String(id) } }));
  await screen.findByTestId('evaluation-screen');
}

async function closeEvaluation() {
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/'));
}

describe('explicaciones redactadas por el LLM en la Evaluación', () => {
  it.each(['es', 'en'] as const)(
    'escenario 1 (%s): los huecos devueltos muestran el texto del LLM, el resto plantilla, con nota y una sola llamada',
    async (language) => {
      const explain = recorded();
      setExplainEvaluation(explain);
      const { id, cafe, sq } = await seed();
      await act(async () => applyLanguagePreference(language));
      await openEvaluation(id);

      expect(await screen.findByText(NOTE[language])).toBeTruthy();
      expect(within(`evaluation-warning-${cafe}`)).toContain(LLM[language].warning);
      expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain(LLM[language].via);
      // Lindy por duda no se devolvió: plantilla del idioma activo.
      expect(within(`evaluation-signal-${sq}-lindy-doubt`)).toContain(
        language === 'es' ? TEMPLATE.lindyDoubt : 'You have not stated whether it depends on something new',
      );
      if (language === 'es') {
        expect(screen.queryByText(TEMPLATE.warning)).toBeNull();
        expect(screen.queryByText(TEMPLATE.via)).toBeNull();
      }

      expect(explain).toHaveBeenCalledTimes(1);
      const [request] = explain.mock.calls[0];
      expect(request.language).toBe(language);
      expect(request.text).toBe(TEXT);
      expect(request.options.map((o) => [o.key, o.description, o.isStatusQuo, o.class, o.profile])).toEqual([
        ['o1', OPTION, false, 'ventana', 'concave'],
        ['o2', SQ_ES, true, 'canica', 'convex'],
      ]);
      expect(request.items.map((item) => item.id)).toEqual(['warning:o1', 'signal:o1:via_negativa', 'signal:o2:lindy']);
      // Sin ids de SQLite en la petición.
      expect(JSON.stringify(request)).not.toMatch(/"(optionId|dilemmaId)"/);
      expect(await explanationRow(id)).toEqual({ state: 'ready', language });
    },
  );

  it('escenario 2: volver a enfocar o reabrir no vuelve a llamar; reconfirmar los Hechos sí', async () => {
    const explain = recorded();
    setExplainEvaluation(explain);
    const { id, cafe, sq } = await seed();
    await openEvaluation(id);
    await screen.findByText(NOTE.es);

    await closeEvaluation();
    await openEvaluation(id);
    expect(await screen.findByText(NOTE.es)).toBeTruthy();
    expect(within(`evaluation-warning-${cafe}`)).toContain(LLM.es.warning);
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);

    await closeEvaluation();
    clock.advanceBy(60_000);
    await confirmFacts(db(), clock, id, { [cafe]: CAFE, [sq]: STATUS_QUO });
    await openEvaluation(id);
    await screen.findByText(NOTE.es);
    expect(explain).toHaveBeenCalledTimes(2);
  });

  it('escenario 3: con cada error de la puerta, o si lanza, se ven exactamente las plantillas y sin nota', async () => {
    const { id } = await seed();
    // Referencia: la puerta por defecto de esta base (sin proxy configurado, sin red).
    await openEvaluation(id);
    await settle();
    const baseline = allText();
    expect(baseline).toContain(TEMPLATE.warning);
    expect(baseline).toContain(TEMPLATE.via);
    expect(baseline).not.toContain(NOTE.es);
    expect(await explanationRow(id)).toBeNull();
    await closeEvaluation();

    const codes: ExplainEvaluationErrorCode[] = [
      'not_configured',
      'insecure_endpoint',
      'invalid_input',
      'network',
      'rate_limited',
      'unauthorized',
      'timeout',
      'server_error',
      'invalid_response',
    ];
    for (const code of codes) {
      await db().run('DELETE FROM evaluation_explanation');
      const failing = gateway(() => ({ ok: false, code }));
      setExplainEvaluation(failing);
      await openEvaluation(id);
      await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
      await settle();
      expect(allText()).toEqual(baseline);
      await closeEvaluation();
    }

    await db().run('DELETE FROM evaluation_explanation');
    const throwing = gateway(() => {
      throw new Error(`boom ${TEXT}`);
    });
    setExplainEvaluation(throwing);
    await openEvaluation(id);
    await waitFor(() => expect(throwing).toHaveBeenCalledTimes(1));
    await settle();
    expect(allText()).toEqual(baseline);
  });

  it.each([
    ['network', 2, null],
    ['not_configured', 2, null],
    ['timeout', 1, 'failed'],
    ['server_error', 1, 'failed'],
    ['invalid_response', 1, 'failed'],
  ] as const)('escenario 3: tras %s, reabrir llama %s vez/veces en total', async (code, calls, state) => {
    const failing = gateway(() => ({ ok: false, code }));
    setExplainEvaluation(failing);
    const { id } = await seed();
    await openEvaluation(id);
    await waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    await settle();
    expect((await explanationRow(id))?.state ?? null).toBe(state);

    await closeEvaluation();
    await openEvaluation(id);
    await settle();
    expect(failing).toHaveBeenCalledTimes(calls);
    expect(screen.queryByText(NOTE.es)).toBeNull();
  });

  it.each([
    ['clave extra class', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }], class: 'canica' }],
    ['warnings vacío', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }], warnings: [] }],
    ['confidence', { explanations: [{ id: 'warning:o1', text: LLM.es.warning, confidence: 'alta' }] }],
    ['Aviso que el Motor no emitió', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }, { id: 'warning:o2', text: 'Seguir también es cóncavo.' }] }],
    ['id duplicado', { explanations: [{ id: 'warning:o1', text: LLM.es.warning }, { id: 'warning:o1', text: LLM.es.via }] }],
    ['texto con cifra', { explanations: [{ id: 'warning:o1', text: 'Un 70% de las cafeterías cierran.' }] }],
  ])('escenario 4: una respuesta fuera de contrato (%s) se descarta entera y se ven plantillas', async (_name, result) => {
    const bad = gateway(() => ({ ok: true, result }) as unknown as Outcome);
    setExplainEvaluation(bad);
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await waitFor(() => expect(bad).toHaveBeenCalledTimes(1));
    await settle();
    expect(within(`evaluation-warning-${cafe}`)).toContain(TEMPLATE.warning);
    expect(screen.queryByText(LLM.es.warning)).toBeNull();
    expect(screen.queryByText(NOTE.es)).toBeNull();
    expect(allText().filter((text) => /[0-9%]/.test(text))).toEqual([]);
    expect(await explanationRow(id)).toEqual({ state: 'failed', language: 'es' });
  });

  it('escenario 4: con una respuesta válida, clase, perfil, Avisos, Señales, POR DUDA y testIDs no cambian', async () => {
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await settle();
    const baselineIds = evaluationIds();
    const baselineText = allText();
    await closeEvaluation();

    setExplainEvaluation(recorded());
    await openEvaluation(id);
    await screen.findByText(NOTE.es);

    expect(evaluationIds().filter((testID) => testID !== 'evaluation-llm-note')).toEqual(baselineIds);
    // Mismo texto salvo los dos cuerpos sustituidos y la nota.
    const expected = baselineText.map((text) =>
      text === TEMPLATE.warning ? LLM.es.warning : text === TEMPLATE.via ? LLM.es.via : text,
    );
    expect(allText().filter((text) => text !== NOTE.es)).toEqual(expected);
    // Los chips siguen siendo plantilla (el texto del LLM solo ocupa el cuerpo).
    expect(within('evaluation-class')).toContain('VENTANA');
    expect(within(`evaluation-warning-${cafe}`)).toContain('CÓNCAVO');
    expect(within(`evaluation-signal-${cafe}-via_negativa`)).toContain('VIA NEGATIVA');
    expect(within(`evaluation-option-${cafe}-profile`)).toContain('CÓNCAVO');
  });

  it('escenario 5: fila ready en es y app en en -> plantillas EN sin llamar', async () => {
    const explain = recorded();
    setExplainEvaluation(explain);
    const { id, cafe } = await seed();
    await openEvaluation(id);
    await screen.findByText(NOTE.es);
    await closeEvaluation();

    await act(async () => applyLanguagePreference('en'));
    await openEvaluation(id);
    await settle();
    expect(explain).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(NOTE.en)).toBeNull();
    expect(screen.queryByText(LLM.es.warning)).toBeNull();
    expect(within(`evaluation-warning-${cafe}`)).toContain(`"${OPTION}" has a concave profile`);
  });

  it('escenario 5: un hueco guardado firme que hoy es por duda usa plantilla', async () => {
    const explain = recorded();
    setExplainEvaluation(explain);
    const { id, cafe, sq } = await seed();
    const confirmedAt = (await db().getFirst<{ f: number }>('SELECT facts_confirmed_at AS f FROM dilemma WHERE id = ?', [id]))!.f;
    await db().run(
      `INSERT INTO evaluation_explanation (dilemma_id, facts_confirmed_at, language, engine_version, state, explanations_json, updated_at)
       VALUES (?, ?, 'es', ?, 'ready', ?, 1)`,
      [
        id,
        confirmedAt,
        ENGINE_VERSION,
        JSON.stringify({
          items: [
            { id: 'warning:o1', kind: 'warning', option: 'o1', code: 'concave_profile', byDoubt: false },
            { id: 'signal:o2:lindy', kind: 'signal', option: 'o2', code: 'lindy', byDoubt: false },
          ],
          explanations: [
            { id: 'warning:o1', text: LLM.es.warning },
            { id: 'signal:o2:lindy', text: 'Lindy firme: lo longevo suele seguir.' },
          ],
        }),
      ],
    );
    await openEvaluation(id);
    await screen.findByText(NOTE.es);
    expect(within(`evaluation-warning-${cafe}`)).toContain(LLM.es.warning);
    expect(within(`evaluation-signal-${sq}-lindy-doubt`)).toContain(TEMPLATE.lindyDoubt);
    expect(screen.queryByText('Lindy firme: lo longevo suele seguir.')).toBeNull();
    expect(explain).not.toHaveBeenCalled();
  });
});
