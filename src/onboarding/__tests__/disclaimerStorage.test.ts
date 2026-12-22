import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DISCLAIMER_ACCEPTANCE_KEY,
  DISCLAIMER_VERSION,
  isAcceptanceCurrent,
  loadDisclaimerAcceptance,
  parseDisclaimerAcceptance,
  saveDisclaimerAcceptance,
} from '../disclaimerStorage';

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});

describe('disclaimer acceptance: parsing', () => {
  it('the key has the antifragile. prefix and the current version is 2', () => {
    expect(DISCLAIMER_ACCEPTANCE_KEY).toBe('antifragile.disclaimerAcceptance');
    expect(DISCLAIMER_VERSION).toBe(2);
  });

  it.each([
    ['missing', null],
    ['"true"', 'true'],
    ['broken JSON', '{broken'],
    ['bare number', '1'],
    ['null JSON', 'null'],
    ['old version 0', '{"version":0,"acceptedAt":1}'],
    ['previous version 1', '{"version":1,"acceptedAt":1795428000000}'],
    ['version as string', '{"version":"2","acceptedAt":1}'],
    ['non-integer version', '{"version":2.5,"acceptedAt":1}'],
    ['only acceptedAt', '{"acceptedAt":1795428000000}'],
  ])('%s -> not accepted', (_name, raw) => {
    expect(isAcceptanceCurrent(parseDisclaimerAcceptance(raw))).toBe(false);
  });

  it.each([
    ['{"version":2}', { version: 2, acceptedAt: null }],
    ['{"version":2,"acceptedAt":1795428000000}', { version: 2, acceptedAt: 1795428000000 }],
    ['{"version":3,"acceptedAt":5}', { version: 3, acceptedAt: 5 }],
  ])('%s -> accepted', (raw, parsed) => {
    expect(parseDisclaimerAcceptance(raw)).toEqual(parsed);
    expect(isAcceptanceCurrent(parseDisclaimerAcceptance(raw))).toBe(true);
  });
});

describe('disclaimer acceptance: AsyncStorage', () => {
  it('saveDisclaimerAcceptance writes the current version and the given date', async () => {
    await expect(saveDisclaimerAcceptance(1795428000000)).resolves.toBe(true);
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).toBe('{"version":2,"acceptedAt":1795428000000}');
    expect(await loadDisclaimerAcceptance()).toEqual({ version: 2, acceptedAt: 1795428000000 });
  });

  it('no stored value -> null', async () => {
    expect(await loadDisclaimerAcceptance()).toBeNull();
  });

  it('if getItem throws -> null, without throwing', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk'));
    await expect(loadDisclaimerAcceptance()).resolves.toBeNull();
  });

  it('if setItem throws -> false, without throwing', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
    await expect(saveDisclaimerAcceptance(1)).resolves.toBe(false);
  });
});
