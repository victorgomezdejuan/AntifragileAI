import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip } from '@/components/ui';
import { colors, fontFamilies, spacing, typography } from '@/theme';

import type { CalibrationDirection, ClassIndexView } from '../calibration';

type ClassKey = 'canica' | 'ventana';

const CLASSES: readonly ClassKey[] = ['canica', 'ventana'];

/** Visible sign of the I_s figure (U+2212 for negative; no sign at 0), as in the overall indicator. */
const SIGN_BY_DIRECTION: Record<CalibrationDirection, string> = { over: '+', under: '−', none: '' };

function ClassRow({ classKey, view }: { classKey: ClassKey; view: ClassIndexView }) {
  const { t } = useTranslation();
  const testID = `calibration-class-${classKey}`;
  const label = t(`evaluation.class.${classKey}.chip`);
  if (view.status === 'empty') {
    return (
      <View style={styles.row} testID={testID}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.body} testID={`${testID}-empty`}>
          {t(`calibration.byClass.empty.${classKey}`)}
        </Text>
      </View>
    );
  }
  const indexText = t('calibration.indexPoints', {
    count: Math.abs(view.indexPoints),
    sign: SIGN_BY_DIRECTION[view.direction],
  });
  const directionText = t(`calibration.direction.${view.direction}`);
  return (
    <View style={styles.row} testID={testID}>
      <View
        style={styles.header}
        accessible
        accessibilityLabel={t('calibration.a11y.classIndex', { label, value: indexText, direction: directionText })}
      >
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.indexValue} testID={`${testID}-index-value`}>
          {indexText}
        </Text>
      </View>
      <Text style={styles.direction} testID={`${testID}-direction`}>
        {directionText}
      </Text>
      <Text style={styles.body} testID={`${testID}-means`}>
        {t('calibration.byClass.means', { confidence: view.confidencePoints, fulfillment: view.fulfillmentPoints })}
      </Text>
      <Text style={styles.body} testID={`${testID}-count`}>
        {t('calibration.byClass.count', { count: view.reviewCount })}
      </Text>
      {view.provisional ? (
        <Chip label={t('calibration.provisionalChip')} tone="neutral" testID={`${testID}-provisional`} />
      ) : null}
    </View>
  );
}

/**
 * Overconfidence Index per class (`calibration-by-exposure`, D7/D8): one row per class (Canica,
 * Ventana) with its own `n` and PROVISIONAL chip, or an empty row; the class name is plain text
 * (no coloured chip: a Ventana row is not a warning). The Canica note is always visible.
 */
export function ClassBreakdownCard({ byClass }: { byClass: Record<ClassKey, ClassIndexView> }) {
  const { t } = useTranslation();
  return (
    <Card testID="calibration-by-class" style={styles.card}>
      <Text style={styles.title}>{t('calibration.byClass.title')}</Text>
      {CLASSES.map((classKey) => (
        <ClassRow key={classKey} classKey={classKey} view={byClass[classKey]} />
      ))}
      <Text style={styles.note} testID="calibration-canica-note">
        {t('calibration.byClass.canicaNote')}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.lg,
  },
  title: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  row: {
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  header: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  label: {
    ...typography.labelLg,
    color: colors.onSurface,
  },
  indexValue: {
    ...typography.headlineMd,
    fontFamily: fontFamilies.mono.medium,
    fontVariant: ['tabular-nums'],
    color: colors.onSurface,
  },
  direction: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
});
