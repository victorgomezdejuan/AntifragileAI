// Onboarding with disclaimer: the root layout guard (Stack.Protected) blocks the app until accepted.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { expectAccessibleControls } from '@/components/testing/accessibilityAudit';
import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { systemClock } from '@/lib/clock';
import { DISCLAIMER_ACCEPTANCE_KEY, saveDisclaimerAcceptance } from '@/onboarding';
import '@/navigation/testing/preloadRoutes';
import { anyTab, tabButton } from '@/navigation/testing/tabs';

type Locales = ReturnType<typeof getLocales>;
const systemLocale = (languageTag: string) =>
  [{ languageTag, languageCode: languageTag.split('-')[0] }] as unknown as Locales;

const ES_SECTIONS = ['Qué hace', 'Qué no hace', 'Tus datos', 'Si estás en crisis'];
const EN_SECTIONS = ['What it does', "What it doesn't do", 'Your data', 'If you are in crisis'];

const acceptButton = () => screen.queryByRole('button', { name: 'Entiendo y acepto' });

function expectOnboardingEs() {
  expect(screen).toHavePathname('/onboarding');
  expect(screen.getByRole('header', { name: 'Antes de empezar' })).toBeTruthy();
  ES_SECTIONS.forEach((title) => expect(screen.getByRole('header', { name: title })).toBeTruthy());
  expect(screen.getByTestId('language-selector')).toBeTruthy();
  expect(acceptButton()).toBeTruthy();
  // Negative: nothing of the app behind the disclaimer.
  expect(anyTab()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Ajustes' })).toBeNull();
  expect(screen.queryByTestId('disclaimer-screen')).toBeNull();
  expectAccessibleControls();
}

// The official AsyncStorage mock already defines `getItem`/`setItem` as `jest.fn`: `jest.spyOn` reuses
// that same function and `restoreAllMocks` does not undo `mockRejectedValue`. They are restored by hand.
const realGetItem = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
const realSetItem = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;

beforeEach(async () => {
  jest.restoreAllMocks();
  jest.mocked(AsyncStorage.getItem).mockImplementation(realGetItem);
  jest.mocked(AsyncStorage.setItem).mockImplementation(realSetItem);
  await AsyncStorage.clear();
  jest.mocked(getLocales).mockReturnValue(systemLocale('es-ES'));
  await i18n.changeLanguage('es');
});

describe('onboarding with disclaimer', () => {
  it('first launch: shows the onboarding and blocks the tabs (scenario 1)', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    expectOnboardingEs();
    expect(screen.getByRole('button', { name: 'Entiendo y acepto' }).props.accessibilityHint).toBe(
      'Guarda tu aceptación y abre la app',
    );
  });

  it.each(['/active', '/settings', '/disclaimer', '/calibration'])(
    'deep link %s without accepting -> onboarding (scenario 2)',
    async (initialUrl) => {
      await renderRouter('./app', { initialUrl });
      expectOnboardingEs();
    },
  );

  it('accepting opens the tabs and saves version + Clock date (scenario 3)', async () => {
    jest.spyOn(systemClock, 'now').mockReturnValue(new Date('2026-11-23T10:00:00Z'));
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByTestId('onboarding-accept'));

    expect(screen).toHavePathname('/');
    expect(tabButton('Dilemas')).toBeSelected();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).toBe('{"version":2,"acceptedAt":1795428000000}');
  });

  it('with a saved acceptance it starts on the tabs, without onboarding (scenario 4)', async () => {
    await AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{"version":2}');
    await renderRouter('./app', { initialUrl: '/' });

    expect(screen).toHavePathname('/');
    expect(tabButton('Dilemas')).toBeSelected();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
    expect(acceptButton()).toBeNull();
  });

  it('a version 1 acceptance shows the notice again, naming the AI service, until it is accepted', async () => {
    await AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{"version":1,"acceptedAt":1795428000000}');
    await renderRouter('./app', { initialUrl: '/active' });
    expectOnboardingEs();
    expect(screen.getByText(/DevExpert Inference/)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('onboarding-accept'));
    expect(screen).toHavePathname('/');
    expect(JSON.parse((await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY))!).version).toBe(2);
  });

  it('with a saved acceptance, /onboarding redirects to the tabs', async () => {
    await saveDisclaimerAcceptance(1);
    await renderRouter('./app', { initialUrl: '/onboarding' });

    expect(screen).toHavePathname('/');
    expect(acceptButton()).toBeNull();
  });

  it.each([
    ['old version', async () => AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{"version":0,"acceptedAt":1}')],
    ['"true"', async () => AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, 'true')],
    ['broken JSON', async () => AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{broken')],
    ['getItem throws', async () => void jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk'))],
  ])('%s -> the onboarding is shown again (scenario 5)', async (_name, arrange) => {
    await arrange();
    await renderRouter('./app', { initialUrl: '/' });
    expectOnboardingEs();
  });

  it('en-US system: onboarding in English (scenario 6)', async () => {
    jest.mocked(getLocales).mockReturnValue(systemLocale('en-US'));
    await renderRouter('./app', { initialUrl: '/' });

    expect(screen.getByRole('header', { name: 'Before you start' })).toBeTruthy();
    EN_SECTIONS.forEach((title) => expect(screen.getByRole('header', { name: title })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'I understand and accept' })).toBeTruthy();
    expect(anyTab()).toBeNull();
  });

  it('choosing English in the onboarding translates without reloading and persists (scenario 6)', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    expect(screen).toHavePathname('/onboarding');
    expect(screen.getByRole('header', { name: 'Before you start' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I understand and accept' })).toBeTruthy();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe('en');
  });

  it('Ajustes -> Aviso y privacidad shows the disclaimer without an accept button (scenario 7)', async () => {
    await saveDisclaimerAcceptance(1);
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByRole('button', { name: 'Ajustes' }));
    await fireEvent.press(screen.getByRole('link', { name: 'Aviso y privacidad' }));

    expect(screen).toHavePathname('/disclaimer');
    expect(screen.getByTestId('disclaimer-screen')).toBeTruthy();
    ES_SECTIONS.forEach((title) => expect(screen.getByRole('header', { name: title })).toBeTruthy());
    expect(acceptButton()).toBeNull();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
  });

  it('if the write fails it enters for this session and asks again on remount (scenario 8)', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByTestId('onboarding-accept'));

    expect(screen).toHavePathname('/');
    expect(tabButton('Dilemas')).toBeSelected();
    expect(warn).toHaveBeenCalledWith('[onboarding] disclaimer acceptance not saved');
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).toBeNull();

    screen.unmount();
    await renderRouter('./app', { initialUrl: '/' });
    // On remount, the layout again waits to read the acceptance before rendering.
    await screen.findByText('Antes de empezar');
    expectOnboardingEs();
  });
});
