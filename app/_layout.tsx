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
  // Catches errors thrown in the navigation tree.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  anchor: '(tabs)',
};

// Keep the splash until the fonts, the language preference, the disclaimer acceptance and the
// local database are ready (or fail).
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
    // Real local-notifications adapter (`checkin-reminders`, D10); in Jest it is a mock.
    registerExpoNotificationScheduler();
    // `restoreLanguagePreference` never throws: if the read fails it follows the system language.
    restoreLanguagePreference().finally(() => setPrefsLoaded(true));
    // `restoreDisclaimerAcceptance` never throws: if the read fails onboarding is shown.
    restoreDisclaimerAcceptance().finally(() => setDisclaimerLoaded(true));
    // The database is opened and migrated in parallel. If it fails, the error screen is shown (no retry).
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

  // On startup with the database ready and the disclaimer accepted: `pending_review` for due Reviews
  // (`blind-review-record`, D4; never throws), then the Check-in reminders (D6) and finally the
  // Review reminders (`review-reminder`, D4); chained so the permission is never requested twice at once.
  useEffect(() => {
    if (remindersEnabled) {
      void promoteDueReviews(getDatabase(), systemClock)
        .then(() => syncCheckinReminders(getDatabase(), systemClock))
        .then(() => syncReviewReminders(getDatabase(), systemClock));
    }
  }, [remindersEnabled]);
  // Tapping a reminder opens its Check-in or its Review (`review-reminder`, D5).
  useReminderNavigation(remindersEnabled);

  // If the fonts fail, the system fonts are used: never stay blank.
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
        {/* Without a current disclaimer acceptance no route (not even a deep link) reaches the app.
            Every new route goes inside this group. */}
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
          <Stack.Screen name="history/index" options={{ title: t('history.title') }} />
          <Stack.Screen name="history/[id]" options={{ title: t('history.detail.title') }} />
          <Stack.Screen name="export-data" options={{ title: t('exportData.title') }} />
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
