// Scenario 7: the splash waits for the local database and, if it fails, the error screen is shown.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { resetDatabaseForTests, type SqlDatabase } from '@/db';
import { openExpoSqliteDatabase } from '@/db/expoSqliteDatabase';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';
import { allTabs } from '@/navigation/testing/tabs';

type Locales = ReturnType<typeof getLocales>;
const systemLocale = (languageTag: string) =>
  [{ languageTag, languageCode: languageTag.split('-')[0] }] as unknown as Locales;


beforeEach(async () => {
  resetDatabaseForTests();
  jest.mocked(openExpoSqliteDatabase).mockClear();
  await AsyncStorage.clear();
  // Disclaimer already accepted: these tests are about startup with the local database, not the onboarding.
  await saveDisclaimerAcceptance(0);
  jest.mocked(getLocales).mockReturnValue(systemLocale('es-ES'));
  await i18n.changeLanguage('es');
});

describe('startup with local database', () => {
  it('the first screen appears only when initDatabase() finishes, with the schema migrated', async () => {
    let release: (db: SqlDatabase) => void = () => undefined;
    const pending = new Promise<SqlDatabase>((resolve) => {
      release = resolve;
    });
    jest.mocked(openExpoSqliteDatabase).mockReturnValueOnce(pending);

    await renderRouter('./app', { initialUrl: '/' });
    expect(allTabs()).toHaveLength(0);
    expect(screen.queryByTestId('startup-error-screen')).toBeNull();

    const db = await createNodeSqliteDatabase(':memory:');
    await act(async () => release(db));

    await waitFor(() => expect(allTabs()).toHaveLength(4));
    expect(await db.getFirst('PRAGMA user_version')).toEqual({ user_version: 12 });
    expect(openExpoSqliteDatabase).toHaveBeenCalledTimes(1);
  });

  it('if the database cannot be opened it shows the error in Spanish and not the tabs', async () => {
    jest.mocked(openExpoSqliteDatabase).mockRejectedValueOnce(new Error('disk I/O error'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('No se pudieron abrir tus datos')).toBeTruthy();
    expect(screen.getByTestId('startup-error-screen')).toBeTruthy();
    expect(allTabs()).toHaveLength(0);
    warn.mockRestore();
  });

  it('with English as the language the error is shown in English', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    jest.mocked(openExpoSqliteDatabase).mockRejectedValueOnce(new Error('disk I/O error'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('Your data could not be opened')).toBeTruthy();
    expect(screen.queryByText('No se pudieron abrir tus datos')).toBeNull();
    expect(allTabs()).toHaveLength(0);
    warn.mockRestore();
  });

  it('if the migration fails (database from a future version) it also shows the error', async () => {
    const future = await createNodeSqliteDatabase(':memory:');
    await future.exec('PRAGMA user_version = 99');
    jest.mocked(openExpoSqliteDatabase).mockResolvedValueOnce(future);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await renderRouter('./app', { initialUrl: '/' });

    expect(await screen.findByText('No se pudieron abrir tus datos')).toBeTruthy();
    expect(allTabs()).toHaveLength(0);
    warn.mockRestore();
  });
});
