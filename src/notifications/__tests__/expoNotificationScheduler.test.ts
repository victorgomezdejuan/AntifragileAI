// checkin-reminders D5/D10: the real adapter translates the interface to `expo-notifications` (mocked:
// there is no native module in Jest). `jest.setup.ts` mocks the adapter for the other tests; here the
// real one is used (babel-jest hoists `jest.mock`/`jest.unmock` above the imports).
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

// Spanish-locale request (ES UI copy); the channel rename below simulates a language switch.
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

  it('scheduleAt on Android: channel, cancels the previous id and schedules with a date trigger, id and channel', async () => {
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
    // The channel is only set again if its name (language) changes.
    await adapter.scheduleAt(request);
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledTimes(1);
    await adapter.scheduleAt({ ...request, channel: { id: 'checkin', name: 'Check-in reminders' } });
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledTimes(2);
  });

  it('scheduleAt on Android schedules even if creating the channel fails (Expo Go) and retries it later', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mocked.setNotificationChannelAsync.mockRejectedValueOnce(new Error('NullPointerException'));
    const fresh = { ...request, channel: { id: 'checkin-failure', name: 'Channel' } };
    await expect(adapter.scheduleAt(fresh)).resolves.toBeUndefined();
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    await adapter.scheduleAt(fresh);
    expect(mocked.setNotificationChannelAsync).toHaveBeenCalledTimes(2);
  });

  it('scheduleAt on iOS does not create channels', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    await adapter.scheduleAt(request);
    expect(mocked.setNotificationChannelAsync).not.toHaveBeenCalled();
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('cancel and listScheduledIds', async () => {
    mocked.getAllScheduledNotificationsAsync.mockResolvedValueOnce([
      { identifier: 'checkin-1' },
      { identifier: 'review-2' },
    ] as never);
    await adapter.cancel('checkin-1');
    expect(mocked.cancelScheduledNotificationAsync).toHaveBeenCalledWith('checkin-1');
    await expect(adapter.listScheduledIds()).resolves.toEqual(['checkin-1', 'review-2']);
  });

  it('translates the permission: granted, iOS provisional, denied without being able to ask again, and undetermined', async () => {
    expect(toPermission({ granted: true, status: 'granted', canAskAgain: true } as never)).toBe('granted');
    expect(toPermission({ granted: false, status: 'undetermined', canAskAgain: true, ios: { status: 3 } } as never)).toBe('granted');
    expect(toPermission({ granted: false, status: 'denied', canAskAgain: false } as never)).toBe('denied');
    expect(toPermission({ granted: false, status: 'undetermined', canAskAgain: true } as never)).toBe('undetermined');
    // Android 13+ before asking: `denied` but it can still be requested.
    expect(toPermission({ granted: false, status: 'denied', canAskAgain: true } as never)).toBe('undetermined');
    mocked.getPermissionsAsync.mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false } as never);
    await expect(adapter.getPermission()).resolves.toBe('denied');
    mocked.requestPermissionsAsync.mockResolvedValueOnce({ granted: true, status: 'granted' } as never);
    await expect(adapter.requestPermission()).resolves.toBe('granted');
  });

  it('addResponseListener delivers only the notification data and can be removed', () => {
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

  it('getLastResponseData returns the data of the notification that opened the app and consumes it', async () => {
    await expect(adapter.getLastResponseData()).resolves.toBeNull();
    expect(mocked.clearLastNotificationResponse).not.toHaveBeenCalled();
    mocked.getLastNotificationResponse.mockReturnValueOnce(responseWith({ kind: 'checkin', decisionId: 7 }) as never);
    await expect(adapter.getLastResponseData()).resolves.toEqual({ kind: 'checkin', decisionId: 7 });
    expect(mocked.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
  });

  it('registerExpoNotificationScheduler registers the adapter and shows in the foreground without sound or badge', async () => {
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
