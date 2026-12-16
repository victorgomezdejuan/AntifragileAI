import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip, TextField } from '@/components/ui';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import { DRAFT_LIMITS } from '../drafts';

// Decorative glyph: the button's accessible label comes from i18n.
const REMOVE_GLYPH = '✕';

type OptionRowProps = {
  /** Visible Option number (1..n). */
  index: number;
  value: string;
  onChangeText: (value: string) => void;
  onRemove: () => void;
};

/** Editable user Option with a remove button (44 pt). */
export function OptionRow({ index, value, onChangeText, onRemove }: OptionRowProps) {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <View style={styles.field}>
        <TextField
          accessibilityLabel={t('intake.optionInput', { n: index })}
          placeholder={t('intake.optionPlaceholder')}
          value={value}
          onChangeText={onChangeText}
          maxLength={DRAFT_LIMITS.optionMax}
          testID={`option-input-${index}`}
        />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('intake.removeOption', { n: index })}
        onPress={onRemove}
        hitSlop={spacing.xs}
        style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
        testID={`option-remove-${index}`}
      >
        <Text style={styles.removeGlyph} importantForAccessibility="no" accessibilityElementsHidden>
          {REMOVE_GLYPH}
        </Text>
      </Pressable>
    </View>
  );
}

type StatusQuoRowProps = {
  description: string;
};

/** Status quo Option: always visible, neither editable nor removable in this feature. */
export function StatusQuoRow({ description }: StatusQuoRowProps) {
  const { t } = useTranslation();
  return (
    <View style={styles.statusQuo} testID="status-quo-row">
      <Text style={styles.statusQuoText}>{description}</Text>
      <Chip label={t('intake.statusQuoChip')} tone="neutral" testID="status-quo-chip" />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  field: {
    flex: 1,
  },
  remove: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.DEFAULT,
  },
  pressed: {
    opacity: 0.6,
  },
  removeGlyph: {
    ...typography.bodyLg,
    color: colors.onSurfaceVariant,
  },
  statusQuo: {
    minHeight: MIN_TOUCH_TARGET,
    gap: spacing.xs,
    paddingHorizontal: spacing.md - spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radii.DEFAULT,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.outlineVariant,
  },
  statusQuoText: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
});
