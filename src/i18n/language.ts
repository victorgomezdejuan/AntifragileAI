// UI language resolution. Pure TypeScript: no React or Expo.

export const SUPPORTED_LANGUAGES = ['es', 'en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/** User preference: follow the system or fix a language. */
export type LanguagePreference = 'system' | SupportedLanguage;

/** Language used when the system declares no supported one. */
export const FALLBACK_LANGUAGE: SupportedLanguage = 'en';

/** Minimal shape of `expo-localization`'s `Locale` needed here. */
export type SystemLocale = { languageCode: string | null };

function isSupportedLanguage(value: unknown): value is SupportedLanguage {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === 'system' || isSupportedLanguage(value);
}

/**
 * First supported language in the system's ordered preference list
 * (by `languageCode`, ignoring region). If there is none, `en`.
 */
export function resolveSystemLanguage(locales: readonly SystemLocale[]): SupportedLanguage {
  for (const locale of locales) {
    const code = locale.languageCode?.toLowerCase();
    if (isSupportedLanguage(code)) return code;
  }
  return FALLBACK_LANGUAGE;
}

/** Effective language: a fixed preference wins; `system` resolves with the locales. */
export function resolveLanguage(
  preference: LanguagePreference,
  locales: readonly SystemLocale[],
): SupportedLanguage {
  return preference === 'system' ? resolveSystemLanguage(locales) : preference;
}
