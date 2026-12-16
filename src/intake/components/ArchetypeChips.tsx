import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import { ARCHETYPES, type Archetype } from '../archetypes';

type Props = {
  value: Archetype | null;
  /** Receives the pressed archetype, or `null` if the already selected one is pressed (deselects it). */
  onChange: (value: Archetype | null) => void;
};

const INDICATOR_SIZE = 14;

/** Horizontal radio group (one or none). Selection is marked by shape (dot), not only by color. */
export function ArchetypeChips({ value, onChange }: Props) {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <Text style={styles.section} nativeID="archetypes-label">
        {t('intake.archetypesLabel')}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        accessibilityRole="radiogroup"
        accessibilityLabel={t('intake.archetypesLabel')}
        contentContainerStyle={styles.row}
      >
        {ARCHETYPES.map((code) => {
          const checked = value === code;
          return (
            <Pressable
              key={code}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => onChange(checked ? null : code)}
              style={({ pressed }) => [styles.pill, checked && styles.pillChecked, pressed && styles.pressed]}
              testID={`archetype-${code}`}
            >
              <View style={[styles.indicator, checked && styles.indicatorChecked]}>
                {checked ? <View style={styles.indicatorDot} /> : null}
              </View>
              <Text style={styles.label}>{t(`intake.archetypes.${code}.label`)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  row: {
    gap: spacing.sm,
  },
  pill: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  pillChecked: {
    borderColor: colors.primary,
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
    ...typography.bodyMd,
    color: colors.onSurface,
  },
});
