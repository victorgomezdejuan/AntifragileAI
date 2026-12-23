// proxy-abuse-hardening, D7: the token request. No real network.
import { requestInstallationToken, TOKEN_TIMEOUT_MS, type ClientFetch } from '@/llm';

const ENDPOINT = 'https://proxy.example.test/v1/token';
const TOKEN = `p1_${'a'.repeat(104)}`;

const answering = (status: number, body: string) =>
  jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({ status, text: async () => body }));
const request = (fetchFn: ClientFetch, endpoint = ENDPOINT) => requestInstallationToken({ endpoint, fetchFn });

describe('requestInstallationToken', () => {
  it('sends an empty POST with no credential and returns the token', async () => {
    const fetchFn = answering(200, JSON.stringify({ token: TOKEN }));
    await expect(request(fetchFn)).resolves.toEqual({ ok: true, token: TOKEN });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, { signal, ...init }] = fetchFn.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init).toEqual({ method: 'POST', headers: { 'content-type': 'application/json' }, body: '' });
    expect(signal.aborted).toBe(false);
  });

  it.each(['http://proxy.example.test/v1/token', 'HTTPS://x', ''])('%j is not https://: no request', async (endpoint) => {
    const fetchFn = answering(200, JSON.stringify({ token: TOKEN }));
    await expect(request(fetchFn, endpoint)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    [429, '{"error":"rate_limited"}', 'rate_limited'],
    [404, '{"error":"not_found"}', 'token_unavailable'],
    [500, '{"error":"config_error"}', 'token_unavailable'],
    [200, '<html>', 'token_unavailable'],
    [200, 'null', 'token_unavailable'],
    [200, '{}', 'token_unavailable'],
    [200, '{"token":42}', 'token_unavailable'],
    [200, '{"token":"6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"}', 'token_unavailable'],
    [200, JSON.stringify({ token: TOKEN.toUpperCase() }), 'token_unavailable'],
    [200, JSON.stringify({ token: TOKEN, extra: 1 }), 'token_unavailable'],
  ])('%i %s -> %s', async (status, body, code) => {
    await expect(request(answering(status, body))).resolves.toEqual({ ok: false, code });
  });

  it('a network failure, also while reading the body, is network', async () => {
    const offline = () => Promise.reject(new Error('offline'));
    await expect(request(offline)).resolves.toEqual({ ok: false, code: 'network' });
    await expect(request(async () => ({ status: 200, text: offline }))).resolves.toEqual({ ok: false, code: 'network' });
  });

  it('a timeout at 10 s aborts and is also network, never timeout', async () => {
    jest.useFakeTimers();
    try {
      const fetchFn = jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(() => new Promise(() => undefined));
      const settled = jest.fn();
      void request(fetchFn).then(settled);
      await jest.advanceTimersByTimeAsync(TOKEN_TIMEOUT_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledWith({ ok: false, code: 'network' });
      expect(fetchFn.mock.calls[0][1].signal.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
