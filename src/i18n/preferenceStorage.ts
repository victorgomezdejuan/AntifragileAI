import AsyncStorage from '@react-native-async-storage/async-storage';

import { isLanguagePreference, type LanguagePreference } from './language';

/**
 * AsyncStorage key of the language preference (values `es`/`en`; absent = `system`).
 * `delete-all-data` must remove it.
 */
export const LANGUAGE_PREFERENCE_KEY = 'antifragile.languagePreference';

/** Reads the stored preference. Absent value, invalid value or read error -> `system`. */
export async function loadLanguagePreference(): Promise<LanguagePreference> {
  try {
    const value = await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY);
    return isLanguagePreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Saves the preference (`system` removes the key). Returns `false` on failure, without throwing. */
export async function saveLanguagePreference(preference: LanguagePreference): Promise<boolean> {
  try {
    if (preference === 'system') {
      await AsyncStorage.removeItem(LANGUAGE_PREFERENCE_KEY);
    } else {
      await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, preference);
    }
    return true;
  } catch {
    return false;
  }
}
