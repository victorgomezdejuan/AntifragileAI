import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, components, MIN_TOUCH_TARGET, radii, spacing, typography, withAlpha } from '@/theme';

import { VALIDITY_VALUES, type Validity } from '../validity';

export type ValidityFilterValue = 'all' | Validity;
export const VALIDITY_FILTERS: readonly ValidityFilterValue[] = ['all', ...VALIDITY_VALUES];

type Props = {
  value: ValidityFilterValue;
  counts: Record<ValidityFilterValue, number>;
  onChange: (value: ValidityFilterValue) => void;
};

/** Fila de filtros por Validez (D5) con recuento entero; envuelve si no cabe. */
export function ValidityFilter({ value, counts, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <View style={styles.row} accessibilityLabel={t('activeDecisions.filters.label')} testID="active-decisions-filters">
      {VALIDITY_FILTERS.map((filter) => {
        const selected = filter === value;
        const label = t('activeDecisions.filters.option', { filter: t(`activeDecisions.filters.${filter}`), count: counts[filter] });
        return (
          <Pressable
            key={filter}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
            onPress={() => onChange(filter)}
            style={({ pressed }) => [styles.filter, selected && styles.selected, pressed && styles.pressed]}
            testID={`active-decisions-filter-${filter}`}
          >
            <Text style={[styles.text, selected && styles.selectedText]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  filter: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: components.card.backgroundColor,
  },
  selected: {
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, components.chip.fillOpacity),
  },
  pressed: {
    opacity: 0.6,
  },
  text: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  selectedText: {
    color: colors.primary,
  },
});
