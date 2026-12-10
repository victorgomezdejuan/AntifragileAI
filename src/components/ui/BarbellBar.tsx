import { StyleSheet, Text, View } from 'react-native';

import { colors, radii, semantic, spacing, typography } from '@/theme';

/** Reparto de plantilla de la Barra Barbell (DESIGN.md): fijo, nunca calculado por el Motor. */
export const BARBELL_TEMPLATE = { safe: 9, bet: 1 } as const;

const BAR_HEIGHT = 8;

type Props = {
  /** Etiqueta accesible de la barra completa (i18n en quien la usa). */
  accessibilityLabel: string;
  /** Leyenda del segmento neutro (~90). */
  safeLabel: string;
  /** Leyenda del segmento esmeralda (~10). */
  betLabel: string;
  testID?: string;
};

/**
 * Barra Barbell (`decision-barbell-structure`, DESIGN.md): segmentada 9:1, neutro (parte segura) y
 * esmeralda (apuesta convexa), con leyenda de texto para no depender del color. Es una plantilla
 * estructural: no muestra cifras calculadas ni texto del usuario.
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
  // Neutro (parte segura) y esmeralda (apuesta convexa); nunca coral.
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
