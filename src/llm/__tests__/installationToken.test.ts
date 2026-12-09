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

describe('token anónimo de instalación', () => {
  it('se guarda con el prefijo antifragile. (lo borra deleteAllData)', () => {
    expect(INSTALLATION_TOKEN_KEY).toBe('antifragile.installationToken');
  });

  it('el generador por defecto produce tokens válidos y distintos (expo-crypto)', () => {
    const first = randomInstallationToken();
    const second = randomInstallationToken();
    expect(first).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(second).toMatch(INSTALLATION_TOKEN_PATTERN);
    expect(first).not.toBe(second);
  });

  it('la primera llamada genera y guarda; la siguiente reutiliza el guardado', async () => {
    const generate = jest.fn().mockReturnValueOnce(TOKEN_A).mockReturnValueOnce(TOKEN_B);
    await expect(getOrCreateInstallationToken(generate)).resolves.toBe(TOKEN_A);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(TOKEN_A);
    await expect(getOrCreateInstallationToken(generate)).resolves.toBe(TOKEN_A);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('un valor guardado inválido se regenera', async () => {
    await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, 'corto');
    await expect(getOrCreateInstallationToken(() => TOKEN_B)).resolves.toBe(TOKEN_B);
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBe(TOKEN_B);
  });

  it('sin caché en memoria: tras borrar la clave se genera otro', async () => {
    await getOrCreateInstallationToken(() => TOKEN_A);
    await AsyncStorage.removeItem(INSTALLATION_TOKEN_KEY);
    await expect(getOrCreateInstallationToken(() => TOKEN_B)).resolves.toBe(TOKEN_B);
  });

  it('un generador que produce un valor inválido lanza y no guarda nada', async () => {
    await expect(getOrCreateInstallationToken(() => 'no valido!')).rejects.toThrow();
    expect(await AsyncStorage.getItem(INSTALLATION_TOKEN_KEY)).toBeNull();
  });
});
