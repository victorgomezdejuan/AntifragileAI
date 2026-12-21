import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton } from '@/components/ui';
import { getDatabase } from '@/db';
import { systemClock } from '@/lib/clock';
import type { BlindReviewRevealView } from '@/review';
import { BlindReviewReveal } from '@/review/components/BlindReviewReveal';
import { ProcessReflectionPanel } from '@/review/components/ProcessReflectionPanel';
import { colors, radii, spacing, typography } from '@/theme';

import { archiveDecision } from '../archive';
import { deleteDecision } from '../delete';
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

/** Error tagged by the action that failed: archive keys (`history.errors.*`) or delete keys (`history.deleteErrors.*`). */
type ActionError =
  | { action: 'archive'; code: 'not_found' | 'not_archivable' | 'generic' }
  | { action: 'delete'; code: 'not_found' | 'state_conflict' | 'generic' };

/**
 * Read-only detail of a Decision (`decision-history`, D10). Revealed: the existing
 * `BlindReviewReveal` comparison (from `loadRevealedReview`, D8) plus the archive action or the
 * Archived chip. Not revealed: only the closed header and the shield note (never Sealed Reasoning);
 * a recorded one links to `/blind-review/[id]` to reveal it there. Archiving asks for confirmation
 * and is neutral (no coral). Both branches offer "Delete Decision" (`decision-delete`, D7/D8): a
 * neutral action with a Cancel/Delete dialog that shows no user or sealed content; on success it
 * returns to `/history`, on failure it stays with a `history.deleteErrors.*` message.
 */
export function HistoryDetailScreen({ decisionId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>(decisionId === null ? { kind: 'unavailable' } : { kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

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
      const code = caught instanceof HistoryError ? caught.code : 'generic';
      setError({ action: 'archive', code: code === 'state_conflict' ? 'generic' : code });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (decisionId === null || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteDecision(getDatabase(), systemClock, decisionId);
      router.dismissTo('/history');
    } catch (caught) {
      // Code only: never user content or console logging.
      const code = caught instanceof HistoryError ? caught.code : 'generic';
      setError({ action: 'delete', code: code === 'not_archivable' ? 'generic' : code });
      setDeleting(false);
    }
  };

  const confirmDelete = () => {
    if (deleting) return;
    Alert.alert(t('history.deleteDialog.title'), t('history.deleteDialog.body'), [
      { text: t('history.deleteDialog.cancel'), style: 'cancel' },
      { text: t('history.deleteDialog.confirm'), style: 'destructive', onPress: () => void remove() },
    ]);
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
      {error.action === 'delete' ? t(`history.deleteErrors.${error.code}`) : t(`history.errors.${error.code}`)}
    </Text>
  ) : null;

  const deleteSection = (
    <View style={styles.section}>
      <Text style={styles.note} testID="history-detail-delete-note">
        {t('history.detail.deleteNote')}
      </Text>
      <GhostButton
        label={t('history.detail.delete')}
        onPress={confirmDelete}
        disabled={deleting || busy}
        testID="history-delete-button"
      />
    </View>
  );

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
    const archiveSection = view.isArchived ? (
      <View style={styles.chips}>
        <Chip label={t('history.archivedChip')} tone="neutral" testID="history-detail-archived" />
      </View>
    ) : view.canArchive ? (
      <View style={styles.section}>
        <Text style={styles.note}>{t('history.detail.archiveNote')}</Text>
        <GhostButton
          label={t('history.detail.archive')}
          onPress={confirmArchive}
          disabled={busy || deleting}
          testID="history-archive-button"
        />
      </View>
    ) : null;
    const footer = (
      <View style={styles.section}>
        {archiveSection}
        {errorMessage}
        {deleteSection}
      </View>
    );
    // `review-process-reflection` (D5/D7): remounted when archiving so an archived Decision without a
    // reflection stops offering the form.
    const reflection = (
      <ProcessReflectionPanel key={view.isArchived ? 'archived' : 'current'} decisionId={reveal.decisionId} />
    );
    return <BlindReviewReveal view={reveal} onBackToList={() => router.back()} footer={footer} reflection={reflection} />;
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
      {deleteSection}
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
  section: {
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
