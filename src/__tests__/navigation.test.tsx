import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';

import { i18n } from '@/i18n';
import { TAB_ORDER, TAB_TITLE_KEYS } from '@/navigation/tabs';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { colors } from '@/theme';
import '@/navigation/testing/preloadRoutes';
import { tabButton } from '@/navigation/testing/tabs';


// Simulated system locales (only the fields used by language resolution).
const systemLocales = (...tags: string[]) =>
  tags.map((languageTag) => ({ languageTag, languageCode: languageTag.split('-')[0] })) as unknown as ReturnType<typeof getLocales>;

const ES_TITLES = ['Dilemas', 'Activas', 'Revisión', 'Calibración'];
const EN_TITLES = ['Intake', 'Active', 'Review', 'Calibration'];

beforeEach(async () => {
  await AsyncStorage.clear();
  // Disclaimer already accepted: these tests are about the tabs, not the onboarding.
  await saveDisclaimerAcceptance(0);
  jest.mocked(getLocales).mockReturnValue(systemLocales('es-ES'));
  await i18n.changeLanguage('es');
});

describe('tab navigation', () => {
  it('defines the four tabs in the DESIGN.md order', () => {
    expect(TAB_ORDER.map((route) => i18n.t(TAB_TITLE_KEYS[route]))).toEqual(ES_TITLES);
  });

  it('shows the four tabs in order with Intake selected by default (es-ES system)', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    ES_TITLES.forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, ${i + 1} de 4` })).toBeTruthy();
    });

    expect(screen).toHavePathname('/');
    expect(tabButton('Dilemas')).toBeSelected();
    expect(screen.getByRole('header', { name: 'Dilemas' })).toBeTruthy();
    // dilemma-draft-capture: Intake is no longer a placeholder (own card + list of Drafts).
    expect(screen.getByTestId('intake-card')).toBeTruthy();
    expect(screen.queryByText('PRÓXIMAMENTE')).toBeNull();
    expect(screen.getByRole('button', { name: 'Plantear un Dilema' })).toBeTruthy();
  });

  it('with the system in en-US the UI starts in English', async () => {
    jest.mocked(getLocales).mockReturnValue(systemLocales('en-US'));
    await renderRouter('./app', { initialUrl: '/' });

    EN_TITLES.forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, ${i + 1} of 4` })).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Raise a Dilemma' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Drafts' })).toBeTruthy();

    // overconfidence-index: Calibration is no longer a placeholder; its empty state is shown in English.
    await fireEvent.press(tabButton('Calibration'));
    expect(await screen.findByText('No calibration yet')).toBeTruthy();
  });

  it.each([
    [['fr-FR'], 'No calibration yet'],
    [[], 'No calibration yet'],
    [['ca-ES', 'es-ES'], 'Aún no hay calibración'],
    [['de-DE', 'en-GB', 'es-ES'], 'No calibration yet'],
  ])('system %j -> Calibration empty state "%s" (at /calibration)', async (tags, emptyTitle) => {
    jest.mocked(getLocales).mockReturnValue(systemLocales(...tags));
    await renderRouter('./app', { initialUrl: '/calibration' });
    expect(await screen.findByText(emptyTitle)).toBeTruthy();
  });

  it('applies the dark theme: Intake shows a card and primary button on the theme background', async () => {
    await renderRouter('./app', { initialUrl: '/' });

    expect(StyleSheet.flatten(screen.getByTestId('intake-screen').props.style)).toMatchObject({
      backgroundColor: colors.background,
    });
    expect(screen.getByTestId('intake-card')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plantear un Dilema' })).toBeTruthy();
  });

  it('applies the dark theme: Calibration (/calibration) shows its empty-state card on the theme background', async () => {
    await renderRouter('./app', { initialUrl: '/calibration' });

    expect(StyleSheet.flatten(screen.getByTestId('calibration-screen').props.style)).toMatchObject({
      backgroundColor: colors.background,
    });
    expect(await screen.findByTestId('calibration-empty')).toBeTruthy();
    expect(screen.getByText('Aún no hay calibración')).toBeTruthy();
  });

  it('Calibration shows its header and the empty state, without a primary button', async () => {
    await renderRouter('./app', { initialUrl: '/calibration' });

    expect(screen.getByRole('header', { name: 'Calibración' })).toBeTruthy();
    expect(await screen.findByTestId('calibration-empty')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Plantear un Dilema' })).toBeNull();
  });

  it.each([
    ['/active', 'Activas'],
    ['/review', 'Revisión'],
    ['/calibration', 'Calibración'],
    ['/', 'Dilemas'],
  ])('pressing the %s tab shows its "%s" screen', async (pathname, title) => {
    await renderRouter('./app', { initialUrl: pathname === '/' ? '/calibration' : '/' });

    await fireEvent.press(tabButton(title));

    expect(screen).toHavePathname(pathname);
    expect(tabButton(title)).toBeSelected();
    expect(screen.getByRole('header', { name: title })).toBeTruthy();
  });

  // accessibility-pass (D1): localized accessible names, without the English role word, updated on a language change.
  it('tab accessible names follow the app language without a restart', async () => {
    await renderRouter('./app', { initialUrl: '/calibration' });

    expect(screen.getByRole('button', { name: 'Calibración, 4 de 4' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Dilemas, 1 de 4' })).not.toBeSelected();
    expect(screen.queryAllByRole('button', { name: /tab/i })).toHaveLength(0);

    await act(() => i18n.changeLanguage('en'));

    EN_TITLES.forEach((title, i) => {
      expect(screen.getByRole('button', { name: `${title}, ${i + 1} of 4` })).toBeTruthy();
    });
    expect(screen.getByRole('button', { name: 'Calibration, 4 of 4' })).toBeSelected();
    expect(screen.queryByRole('button', { name: 'Calibración, 4 de 4' })).toBeNull();
  });
});

