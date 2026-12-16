import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { saveDisclaimerAcceptance } from '@/onboarding';

type Locales = ReturnType<typeof getLocales>;
const systemLocale = (languageTag: string) =>
  [{ languageTag, languageCode: languageTag.split('-')[0] }] as unknown as Locales;

const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });
const option = (name: string) => screen.getByRole('radio', { name });
// El header nativo del Stack (react-native-screens) no pinta un <Text>: los títulos van como prop
// `title` de las pantallas del Stack en el árbol renderizado.
const stackTitles = () => [...JSON.stringify(screen.toJSON()).matchAll(/"title":"([^"]*)"/g)].map((m) => m[1]);

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  // Aviso ya aceptado: estas pruebas son de Ajustes, no del onboarding.
  await saveDisclaimerAcceptance(0);
  jest.mocked(getLocales).mockReturnValue(systemLocale('es-ES'));
  await i18n.changeLanguage('es');
});

describe('Ajustes: idioma', () => {
  it('cambia a inglés sin reiniciar y lo persiste (escenario 3)', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    expect(tabButton('Activas')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Ajustes' }));
    expect(screen).toHavePathname('/settings');
    expect(stackTitles()).toContain('Ajustes');
    expect(screen.getByText('Idioma')).toBeTruthy();
    expect(option('Idioma del sistema')).toBeChecked();

    await fireEvent.press(option('English'));

    expect(option('English')).toBeChecked();
    expect(option('System language')).not.toBeChecked();
    expect(option('Español')).not.toBeChecked();
    expect(screen.getByText('Language')).toBeTruthy();
    expect(stackTitles()).toContain('Settings');
    expect(stackTitles()).not.toContain('Ajustes');
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe('en');

    // Al volver, la barra y la tarjeta ya están en inglés (mismo árbol, sin recargar).
    await act(() => router.back());
    expect(screen).toHavePathname('/');
    ['Intake', 'Active', 'Review', 'Calibration'].forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, tab, ${i + 1} of 4` })).toBeTruthy();
    });
    // dilemma-draft-capture: Intake ya no es marcador de posición; su tarjeta propia sale en inglés.
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Drafts' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('una preferencia guardada manda al arrancar sobre el sistema (escenario 4)', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/' });

    expect(tabButton('Active')).toBeTruthy();
    // dilemma-draft-capture: en lugar del chip del marcador de posición, la lista de Borradores de Intake.
    expect(await screen.findByText('You have no drafts yet. Raise your first Dilemma.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
  });

  it('"Idioma del sistema" borra la clave y vuelve al idioma del sistema (escenario 4)', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/settings' });
    expect(option('English')).toBeChecked();

    await fireEvent.press(option('System language'));

    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBeNull();
    expect(option('Idioma del sistema')).toBeChecked();
    expect(screen.getByText('Idioma')).toBeTruthy();
  });

  it.each([
    ['valor inválido "fr"', async () => AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'fr')],
    [
      'error de lectura',
      async () => {
        // Solo falla la lectura del idioma: la aceptación del aviso sembrada sigue legible.
        const getItem = AsyncStorage.getItem.bind(AsyncStorage);
        jest
          .spyOn(AsyncStorage, 'getItem')
          .mockImplementation((key, ...rest) => (key === LANGUAGE_PREFERENCE_KEY ? Promise.reject(new Error('disk')) : getItem(key, ...rest)));
      },
    ],
  ])('%s -> preferencia system, arranca sin error (escenario 5)', async (_name, arrange) => {
    await arrange();
    await renderRouter('./app', { initialUrl: '/settings' });

    expect(option('Idioma del sistema')).toBeChecked();
    expect(screen.queryByText(/error/i)).toBeNull();
  });

  it('si falla la escritura el idioma cambia igualmente en la sesión (escenario 5)', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
    await renderRouter('./app', { initialUrl: '/settings' });

    await fireEvent.press(option('English'));

    expect(option('English')).toBeChecked();
    expect(screen.getByText('Language')).toBeTruthy();
  });
});

