// Borrado de todos los datos locales (`delete-all-data`). Sin React.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { wipeDatabase } from '@/db';
import { restoreLanguagePreference } from '@/i18n';
import { getNotificationScheduler } from '@/notifications';
import { restoreDisclaimerAcceptance } from '@/onboarding';
import { clearLlmCrisisFlags } from '@/safety';

import { DeleteAllDataError, type DeleteAllDataStep } from './errors';

/** Prefijo de todas las claves de AsyncStorage de la app (ver `CONSTRAINTS.md`). */
export const APP_STORAGE_PREFIX = 'antifragile.';

// Firma en varias líneas: la guarda de literales de UI es por línea y confunde `>(...)<` con JSX.
async function step(
  name: DeleteAllDataStep,
  action: () => Promise<unknown>,
): Promise<void> {
  try {
    await action();
  } catch {
    if (__DEV__) {
      // Solo el paso: nunca el error original ni contenido.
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
 * Borra todo lo que la app guarda en el dispositivo y la devuelve al estado de primer arranque.
 * Orden (D6): 1) `antifragile.db` (contenido sensible primero; si falla, nada más cambia),
 * 2) notificaciones programadas, 3) claves `antifragile.*` de AsyncStorage, 4) estado en memoria
 * (flags de crisis del LLM de la sesión, idioma del sistema y aviso no aceptado: el guard del layout
 * lleva a `/onboarding`). Para en el primer fallo con `DeleteAllDataError`; reintentar es idempotente.
 */
export async function deleteAllData(): Promise<void> {
  await step('database', wipeDatabase);
  await step('notifications', () => getNotificationScheduler().cancelAll());
  await step('storage', removeAppStorageKeys);
  // Nunca lanzan. Flags de crisis del LLM solo en memoria (`crisis-signal-interruption`, D4); idioma
  // y aviso releen el almacenamiento ya vacío. La aceptación se borra la última.
  clearLlmCrisisFlags();
  await restoreLanguagePreference();
  await restoreDisclaimerAcceptance();
}
