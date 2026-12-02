// Escenario 7: el splash espera a la base local y, si falla, se muestra la pantalla de error.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { resetDatabaseForTests, type SqlDatabase } from '@/db';
import { openExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { saveDisclaimerAcceptance } from '@/onboarding';

type Locales = ReturnType<typeof getLocales>;
const systemLocale = (languageTag: string) =>
  [{ languageTag, languageCode: languageTag.split('-')[0] }] as unknown as Locales;

const tabs = () => screen.queryAllByRole('button', { name: /, tab, \d of 4$/ });

beforeEach(async () => {
  resetDatabaseForTests();
  jest.mocked(openExpoSqliteDatabase).mockClear();
  await AsyncStorage.clear();
  // Aviso ya aceptado: estas pruebas son del arranque con base local, no del onboarding.
  await saveDisclaimerAcceptance(0);
  jest.mocked(getLocales).mockReturnValue(systemLocale('es-ES'));
  await i18n.changeLanguage('es');
});

describe('arranque con base local', () => {
  it('la primera pantalla aparece solo cuando initDatabase() termina, con el esquema migrado', async () => {
    let release: (db: SqlDatabase) => void = () => undefined;
    const pending = new Promise<SqlDatabase>((resolve) => {
      release = resolve;
    });
    jest.mocked(openExpoSqliteDatabase).mockReturnValueOnce(pending);

    await renderRouter('./app', { initialUrl: '/' });
    expect(tabs()).toHaveLength(0);
    expect(screen.queryByTestId('startup-error-screen')).toBeNull();

    const db = await createNodeSqliteDatabase(':memory:');
    await act(async () => release(db));

    await waitFor(() => expect(tabs()).toHaveLength(4));
    expect(await db.getFirst('PRAGMA user_version')).toEqual({ user_version: 2 });
    expect(openExpoSqliteDatabase).toHaveBeenCalledTimes(1);
  });

  it('si la base no se puede abrir muestra el error en español y no las pestañas', async () => {
    jest.mocked(openExpoSqliteDatabase).mockRejectedValueOnce(new Error('disk I/O error'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('No se pudieron abrir tus datos')).toBeTruthy();
    expect(screen.getByTestId('startup-error-screen')).toBeTruthy();
    expect(tabs()).toHaveLength(0);
    warn.mockRestore();
  });

  it('con idioma inglés el error se muestra en inglés', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    jest.mocked(openExpoSqliteDatabase).mockRejectedValueOnce(new Error('disk I/O error'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('Your data could not be opened')).toBeTruthy();
    expect(screen.queryByText('No se pudieron abrir tus datos')).toBeNull();
    expect(tabs()).toHaveLength(0);
    warn.mockRestore();
  });

  it('si la migración falla (base de una versión futura) también muestra el error', async () => {
    const future = await createNodeSqliteDatabase(':memory:');
    await future.exec('PRAGMA user_version = 99');
    jest.mocked(openExpoSqliteDatabase).mockResolvedValueOnce(future);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('No se pudieron abrir tus datos')).toBeTruthy();
    expect(tabs()).toHaveLength(0);
    warn.mockRestore();
  });
});
