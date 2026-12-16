import { useFonts } from 'expo-font';
import { SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { StartupErrorScreen } from '@/components/StartupErrorScreen';
import { getDatabase, initDatabase } from '@/db';
import { restoreLanguagePreference } from '@/i18n';
import { systemClock } from '@/lib/clock';
import { registerExpoNotificationScheduler } from '@/notifications/expoNotificationScheduler';
import { restoreDisclaimerAcceptance, useDisclaimerAccepted } from '@/onboarding';
import { headerOptions } from '@/navigation/headerOptions';
import { useReminderNavigation } from '@/navigation/useReminderNavigation';
import { promoteDueReviews, syncReviewReminders } from '@/review';
import { colors, fontMap, navigationTheme } from '@/theme';
import { syncCheckinReminders } from '@/tracking';

export {
  // Captura errores lanzados en el árbol de navegación.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

// Mantener el splash hasta que las fuentes, la preferencia de idioma, la aceptación del aviso y la
// base local estén listas (o fallen).
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const { t } = useTranslation();
  const [fontsLoaded, fontError] = useFonts(fontMap);
  const fontsReady = fontsLoaded || fontError != null;
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [disclaimerLoaded, setDisclaimerLoaded] = useState(false);
  const accepted = useDisclaimerAccepted();
  const [dbState, setDbState] = useState<'pending' | 'ready' | 'failed'>('pending');
  const dbSettled = dbState !== 'pending';
  const ready = fontsReady && prefsLoaded && disclaimerLoaded && dbSettled;
  const remindersEnabled = ready && dbState === 'ready' && accepted;

  useEffect(() => {
    // Adaptador real de notificaciones locales (`checkin-reminders`, D10); en Jest es un mock.
    registerExpoNotificationScheduler();
    // `restoreLanguagePreference` nunca lanza: si falla la lectura sigue el idioma del sistema.
    restoreLanguagePreference().finally(() => setPrefsLoaded(true));
    // `restoreDisclaimerAcceptance` nunca lanza: si falla la lectura se muestra el onboarding.
    restoreDisclaimerAcceptance().finally(() => setDisclaimerLoaded(true));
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

  // Al arrancar con la base lista y el aviso aceptado: `pending_review` de las Revisiones vencidas
  // (`blind-review-record`, D4; nunca lanza), después los recordatorios de Check-in (D6) y por último
  // los de Revisión (`review-reminder`, D4); encadenados para no pedir el permiso dos veces a la vez.
  useEffect(() => {
    if (remindersEnabled) {
      void promoteDueReviews(getDatabase(), systemClock)
        .then(() => syncCheckinReminders(getDatabase(), systemClock))
        .then(() => syncReviewReminders(getDatabase(), systemClock));
    }
  }, [remindersEnabled]);
  // Tocar un recordatorio abre su Check-in o su Revisión (`review-reminder`, D5).
  useReminderNavigation(remindersEnabled);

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
        {/* Sin aceptación vigente del aviso ninguna ruta (ni deep link) llega a la app. Toda ruta
            nueva va dentro de este grupo. */}
        <Stack.Protected guard={accepted} redirectTo="/onboarding">
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="settings" options={{ title: t('settings.title') }} />
          <Stack.Screen name="disclaimer" options={{ title: t('disclaimer.screenTitle') }} />
          <Stack.Screen name="dilemma/new" options={{ title: t('intake.newTitle') }} />
          <Stack.Screen name="dilemma/[id]" options={{ title: t('intake.editTitle') }} />
          <Stack.Screen name="facts/[id]" options={{ title: t('facts.title') }} />
          <Stack.Screen name="evaluation/[id]" options={{ title: t('evaluation.title') }} />
          <Stack.Screen name="commit/[id]" options={{ title: t('commit.title') }} />
          <Stack.Screen name="checkin/[id]" options={{ title: t('checkin.title') }} />
          <Stack.Screen name="reevaluation/[id]" options={{ title: t('reevaluation.title') }} />
          <Stack.Screen name="blind-review/[id]" options={{ title: t('review.form.title') }} />
          <Stack.Screen name="delete-data" options={{ title: t('deleteData.title') }} />
          <Stack.Screen name="help-resources" options={{ title: t('crisis.title') }} />
        </Stack.Protected>
        <Stack.Protected guard={!accepted} redirectTo="/">
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}
