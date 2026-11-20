// Configuración de i18next y estado de la preferencia de idioma.
//
// La preferencia vive en este módulo (store mínimo + `useSyncExternalStore`), sin Provider.
// El idioma efectivo lo propaga `react-i18next`: los componentes con `useTranslation()`
// se re-renderizan al cambiar el idioma, sin reiniciar la app.
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { useSyncExternalStore } from 'react';
import { initReactI18next } from 'react-i18next';

import { FALLBACK_LANGUAGE, resolveLanguage, resolveSystemLanguage, SUPPORTED_LANGUAGES, type LanguagePreference } from './language';
import { en } from './locales/en';
import { es } from './locales/es';
import { loadLanguagePreference, saveLanguagePreference } from './preferenceStorage';

export type { LanguagePreference, SupportedLanguage } from './language';

// Instancia propia (no el singleton por defecto) registrada en react-i18next.
const i18n = createInstance();

// Init síncrono (`initAsync: false` + recursos inline): `t()` es usable nada más importar.
i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: resolveSystemLanguage(getLocales()),
  fallbackLng: FALLBACK_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  initAsync: false,
  interpolation: { escapeValue: false },
});

let currentPreference: LanguagePreference = 'system';
const listeners = new Set<() => void>();

async function setPreference(preference: LanguagePreference): Promise<void> {
  currentPreference = preference;
  listeners.forEach((listener) => listener());
  await i18n.changeLanguage(resolveLanguage(preference, getLocales()));
}

/** Lee la preferencia guardada y la aplica (al arrancar). Nunca lanza. */
export async function restoreLanguagePreference(): Promise<LanguagePreference> {
  const preference = await loadLanguagePreference();
  await setPreference(preference);
  return preference;
}

/**
 * Cambia el idioma al momento y persiste la preferencia. Si la escritura falla,
 * el idioma cambia igualmente en la sesión.
 */
export async function applyLanguagePreference(preference: LanguagePreference): Promise<void> {
  await setPreference(preference);
  await saveLanguagePreference(preference);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => currentPreference;

/** Preferencia actual y setter (cambia idioma y persiste). */
export function useLanguagePreference() {
  const preference = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return { preference, setPreference: applyLanguagePreference } as const;
}

export { i18n };
