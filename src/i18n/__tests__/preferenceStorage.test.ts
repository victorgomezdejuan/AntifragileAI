import AsyncStorage from '@react-native-async-storage/async-storage';

import { LANGUAGE_PREFERENCE_KEY, loadLanguagePreference, saveLanguagePreference } from '../preferenceStorage';

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});

describe('preferencia de idioma en AsyncStorage', () => {
  it('sin valor guardado -> system', async () => {
    expect(await loadLanguagePreference()).toBe('system');
  });

  it.each(['es', 'en'] as const)('roundtrip de %s con la clave documentada', async (pref) => {
    expect(await saveLanguagePreference(pref)).toBe(true);
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe(pref);
    expect(await loadLanguagePreference()).toBe(pref);
  });

  it('usa la clave antifragile.languagePreference', () => {
    expect(LANGUAGE_PREFERENCE_KEY).toBe('antifragile.languagePreference');
  });

  it('guardar system borra la clave', async () => {
    await saveLanguagePreference('en');
    expect(await saveLanguagePreference('system')).toBe(true);
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBeNull();
    expect(await loadLanguagePreference()).toBe('system');
  });

  it('valor inválido -> system', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'fr');
    expect(await loadLanguagePreference()).toBe('system');
  });

  it('error de lectura -> system, sin lanzar', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await expect(loadLanguagePreference()).resolves.toBe('system');
  });

  it('error de escritura -> false, sin lanzar', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk'));
    await expect(saveLanguagePreference('en')).resolves.toBe(false);
  });
});
