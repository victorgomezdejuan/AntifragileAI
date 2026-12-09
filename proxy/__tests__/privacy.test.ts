// Escenario 6: los logs del proxy no contienen cuerpos de petición, Opciones, token, IP ni textos
// de la respuesta del modelo. Cada petición emite exactamente un ProxyLogEvent con claves permitidas.
import { createExplanationHandler, type ExplanationHandlerDeps } from '../explanationHandler';
import { createExtractionHandler, type ExtractionHandlerDeps, type ProxyRequest } from '../handler';
import { consoleLogger, PROXY_LOG_EVENT_KEYS, sanitizeLogEvent, type ProxyLogEvent } from '../logger';
import { createFixedWindowRateLimiter } from '../rateLimiter';
import {
  DILEMMA_TEXT_ES,
  explanationRequestJson,
  fakeFetch,
  fixtureText,
  hangingFetch,
  memoryLogger,
  proxyRequest,
  TEST_ENV,
  TEST_TOKEN,
} from '../testing/fakes';

const OPTION_TEXT = 'Traspasar el local de la calle Argumosa';
const CLIENT_IP = '198.51.100.23';
const REQUEST = { language: 'es', text: DILEMMA_TEXT_ES, options: [OPTION_TEXT] };

// Fragmentos que nunca deben aparecer en logs ni consola.
const SECRETS = [
  'Lavapiés',
  'consultora',
  'Argumosa',
  TEST_TOKEN,
  CLIENT_IP,
  'test-key',
  // Textos de las fixtures (respuesta del modelo).
  'cafetería',
  'Lisbon',
  'baja',
  'Creo que la cafetería',
  'tostador',
];

interface Scenario {
  name: string;
  deps?: Partial<ExtractionHandlerDeps>;
  request?: Partial<ProxyRequest> & { json?: unknown };
  repeat?: number;
}

const upstreamEcho = JSON.stringify({ type: 'error', error: { message: `echo ${DILEMMA_TEXT_ES} ${OPTION_TEXT}` } });

const SCENARIOS: Scenario[] = [
  { name: '200 ES', deps: { fetchFn: fakeFetch(200, fixtureText('valid-es.json')) } },
  { name: '200 EN', deps: { fetchFn: fakeFetch(200, fixtureText('valid-en.json')) } },
  { name: '200 crisis', deps: { fetchFn: fakeFetch(200, fixtureText('valid-crisis-es.json')) } },
  ...[
    'invalid-no-tool-use.json',
    'invalid-extra-field.json',
    'invalid-enum.json',
    'invalid-two-status-quo.json',
    'invalid-seven-options.json',
    'invalid-text-201.json',
    'invalid-max-tokens.json',
    'invalid-json.txt',
  ].map((fixture) => ({ name: fixture, deps: { fetchFn: fakeFetch(200, fixtureText(fixture)) } })),
  { name: '405', request: { method: 'GET' } },
  { name: '401', request: { headers: { authorization: 'Bearer nope' } } },
  { name: '400', request: { json: { ...REQUEST, extra: OPTION_TEXT } } },
  { name: '413', request: { json: { ...REQUEST, text: `${DILEMMA_TEXT_ES}${'x'.repeat(17_000)}` } } },
  { name: '429', repeat: 2 },
  { name: '500 config', deps: { env: {} } },
  { name: '502 upstream_error', deps: { fetchFn: fakeFetch(500, upstreamEcho) } },
  { name: '504 timeout', deps: { fetchFn: hangingFetch, timeoutMs: 10 } },
];

