import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Fulfillment } from '@/db';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import { FULFILLMENT_VALUES } from '../blindReview';

type Props = {
  value: Fulfillment | null;
  onChange: (value: Fulfillment) => void;
  disabled?: boolean;
};

/**
 * Segmented Fulfillment selector (D10): accessible radios, no default value and no numbers
 * (never 1 / 0.5 / 0), in neutrals: "Not met" is not coral (it is neither Ruin nor irreversible).
 */
export function FulfillmentSelector({ value, onChange, disabled = false }: Props) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('review.form.fulfillmentLabel')}
      style={styles.segmented}
      testID="blind-review-fulfillment"
    >
      {FULFILLMENT_VALUES.map((option) => {
        const checked = value === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => onChange(option)}
            style={({ pressed }) => [styles.segment, checked && styles.selected, pressed && styles.pressed]}
            testID={`blind-review-fulfillment-${option}`}
          >
            <Text style={checked ? styles.labelChecked : styles.label}>{t(`review.form.fulfillment.${option}`)}</Text>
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
