import { useFonts } from 'expo-font';
import { SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { StartupErrorScreen } from '@/components/StartupErrorScreen';
import { initDatabase } from '@/db';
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

// Mantener el splash hasta que las fuentes, la preferencia de idioma y la base local estén listas
// (o fallen).
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { t } = useTranslation();
  const [fontsLoaded, fontError] = useFonts(fontMap);
  const fontsReady = fontsLoaded || fontError != null;
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [dbState, setDbState] = useState<'pending' | 'ready' | 'failed'>('pending');
  const dbSettled = dbState !== 'pending';
  const ready = fontsReady && prefsLoaded && dbSettled;

  useEffect(() => {
    // `restoreLanguagePreference` nunca lanza: si falla la lectura sigue el idioma del sistema.
    restoreLanguagePreference().finally(() => setPrefsLoaded(true));
    // La base se abre y migra en paralelo. Si falla, se muestra la pantalla de error (sin reintento).
    initDatabase().then(
      () => setDbState('ready'),
      (error: unknown) => {
        if (__DEV__) {
          console.warn('[db] init failed', error);
        }
        setDbState('failed');
      },
    );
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

  if (dbState === 'failed') {
    return (
      <ThemeProvider value={navigationTheme}>
        <StatusBar style="light" />
        <StartupErrorScreen />
      </ThemeProvider>
    );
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
