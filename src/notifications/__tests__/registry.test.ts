import { getNotificationScheduler, noopNotificationScheduler, setNotificationScheduler } from '..';
import { createFakeNotificationScheduler } from '../testing/fakeNotificationScheduler';

afterEach(() => setNotificationScheduler(noopNotificationScheduler));

describe('registro de NotificationScheduler', () => {
  it('por defecto usa el adaptador sin efecto, que cancela sin fallar', async () => {
    expect(getNotificationScheduler()).toBe(noopNotificationScheduler);
    await expect(getNotificationScheduler().cancelAll()).resolves.toBeUndefined();
  });

  it('setNotificationScheduler sustituye el planificador activo', async () => {
    const fake = createFakeNotificationScheduler();
    fake.schedule('checkin-14');
    setNotificationScheduler(fake);
    expect(getNotificationScheduler()).toBe(fake);
    await getNotificationScheduler().cancelAll();
    expect(fake.scheduled()).toEqual([]);
  });
});
