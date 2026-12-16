import { StyleSheet, Text, View } from 'react-native';

import { colors, components, semantic, spacing, withAlpha } from '@/theme';

export type ChipTone = 'convex' | 'heuristic' | 'ruin' | 'neutral';

const TONE_COLORS: Record<ChipTone, string> = {
  convex: semantic.convex,
  heuristic: semantic.heuristic,
  ruin: semantic.ruin,
  neutral: colors.onSurfaceVariant,
};

type Props = {
  label: string;
  tone?: ChipTone;
  testID?: string;
};

/** Pill-shaped chip, monospaced (label-md); fill at 12 % and border at 25 % of the tone. */
export function Chip({ label, tone = 'neutral', testID }: Props) {
  const toneColor = TONE_COLORS[tone];
  return (
    <View
      testID={testID}
      style={[
        styles.chip,
        {
          backgroundColor: withAlpha(toneColor, components.chip.fillOpacity),
          borderColor: withAlpha(toneColor, components.chip.strokeOpacity),
        },
      ]}
    >
      <Text style={[components.chip.typography, { color: toneColor }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    borderRadius: components.chip.borderRadius,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs / 2,
  },
});
