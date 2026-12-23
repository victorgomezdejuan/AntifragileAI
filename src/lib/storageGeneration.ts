/**
 * In-memory counter of deletions of the app's local storage. Work that waits for something slow (the
 * network) and then writes to storage takes the value before and compares it after: if it changed,
 * "Delete all my data" ran in between and nothing may be written back. In `src/lib` because
 * `src/privacy` must not import `@/llm`.
 */
let generation = 0;

export const getStorageGeneration = (): number => generation;

/** Called by `deleteAllData` when it starts and again just before removing the AsyncStorage keys. */
export function advanceStorageGeneration(): void {
  generation += 1;
}
