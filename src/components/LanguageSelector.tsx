import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { useLanguagePreference, type LanguagePreference } from '@/i18n';
import { colors, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

const OPTIONS = [
  { value: 'system', labelKey: 'settings.languageSystem' },
  { value: 'es', labelKey: 'settings.languageEs' },
  { value: 'en', labelKey: 'settings.languageEn' },
] as const satisfies readonly { value: LanguagePreference; labelKey: string }[];

const INDICATOR_SIZE = 20;

/** Selector de idioma: Sistema / Español / English. Selección marcada con forma, no solo color. */
export function LanguageSelector() {
  const { t } = useTranslation();
  const { preference, setPreference } = useLanguagePreference();

  return (
    <Card style={styles.card} testID="language-selector">
      <Text style={styles.section} accessibilityRole="header">
        {t('settings.languageSection')}
      </Text>
      <View accessibilityRole="radiogroup">
        {OPTIONS.map(({ value, labelKey }) => {
          const checked = preference === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => setPreference(value)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              testID={`language-option-${value}`}
            >
              <View style={[styles.indicator, checked && styles.indicatorChecked]}>
                {checked ? <View style={styles.indicatorDot} /> : null}
              </View>
              <Text style={styles.label}>{t(labelKey)}</Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  pressed: {
    opacity: 0.6,
  },
  indicator: {
    width: INDICATOR_SIZE,
    height: INDICATOR_SIZE,
    borderRadius: INDICATOR_SIZE / 2,
    borderWidth: 2,
    borderColor: colors.outlineVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorChecked: {
    borderColor: colors.primary,
  },
  indicatorDot: {
    width: INDICATOR_SIZE / 2,
    height: INDICATOR_SIZE / 2,
    borderRadius: INDICATOR_SIZE / 4,
    backgroundColor: colors.primary,
  },
  label: {
    ...typography.bodyLg,
    color: colors.onSurface,
    flexShrink: 1,
  },
});
