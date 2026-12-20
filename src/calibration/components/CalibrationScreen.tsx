import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { SettingsLinkRow } from '@/components/SettingsLinkRow';
import { Card } from '@/components/ui';
import { getDatabase } from '@/db';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors, spacing, typography } from '@/theme';

import { loadCalibration, type CalibrationView } from '../calibration';
import { ClassBreakdownCard } from './ClassBreakdownCard';
import { ExposureCard } from './ExposureCard';
import { OverconfidenceIndicator } from './OverconfidenceIndicator';

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; view: CalibrationView };

/**
 * Calibration tab (`overconfidence-index`, D9): on focus it recomputes the Overconfidence Index
 * from the revealed Reviews (`loadCalibration`, never persisted). Read-only: it does not promote
 * Reviews or touch reminders. It only shows what `CalibrationView` contains (since
 * `calibration-by-exposure` also the exposure counts and the index per class), plus the link to the
 * Decision history (`decision-history`).
 */
export function CalibrationScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const view = await loadCalibration(getDatabase());
          if (active) setState({ kind: 'ready', view });
        } catch {
          // Without logging the error.
          if (active) setState({ kind: 'error' });
        }
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="calibration-screen">
      <Text style={styles.title} accessibilityRole="header">
        {t(TAB_TITLE_KEYS.calibration)}
      </Text>
      <Text style={styles.body}>{t('calibration.explainer')}</Text>
      {state.kind === 'error' ? (
        <Text style={styles.error} accessibilityRole="alert" testID="calibration-load-error">
          {t('calibration.loadError')}
        </Text>
      ) : null}
      {state.kind === 'ready' && state.view.status === 'empty' ? (
        <Card testID="calibration-empty" style={styles.card}>
          <Text style={styles.cardTitle}>{t('calibration.empty.title')}</Text>
          <Text style={styles.body}>{t('calibration.empty.body')}</Text>
        </Card>
      ) : null}
      {/* `calibration-by-exposure` (D7): exposure above the I_s indicator, class breakdown below. */}
      {state.kind === 'ready' && state.view.status === 'ready' ? (
        <>
          <ExposureCard exposure={state.view.exposure} />
          <OverconfidenceIndicator view={state.view} />
          <ClassBreakdownCard byClass={state.view.byClass} />
        </>
      ) : null}
      {/* `decision-history` (D10): always visible, also in the empty and error states. */}
      <SettingsLinkRow
        label={t('calibration.historyLink')}
        onPress={() => router.push('/history')}
        testID="calibration-history-link"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.screenMargin,
    gap: spacing.md,
  },
  title: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  card: {
    gap: spacing.md,
  },
  cardTitle: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
