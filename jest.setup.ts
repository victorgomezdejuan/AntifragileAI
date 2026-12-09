// Setup global de Jest (registrado en `package.json` -> jest.setupFiles).

// Mock oficial de AsyncStorage (almacén en memoria).
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Idioma del sistema: `es-ES` por defecto. Cada test puede sobrescribirlo con
// `jest.mocked(getLocales).mockReturnValue([...])`.
jest.mock('expo-localization', () => ({
  getLocales: jest.fn(() => [{ languageTag: 'es-ES', languageCode: 'es', regionCode: 'ES' }]),
}));

// Base local: el adaptador `expo-sqlite` se sustituye por el de `node:sqlite` en memoria, así
// `app/_layout.tsx` ejecuta las migraciones reales en los tests de navegación.
jest.mock('@/db/expoSqliteDatabase', () => ({
  openExpoSqliteDatabase: jest.fn(() =>
    jest.requireActual('@/db/testing/nodeSqliteDatabase').createNodeSqliteDatabase(':memory:'),
  ),
  deleteExpoSqliteDatabase: jest.fn(async () => undefined),
}));