describe('privacidad de los logs del proxy', () => {
  let consoleSpies: jest.SpyInstance[];

  beforeEach(() => {
    consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    consoleSpies.forEach((spy) => spy.mockRestore());
  });

  const consoleOutput = () => JSON.stringify(consoleSpies.map((spy) => spy.mock.calls));

  it.each(SCENARIOS)('$name: un evento por petición, solo claves permitidas y sin contenido', async (scenario) => {
    const logger = memoryLogger();
    let clock = 0;
    const now = () => clock;
    const handler = createExtractionHandler({
      env: TEST_ENV,
      fetchFn: fakeFetch(200, fixtureText('valid-es.json')),
      now,
      logger,
      tokenLimiter: createFixedWindowRateLimiter({ limit: 1, windowMs: 1000, now }),
      ...scenario.deps,
    });
    const repeat = scenario.repeat ?? 1;
    const responses = [];
    for (let i = 0; i < repeat; i += 1) {
      responses.push(await handler(proxyRequest({ json: REQUEST, clientIp: CLIENT_IP, ...scenario.request })));
      clock += 1;
    }

    expect(logger.events).toHaveLength(repeat);
    for (const event of logger.events) {
      for (const key of Object.keys(event)) expect(PROXY_LOG_EVENT_KEYS).toContain(key);
      expect(event.event).toBe('extraction');
    }
    const logged = JSON.stringify(logger.events) + consoleOutput();
    // Las respuestas de error tampoco llevan contenido.
    const errorResponses = JSON.stringify(responses.filter((response) => response.status !== 200));
    for (const secret of SECRETS) {
      expect(logged).not.toContain(secret);
      expect(errorResponses).not.toContain(secret);
    }
    expect(consoleSpies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it('el logger por defecto escribe en consola solo las claves permitidas', () => {
    const tampered = {
      event: 'extraction',
      status: 200,
      latencyMs: 5,
      model: 'claude-test-model',
      text: DILEMMA_TEXT_ES,
      token: TEST_TOKEN,
    } as unknown as ProxyLogEvent;
    consoleLogger.log(tampered);
    const output = consoleOutput();
    expect(output).toContain('claude-test-model');
    expect(output).not.toContain('Lavapiés');
    expect(output).not.toContain(TEST_TOKEN);
    expect(Object.keys(sanitizeLogEvent(tampered))).toEqual(['event', 'status', 'latencyMs', 'model']);
  });

  it('sin logger inyectado, el handler usa el logger por defecto sin contenido', async () => {
    const handler = createExtractionHandler({
      env: TEST_ENV,
      fetchFn: fakeFetch(200, fixtureText('valid-es.json')),
      now: () => 0,
    });
    await handler(proxyRequest({ json: REQUEST, clientIp: CLIENT_IP }));
    const output = consoleOutput();
    const [logSpy] = consoleSpies;
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logSpy.mock.calls[0][0])).toMatchObject({ event: 'extraction', status: 200 });
    for (const secret of SECRETS) expect(output).not.toContain(secret);
  });
});

// llm-explanations: el handler de explicaciones cumple las mismas reglas de logs (event 'explanation').
const EXPLANATION_REQUEST = {
  ...explanationRequestJson('es'),
  options: explanationRequestJson('es').options.map((option, index) =>
    index === 0 ? { ...option, description: OPTION_TEXT } : option,
  ),
};
const EXPLANATION_SECRETS = [
  ...SECRETS,
  'Seguir como ahora',
  // Textos de las fixtures de explicación (respuesta del modelo).
  'Marta',
  'traspaso',
  'quitar primero',
  '70%',
  'remote job',
];

interface ExplanationScenario {
  name: string;
  deps?: Partial<ExplanationHandlerDeps>;
  request?: Partial<ProxyRequest> & { json?: unknown };
  repeat?: number;
}

const EXPLANATION_SCENARIOS: ExplanationScenario[] = [
  { name: '200 ES', deps: { fetchFn: fakeFetch(200, fixtureText('explanation-valid-es.json')) } },
  { name: '200 EN', deps: { fetchFn: fakeFetch(200, fixtureText('explanation-valid-en.json')) } },
  ...[
    'explanation-invalid-unknown-id.json',
    'explanation-invalid-digit.json',
    'explanation-invalid-extra-key.json',
    'explanation-invalid-item-extra-key.json',
    'explanation-invalid-duplicate.json',
    'explanation-invalid-max-tokens.json',
    'explanation-invalid-no-tool-use.json',
    'invalid-json.txt',
  ].map((fixture) => ({ name: fixture, deps: { fetchFn: fakeFetch(200, fixtureText(fixture)) } })),
  { name: '405', request: { method: 'GET' } },
  { name: '401', request: { headers: { authorization: 'Bearer nope' } } },
  { name: '400', request: { json: { ...EXPLANATION_REQUEST, extra: OPTION_TEXT } } },
  { name: '413', request: { json: { ...EXPLANATION_REQUEST, text: `${DILEMMA_TEXT_ES}${'x'.repeat(17_000)}` } } },
  { name: '429', repeat: 2 },
  { name: '500 config', deps: { env: {} } },
  { name: '502 upstream_error', deps: { fetchFn: fakeFetch(500, upstreamEcho) } },
  { name: '504 timeout', deps: { fetchFn: hangingFetch, timeoutMs: 10 } },
];

describe('privacidad de los logs del proxy de explicaciones', () => {
  let consoleSpies: jest.SpyInstance[];

  beforeEach(() => {
    consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    consoleSpies.forEach((spy) => spy.mockRestore());
  });

  const consoleOutput = () => JSON.stringify(consoleSpies.map((spy) => spy.mock.calls));

  it.each(EXPLANATION_SCENARIOS)('$name: un evento por petición, solo claves permitidas y sin contenido', async (scenario) => {
    const logger = memoryLogger();
    let clock = 0;
    const now = () => clock;
    const handler = createExplanationHandler({
      env: TEST_ENV,
      fetchFn: fakeFetch(200, fixtureText('explanation-valid-es.json')),
      now,
      logger,
      tokenLimiter: createFixedWindowRateLimiter({ limit: 1, windowMs: 1000, now }),
      ...scenario.deps,
    });
    const repeat = scenario.repeat ?? 1;
    const responses = [];
    for (let i = 0; i < repeat; i += 1) {
      responses.push(
        await handler(proxyRequest({ json: EXPLANATION_REQUEST, clientIp: CLIENT_IP, ...scenario.request })),
      );
      clock += 1;
    }

    expect(logger.events).toHaveLength(repeat);
    for (const event of logger.events) {
      for (const key of Object.keys(event)) expect(PROXY_LOG_EVENT_KEYS).toContain(key);
      expect(event.event).toBe('explanation');
    }
    const logged = JSON.stringify(logger.events) + consoleOutput();
    const errorResponses = JSON.stringify(responses.filter((response) => response.status !== 200));
    for (const secret of EXPLANATION_SECRETS) {
      expect(logged).not.toContain(secret);
      expect(errorResponses).not.toContain(secret);
    }
    expect(consoleSpies.every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });

  it('sin logger inyectado, el handler usa el logger por defecto sin contenido', async () => {
    const handler = createExplanationHandler({
      env: TEST_ENV,
      fetchFn: fakeFetch(200, fixtureText('explanation-valid-es.json')),
      now: () => 0,
    });
    await handler(proxyRequest({ json: EXPLANATION_REQUEST, clientIp: CLIENT_IP }));
    const output = consoleOutput();
    const [logSpy] = consoleSpies;
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logSpy.mock.calls[0][0])).toMatchObject({ event: 'explanation', status: 200 });
    for (const secret of EXPLANATION_SECRETS) expect(output).not.toContain(secret);
  });
});
