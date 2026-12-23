// Deletion of all local data (`delete-all-data`). No React.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { wipeDatabase } from '@/db';
import { restoreLanguagePreference } from '@/i18n';
import { advanceStorageGeneration } from '@/lib/storageGeneration';
import { getNotificationScheduler } from '@/notifications';
import { restoreDisclaimerAcceptance } from '@/onboarding';

import { DeleteAllDataError, type DeleteAllDataStep } from './errors';
import { getExportSink } from './exportSink';

/** Prefix of all the app's AsyncStorage keys (see `CONSTRAINTS.md`). */
export const APP_STORAGE_PREFIX = 'antifragile.';

// Multi-line signature: the UI-literal guard works per line and mistakes `>(...)<` for JSX.
async function step(
  name: DeleteAllDataStep,
  action: () => Promise<unknown>,
): Promise<void> {
  try {
    await action();
  } catch {
    if (__DEV__) {
      // Only the step: never the original error nor content.
      console.warn(`[privacy] delete all data failed at ${name}`);
    }
    throw new DeleteAllDataError(name);
  }
}

async function removeAppStorageKeys(): Promise<void> {
  // Again, for a request started during the earlier steps: its token must not be written after this point.
  advanceStorageGeneration();
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(APP_STORAGE_PREFIX));
  if (keys.length > 0) {
    await AsyncStorage.multiRemove(keys);
  }
}

/**
 * Deletes everything the app stores on the device and returns it to the first-launch state.
 * Order (D6): 1) `antifragile.db` (sensitive content first; if it fails, nothing else changes),
 * 2) the export directory in the app cache (`local-data-export`, D6: the last export file),
 * 3) scheduled notifications, 4) `antifragile.*` AsyncStorage keys, 5) in-memory state
 * (system language and disclaimer not accepted: the layout guard leads to `/onboarding`). The LLM
 * crisis flags live in `antifragile.db` (`llm_crisis_flag`, v6, `persist-llm-crisis-flag`), so step 1
 * deletes them with the file. Before step 1 it invalidates the LLM requests still waiting for an
 * installation token: they write no token and send no Dilemma, even if a step fails. Stops at the first failure with `DeleteAllDataError`; retrying is idempotent.
 */
export async function deleteAllData(): Promise<void> {
  advanceStorageGeneration();
  await step('database', wipeDatabase);
  await step('exports', () => getExportSink().clear());
  await step('notifications', () => getNotificationScheduler().cancelAll());
  await step('storage', removeAppStorageKeys);
  // These never throw: language and disclaimer re-read the already empty storage. The acceptance is cleared last.
  await restoreLanguagePreference();
  await restoreDisclaimerAcceptance();
}
