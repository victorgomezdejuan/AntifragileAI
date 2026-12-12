import { getNotificationScheduler, noopNotificationScheduler, setNotificationScheduler } from '..';
import { createFakeNotificationScheduler } from '../testing/fakeNotificationScheduler';

afterEach(() => setNotificationScheduler(noopNotificationScheduler));

describe('registro de NotificationScheduler', () => {
  it('por defecto usa el adaptador sin efecto, que cancela sin fallar', async () => {
    expect(getNotificationScheduler()).toBe(noopNotificationScheduler);
    await expect(getNotificationScheduler().cancelAll()).resolves.toBeUndefined();
  });

  it('el adaptador sin efecto: permiso undetermined (también al pedirlo), nada programado y sin respuestas', async () => {
    const noop = noopNotificationScheduler;
    await expect(noop.getPermission()).resolves.toBe('undetermined');
    await expect(noop.requestPermission()).resolves.toBe('undetermined');
    await noop.scheduleAt({ id: 'checkin-1', fireAt: 1, title: 't', body: 'b', data: {}, channel: { id: 'c', name: 'n' } });
    await noop.cancel('checkin-1');
    await expect(noop.listScheduledIds()).resolves.toEqual([]);
    await expect(noop.getLastResponseData()).resolves.toBeNull();
    const unsubscribe = noop.addResponseListener(() => undefined);
    expect(() => unsubscribe()).not.toThrow();
  });

  it('setNotificationScheduler sustituye el planificador activo', async () => {
    const fake = createFakeNotificationScheduler();
    fake.schedule('checkin-14');
    setNotificationScheduler(fake);
    expect(getNotificationScheduler()).toBe(fake);
    await getNotificationScheduler().cancelAll();
    expect(fake.scheduled()).toEqual([]);
  });

  it('el falso: scheduleAt sustituye por id, cancel quita uno, respuestas a oyentes y última respuesta una vez', async () => {
    const fake = createFakeNotificationScheduler('undetermined');
    const base = { title: 't', body: 'b', data: { kind: 'checkin', decisionId: 1 }, channel: { id: 'c', name: 'n' } };
    await fake.scheduleAt({ ...base, id: 'checkin-1', fireAt: 10 });
    await fake.scheduleAt({ ...base, id: 'checkin-1', fireAt: 20 });
    await fake.scheduleAt({ ...base, id: 'checkin-2', fireAt: 30 });
    expect(fake.requests().map((r) => [r.id, r.fireAt])).toEqual([
      ['checkin-1', 20],
      ['checkin-2', 30],
    ]);
    await fake.cancel('checkin-2');
    await expect(fake.listScheduledIds()).resolves.toEqual(['checkin-1']);
    await expect(fake.requestPermission()).resolves.toBe('granted');
    expect(fake.permissionRequests()).toBe(1);

    const received: unknown[] = [];
    const unsubscribe = fake.addResponseListener((data) => received.push(data));
    fake.emitResponse({ kind: 'checkin', decisionId: 1 });
    unsubscribe();
    fake.emitResponse({ kind: 'checkin', decisionId: 2 });
    expect(received).toEqual([{ kind: 'checkin', decisionId: 1 }]);

    fake.setLastResponse({ kind: 'checkin', decisionId: 3 });
    await expect(fake.getLastResponseData()).resolves.toEqual({ kind: 'checkin', decisionId: 3 });
    await expect(fake.getLastResponseData()).resolves.toBeNull();
  });
});
