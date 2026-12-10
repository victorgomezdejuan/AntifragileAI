import { Pressable, StyleSheet, Text, type AccessibilityActionEvent } from 'react-native';

import { components, fontFamilies, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

type Props = {
  label: string;
  /** Se llama solo al completar la pulsación larga (`components.buttonVentana.confirmMs`). */
  onConfirm: () => void;
  /** Pulsación corta: no confirma; la pantalla muestra una pista. */
  onShortPress: () => void;
  /** Confirmación alternativa accesible (acción `activate` del lector de pantalla): abre un diálogo. */
  onAlternative: () => void;
  /** Etiqueta de la acción accesible `activate`. */
  alternativeLabel: string;
  disabled?: boolean;
  accessibilityHint?: string;
  testID?: string;
};

/**
 * Botón Ventana de DESIGN.md: fondo `surface`, borde y texto coral, radio 8, alto >= 44. Confirma
 * solo con pulsación larga (1,2 s, del token); la pulsación corta no confirma. Para lectores de
 * pantalla expone la acción `activate`, que abre la confirmación alternativa (diálogo) en lugar de
 * exigir la pulsación larga. Sin animación de progreso.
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
