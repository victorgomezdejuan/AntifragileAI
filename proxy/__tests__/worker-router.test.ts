// llm-proxy-deployment, scenarios 1, 2 and 7: routing, the EU object and the internal request.
import { EXTRACTION_LIMITS } from '../../src/llm/extraction/contract';
import type { ObjectNamespace, ObjectStub, WorkerEnv } from '../worker/platform';
import { createWorkerFetch, euObject } from '../worker/router';

interface Forwarded {
  url: string;
  init: RequestInit;
}

function setup(stubFetch?: ObjectStub['fetch']) {
  const forwarded: Forwarded[] = [];
  const steps: string[] = [];
  const stub: ObjectStub = {
    fetch:
      stubFetch ??
      (async (url, init) => {
        forwarded.push({ url, init });
        return new Response('{"from":"object"}', { status: 207 });
      }),
  };
  const namespace = (label: string): ObjectNamespace => ({
    jurisdiction: (name) => {
      steps.push(`${label}.jurisdiction(${name})`);
      return namespace(name);
    },
    idFromName: (name) => {
      steps.push(`${label}.idFromName(${name})`);
      return name;
    },
    get: (id) => {
      steps.push(`${label}.get(${String(id)})`);
      return stub;
    },
  });
  const env: WorkerEnv = { LLM_PROXY: namespace('default') };
  const send = (path: string, init?: RequestInit) =>
    createWorkerFetch(euObject)(new Request(`https://proxy.example.test${path}`, init), env);
  return { forwarded, steps, send };
}

describe('Worker routing', () => {
  it('GET /healthz: 200 without touching the object', async () => {
    const { send, steps } = setup();
    const response = await send('/healthz');
    expect(response.status).toBe(200);
    expect(steps).toEqual([]);
  });

  it.each(['/', '/v1', '/v1/extract/', '/v1/other', '/constructor', '/__proto__'])(
    '%s: 404 not_found without touching the object',
    async (path) => {
      const { send, steps } = setup();
      const response = await send(path, { method: 'POST', body: 'x' });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not_found' });
      expect(steps).toEqual([]);
    },
  );

  it.each(['/v1/extract', '/v1/explain', '/v1/token'])('%s goes to the one object with a fixed name in the EU', async (path) => {
    const { send, steps, forwarded } = setup();
    const response = await send(path, { method: 'POST', body: '{}' });
    expect(response.status).toBe(207);
    expect(steps).toEqual(['default.jurisdiction(eu)', 'eu.idFromName(global)', 'eu.get(global)']);
    expect(new URL(forwarded[0].url).pathname).toBe(path);
  });

  it('a wrong method is forwarded without a body, for the handler to answer 405', async () => {
    const { send, forwarded } = setup();
    await send('/v1/extract');
    await send('/v1/extract', { method: 'PUT', body: 'ignored' });
    expect(forwarded.map(({ init }) => [init.method, init.body])).toEqual([
      ['GET', undefined],
      ['PUT', undefined],
    ]);
  });
});

describe('internal request', () => {
  it('carries only authorization and the IP of cf-connecting-ip: a client cannot supply x-client-ip', async () => {
    const { send, forwarded } = setup();
    await send('/v1/extract?text=private', {
      method: 'POST',
      body: '{}',
      headers: {
        authorization: 'Bearer abc',
        'cf-connecting-ip': '203.0.113.7',
        'x-client-ip': '192.0.2.1',
        'x-forwarded-for': '192.0.2.2',
        cookie: 'a=b',
      },
    });
    expect(forwarded[0].init.headers).toEqual({ authorization: 'Bearer abc', 'x-client-ip': '203.0.113.7' });
    expect(forwarded[0].url).not.toContain('private');
  });

  it('without cf-connecting-ip, the IP is the shared constant and other headers are ignored', async () => {
    const { send, forwarded } = setup();
    await send('/v1/extract', {
      method: 'POST',
      body: '{}',
      headers: { 'x-client-ip': '192.0.2.1', 'x-forwarded-for': '192.0.2.2' },
    });
    expect(forwarded[0].init.headers).toEqual({ 'x-client-ip': 'unknown' });
  });

  it('forwards the body bytes unchanged', async () => {
    const { send, forwarded } = setup();
    const text = '{"text":"¿Lo dejo? \u{1F914}"}';
    await send('/v1/extract', { method: 'POST', body: text });
    expect(new TextDecoder().decode(forwarded[0].init.body as Uint8Array)).toBe(text);
  });

  it('/v1/token: an empty body stays empty, and one byte is enough to answer 413', async () => {
    const { send, forwarded } = setup();
    await send('/v1/token', { method: 'POST' });
    await send('/v1/token', { method: 'POST', body: 'private' });
    expect(forwarded.map(({ init }) => (init.body as Uint8Array).length)).toEqual([0, 1]);
  });

  it('stops reading just above the limit and cancels the rest', async () => {
    const { send, forwarded } = setup();
    const chunk = new Uint8Array(1000).fill(120);
    let pulled = 0;
    const cancel = jest.fn();
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        pulled += 1;
        controller.enqueue(chunk);
      },
      cancel,
    });
    await send('/v1/extract', { method: 'POST', body, duplex: 'half' } as RequestInit);
    expect((forwarded[0].init.body as Uint8Array).length).toBe(EXTRACTION_LIMITS.bodyMaxBytes + 1);
    expect(pulled).toBeLessThan(25);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});

describe('failures', () => {
  it('an unreachable object or a missing binding is a content-free 500, never an exception', async () => {
    const failing = setup(async () => Promise.reject(new Error('private detail')));
    const response = await failing.send('/v1/extract', { method: 'POST', body: '{}' });
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"internal_error"}');

    const request = new Request('https://proxy.example.test/v1/extract', { method: 'POST', body: '{}' });
    expect((await createWorkerFetch(euObject)(request, {} as WorkerEnv)).status).toBe(500);
  });
});
