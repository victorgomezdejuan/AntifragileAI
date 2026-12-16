// beta-anonymous-events (D5; scenarios 1, 4 and 7): gateway order, codes and sending.
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { ClientFetch } from '@/llm/client';
import { createFixedClock } from '@/lib/clock';

import {
  BETA_EVENTS_ID_KEY,
  createRecordBetaEvent,
  getBetaEventsEndpoint,
  getRecordBetaEvent,
  grantBetaEventsConsent,
  revokeBetaEventsConsent,
  setRecordBetaEvent,
  trackBetaEvent,
  type BetaEvent,
} from '..';

const ENDPOINT = 'https://events.test/beta';
const EVENTS: BetaEvent[] = [
  { name: 'dilema_evaluado' },
  { name: 'decision_comprometida', decisionClass: 'ventana' },
  { name: 'checkin_completado' },
  { name: 'revision_revelada' },
];

const okFetch = (status = 204) => jest.fn<ReturnType<ClientFetch>, Parameters<ClientFetch>>(async () => ({ status, text: async () => '' }));

const consoleSpies: jest.SpyInstance[] = [];

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  consoleSpies.splice(0);
  (['log', 'info', 'warn', 'error', 'debug'] as const).forEach((method) =>
    consoleSpies.push(jest.spyOn(console, method).mockImplementation(() => undefined)),
  );
});

afterEach(() => {
  consoleSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
  setRecordBetaEvent();
});

const grant = () => grantBetaEventsConsent(createFixedClock(new Date('2026-12-15T10:00:00.000Z')));

