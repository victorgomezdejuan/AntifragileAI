import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { Card } from '@/components/ui';
import { getDatabase } from '@/db';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors, spacing, typography } from '@/theme';

import { loadCalibration, type CalibrationView } from '../calibration';
import { OverconfidenceIndicator } from './OverconfidenceIndicator';

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; view: CalibrationView };

/**
 * Pestaña Calibración (`overconfidence-index`, D9): al enfocarse recalcula el Índice de
 * Sobreconfianza desde las Revisiones reveladas (`loadCalibration`, nunca persistido). Solo lee:
 * no promueve Revisiones ni toca recordatorios. Solo muestra lo de `CalibrationView`.
 */
export function CalibrationScreen() {
  const { t } = useTranslation();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const view = await loadCalibration(getDatabase());
          if (active) setState({ kind: 'ready', view });
        } catch {
          // Sin registrar el error.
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
        {t(TAB_TITLE_KEYS.calibracion)}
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
      {state.kind === 'ready' && state.view.status === 'ready' ? <OverconfidenceIndicator view={state.view} /> : null}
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
