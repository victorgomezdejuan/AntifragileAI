// Onboarding con aviso: el guard del layout raíz (Stack.Protected) bloquea la app hasta aceptar.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { systemClock } from '@/lib/clock';
import { DISCLAIMER_ACCEPTANCE_KEY, saveDisclaimerAcceptance } from '@/onboarding';

type Locales = ReturnType<typeof getLocales>;
const systemLocale = (languageTag: string) =>
  [{ languageTag, languageCode: languageTag.split('-')[0] }] as unknown as Locales;

const ES_SECTIONS = ['Qué hace', 'Qué no hace', 'Tus datos', 'Si estás en crisis'];
const EN_SECTIONS = ['What it does', "What it doesn't do", 'Your data', 'If you are in crisis'];

const anyTab = () => screen.queryByRole('button', { name: /, tab,/ });
const acceptButton = () => screen.queryByRole('button', { name: 'Entiendo y acepto' });
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

function expectOnboardingEs() {
  expect(screen).toHavePathname('/onboarding');
  expect(screen.getByRole('header', { name: 'Antes de empezar' })).toBeTruthy();
  ES_SECTIONS.forEach((title) => expect(screen.getByRole('header', { name: title })).toBeTruthy());
  expect(screen.getByTestId('language-selector')).toBeTruthy();
  expect(acceptButton()).toBeTruthy();
  // Negativo: nada de la app detrás del aviso.
  expect(anyTab()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Ajustes' })).toBeNull();
  expect(screen.queryByTestId('disclaimer-screen')).toBeNull();
}

// El mock oficial de AsyncStorage ya define `getItem`/`setItem` como `jest.fn`: `jest.spyOn` reutiliza
// esa misma función y `restoreAllMocks` no deshace `mockRejectedValue`. Se restauran a mano.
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

describe('onboarding con aviso', () => {
  it('primer arranque: muestra el onboarding y bloquea las pestañas (escenario 1)', async () => {
    await renderRouter('./app', { initialUrl: '/' });
    expectOnboardingEs();
    expect(screen.getByRole('button', { name: 'Entiendo y acepto' }).props.accessibilityHint).toBe(
      'Guarda tu aceptación y abre la app',
    );
  });

  it.each(['/active', '/settings', '/disclaimer', '/calibration'])(
    'deep link %s sin aceptar -> onboarding (escenario 2)',
    async (initialUrl) => {
      await renderRouter('./app', { initialUrl });
      expectOnboardingEs();
    },
  );

  it('aceptar abre las pestañas y guarda versión + fecha del Clock (escenario 3)', async () => {
    jest.spyOn(systemClock, 'now').mockReturnValue(new Date('2026-11-23T10:00:00Z'));
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByTestId('onboarding-accept'));

    expect(screen).toHavePathname('/');
    expect(tabButton('Intake')).toBeSelected();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).toBe('{"version":1,"acceptedAt":1795428000000}');
  });

  it('con aceptación guardada arranca en las pestañas, sin onboarding (escenario 4)', async () => {
    await AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{"version":1}');
    await renderRouter('./app', { initialUrl: '/' });

    expect(screen).toHavePathname('/');
    expect(tabButton('Intake')).toBeSelected();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
    expect(acceptButton()).toBeNull();
  });

  it('con aceptación guardada, /onboarding redirige a las pestañas', async () => {
    await saveDisclaimerAcceptance(1);
    await renderRouter('./app', { initialUrl: '/onboarding' });

    expect(screen).toHavePathname('/');
    expect(acceptButton()).toBeNull();
  });

  it.each([
    ['versión antigua', async () => AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{"version":0,"acceptedAt":1}')],
    ['"true"', async () => AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, 'true')],
    ['JSON roto', async () => AsyncStorage.setItem(DISCLAIMER_ACCEPTANCE_KEY, '{roto')],
    ['getItem lanza', async () => void jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('disk'))],
  ])('%s -> se vuelve a mostrar el onboarding (escenario 5)', async (_name, arrange) => {
    await arrange();
    await renderRouter('./app', { initialUrl: '/' });
    expectOnboardingEs();
  });

  it('sistema en-US: onboarding en inglés (escenario 6)', async () => {
    jest.mocked(getLocales).mockReturnValue(systemLocale('en-US'));
    await renderRouter('./app', { initialUrl: '/' });

    expect(screen.getByRole('header', { name: 'Before you start' })).toBeTruthy();
    EN_SECTIONS.forEach((title) => expect(screen.getByRole('header', { name: title })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'I understand and accept' })).toBeTruthy();
    expect(anyTab()).toBeNull();
  });

  it('elegir English en el onboarding traduce sin recargar y persiste (escenario 6)', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByRole('radio', { name: 'English' }));

    expect(screen).toHavePathname('/onboarding');
    expect(screen.getByRole('header', { name: 'Before you start' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I understand and accept' })).toBeTruthy();
    expect(screen.queryByText('Antes de empezar')).toBeNull();
    expect(await AsyncStorage.getItem(LANGUAGE_PREFERENCE_KEY)).toBe('en');
  });

  it('Ajustes -> Aviso y privacidad muestra el aviso sin botón de aceptar (escenario 7)', async () => {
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

  it('si falla la escritura entra en esta sesión y se vuelve a pedir al re-montar (escenario 8)', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await renderRouter('./app', { initialUrl: '/' });

    await fireEvent.press(screen.getByTestId('onboarding-accept'));

    expect(screen).toHavePathname('/');
    expect(tabButton('Intake')).toBeSelected();
    expect(warn).toHaveBeenCalledWith('[onboarding] disclaimer acceptance not saved');
    expect(await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY)).toBeNull();

    screen.unmount();
    await renderRouter('./app', { initialUrl: '/' });
    // Al re-montar, el layout espera de nuevo a leer la aceptación antes de pintar.
    await screen.findByText('Antes de empezar');
    expectOnboardingEs();
  });
});
