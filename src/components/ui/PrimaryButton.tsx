import { Pressable, StyleSheet, Text } from 'react-native';

import { components, fontFamilies, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

type Props = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityHint?: string;
  /** Nombre accesible si el texto visible no basta (p. ej. varias filas con el mismo botón). */
  accessibilityLabel?: string;
  testID?: string;
};

/** Botón de acción principal: fondo `primary`, texto `on-primary`, radio 8, alto >= 44. */
export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  accessibilityHint,
  accessibilityLabel,
  testID,
}: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.button, (pressed || disabled) && styles.dimmed]}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: components.buttonPrimary.backgroundColor,
    borderRadius: components.buttonPrimary.borderRadius,
  },
  dimmed: {
    opacity: 0.6,
  },
  label: {
    ...typography.bodyMd,
    fontFamily: fontFamilies.inter.semiBold,
    color: components.buttonPrimary.textColor,
  },
});