describe('createRecordBetaEvent', () => {
  it.each(EVENTS)('scenario 1: no consent → no_consent without reading endpoint, id or network (%o)', async (event) => {
    const getEndpoint = jest.fn(() => ENDPOINT);
    const getId = jest.fn(async () => '3b241101-e2bb-4255-8caf-4136c566a962');
    const fetchFn = okFetch();
    const record = createRecordBetaEvent({ getEndpoint, getOrCreateBetaId: getId, fetchFn });

    await expect(record(event)).resolves.toEqual({ ok: false, code: 'no_consent' });
    expect(getEndpoint).not.toHaveBeenCalled();
    expect(getId).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });

  it('consent that throws = no_consent', async () => {
    const fetchFn = okFetch();
    const record = createRecordBetaEvent({ loadConsent: async () => Promise.reject(new Error('x')), getEndpoint: () => ENDPOINT, fetchFn });
    await expect(record({ name: 'dilema_evaluado' })).resolves.toEqual({ ok: false, code: 'no_consent' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('scenario 4: no endpoint → not_configured without generating an id or network', async () => {
    await grant();
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    const getId = jest.fn(async () => '3b241101-e2bb-4255-8caf-4136c566a962');
    const fetchFn = okFetch();
    const record = createRecordBetaEvent({ getEndpoint: () => null, getOrCreateBetaId: getId, fetchFn });

    await expect(record({ name: 'checkin_completado' })).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(getId).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('the real app.json endpoint is not set (and is read from expo.extra)', () => {
    expect(getBetaEventsEndpoint()).toBeNull();
    expect(getBetaEventsEndpoint({ betaEventsEndpoint: `  ${ENDPOINT} ` })).toBe(ENDPOINT);
    expect(getBetaEventsEndpoint({ betaEventsEndpoint: '' })).toBeNull();
    expect(getBetaEventsEndpoint(undefined)).toBeNull();
  });

  it('scenario 2: with consent and endpoint sends a POST with the exact payload and only content-type', async () => {
    await grant();
    const betaId = await AsyncStorage.getItem(BETA_EVENTS_ID_KEY);
    const fetchFn = okFetch(200);
    const record = createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn });

    for (const event of EVENTS) {
      await expect(record(event)).resolves.toEqual({ ok: true, code: 'sent' });
    }
    expect(fetchFn).toHaveBeenCalledTimes(4);
    const bodies = fetchFn.mock.calls.map(([url, init]) => {
      expect(url).toBe(ENDPOINT);
      expect(init.method).toBe('POST');
      expect(init.headers).toEqual({ 'content-type': 'application/json' });
      return JSON.parse(init.body) as unknown;
    });
    expect(bodies).toEqual([
      { schema: 1, event: 'dilema_evaluado', betaId },
      { schema: 1, event: 'decision_comprometida', betaId, decisionClass: 'ventana' },
      { schema: 1, event: 'checkin_completado', betaId },
      { schema: 1, event: 'revision_revelada', betaId },
    ]);
  });

  it('active consent without a stored id: regenerates it before sending', async () => {
    await grant();
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    const fetchFn = okFetch();
    await expect(createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn })({ name: 'dilema_evaluado' })).resolves.toEqual({
      ok: true,
      code: 'sent',
    });
    const id = await AsyncStorage.getItem(BETA_EVENTS_ID_KEY);
    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toMatchObject({ betaId: id });
  });

  it('id_unavailable if the id cannot be obtained; invalid if the payload does not validate', async () => {
    await grant();
    const fetchFn = okFetch();
    const failing = createRecordBetaEvent({ getEndpoint: () => ENDPOINT, getOrCreateBetaId: async () => Promise.reject(new Error('x')), fetchFn });
    await expect(failing({ name: 'dilema_evaluado' })).resolves.toEqual({ ok: false, code: 'id_unavailable' });
    const badId = createRecordBetaEvent({ getEndpoint: () => ENDPOINT, getOrCreateBetaId: async () => 'no-uuid', fetchFn });
    await expect(badId({ name: 'dilema_evaluado' })).resolves.toEqual({ ok: false, code: 'invalid' });
    const badEvent = createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn });
    await expect(badEvent({ name: 'dilema_creado' } as unknown as BetaEvent)).resolves.toEqual({ ok: false, code: 'invalid' });
    await expect(badEvent({ name: 'decision_comprometida', decisionClass: 'otra' } as unknown as BetaEvent)).resolves.toEqual({
      ok: false,
      code: 'invalid',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  describe('scenario 7: controlled failures', () => {
    beforeEach(grant);

    it('http:// → insecure_endpoint without network', async () => {
      const fetchFn = okFetch();
      const record = createRecordBetaEvent({ getEndpoint: () => 'http://events.test/beta', fetchFn });
      await expect(record({ name: 'dilema_evaluado' })).resolves.toEqual({ ok: false, code: 'insecure_endpoint' });
      expect(fetchFn).not.toHaveBeenCalled();
    });

    it('fetch that throws → network', async () => {
      const fetchFn: ClientFetch = async () => Promise.reject(new Error('offline'));
      await expect(createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn })({ name: 'dilema_evaluado' })).resolves.toEqual({
        ok: false,
        code: 'network',
      });
    });

    it('fetch that does not respond → timeout (and aborts the signal)', async () => {
      let signal: AbortSignal | undefined;
      const fetchFn: ClientFetch = (_url, init) => {
        signal = init.signal;
        return new Promise(() => undefined);
      };
      await expect(
        createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn, timeoutMs: 5 })({ name: 'dilema_evaluado' }),
      ).resolves.toEqual({ ok: false, code: 'timeout' });
      expect(signal?.aborted).toBe(true);
    });

    it.each([500, 404, 302])('response %i → server_error', async (status) => {
      await expect(
        createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn: okFetch(status) })({ name: 'dilema_evaluado' }),
      ).resolves.toEqual({ ok: false, code: 'server_error' });
    });
  });

  it('revoking returns to no_consent', async () => {
    await grant();
    await revokeBetaEventsConsent();
    const fetchFn = okFetch();
    await expect(createRecordBetaEvent({ getEndpoint: () => ENDPOINT, fetchFn })({ name: 'dilema_evaluado' })).resolves.toEqual({
      ok: false,
      code: 'no_consent',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('trackBetaEvent and the gateway', () => {
  it('uses the active gateway and restores it; never throws', async () => {
    const original = getRecordBetaEvent();
    const fake = jest.fn(async () => ({ ok: true, code: 'sent' }) as const);
    setRecordBetaEvent(fake);
    await expect(trackBetaEvent({ name: 'revision_revelada' })).resolves.toEqual({ ok: true, code: 'sent' });
    expect(fake).toHaveBeenCalledWith({ name: 'revision_revelada' });

    setRecordBetaEvent(async () => Promise.reject(new Error('boom')));
    await expect(trackBetaEvent({ name: 'revision_revelada' })).resolves.toEqual({ ok: false, code: 'invalid' });

    setRecordBetaEvent();
    expect(getRecordBetaEvent()).toBe(original);
  });

  it('the default gateway, without consent, returns no_consent', async () => {
    await expect(trackBetaEvent({ name: 'dilema_evaluado' })).resolves.toEqual({ ok: false, code: 'no_consent' });
  });

  it('the default gateway with consent but without an endpoint in app.json → not_configured without id', async () => {
    await grant();
    await AsyncStorage.removeItem(BETA_EVENTS_ID_KEY);
    await expect(trackBetaEvent({ name: 'dilema_evaluado' })).resolves.toEqual({ ok: false, code: 'not_configured' });
    expect(await AsyncStorage.getItem(BETA_EVENTS_ID_KEY)).toBeNull();
  });
});
