import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  getOrCreateInstallationToken,
  INSTALLATION_TOKEN_KEY,
  INSTALLATION_TOKEN_PATTERN,
  randomInstallationToken,
} from '@/llm';

const TOKEN_A = 'install_token_AAAAAAAAAAAAAAAA_0001';
const TOKEN_B = 'install_token_BBBBBBBBBBBBBBBB_0002';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('anonymous installation token', () => {
  it('is stored with the antifragile. prefix (deleteAllData erases it)', () => {
    expect(INSTALLATION_TOKEN_KEY).toBe('antifragile.installationToken');
  });

  it('the default generator produces valid, distinct tokens (expo-crypto)', () => {
    const first = randomInstallationToken();
    const second = randomInstallationToken();
    expect(first).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(second).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(first).not.toBe(second);
  });

  it('the first call generates and stores; the next one reuses the stored one', async () => {
    const generate = jest.fn().mockReturnValueOnce(TOKEN_A).mockReturnValueOnce(TOKEN_B);
    await expect(getOrCreateInstallationToken(generate)).resolves.toBe(TOKEN_A);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(TOKEN_A);
    await expect(getOrCreateInstallationToken(generate)).resolves.toBe(TOKEN_A);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('an invalid stored value is regenerated', async () => {
    await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, 'corto');
    await expect(getOrCreateInstallationToken(() => TOKEN_B)).resolves.toBe(TOKEN_B);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(TOKEN_B);
  });

  it('no in-memory cache: after deleting the key a new one is generated', async () => {
    await getOrCreateInstallationToken(() => TOKEN_A);
    await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
    await expect(getOrCreateInstallationToken(() => TOKEN_B)).resolves.toBe(TOKEN_B);
  });

  it('a generator that produces an invalid value throws and stores nothing', async () => {
    await expect(getOrCreateInstallationToken(() => 'no valido!')).rejects.toThrow();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });
});
