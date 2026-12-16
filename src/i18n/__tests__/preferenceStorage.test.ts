import AsyncStorage from '@react-native-async-storage/async-storage';

import { LANGUAGE_PREFERENCE_KEY, loadLanguagePreference, saveLanguagePreference } from '../preferenceStorage';

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});

describe('language preference in AsyncStorage', () => {
  it('no stored value -> system', async () => {
    expect(await loadLanguagePreference()).toBe('system');
  });

  it.each(['es', 'en'] as const)('roundtrip of %s with the documented key', async (pref) => {
    expect(await saveLanguagePreference(pref)).toBe(true);
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe(pref);
    expect(await loadLanguagePreference()).toBe(pref);
  });

  it('uses the antifragile.languagePreference key', () => {
    expect(LANGUAGE_PREFERENCE_KEY).toBe('antifragile.languagePreference');
  });

  it('saving system removes the key', async () => {
    await saveLanguagePreference('en');
    expect(await saveLanguagePreference('system')).toBe(true);
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBeNull();
    expect(await loadLanguagePreference()).toBe('system');
  });

  it('invalid value -> system', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'fr');
    expect(await loadLanguagePreference()).toBe('system');
  });

  it('read error -> system, without throwing', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await expect(loadLanguagePreference()).resolves.toBe('system');
  });

  it('write error -> false, without throwing', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk'));
    await expect(saveLanguagePreference('en')).resolves.toBe(false);
  });
});
