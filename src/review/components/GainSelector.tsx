import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

const GAIN_OPTIONS = [
  { key: 'yes', value: true },
  { key: 'no', value: false },
] as const;

type Props = {
  value: boolean | null;
  onChange: (value: boolean) => void;
  disabled?: boolean;
};

/**
 * Segmented unexpected-benefit selector (`review-exposure-outcome`, D7): Yes / No accessible radios,
 * no default value and no "I don't know", in neutrals (no emerald: the colour does not judge).
 */
export function GainSelector({ value, onChange, disabled = false }: Props) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('review.form.gainLabel')}
      style={styles.segmented}
      testID="blind-review-gain"
    >
      {GAIN_OPTIONS.map((option) => {
        const checked = value === option.value;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [styles.segment, checked && styles.selected, pressed && styles.pressed]}
            testID={`blind-review-gain-${option.key}`}
          >
            <Text style={checked ? styles.labelChecked : styles.label}>{t(`review.form.gain.${option.key}`)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segmented: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  segment: {
    flexGrow: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.DEFAULT,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  // Selection in neutrals (like the Check-in): color does not judge the outcome.
  selected: {
    borderColor: colors.onSurface,
    backgroundColor: colors.surfaceContainerHighest,
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  labelChecked: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
});
