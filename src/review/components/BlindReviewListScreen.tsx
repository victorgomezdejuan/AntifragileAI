import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { getDatabase } from '@/db';
import { systemClock } from '@/lib/clock';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors, spacing, typography } from '@/theme';

import { listBlindReviews, promoteDueReviews, type BlindReviewAvailability, type BlindReviewSummary } from '../blindReview';
import { syncReviewReminders } from '../reminders';
import { BlindReviewCard } from './BlindReviewCard';

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; items: BlindReviewSummary[] };

const SECTIONS: readonly BlindReviewAvailability[] = ['available', 'scheduled', 'recorded', 'revealed'];

/**
 * Pestaña Revisión (D10): Revisiones a Ciegas Disponibles, Programadas, Registradas (pendientes de
 * revelar) y Reveladas (`blind-review-reveal`, D8). Al enfocarse escribe `pending_review` en las vencidas (`promoteDueReviews`, D4,
 * informativo y sin bloquear) y después recarga la lista. Solo muestra lo de `BlindReviewSummary`.
 */
export function BlindReviewListScreen() {
  const { t } = useTranslation();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        // Nunca lanza.
        await promoteDueReviews(getDatabase(), systemClock);
        // Nunca lanza; no bloquea la carga de la lista (`review-reminder`, D4).
        void syncReviewReminders(getDatabase(), systemClock);
        try {
          const items = await listBlindReviews(getDatabase(), systemClock);
          if (active) setState({ kind: 'ready', items });
        } catch {
          // Sin registrar el error: podría contener contenido del usuario.
          if (active) setState({ kind: 'error' });
        }
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  const items = state.kind === 'ready' ? state.items : [];
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="review-screen">
      <Text style={styles.title} accessibilityRole="header">
        {t(TAB_TITLE_KEYS.revision)}
      </Text>
      <Text style={styles.body}>{t('review.list.intro')}</Text>
      {state.kind === 'error' ? (
        <Text style={styles.error} accessibilityRole="alert" testID="review-load-error">
          {t('review.list.loadError')}
        </Text>
      ) : null}
      {state.kind === 'ready' && items.length === 0 ? (
        <Card testID="review-empty" style={styles.card}>
          <Text style={styles.cardTitle}>{t('review.list.empty.title')}</Text>
          <Text style={styles.body}>{t('review.list.empty.body')}</Text>
        </Card>
      ) : null}
      {SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => item.availability === section);
        if (sectionItems.length === 0) return null;
        return (
          <View key={section} style={styles.section} testID={`review-section-${section}`}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {t(`review.list.sections.${section}`)}
            </Text>
            {sectionItems.map((item) => (
              <BlindReviewCard key={item.decisionId} item={item} />
            ))}
          </View>
        );
      })}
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
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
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
