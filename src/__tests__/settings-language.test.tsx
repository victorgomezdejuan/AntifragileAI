import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { expectAccessibleControls } from '@/components/testing/accessibilityAudit';
import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';
import { tabButton } from '@/navigation/testing/tabs';

type Locales = ReturnType<typeof getLocales>;
const systemLocale = (languageTag: string) =>
  [{ languageTag, languageCode: languageTag.split('-')[0] }] as unknown as Locales;

const option = (name: string) => screen.getByRole('radio', { name });
// The native Stack header (react-native-screens) does not render a <Text>: titles go as the `title`
// prop of the Stack screens in the rendered tree.
const stackTitles = () => [...JSON.stringify(screen.toJSON()).matchAll(/"title":"([^"]*)"/g)].map((m) => m[1]);

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  // Disclaimer already accepted: these tests are about Settings, not the onboarding.
  await saveDisclaimerAcceptance(0);
  jest.mocked(getLocales).mockReturnValue(systemLocale('es-ES'));
  await i18n.changeLanguage('es');
});

describe('Settings: language', () => {
  it('switches to English without restarting and persists it (scenario 3)', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    ['Dilemas', 'Activas', 'Revisión', 'Calibración'].forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, ${i + 1} de 4` })).toBeTruthy();
    });
    expect(tabButton('Activas')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Ajustes' }));
    expect(screen).toHavePathname('/settings');
    expect(stackTitles()).toContain('Ajustes');
    expect(screen.getByText('Idioma')).toBeTruthy();
    expect(option('Idioma del sistema')).toBeChecked();
    expectAccessibleControls();

    await fireEvent.press(option('English'));

    expect(option('English')).toBeChecked();
    expect(option('System language')).not.toBeChecked();
    expect(option('Español')).not.toBeChecked();
    expect(screen.getByText('Language')).toBeTruthy();
    expect(stackTitles()).toContain('Settings');
    expect(stackTitles()).not.toContain('Ajustes');
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe('en');

    // On return, the bar and the card are already in English (same tree, no reload).
    await act(() => router.back());
    expect(screen).toHavePathname('/');
    ['Intake', 'Active', 'Review', 'Calibration'].forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, ${i + 1} of 4` })).toBeTruthy();
    });
    // dilemma-draft-capture: Intake is no longer a placeholder; its own card is shown in English.
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Drafts' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
  });

  it('a saved preference overrides the system at startup (scenario 4)', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/' });

    expect(tabButton('Active')).toBeTruthy();
    // dilemma-draft-capture: instead of the placeholder chip, the Intake list of Drafts.
    expect(await screen.findByText('You have no drafts yet. Raise your first Dilemma.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
  });

  it('"Idioma del sistema" deletes the key and returns to the system language (scenario 4)', async () => {
    await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
    await renderRouter('./app', { initialUrl: '/settings' });
    expect(option('English')).toBeChecked();

    await fireEvent.press(option('System language'));

    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBeNull();
    expect(option('Idioma del sistema')).toBeChecked();
    expect(screen.getByText('Idioma')).toBeTruthy();
  });

  it.each([
    ['invalid value "fr"', async () => AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'fr')],
    [
      'read error',
      async () => {
        // Only the language read fails: the seeded disclaimer acceptance stays readable.
        const getItem = AsyncStorage.getItem.bind(AsyncStorage);
        jest
          .spyOn(AsyncStorage, 'getItem')
          .mockImplementation((key, ...rest) => (key === LANGUAGE_PREFERENCE_KEY ? Promise.reject(new Error('disk')) : getItem(key, ...rest)));
      },
    ],
  ])('%s -> system preference, starts without error (scenario 5)', async (_name, arrange) => {
    await arrange();
    await renderRouter('./app', { initialUrl: '/settings' });

    expect(option('Idioma del sistema')).toBeChecked();
    expect(screen.queryByText(/error/i)).toBeNull();
  });

  it('if the write fails the language still changes for the session (scenario 5)', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
    await renderRouter('./app', { initialUrl: '/settings' });

    await fireEvent.press(option('English'));

    expect(option('English')).toBeChecked();
    expect(screen.getByText('Language')).toBeTruthy();
  });
});

