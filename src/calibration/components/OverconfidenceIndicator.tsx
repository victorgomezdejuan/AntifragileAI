import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip } from '@/components/ui';
import { colors, fontFamilies, radii, spacing, typography } from '@/theme';

import type { CalibrationView } from '../calibration';

type Ready = Extract<CalibrationView, { status: 'ready' }>;

/** Signo visible de la cifra de I_s (U+2212 para el negativo; sin signo en 0). */
const SIGN_BY_DIRECTION: Record<Ready['direction'], string> = { over: '+', under: '−', none: '' };

type BarProps = {
  label: string;
  value: string;
  points: number;
  fillColor: string;
  accessibilityLabel: string;
  testID: string;
};

/** Barra plana (DESIGN.md, Shapes): pista `surfaceContainerHigh` y relleno de ancho `points%`. */
function PointsBar({ label, value, points, fillColor, accessibilityLabel, testID }: BarProps) {
  return (
    <View style={styles.bar} testID={testID} accessible accessibilityLabel={accessibilityLabel}>
      <View style={styles.barHeader}>
        <Text style={styles.barLabel}>{label}</Text>
        <Text style={styles.barValue}>{value}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${points}%`, backgroundColor: fillColor }]} testID={`${testID}-fill`} />
      </View>
    </View>
  );
}

/**
 * Indicador de I_s (D6/D7): cifra con signo en JetBrains Mono, dirección por signo, dos barras planas
 * con "N de 100", número de revisiones y, si `provisional`, chip neutro y nota. Sin `%`, sin coral
 * ni ámbar y sin umbrales de gravedad.
 */
export function OverconfidenceIndicator({ view }: { view: Ready }) {
  const { t } = useTranslation();
  const indexText = t('calibration.indexPoints', {
    count: Math.abs(view.indexPoints),
    sign: SIGN_BY_DIRECTION[view.direction],
  });
  const directionText = t(`calibration.direction.${view.direction}`);
  const confidenceValue = t('calibration.pointsOutOf100', { value: view.confidencePoints });
  const fulfillmentValue = t('calibration.pointsOutOf100', { value: view.fulfillmentPoints });
  return (
    <Card testID="calibration-indicator" style={styles.card}>
      <View
        style={styles.indexBlock}
        testID="calibration-index"
        accessible
        accessibilityLabel={t('calibration.a11y.index', { value: indexText, direction: directionText })}
      >
        <Text style={styles.indexLabel}>{t('calibration.indexLabel')}</Text>
        <Text style={styles.indexValue} testID="calibration-index-value">
          {indexText}
        </Text>
        <Text style={styles.direction} testID="calibration-direction">
          {directionText}
        </Text>
      </View>
      <PointsBar
        testID="calibration-confidence"
        label={t('calibration.confidenceLabel')}
        value={confidenceValue}
        points={view.confidencePoints}
        fillColor={colors.onSurfaceVariant}
        accessibilityLabel={t('calibration.a11y.confidenceBar', { value: view.confidencePoints })}
      />
      <PointsBar
        testID="calibration-fulfillment"
        label={t('calibration.fulfillmentLabel')}
        value={fulfillmentValue}
        points={view.fulfillmentPoints}
        fillColor={colors.primary}
        accessibilityLabel={t('calibration.a11y.fulfillmentBar', { value: view.fulfillmentPoints })}
      />
      <Text style={styles.count} testID="calibration-count">
        {t('calibration.count', { count: view.reviewCount })}
      </Text>
      {view.provisional ? (
        <View style={styles.provisional}>
          <Chip label={t('calibration.provisionalChip')} tone="neutral" testID="calibration-provisional" />
          <Text style={styles.note} testID="calibration-provisional-note">
            {t('calibration.provisionalNote')}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  indexBlock: {
    gap: spacing.xs,
  },
  indexLabel: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  indexValue: {
    ...typography.display,
    fontFamily: fontFamilies.mono.medium,
    fontVariant: ['tabular-nums'],
    color: colors.onSurface,
  },
  direction: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  bar: {
    gap: spacing.xs,
  },
  barHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  barLabel: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  barValue: {
    ...typography.labelLg,
    color: colors.onSurface,
  },
  track: {
    height: spacing.sm,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceContainerHigh,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radii.full,
  },
  count: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  provisional: {
    gap: spacing.sm,
  },
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
});
