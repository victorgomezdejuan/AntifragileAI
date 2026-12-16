import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

export type FactChoice<T> = {
  value: T;
  /** Already translated text. */
  label: string;
  /** Stable testID suffix (`fact-<optionId>-<field>-<testKey>`). */
  testKey: string;
};

type BaseProps = {
  /** testID prefix (`fact-<optionId>-<field>`). */
  testID: string;
  label: string;
  hint?: string;
  /** Pending-question notice text; if passed, the question is marked. */
  missingText?: string | null;
};

type SingleProps<T> = BaseProps & {
  choices: readonly FactChoice<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
};

const INDICATOR_SIZE = 14;

/**
 * Single-choice question (accessible radiogroup) with "I don't know" among its choices. Selection is
 * marked by shape (dot) and a `primary` border, not only by color.
 */
export function FactQuestion<T>({ testID, label, hint, missingText, choices, value, onChange }: SingleProps<T>) {
  return (
    <View style={[styles.container, missingText ? styles.missing : null]} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
        {choices.map((choice) => {
          const checked = value === choice.value;
          return (
            <Pressable
              key={choice.testKey}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => onChange(choice.value)}
              style={({ pressed }) => [styles.pill, checked && styles.pillChecked, pressed && styles.pressed]}
              testID={`${testID}-${choice.testKey}`}
            >
              <View style={[styles.indicator, checked && styles.indicatorChecked]}>
                {checked ? <View style={styles.indicatorDot} /> : null}
              </View>
              <Text style={styles.choice}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {missingText ? (
        <Text style={styles.error} testID={`${testID}-missing`}>
          {missingText}
        </Text>
      ) : null}
    </View>
  );
}

type MultiProps<T> = BaseProps & {
  choices: readonly FactChoice<T>[];
  values: readonly T[];
  onToggle: (value: T) => void;
};

/** Optional multiple-choice question (accessible checkboxes), e.g. Ruin domains. */
export function FactMultiQuestion<T>({ testID, label, hint, choices, values, onToggle }: MultiProps<T>) {
  return (
    <View style={styles.container} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={styles.row}>
        {choices.map((choice) => {
          const checked = values.includes(choice.value);
          return (
            <Pressable
              key={choice.testKey}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => onToggle(choice.value)}
              style={({ pressed }) => [styles.pill, checked && styles.pillChecked, pressed && styles.pressed]}
              testID={`${testID}-${choice.testKey}`}
            >
              <View style={[styles.box, checked && styles.indicatorChecked]}>
                {checked ? <View style={styles.boxFill} /> : null}
              </View>
              <Text style={styles.choice}>{choice.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  missing: {
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.error,
  },
  label: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  hint: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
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
  box: {
    width: INDICATOR_SIZE,
    height: INDICATOR_SIZE,
    borderRadius: radii.sm,
    borderWidth: 2,
    borderColor: colors.outlineVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxFill: {
    width: INDICATOR_SIZE / 2,
    height: INDICATOR_SIZE / 2,
    backgroundColor: colors.primary,
  },
  choice: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
