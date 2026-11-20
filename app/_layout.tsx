import { useFonts } from 'expo-font';
import { SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { restoreLanguagePreference } from '@/i18n';
import { headerOptions } from '@/navigation/headerOptions';
import { colors, fontMap, navigationTheme } from '@/theme';

export {
  // Captura errores lanzados en el árbol de navegación.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

// Mantener el splash hasta que las fuentes y la preferencia de idioma carguen (o fallen).
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { t } = useTranslation();
  const [fontsLoaded, fontError] = useFonts(fontMap);
  const fontsReady = fontsLoaded || fontError != null;
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const ready = fontsReady && prefsLoaded;

  useEffect(() => {
    // `restoreLanguagePreference` nunca lanza: si falla la lectura sigue el idioma del sistema.
    restoreLanguagePreference().finally(() => setPrefsLoaded(true));
  }, []);

  useEffect(() => {
    if (ready) {
      SplashScreen.hideAsync();
    }
  }, [ready]);

  // Si las fuentes fallan se sigue con las del sistema: nunca quedarse en blanco.
  if (!ready) {
    return null;
  }

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ ...headerOptions, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="ajustes" options={{ title: t('settings.title') }} />
      </Stack>
    </ThemeProvider>
  );
}
