import AsyncStorage from '@react-native-async-storage/async-storage';

import { isLanguagePreference, type LanguagePreference } from './language';

/**
 * Clave de la preferencia de idioma en AsyncStorage (valores `es`/`en`; ausente = `system`).
 * Debe borrarla `delete-all-data`.
 */
export const LANGUAGE_PREFERENCE_KEY = 'antifragile.languagePreference';

/** Lee la preferencia guardada. Valor ausente, inválido o error de lectura -> `system`. */
export async function loadLanguagePreference(): Promise<LanguagePreference> {
  try {
    const value = await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY);
    return isLanguagePreference(value) ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Guarda la preferencia (`system` borra la clave). Devuelve `false` si falla, sin lanzar. */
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
