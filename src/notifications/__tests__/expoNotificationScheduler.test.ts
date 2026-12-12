// checkin-reminders D5/D10: el adaptador real traduce la interfaz a `expo-notifications` (mockeado:
// en Jest no hay módulo nativo). `jest.setup.ts` mockea el adaptador para el resto de tests; aquí se
// usa el real (babel-jest eleva `jest.mock`/`jest.unmock` por encima de los imports).
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { getNotificationScheduler, noopNotificationScheduler, setNotificationScheduler } from '..';
import {
  expoNotificationScheduler as adapter,
  registerExpoNotificationScheduler,
  toPermission,
} from '../expoNotificationScheduler';

jest.unmock('@/notifications/expoNotificationScheduler');

jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  addNotificationResponseReceivedListener: jest.fn(),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  clearLastNotificationResponse: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  getLastNotificationResponse: jest.fn(() => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationHandler: jest.fn(),
}));

const mocked = jest.mocked(Notifications);
const realOS = Platform.OS;

const request = {
  id: 'checkin-7',
  fireAt: Date.UTC(2026, 3, 1, 9),
  title: 'Check-in de Supuestos',
  body: 'Han pasado 14 días',
  data: { kind: 'checkin', decisionId: 7 },
  channel: { id: 'checkin', name: 'Recordatorios de Check-in' },
};

const responseWith = (data: unknown) => ({ notification: { request: { identifier: 'checkin-7', content: { data } } } });

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: realOS, configurable: true });
  setNotificationScheduler(noopNotificationScheduler);
});

describe('expoNotificationScheduler (checkin-reminders, D5)', () => {
  it('cancelAll = cancelAllScheduledNotificationsAsync', async () => {
    await adapter.cancelAll();
    expect(mocked.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
  });

  it('scheduleAt en Android: canal, cancela el id previo y programa con trigger de fecha, id y canal', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    await adapter.scheduleAt(request);
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledWith('checkin', {
      name: 'Recordatorios de Check-in',
      importance: 5,
    });
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledWith('checkin-7');
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: 'checkin-7',
      content: { title: request.title, body: request.body, data: request.data },
      trigger: { type: 'date', date: request.fireAt, channelId: 'checkin' },
    });
    // El canal solo se vuelve a fijar si cambia su nombre (idioma).
    await adapter.scheduleAt(request);
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    await adapter.scheduleAt({ ...request, channel: { id: 'checkin', name: 'Check-in reminders' } });
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledTimes(2);
  });

  it('scheduleAt en Android programa aunque falle crear el canal (Expo Go) y lo reintenta después', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mocked.setNotificationChannelAsync.mockRejectedValueOnce(new Error('NullPointerException'));
    const fresh = { ...request, channel: { id: 'checkin-fallo', name: 'Canal' } };
    await expect(adapter.scheduleAt(fresh)).resolves.toBeUndefined();
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    await adapter.scheduleAt(fresh);
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledTimes(2);
  });

  it('scheduleAt en iOS no crea canales', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    await adapter.scheduleAt(request);
    expect(mocked.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('cancel y listScheduledIds', async () => {
    mocked.getAllScheduledNotificationsAsync.mockResolvedValueOnce([
      { identifier: 'checkin-1' },
      { identifier: 'review-2' },
    ] as never);
    await adapter.cancel('checkin-1');
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledWith('checkin-1');
    await expect(adapter.listScheduledIds()).resolves.toEqual(['checkin-1', 'review-2']);
  });

  it('traduce el permiso: granted, provisional de iOS, denied sin poder volver a pedir y undetermined', async () => {
    expect(toPermission({ granted: true, status: 'granted', canAskAgain: true } as never)).toBe('granted');
    expect(toPermission({ granted: false, status: 'undetermined', canAskAgain: true, ios: { status: 3 } } as never)).toBe('granted');
    expect(toPermission({ granted: false, status: 'denied', canAskAgain: false } as never)).toBe('denied');
    expect(toPermission({ granted: false, status: 'undetermined', canAskAgain: true } as never)).toBe('undetermined');
    // Android 13+ antes de preguntar: `denied` pero aún se puede pedir.
    expect(toPermission({ granted: false, status: 'denied', canAskAgain: true } as never)).toBe('undetermined');
    mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false } as never);
    await expect(adapter.getPermission()).resolves.toBe('denied');
    mocked.requestPermissionsAsync.mockResolvedValueOnce({ granted: true, status: 'granted' } as never);
    await expect(adapter.requestPermission()).resolves.toBe('granted');
  });

  it('addResponseListener entrega solo los datos de la notificación y se puede quitar', () => {
    const remove = jest.fn();
    let emit: (response: unknown) => void = () => undefined;
    mocked.addNotificationResponseReceivedListener.mockImplementationOnce((listener) => {
      emit = listener as (response: unknown) => void;
      return { remove } as never;
    });
    const listener = jest.fn();
    const unsubscribe = adapter.addResponseListener(listener);
    emit(responseWith({ kind: 'checkin', decisionId: 7 }));
    expect(listener).toHaveBeenCalledWith({ kind: 'checkin', decisionId: 7 });
    unsubscribe();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('getLastResponseData devuelve los datos de la notificación que abrió la app y la consume', async () => {
    await expect(adapter.getLastResponseData()).resolves.toBeNull();
    expect(mocked.clearLastNotificationResponse).not.toHaveBeenCalled();
    mocked.getLastNotificationResponse.mockReturnValueOnce(responseWith({ kind: 'checkin', decisionId: 7 }) as never);
    await expect(adapter.getLastResponseData()).resolves.toEqual({ kind: 'checkin', decisionId: 7 });
    expect(mocked.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('registerExpoNotificationScheduler registra el adaptador y muestra en primer plano sin sonido ni insignia', async () => {
    registerExpoNotificationScheduler();
    expect(getNotificationScheduler()).toBe(adapter);
    expect(mocked.setNotificationHandler).toHaveBeenCalledTimes(1);
    const handler = mocked.setNotificationHandler.mock.calls[0][0]!;
    await expect(handler.handleNotification({} as never)).resolves.toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    });
    registerExpoNotificationScheduler();
    expect(mocked.setNotificationHandler).toHaveBeenCalledTimes(1);
  });
});
