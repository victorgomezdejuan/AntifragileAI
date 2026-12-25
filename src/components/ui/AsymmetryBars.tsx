import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, semantic, spacing, typography } from '@/theme';

type AsymmetryProfile = 'convex' | 'linear' | 'concave';

type Props = {
  profile: AsymmetryProfile;
  /** Accessible description of the drawing (i18n done by the caller). */
  accessibilityLabel: string;
  /** Legends; without them only the drawing is shown (compact rows). */
  lossLabel?: string;
  gainLabel?: string;
  testID?: string;
};

const HALF_HEIGHT = 40;
const COMPACT_HALF_HEIGHT = 14;

/** Shape of each profile, from the worst setback to the best surprise: fractions of half the height. */
const SHAPES: Record<AsymmetryProfile, { loss: readonly number[]; gain: readonly number[] }> = {
  convex: { loss: [0.25, 0.22, 0.15], gain: [0.2, 0.5, 1] },
  linear: { loss: [0.75, 0.5, 0.25], gain: [0.25, 0.5, 0.75] },
  concave: { loss: [1, 0.5, 0.2], gain: [0.15, 0.22, 0.25] },
};

const TONE: Record<AsymmetryProfile, string> = {
  convex: semantic.convex,
  linear: colors.outline,
  concave: semantic.ruin,
};

/**
 * Asymmetry mini-curve of DESIGN.md drawn with plain views (`guided-dilemma-flow`): losses hang below
 * the axis, gains rise above it. A fixed template per profile: no axes, figures or user data.
 */
export function AsymmetryBars({ profile, accessibilityLabel, lossLabel, gainLabel, testID }: Props) {
  const compact = lossLabel === undefined;
  const half = compact ? COMPACT_HALF_HEIGHT : HALF_HEIGHT;
  const { loss, gain } = SHAPES[profile];
  const color = TONE[profile];
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={compact ? styles.compact : styles.container}
      testID={testID}
    >
      <View style={[styles.plot, { height: half * 2 }]}>
        {loss.map((size, i) => (
          <View key={`loss-${i}`} style={[styles.bar, styles.lossBar, { marginTop: half, height: half * size, borderColor: color }]} />
        ))}
        {gain.map((size, i) => (
          <View key={`gain-${i}`} style={[styles.bar, { marginTop: half * (1 - size), height: half * size, backgroundColor: color }]} />
        ))}
        <View style={[styles.axis, { top: half }]} />
      </View>
      {compact ? null : (
        <View style={styles.legend}>
          <Text style={styles.legendText}>{lossLabel}</Text>
          <Text style={[styles.legendText, styles.legendEnd]}>{gainLabel}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.xs,
  },
  compact: {
    width: 64,
  },
  plot: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  bar: {
    flex: 1,
    borderRadius: radii.sm / 2,
  },
  lossBar: {
    borderWidth: 1,
  },
  axis: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.outline,
  },
  legend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  legendText: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
    flexShrink: 1,
  },
  legendEnd: {
    textAlign: 'right',
  },
});
