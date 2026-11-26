import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

type Props = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  /** Etiqueta accesible obligatoria (sale de `t()`). */
  accessibilityLabel: string;
};

/** Campo de texto de DESIGN.md: fondo `surface-container-low`, borde `outline-variant`, radio 8, body-lg. */
export function TextField({ multiline, ...props }: Props) {
  return (
    <TextInput
      {...props}
      multiline={multiline}
      placeholderTextColor={colors.onSurfaceVariant}
      selectionColor={colors.primary}
      cursorColor={colors.primary}
      textAlignVertical={multiline ? 'top' : 'center'}
      style={[styles.input, multiline && styles.multiline]}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    ...typography.bodyLg,
    color: colors.onSurface,
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderWidth: 1,
    borderRadius: radii.DEFAULT,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md - spacing.xs,
    paddingVertical: spacing.sm,
  },
  multiline: {
    minHeight: MIN_TOUCH_TARGET * 3,
  },
});
