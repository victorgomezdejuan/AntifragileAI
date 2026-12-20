import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip } from '@/components/ui';
import { colors, spacing, typography } from '@/theme';

import type { ExposureSummary } from '../exposure';

type Row = { key: 'held' | 'exceeded' | 'notComparable' | 'unexpectedGain'; testID: string };

const ROWS: readonly Row[] = [
  { key: 'held', testID: 'calibration-exposure-held' },
  { key: 'exceeded', testID: 'calibration-exposure-exceeded' },
  { key: 'notComparable', testID: 'calibration-exposure-not-comparable' },
  { key: 'unexpectedGain', testID: 'calibration-exposure-unexpected-gain' },
];

/**
 * Exposure summary (`calibration-by-exposure`, D6–D8): counts "N of M" (M = Reviews with the loss
 * recorded), never rates, `%` or bars; `n`, neutral PROVISIONAL chip if recorded < 5, a note for
 * Reviews recorded before v11, and an empty note when none recorded the loss. Neutral tones only:
 * the colour does not judge an aggregate.
 */
export function ExposureCard({ exposure }: { exposure: ExposureSummary }) {
  const { t } = useTranslation();
  return (
    <Card testID="calibration-exposure" style={styles.card}>
      <Text style={styles.title}>{t('calibration.exposure.title')}</Text>
      <Text style={styles.body}>{t('calibration.exposure.body')}</Text>
      {exposure.recordedCount === 0 ? (
        <Text style={styles.body} testID="calibration-exposure-empty">
          {t('calibration.exposure.empty')}
        </Text>
      ) : (
        <>
          {ROWS.map(({ key, testID }) => {
            const label = t(`calibration.exposure.${key}`);
            const value = t('calibration.exposure.outOf', { count: exposure[key], total: exposure.recordedCount });
            return (
              <View
                key={key}
                style={styles.row}
                testID={testID}
                accessible
                accessibilityLabel={t('calibration.a11y.exposureRow', { label, value })}
              >
                <Text style={styles.rowLabel}>{label}</Text>
                <Text style={styles.rowValue} testID={`${testID}-value`}>
                  {value}
                </Text>
              </View>
            );
          })}
          <Text style={styles.body} testID="calibration-exposure-count">
            {t('calibration.exposure.count', { count: exposure.recordedCount })}
          </Text>
          {exposure.provisional ? (
            <View style={styles.provisional}>
              <Chip label={t('calibration.provisionalChip')} tone="neutral" testID="calibration-exposure-provisional" />
              <Text style={styles.note} testID="calibration-exposure-provisional-note">
                {t('calibration.exposure.provisionalNote')}
              </Text>
            </View>
          ) : null}
        </>
      )}
      {exposure.notRecordedCount > 0 ? (
        <Text style={styles.note} testID="calibration-exposure-not-recorded">
          {t('calibration.exposure.notRecorded', { count: exposure.notRecordedCount })}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  title: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowLabel: {
    ...typography.bodyMd,
    color: colors.onSurface,
    flexShrink: 1,
  },
  rowValue: {
    ...typography.labelLg,
    color: colors.onSurface,
  },
  provisional: {
    gap: spacing.sm,
  },
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
});
