// llm-explanations, escenario 6: handler de explicaciones con respuestas grabadas (sin red ni key
// real). Mismo orden y códigos de error que el de extracción; el LLM solo puede devolver texto para
// los huecos pedidos y sin cifras.
import { parseExplanationResult } from '../../src/llm/explanation/validate';
import { ANTHROPIC_MESSAGES_URL, readToolUse } from '../anthropic';
import { DEFAULT_ANTHROPIC_MODEL, readProxyConfig } from '../config';
import { createExplanationHandler, type ExplanationHandlerDeps } from '../explanationHandler';
import { EXPLANATION_SYSTEM_PROMPTS } from '../explanationPrompt';
import { EXPLANATION_TOOL_NAME } from '../explanationToolSchema';
import { createFixedWindowRateLimiter } from '../rateLimiter';
import {
  explanationRequestJson,
  fakeFetch,
  fixtureJson,
  fixtureText,
  hangingFetch,
  memoryLogger,
  proxyRequest,
  TEST_ENV,
} from '../testing/fakes';

function setup(overrides: Partial<ExplanationHandlerDeps> = {}) {
  const logger = memoryLogger();
  const fetchFn = fakeFetch(200, fixtureText('explanation-valid-es.json'));
  let clock = 1_700_000_000_000;
  const now = () => clock;
  const handler = createExplanationHandler({ env: TEST_ENV, fetchFn, now, logger, ...overrides });
  return { handler, logger, fetchFn, advance: (ms: number) => (clock += ms) };
}

const errorBody = (code: string) => JSON.stringify({ error: code });

describe('explicación válida (respuesta grabada)', () => {
  it.each([
    ['es', 'explanation-valid-es.json'],
    ['en', 'explanation-valid-en.json'],
  ] as const)('%s -> 200 con resultado validado contra los huecos pedidos', async (language, fixture) => {
    const fetchFn = fakeFetch(200, fixtureText(fixture));
    const { handler, logger } = setup({ fetchFn });
    const request = explanationRequestJson(language);
    const response = await handler(proxyRequest({ json: request }));

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = JSON.parse(response.body);
    expect(Object.keys(body)).toEqual(['result']);
    expect(parseExplanationResult(body.result, request as unknown as Parameters<typeof parseExplanationResult>[1]).ok).toBe(true);
    expect(body.result.explanations.map((e: { id: string }) => e.id)).toEqual(['warning:o1', 'signal:o1:via_negativa']);

    expect(fetchFn.calls).toHaveLength(1);
    const [call] = fetchFn.calls;
    expect(call.url).toBe(ANTHROPIC_MESSAGES_URL);
    expect(call.headers['x-api-key']).toBe('test-key');
    expect(call.body.model).toBe(DEFAULT_ANTHROPIC_MODEL);
    expect(call.body.temperature).toBe(0);
    expect(call.body.max_tokens).toBe(2048);
    expect(call.body.system).toBe(EXPLANATION_SYSTEM_PROMPTS[language]);
    expect(call.body.tool_choice).toEqual({ type: 'tool', name: EXPLANATION_TOOL_NAME });
    const [tool] = call.body.tools as { name: string; input_schema: Record<string, unknown> }[];
    expect(tool.name).toBe('record_explanations');
    // Esquema cerrado: solo los id pedidos, sin claves extra ni tipos numéricos.
    const schema = JSON.stringify(tool.input_schema);
    expect(schema).not.toMatch(/"(number|integer)"/);
    expect(tool.input_schema.additionalProperties).toBe(false);
    expect(schema).toContain('"enum":["warning:o1","signal:o1:via_negativa","signal:o2:lindy"]');

    expect(logger.events).toEqual([
      expect.objectContaining({ event: 'explanation', status: 200, inputTokens: 1480, outputTokens: 212 }),
    ]);
  });

  it('usa ANTHROPIC_EXPLANATION_MODEL si está; si no, ANTHROPIC_MODEL (D9)', async () => {
    const withOverride = setup({ env: { ...TEST_ENV, ANTHROPIC_MODEL: 'claude-a', ANTHROPIC_EXPLANATION_MODEL: 'claude-b' } });
    await withOverride.handler(proxyRequest({ json: explanationRequestJson() }));
    expect(withOverride.fetchFn.calls[0].body.model).toBe('claude-b');
    expect(withOverride.logger.events[0].model).toBe('claude-b');

    const sameModel = setup({ env: { ...TEST_ENV, ANTHROPIC_MODEL: 'claude-a' } });
    await sameModel.handler(proxyRequest({ json: explanationRequestJson() }));
    expect(sameModel.fetchFn.calls[0].body.model).toBe('claude-a');

    expect(readProxyConfig({ ANTHROPIC_EXPLANATION_MODEL: '  ' }).explanationModel).toBe(DEFAULT_ANTHROPIC_MODEL);
  });
});

