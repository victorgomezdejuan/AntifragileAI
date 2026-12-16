import { Pressable, StyleSheet, Text } from 'react-native';

import { Card } from '@/components/ui';
import { colors, MIN_TOUCH_TARGET, typography } from '@/theme';

type Props = {
  label: string;
  onPress: () => void;
  testID?: string;
};

/** Settings row that opens another screen: just the label inside a card, height >= 44. */
export function SettingsLinkRow({ label, onPress, testID }: Props) {
  return (
    <Card>
      <Pressable
        accessibilityRole="link"
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        testID={testID}
      >
        <Text style={styles.label}>{label}</Text>
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.6,
  },
  label: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
});
