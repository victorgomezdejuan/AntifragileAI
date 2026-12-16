import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

/** Botón de texto en el header de las pestañas que abre Ajustes. */
export function SettingsHeaderButton() {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push('/settings')}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      testID="settings-header-button"
    >
      <Text style={styles.label}>{t('settings.open')}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    ...typography.labelLg,
    color: colors.onSurface,
  },
});
