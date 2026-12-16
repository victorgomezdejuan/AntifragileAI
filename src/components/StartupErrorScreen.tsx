import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from '@/theme';

/**
 * Startup failure state: the local database could not be opened or migrated. No retry
 * (the user restarts the app); never continue with a broken database.
 */
export function StartupErrorScreen() {
  const { t } = useTranslation();
  return (
    <View style={styles.container} testID="startup-error-screen" accessibilityRole="alert">
      <Text style={styles.title} accessibilityRole="header">
        {t('startup.databaseError.title')}
      </Text>
      <Text style={styles.body}>{t('startup.databaseError.body')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.background,
    padding: spacing.screenMargin,
  },
  title: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyLg,
    color: colors.onSurfaceVariant,
  },
});
