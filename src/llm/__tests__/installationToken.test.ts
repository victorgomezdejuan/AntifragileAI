// proxy-abuse-hardening, scenarios 7, 8 and 11: the token is issued by the proxy, renewed once on a
// 401, shared by concurrent requests and never written after a deletion.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { advanceStorageGeneration } from '@/lib/storageGeneration';
import { INSTALLATION_TOKEN_KEY, withInstallationToken } from '@/llm';

import { createFakeProxyFetch, fakeToken, reply, TOKEN_ENDPOINT } from '../testing/fakeProxyFetch';

const OLD_UUID = '6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const stored = () => AsyncStorage.getItem(INSTALLATION_TOKEN_KEY);
const store = (token: string) => AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, token);

type Outcome = { ok: true } | { ok: false; code: string };
const accepting = (...accepted: string[]) =>
  jest.fn(async (token: string): Promise<Outcome> => (accepted.includes(token) ? { ok: true } : { ok: false, code: 'unauthorized' }));

function setup(issue?: Parameters<typeof createFakeProxyFetch>[1]) {
  const proxy = createFakeProxyFetch(async () => reply(500, ''), issue);
  return { proxy, source: { endpoint: TOKEN_ENDPOINT, fetchFn: proxy.fetchFn } };
}

/** Issuance that waits until `release()`. */
function heldIssuance() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, issue: async (n: number) => gate.then(() => reply(200, { token: fakeToken(n) })) };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(async () => {
  await AsyncStorage.clear();
});
afterEach(() => jest.restoreAllMocks());

describe('withInstallationToken', () => {
  it('is stored with the antifragile. prefix (deleteAllData erases it)', () => {
    expect(INSTALLATION_TOKEN_KEY).toBe('antifragile.installationToken');
  });

  it('no stored token: requests one, stores it and then calls; the next time it reuses it', async () => {
    const { proxy, source } = setup();
    const call = accepting(fakeToken(1));
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: true });
    expect(await stored()).toBe(fakeToken(1));
    await withInstallationToken(source, call);
    expect(call.mock.calls).toEqual([[fakeToken(1)], [fakeToken(1)]]);
    expect(proxy.token).toHaveBeenCalledTimes(1);
  });

  it.each([OLD_UUID, 'short', fakeToken(1).toUpperCase()])('a stored %s is replaced without being sent', async (old) => {
    await store(old);
    const { source } = setup();
    const call = accepting(fakeToken(1));
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: true });
    expect(call.mock.calls).toEqual([[fakeToken(1)]]);
    expect(await stored()).toBe(fakeToken(1));
  });

  it('on unauthorized it renews once and retries once', async () => {
    await store(fakeToken(9));
    const { proxy, source } = setup();
    const call = accepting(fakeToken(1));
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: true });
    expect(call.mock.calls).toEqual([[fakeToken(9)], [fakeToken(1)]]);
    expect(proxy.token).toHaveBeenCalledTimes(1);
    expect(await stored()).toBe(fakeToken(1));
  });

  it('a second unauthorized is final', async () => {
    const { proxy, source } = setup();
    const call = accepting();
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: false, code: 'unauthorized' });
    expect(call).toHaveBeenCalledTimes(2);
    expect(proxy.token).toHaveBeenCalledTimes(2);
  });

  it('another error is neither renewed nor retried', async () => {
    const { proxy, source } = setup();
    const call = jest.fn(async (): Promise<Outcome> => ({ ok: false, code: 'server_error' }));
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: false, code: 'server_error' });
    expect(call).toHaveBeenCalledTimes(1);
    expect(proxy.token).toHaveBeenCalledTimes(1);
  });

  it('if another request already replaced the rejected token, it uses that one without issuing', async () => {
    await store(fakeToken(9));
    const { proxy, source } = setup();
    const call = jest.fn(async (token: string): Promise<Outcome> => {
      if (token !== fakeToken(9)) return { ok: true };
      await store(fakeToken(5));
      return { ok: false, code: 'unauthorized' };
    });
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: true });
    expect(call).toHaveBeenLastCalledWith(fakeToken(5));
    expect(proxy.token).not.toHaveBeenCalled();
    expect(await stored()).toBe(fakeToken(5));
  });

  it('concurrent requests share one issuance, both on first use and on renewal', async () => {
    const { proxy, source } = setup();
    const both = (call: ReturnType<typeof accepting>) =>
      Promise.all([withInstallationToken(source, call), withInstallationToken(source, call)]);
    await expect(both(accepting(fakeToken(1)))).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(proxy.token).toHaveBeenCalledTimes(1);
    await expect(both(accepting(fakeToken(2)))).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(proxy.token).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['network', async () => Promise.reject(new Error('offline'))],
    ['rate_limited', async () => reply(429, '')],
    ['token_unavailable', async () => reply(404, '')],
  ] as const)('issuance ends in %s: nothing is called or stored, and the next attempt asks again', async (code, issue) => {
    const { proxy, source } = setup(issue);
    const call = accepting();
    await expect(withInstallationToken(source, call)).resolves.toEqual({ ok: false, code });
    await withInstallationToken(source, call);
    expect(proxy.token).toHaveBeenCalledTimes(2);
    expect(call).not.toHaveBeenCalled();
    expect(await stored()).toBeNull();
  });

  it.each(['getItem', 'setItem'] as const)('AsyncStorage.%s fails: token_unavailable without calling', async (method) => {
    jest.spyOn(AsyncStorage, method).mockRejectedValueOnce(new Error('storage'));
    const call = accepting(fakeToken(1));
    await expect(withInstallationToken(setup().source, call)).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(call).not.toHaveBeenCalled();
  });

  it('data deleted during an issuance: nothing is written or called; a later request starts its own', async () => {
    const held = heldIssuance();
    const { proxy, source } = setup(held.issue);
    const call = accepting(fakeToken(1), fakeToken(2));
    const before = withInstallationToken(source, call);
    await flush();
    advanceStorageGeneration();
    const after = withInstallationToken(source, call);
    held.release();
    await expect(before).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    await expect(after).resolves.toEqual({ ok: true });
    expect(proxy.token).toHaveBeenCalledTimes(2);
    expect(call.mock.calls).toEqual([[fakeToken(2)]]);
    expect(await stored()).toBe(fakeToken(2));
  });

  it('data deleted while the token is being read: the stored token is not used', async () => {
    await store(fakeToken(1));
    const call = accepting(fakeToken(1));
    const pending = withInstallationToken(setup().source, call);
    advanceStorageGeneration();
    await expect(pending).resolves.toEqual({ ok: false, code: 'token_unavailable' });
    expect(call).not.toHaveBeenCalled();
  });
});
