import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';

import { i18n } from '@/i18n';
import { TAB_ORDER, TAB_TITLE_KEYS } from '@/navigation/tabs';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { colors } from '@/theme';

// Los botones de la barra inferior exponen la etiqueta accesible "<Título>, tab, N of 4".
const tabButton = (title: string) => screen.getByRole('button', { name: new RegExp(`^${title}, tab,`) });

// Locales del sistema simulados (solo los campos que usa la resolución de idioma).
const systemLocales = (...tags: string[]) =>
  tags.map((languageTag) => ({ languageTag, languageCode: languageTag.split('-')[0] })) as unknown as ReturnType<typeof getLocales>;

const ES_TITLES = ['Intake', 'Activas', 'Revisión', 'Calibración'];
const EN_TITLES = ['Intake', 'Active', 'Review', 'Calibration'];

beforeEach(async () => {
  await AsyncStorage.clear();
  // Aviso ya aceptado: estas pruebas son de las pestañas, no del onboarding.
  await saveDisclaimerAcceptance(0);
  jest.mocked(getLocales).mockReturnValue(systemLocales('es-ES'));
  await i18n.changeLanguage('es');
});

describe('navegación de pestañas', () => {
  it('define las cuatro pestañas en el orden de DESIGN.md', () => {
    expect(TAB_ORDER.map((route) => i18n.t(TAB_TITLE_KEYS[route]))).toEqual(ES_TITLES);
  });

  it('muestra las cuatro pestañas en orden con Intake seleccionada por defecto (sistema es-ES)', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    ES_TITLES.forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, tab, ${i + 1} of 4` })).toBeTruthy();
    });

    expect(screen).toHavePathname('/');
    expect(tabButton('Intake')).toBeSelected();
    expect(screen.getByRole('header', { name: 'Intake' })).toBeTruthy();
    // dilemma-draft-capture: Intake ya no es un marcador de posición (tarjeta propia + lista de Borradores).
    expect(screen.getByTestId('intake-card')).toBeTruthy();
    expect(screen.queryByText('PRÓXIMAMENTE')).toBeNull();
    expect(screen.getByRole('button', { name: 'Plantear un Dilema' })).toBeTruthy();
  });

  it('con el sistema en en-US la UI arranca en inglés', async () => {
    jest.mocked(getLocales).mockReturnValue(systemLocales('en-US'));
    await renderRouter('./app', { initialUrl: '/' });

    EN_TITLES.forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, tab, ${i + 1} of 4` })).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Drafts' })).toBeTruthy();

    // overconfidence-index: Calibración ya no es un marcador de posición; su estado vacío sale en inglés.
    await fireEvent.press(tabButton('Calibration'));
    expect(await screen.findByText('No calibration yet')).toBeTruthy();
  });

  it.each([
    [['fr-FR'], 'No calibration yet'],
    [[], 'No calibration yet'],
    [['ca-ES', 'es-ES'], 'Aún no hay calibración'],
    [['de-DE', 'en-GB', 'es-ES'], 'No calibration yet'],
  ])('sistema %j -> estado vacío de Calibración "%s" (en /calibracion)', async (tags, emptyTitle) => {
    jest.mocked(getLocales).mockReturnValue(systemLocales(...tags));
    await renderRouter('./app', { initialUrl: '/calibracion' });
    expect(await screen.findByText(emptyTitle)).toBeTruthy();
  });

  it('aplica el tema oscuro: Intake muestra tarjeta y botón primario sobre el fondo del tema', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    expect(StyleSheet.flatten(screen.getByTestId('intake-screen').props.style)).toMatchObject({
      backgroundColor: colors.background,
    });
    expect(screen.getByTestId('intake-card')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plantear un Dilema' })).toBeTruthy();
  });

  it('aplica el tema oscuro: Calibración (/calibracion) muestra su tarjeta de estado vacío sobre el fondo del tema', async () => {
    await renderRouter('./app', { initialUrl: '/calibracion' });

    expect(StyleSheet.flatten(screen.getByTestId('calibration-screen').props.style)).toMatchObject({
      backgroundColor: colors.background,
    });
    expect(await screen.findByTestId('calibration-empty')).toBeTruthy();
    expect(screen.getByText('Aún no hay calibración')).toBeTruthy();
  });

  it('Calibración muestra su encabezado y el estado vacío, sin botón primario', async () => {
    await renderRouter('./app', { initialUrl: '/calibracion' });

    expect(screen.getByRole('header', { name: 'Calibración' })).toBeTruthy();
    expect(await screen.findByTestId('calibration-empty')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Plantear un Dilema' })).toBeNull();
  });

  it.each([
    ['/activas', 'Activas'],
    ['/revision', 'Revisión'],
    ['/calibracion', 'Calibración'],
    ['/', 'Intake'],
  ])('al pulsar la pestaña %s se muestra su pantalla "%s"', async (pathname, title) => {
    await renderRouter('./app', { initialUrl: pathname === '/' ? '/calibracion' : '/' });

    await fireEvent.press(tabButton(title));

    expect(screen).toHavePathname(pathname);
    expect(tabButton(title)).toBeSelected();
    expect(screen.getByRole('header', { name: title })).toBeTruthy();
  });
});

