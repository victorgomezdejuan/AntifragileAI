import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, semantic, spacing, typography } from '@/theme';

/** Template split of the Barbell bar (DESIGN.md): fixed, never computed by the Engine. */
export const BARBELL_TEMPLATE = { safe: 9, bet: 1 } as const;

const BAR_HEIGHT = 8;

type Props = {
  /** Accessible label of the whole bar (i18n done by the caller). */
  accessibilityLabel: string;
  /** Legend of the neutral segment (~90). */
  safeLabel: string;
  /** Legend of the emerald segment (~10). */
  betLabel: string;
  testID?: string;
};

/**
 * Barbell bar (`decision-barbell-structure`, DESIGN.md): segmented 9:1, neutral (safe part) and
 * emerald (convex bet), with a text legend so it does not depend on color. It is a structural
 * template: it shows no computed figures and no user text.
 */
export function BarbellBar({ accessibilityLabel, safeLabel, betLabel, testID }: Props) {
  return (
    <View accessible accessibilityLabel={accessibilityLabel} style={styles.container} testID={testID}>
      <View style={styles.bar}>
        <View style={[styles.segment, styles.safeFlex, styles.safeColor]} testID={testID ? `${testID}-safe` : undefined} />
        <View style={[styles.segment, styles.betFlex, styles.betColor]} testID={testID ? `${testID}-bet` : undefined} />
      </View>
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.safeColor]} />
          <Text style={styles.legendText}>{safeLabel}</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.swatch, styles.betColor]} />
          <Text style={styles.legendText}>{betLabel}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  bar: {
    flexDirection: 'row',
    height: BAR_HEIGHT,
    gap: spacing.xs / 2,
    borderRadius: radii.DEFAULT,
    overflow: 'hidden',
  },
  segment: {
    height: BAR_HEIGHT,
  },
  safeFlex: {
    flex: BARBELL_TEMPLATE.safe,
  },
  betFlex: {
    flex: BARBELL_TEMPLATE.bet,
  },
  // Neutral (safe part) and emerald (convex bet); never coral.
  safeColor: {
    backgroundColor: colors.outline,
  },
  betColor: {
    backgroundColor: semantic.convex,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  swatch: {
    width: BAR_HEIGHT,
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
  },
  legendText: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
    flexShrink: 1,
  },
});
