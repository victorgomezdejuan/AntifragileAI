import { type ColorValue, StyleSheet, Text } from 'react-native';

import { typography } from '@/theme';

type Props = {
  /** Tint chosen by the tab bar (active / inactive token). */
  color: ColorValue;
  /** Localized tab title. */
  children: string;
};

/**
 * Bottom tab name (accessibility-pass D2). Inter `tabLabel`, one line, scales with the system font and,
 * if it still does not fit, shrinks down to 0.85 (≈ 11 px, the DESIGN.md minimum) instead of
 * being ellipsized. The accessible name comes from `tabBarAccessibilityLabel`, not from this text.
 */
export function TabLabel({ color, children }: Props) {
  return (
    <Text
      style={[styles.label, { color }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.85}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: {
    ...typography.tabLabel,
    textAlign: 'center',
    alignSelf: 'stretch',
  },
});
