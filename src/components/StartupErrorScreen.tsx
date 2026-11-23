import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing, typography } from '@/theme';

/**
 * Estado de fallo al arrancar: la base local no se pudo abrir o migrar. Sin reintento
 * (el usuario reinicia la app); nunca se continúa con la base rota.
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
