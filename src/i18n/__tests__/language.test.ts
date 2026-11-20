import {
  isLanguagePreference,
  resolveLanguage,
  resolveSystemLanguage,
  type SystemLocale,
} from '../language';

const locales = (...codes: (string | null)[]): SystemLocale[] => codes.map((languageCode) => ({ languageCode }));

describe('resolveSystemLanguage', () => {
  it.each([
    [['es'], 'es'],
    [['en'], 'en'],
    [['ES'], 'es'],
    [['fr'], 'en'],
    [[], 'en'],
    [[null], 'en'],
    [['ca', 'es'], 'es'],
    [['de', 'en', 'es'], 'en'],
    [['fr', 'en'], 'en'],
    [[null, 'es'], 'es'],
  ] as [(string | null)[], string][])('locales %j -> %s', (codes, expected) => {
    expect(resolveSystemLanguage(locales(...codes))).toBe(expected);
  });
});

describe('resolveLanguage', () => {
  it('la preferencia fijada manda sobre el sistema', () => {
    expect(resolveLanguage('en', locales('es'))).toBe('en');
    expect(resolveLanguage('es', locales('en'))).toBe('es');
  });

  it('system resuelve con los locales del sistema', () => {
    expect(resolveLanguage('system', locales('es'))).toBe('es');
    expect(resolveLanguage('system', locales('fr'))).toBe('en');
  });
});

describe('isLanguagePreference', () => {
  it.each(['system', 'es', 'en'])('acepta %s', (value) => {
    expect(isLanguagePreference(value)).toBe(true);
  });

  it.each(['fr', 'ES', '', null, undefined, 1])('rechaza %p', (value) => {
    expect(isLanguagePreference(value)).toBe(false);
  });
});
