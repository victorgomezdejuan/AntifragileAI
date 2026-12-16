// Global Jest setup (registered in `package.json` -> jest.setupFiles).

// Official AsyncStorage mock (in-memory store).
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// System language: `es-ES` by default. Each test can override it with
// `jest.mocked(getLocales).mockReturnValue([...])`.
jest.mock('expo-localization', () => ({
  getLocales: jest.fn(() => [{ languageTag: 'es-ES', languageCode: 'es', regionCode: 'ES' }]),
}));

// Local database: the `expo-sqlite` adapter is replaced by the in-memory `node:sqlite` one, so
// `app/_layout.tsx` runs the real migrations in the navigation tests.
jest.mock('@/db/expoSqliteDatabase', () => ({
  openExpoSqliteDatabase: jest.fn(() =>
    jest.requireActual('@/db/testing/nodeSqliteDatabase').createNodeSqliteDatabase(':memory:'),
  ),
  deleteExpoSqliteDatabase: jest.fn(async () => undefined),
}));

// `expo-crypto`: jest-expo leaves the native module unimplemented (`randomUUID()` -> undefined);
// Node's cryptographic UUID is used instead, with the same shape (anonymous install token).
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: jest.fn(() => jest.requireActual<typeof import('crypto')>('crypto').randomUUID()),
}));

// Local notifications (`checkin-reminders`, D10): the real adapter (`expo-notifications`) is not
// loaded in Jest. `registerExpoNotificationScheduler` does nothing, so the default scheduler stays
// active, or the fake one each test registers with `setNotificationScheduler`.
jest.mock('@/notifications/expoNotificationScheduler', () => ({
  registerExpoNotificationScheduler: jest.fn(),
  expoNotificationScheduler: jest.requireActual('@/notifications/scheduler').noopNotificationScheduler,
  toPermission: jest.fn(() => 'undetermined'),
}));
