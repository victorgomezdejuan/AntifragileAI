import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Attribution } from '@/db';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import { ATTRIBUTION_VALUES } from '../reflection';

type Props = {
  value: Attribution | null;
  onChange: (value: Attribution | null) => void;
  disabled?: boolean;
};

/**
 * Attribution selector of the Process Reflection (`review-process-reflection`, D3): accessible radios
 * with no default value, no figures, no slider and in neutrals (the answer is not judged). The
 * question is optional: tapping the selected radio clears it.
 */
export function AttributionSelector({ value, onChange, disabled = false }: Props) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('review.reflection.attributionLabel')}
      style={styles.segmented}
      testID="process-reflection-attribution"
    >
      {ATTRIBUTION_VALUES.map((option) => {
        const checked = value === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => onChange(checked ? null : option)}
            style={({ pressed }) => [styles.segment, checked && styles.selected, pressed && styles.pressed]}
            testID={`process-reflection-attribution-${option}`}
          >
            <Text style={checked ? styles.labelChecked : styles.label}>
              {t(`review.reflection.attribution.${option}`)}
            </Text>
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
  // Selection in neutrals: color does not judge the answer.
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
