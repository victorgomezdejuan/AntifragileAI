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
// Node's cryptographic UUID is used instead, with the same shape (`src/telemetry/`).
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

// Local export (`local-data-export`, D5): the real adapter (`expo-file-system` + `expo-sharing`) is not
// loaded in Jest. The default sink is an in-memory fake; tests register their own with `setExportSink`.
jest.mock('@/privacy/expoExportSink', () => ({
  EXPORT_DIRECTORY_NAME: 'antifragile-export',
  expoExportSink: jest.requireActual('@/privacy/testing/fakeExportSink').createFakeExportSink(),
}));

// LLM proxy (`llm-proxy-deployment`, D9): tests never reach the deployed proxy. Whatever `extra` the
// platform serves, the three endpoints are removed from it, so the default gateways stay `not_configured`.
// `jest-expo` serves an empty config today; this keeps it true if it starts reading `app.json`.
jest.mock('expo-constants', () => {
  const actual = jest.requireActual('expo-constants');
  const base = actual.default;
  const constants = Object.create(base, {
    expoConfig: {
      get: () => {
        const config = base.expoConfig;
        if (!config?.extra) return config;
        const {
          extractionEndpoint: _extraction,
          explanationEndpoint: _explanation,
          tokenEndpoint: _token,
          ...extra
        } = config.extra;
        return { ...config, extra };
      },
    },
  });
  return { __esModule: true, ...actual, default: constants };
});
