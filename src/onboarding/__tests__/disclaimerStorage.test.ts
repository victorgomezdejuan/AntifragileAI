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

describe('aceptación del aviso: parseo', () => {
  it('la clave lleva el prefijo antifragile. y la versión vigente es 1', () => {
    expect(DISCLAIMER_ACCEPTANCE_KEY).toBe('antifragile.disclaimerAcceptance');
    expect(DISCLAIMER_VERSION).toBe(1);
  });

  it.each([
    ['ausente', null],
    ['"true"', 'true'],
    ['JSON roto', '{roto'],
    ['número suelto', '1'],
    ['null JSON', 'null'],
    ['versión antigua 0', '{"version":0,"acceptedAt":1}'],
    ['versión como cadena', '{"version":"1","acceptedAt":1}'],
    ['versión no entera', '{"version":1.5,"acceptedAt":1}'],
    ['solo acceptedAt', '{"acceptedAt":1795428000000}'],
  ])('%s -> no aceptado', (_name, raw) => {
    expect(isAcceptanceCurrent(parseDisclaimerAcceptance(raw))).toBe(false);
  });

  it.each([
    ['{"version":1}', { version: 1, acceptedAt: null }],
    ['{"version":1,"acceptedAt":1795428000000}', { version: 1, acceptedAt: 1795428000000 }],
    ['{"version":2,"acceptedAt":5}', { version: 2, acceptedAt: 5 }],
  ])('%s -> aceptado', (raw, parsed) => {
    expect(parseDisclaimerAcceptance(raw)).toEqual(parsed);
    expect(isAcceptanceCurrent(parseDisclaimerAcceptance(raw))).toBe(true);
  });
});

describe('aceptación del aviso: AsyncStorage', () => {
  it('saveDisclaimerAcceptance escribe la versión vigente y la fecha dada', async () => {
    await expect(saveDisclaimerAcceptance(1795428000000)).resolves.toBe(true);
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).toBe('{"version":1,"acceptedAt":1795428000000}');
    expect(await loadDisclaimerAcceptance()).toEqual({ version: 1, acceptedAt: 1795428000000 });
  });

  it('sin valor guardado -> null', async () => {
    expect(await loadDisclaimerAcceptance()).toBeNull();
  });

  it('si getItem lanza -> null, sin lanzar', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk'));
    await expect(loadDisclaimerAcceptance()).resolves.toBeNull();
  });

  it('si setItem lanza -> false, sin lanzar', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
    await expect(saveDisclaimerAcceptance(1)).resolves.toBe(false);
  });
});