describe('el LLM no puede alterar conclusiones ni colar cifras: 502 invalid_upstream_response', () => {
  it.each([
    'explanation-invalid-unknown-id.json',
    'explanation-invalid-digit.json',
    'explanation-invalid-extra-key.json',
    'explanation-invalid-item-extra-key.json',
    'explanation-invalid-duplicate.json',
    'explanation-invalid-max-tokens.json',
    'explanation-invalid-no-tool-use.json',
    'explanation-invalid-wrong-tool.json',
    'invalid-json.txt',
  ])('%s', async (fixture) => {
    const { handler, logger } = setup({ fetchFn: fakeFetch(200, fixtureText(fixture)) });
    const response = await handler(proxyRequest({ json: explanationRequestJson() }));
    expect(response.status).toBe(502);
    expect(response.body).toBe(errorBody('invalid_upstream_response'));
    expect(logger.events).toEqual([expect.objectContaining({ event: 'explanation', errorCode: 'invalid_upstream_response' })]);
  });

  it('readToolUse por defecto sigue buscando record_extraction', () => {
    const response = fixtureJson('explanation-valid-es.json');
    expect(readToolUse(response)).toBeNull();
    expect(readToolUse(response, EXPLANATION_TOOL_NAME)).not.toBeNull();
  });
});

describe('errores de petición, rate limit, config y upstream', () => {
  const request = explanationRequestJson();

  it.each([
    ['405', { method: 'GET' }, 405, 'method_not_allowed'],
    ['401 sin token', { headers: {} }, 401, 'unauthorized'],
    ['401 token inválido', { headers: { authorization: 'Bearer corto' } }, 401, 'unauthorized'],
    ['413', { json: { ...request, text: 'x'.repeat(17_000) } }, 413, 'payload_too_large'],
    ['400 JSON roto', { body: '{' }, 400, 'invalid_request'],
    ['400 clave extra', { json: { ...request, confidence: 'alta' } }, 400, 'invalid_request'],
    ['400 hueco con id que no casa', { json: { ...request, items: [{ ...request.items[0], id: 'warning:o2' }] } }, 400, 'invalid_request'],
    ['400 hueco de Opción inexistente', { json: { ...request, items: [{ id: 'warning:o3', kind: 'warning', option: 'o3', code: 'concave_profile', byDoubt: false }] } }, 400, 'invalid_request'],
    ['400 sin huecos', { json: { ...request, items: [] } }, 400, 'invalid_request'],
    ['400 petición de extracción', { json: { language: 'es', text: 'x', options: ['y'] } }, 400, 'invalid_request'],
  ] as const)('%s', async (_name, overrides, status, code) => {
    const { handler, fetchFn, logger } = setup();
    const response = await handler(proxyRequest({ json: request, ...overrides }));
    expect(response.status).toBe(status);
    expect(response.body).toBe(errorBody(code));
    expect(fetchFn.calls).toHaveLength(0);
    expect(logger.events).toEqual([expect.objectContaining({ event: 'explanation', status, errorCode: code })]);
  });

  it('429 con retry-after al superar el límite por token', async () => {
    let clock = 0;
    const now = () => clock;
    const { handler, fetchFn } = setup({ now, tokenLimiter: createFixedWindowRateLimiter({ limit: 1, windowMs: 60_000, now }) });
    expect((await handler(proxyRequest({ json: request }))).status).toBe(200);
    clock += 1000;
    const limited = await handler(proxyRequest({ json: request }));
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBe('59');
    expect(fetchFn.calls).toHaveLength(1);
  });

  it('500 config_error sin API key y sin llamar al upstream', async () => {
    const { handler, fetchFn } = setup({ env: {} });
    const response = await handler(proxyRequest({ json: request }));
    expect(response.status).toBe(500);
    expect(response.body).toBe(errorBody('config_error'));
    expect(fetchFn.calls).toHaveLength(0);
  });

  it('502 upstream_error sin reenviar el cuerpo del upstream', async () => {
    const { handler } = setup({ fetchFn: fakeFetch(529, '{"error":{"message":"Abrir la cafetería"}}') });
    const response = await handler(proxyRequest({ json: request }));
    expect(response.status).toBe(502);
    expect(response.body).toBe(errorBody('upstream_error'));
  });

  it('502 upstream_error si fetch lanza', async () => {
    const { handler } = setup({
      fetchFn: async () => {
        throw new Error('econnreset');
      },
    });
    expect((await handler(proxyRequest({ json: request }))).body).toBe(errorBody('upstream_error'));
  });

  it('504 upstream_timeout', async () => {
    const { handler } = setup({ fetchFn: hangingFetch, timeoutMs: 5 });
    const response = await handler(proxyRequest({ json: request }));
    expect(response.status).toBe(504);
    expect(response.body).toBe(errorBody('upstream_timeout'));
  });
});
