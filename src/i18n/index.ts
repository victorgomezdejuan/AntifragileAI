// i18next configuration and language preference state.
//
// The preference lives in this module (minimal store + `useSyncExternalStore`), no Provider.
// The effective language is propagated by `react-i18next`: components using `useTranslation()`
// re-render when the language changes, without restarting the app.
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import { useSyncExternalStore } from 'react';
import { initReactI18next } from 'react-i18next';

import { FALLBACK_LANGUAGE, resolveLanguage, resolveSystemLanguage, SUPPORTED_LANGUAGES, type LanguagePreference } from './language';
import { en } from './locales/en';
import { es } from './locales/es';
import { loadLanguagePreference, saveLanguagePreference } from './preferenceStorage';

export type { LanguagePreference, SupportedLanguage } from './language';

// Own instance (not the default singleton) registered in react-i18next.
const i18n = createInstance();

// Synchronous init (`initAsync: false` + inline resources): `t()` is usable right after import.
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

/** Reads the stored preference and applies it (at startup). Never throws. */
export async function restoreLanguagePreference(): Promise<LanguagePreference> {
  const preference = await loadLanguagePreference();
  await setPreference(preference);
  return preference;
}

/**
 * Changes the language immediately and persists the preference. If the write fails,
 * the language still changes for the session.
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

/** Current preference and setter (changes the language and persists it). */
export function useLanguagePreference() {
  const preference = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return { preference, setPreference: applyLanguagePreference } as const;
}

export { i18n };
