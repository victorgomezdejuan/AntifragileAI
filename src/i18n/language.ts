// Resolución del idioma de la UI. TypeScript puro: sin React ni Expo.

export const SUPPORTED_LANGUAGES = ['es', 'en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** Preferencia del usuario: seguir al sistema o fijar un idioma. */
export type LanguagePreference = 'system' | SupportedLanguage;

/** Idioma usado cuando el sistema no declara ninguno soportado. */
export const FALLBACK_LANGUAGE: SupportedLanguage = 'en';

/** Forma mínima de `Locale` de `expo-localization` que se necesita aquí. */
export type SystemLocale = { languageCode: string | null };

function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || isSupportedLanguage(value);
}

/**
 * Primer idioma soportado de la lista ordenada de preferencias del sistema
 * (por `languageCode`, ignorando región). Si no hay ninguno, `en`.
 */
export function resolveSystemLanguage(locales: readonly SystemLocale[]): SupportedLanguage {
  for (const locale of locales) {
    const code = locale.languageCode?.toLowerCase();
    if (isSupportedLanguage(code)) return code;
  }
  return FALLBACK_LANGUAGE;
}

/** Idioma efectivo: la preferencia fijada manda; `system` resuelve con los locales. */
export function resolveLanguage(
  preference: LanguagePreference,
  locales: readonly SystemLocale[],
): SupportedLanguage {
  return preference === 'system' ? resolveSystemLanguage(locales) : preference;
}
