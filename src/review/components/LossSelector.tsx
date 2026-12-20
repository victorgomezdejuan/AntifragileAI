import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ActualLoss } from '@/db';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import { ACTUAL_LOSS_VALUES } from '../exposure';

type Props = {
  value: ActualLoss | null;
  onChange: (value: ActualLoss) => void;
  disabled?: boolean;
};

/**
 * Segmented Actual Loss selector (`review-exposure-outcome`, D7): accessible radios, no default
 * value, no amounts or figures, in neutrals (not even "Unrecoverable" is coral: the colour does not
 * judge a retrospective answer). It never depends on the sealed L_max (blind answer).
 */
export function LossSelector({ value, onChange, disabled = false }: Props) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('review.form.lossLabel')}
      style={styles.segmented}
      testID="blind-review-loss"
    >
      {ACTUAL_LOSS_VALUES.map((option) => {
        const checked = value === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => onChange(option)}
            style={({ pressed }) => [styles.segment, checked && styles.selected, pressed && styles.pressed]}
            testID={`blind-review-loss-${option}`}
          >
            <Text style={checked ? styles.labelChecked : styles.label}>{t(`review.form.loss.${option}`)}</Text>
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
