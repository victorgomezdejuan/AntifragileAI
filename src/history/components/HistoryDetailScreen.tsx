import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton } from '@/components/ui';
import { getDatabase } from '@/db';
import { systemClock } from '@/lib/clock';
import type { BlindReviewRevealView } from '@/review';
import { BlindReviewReveal } from '@/review/components/BlindReviewReveal';
import { colors, radii, spacing, typography } from '@/theme';

import { archiveDecision } from '../archive';
import { HistoryError } from '../errors';
import { loadDecisionHistory, type DecisionHistoryView } from '../history';
import { HistoryChips } from './HistoryCard';

type Props = {
  /** `null` = invalid id (not available). */
  decisionId: number | null;
};

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'unavailable' }
  | { kind: 'ready'; view: DecisionHistoryView; reveal: BlindReviewRevealView | null };

type ErrorKey = 'not_found' | 'not_archivable' | 'generic';

/**
 * Read-only detail of a Decision (`decision-history`, D10). Revealed: the existing
 * `BlindReviewReveal` comparison (from `loadRevealedReview`, D8) plus the archive action or the
 * Archived chip. Not revealed: only the closed header and the shield note (never Sealed Reasoning);
 * a recorded one links to `/blind-review/[id]` to reveal it there. Archiving asks for confirmation
 * and is neutral (no coral).
 */
export function HistoryDetailScreen({ decisionId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>(decisionId === null ? { kind: 'unavailable' } : { kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);

  const load = useCallback(async (): Promise<LoadState> => {
    if (decisionId === null) return { kind: 'unavailable' };
    const result = await loadDecisionHistory(getDatabase(), decisionId);
    return result.status === 'ready' ? { kind: 'ready', view: result.view, reveal: result.reveal } : { kind: 'unavailable' };
  }, [decisionId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      load().then(
        (next) => {
          if (active) setState(next);
        },
        () => {
          // Do not log the error: it could contain user content.
          if (active) setState({ kind: 'error' });
        },
      );
      return () => {
        active = false;
      };
    }, [load]),
  );

  const archive = async () => {
    if (decisionId === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      await archiveDecision(getDatabase(), systemClock, decisionId);
      setState(await load());
    } catch (caught) {
      // Code only: never user content or console logging.
      setError(caught instanceof HistoryError ? caught.code : 'generic');
    } finally {
      setBusy(false);
    }
  };

  const confirmArchive = () => {
    if (busy) return;
    Alert.alert(t('history.archiveDialog.title'), t('history.archiveDialog.body'), [
      { text: t('history.archiveDialog.cancel'), style: 'cancel' },
      { text: t('history.archiveDialog.confirm'), onPress: () => void archive() },
    ]);
  };

  const errorMessage = error ? (
    <Text style={styles.error} accessibilityRole="alert" testID="history-detail-error-message">
      {t(`history.errors.${error}`)}
    </Text>
  ) : null;

  if (state.kind === 'loading') {
    return <View style={styles.screen} testID="history-detail-loading" />;
  }

  if (state.kind === 'error' || state.kind === 'unavailable') {
    const isError = state.kind === 'error';
    return (
      <View style={[styles.screen, styles.padded]} testID={isError ? 'history-detail-error' : 'history-detail-unavailable'}>
        <Card style={styles.card}>
          <Text style={isError ? styles.error : styles.body} accessibilityRole={isError ? 'alert' : undefined}>
            {isError ? t('history.detail.loadError') : t('history.detail.unavailable')}
          </Text>
          <GhostButton label={t('review.form.back')} onPress={() => router.back()} testID="history-detail-back" />
        </Card>
      </View>
    );
  }

  const { view, reveal } = state;

  if (reveal) {
    const footer = view.isArchived ? (
      <View style={styles.chips}>
        <Chip label={t('history.archivedChip')} tone="neutral" testID="history-detail-archived" />
      </View>
    ) : view.canArchive ? (
      <View style={styles.archive}>
        <Text style={styles.note}>{t('history.detail.archiveNote')}</Text>
        {errorMessage}
        <GhostButton
          label={t('history.detail.archive')}
          onPress={confirmArchive}
          disabled={busy}
          testID="history-archive-button"
        />
      </View>
    ) : null;
    return <BlindReviewReveal view={reveal} onBackToList={() => router.back()} footer={footer} />;
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="history-detail-screen">
      <HistoryChips item={view} idPrefix="history-detail" />
      {/* Chosen Option and Dilemma: user content, not routed through i18n. */}
      <Text style={styles.option} accessibilityRole="header" testID="history-detail-option">
        {view.chosenOption.description}
      </Text>
      <Text style={styles.note} numberOfLines={2}>
        {view.dilemmaText}
      </Text>
      <View style={styles.shield} testID="history-detail-sealed">
        <Text style={styles.label}>{t('review.form.shieldTitle')}</Text>
        <Text style={styles.body}>{t('history.detail.sealedNote')}</Text>
      </View>
      {errorMessage}
      {view.lifecycle === 'reviewed' ? (
        <GhostButton
          label={t('history.detail.goToReview')}
          onPress={() => router.push({ pathname: '/blind-review/[id]', params: { id: String(view.decisionId) } })}
          testID="history-detail-go-to-review"
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  padded: {
    padding: spacing.screenMargin,
  },
  content: {
    padding: spacing.screenMargin,
    gap: spacing.md,
  },
  card: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  archive: {
    gap: spacing.sm,
  },
  option: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  label: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  note: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  // Anti-hindsight shield: neutral (no numbers).
  shield: {
    gap: spacing.xs,
    padding: spacing.md,
    borderColor: colors.outlineVariant,
    borderWidth: 1,
    borderRadius: radii.DEFAULT,
    backgroundColor: colors.surfaceContainerLow,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
