// Deletion of all local data (`delete-all-data`). No React.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { wipeDatabase } from '@/db';
import { restoreLanguagePreference } from '@/i18n';
import { getNotificationScheduler } from '@/notifications';
import { restoreDisclaimerAcceptance } from '@/onboarding';
import { clearLlmCrisisFlags } from '@/safety';

import { DeleteAllDataError, type DeleteAllDataStep } from './errors';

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
  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(APP_STORAGE_PREFIX));
  if (keys.length > 0) {
    await AsyncStorage.multiRemove(keys);
  }
}

/**
 * Deletes everything the app stores on the device and returns it to the first-launch state.
 * Order (D6): 1) `antifragile.db` (sensitive content first; if it fails, nothing else changes),
 * 2) scheduled notifications, 3) `antifragile.*` AsyncStorage keys, 4) in-memory state
 * (the session's LLM crisis flags, system language and disclaimer not accepted: the layout guard
 * leads to `/onboarding`). Stops at the first failure with `DeleteAllDataError`; retrying is idempotent.
 */
export async function deleteAllData(): Promise<void> {
  await step('database', wipeDatabase);
  await step('notifications', () => getNotificationScheduler().cancelAll());
  await step('storage', removeAppStorageKeys);
  // These never throw. LLM crisis flags live only in memory (`crisis-signal-interruption`, D4); language
  // and disclaimer re-read the already empty storage. The acceptance is cleared last.
  clearLlmCrisisFlags();
  await restoreLanguagePreference();
  await restoreDisclaimerAcceptance();
}
