import { Pressable, StyleSheet, Text, type AccessibilityActionEvent } from 'react-native';

import { components, fontFamilies, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

type Props = {
  label: string;
  /** Called only when the long press completes (`components.buttonVentana.confirmMs`). */
  onConfirm: () => void;
  /** Short press: does not confirm; the screen shows a hint. */
  onShortPress: () => void;
  /** Accessible alternative confirmation (screen reader `activate` action): opens a dialog. */
  onAlternative: () => void;
  /** Label of the accessible `activate` action. */
  alternativeLabel: string;
  disabled?: boolean;
  accessibilityHint?: string;
  testID?: string;
};

/**
 * Ventana button from DESIGN.md: `surface` background, coral border and text, radius 8, height >= 44.
 * Confirms only with a long press (1.2 s, from the token); a short press does not confirm. For screen
 * readers it exposes the `activate` action, which opens the alternative confirmation (dialog) instead
 * of requiring the long press. No progress animation.
 */
export function VentanaButton({
  label,
  onConfirm,
  onShortPress,
  onAlternative,
  alternativeLabel,
  disabled = false,
  accessibilityHint,
  testID,
}: Props) {
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (!disabled && event.nativeEvent.actionName === 'activate') onAlternative();
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'activate', label: alternativeLabel }]}
      onAccessibilityAction={onAccessibilityAction}
      disabled={disabled}
      delayLongPress={components.buttonVentana.confirmMs}
      onLongPress={onConfirm}
      onPress={onShortPress}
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
    backgroundColor: components.buttonVentana.backgroundColor,
    borderColor: components.buttonVentana.borderColor,
    borderWidth: 1,
    borderRadius: components.buttonVentana.borderRadius,
  },
  dimmed: {
    opacity: 0.5,
  },
  label: {
    ...typography.bodyMd,
    fontFamily: fontFamilies.inter.semiBold,
    color: components.buttonVentana.textColor,
  },
});
