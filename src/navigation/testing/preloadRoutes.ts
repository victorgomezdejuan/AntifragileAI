// Loads every route under `app/` when imported, so the first test of a flow suite does not spend its
// `testTimeout` loading and transforming the whole app (`jest-stability`, D1). Tests only: every file
// that uses `renderRouter` imports it for its side effect, and the file's own `jest.mock` calls still
// apply. Guarded by `scripts/__tests__/jest-stability.test.ts`.
import { getMockContext } from 'expo-router/testing-library';

const routes = getMockContext('./app');

/** Loaded route files, relative to `app/` (`./(tabs)/index.tsx`). */
export const PRELOADED_ROUTES: readonly string[] = routes.keys().map((key) => {
  routes(key);
  return key;
});
