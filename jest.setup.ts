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
