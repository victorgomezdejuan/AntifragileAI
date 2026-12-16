import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Chip, GhostButton } from '@/components/ui';
import { getDatabase } from '@/db';
import { systemClock } from '@/lib/clock';
import { colors, components, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

import { deleteDiscardedDilemma, listDiscarded, type DiscardedSummary } from '../discard';

const PREVIEW_LENGTH = 80;

const preview = (text: string) => (text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text);

/**
 * Intake "Discarded" section: only shown if there is at least one discarded Dilemma. Rows do not
 * navigate (a discarded Dilemma is not editable); each one offers "Delete" with confirmation.
 */
export function DiscardedList() {
  const { t } = useTranslation();
  const [discarded, setDiscarded] = useState<DiscardedSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);

  const load = useCallback(() => {
    let active = true;
    listDiscarded(getDatabase()).then(
      (result) => {
        if (active) setDiscarded(result);
      },
      () => {
        // The error is not logged: it could contain user content in the future.
        if (active) setDiscarded([]);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  // Reloaded every time the tab gains focus (e.g. when returning after discarding in the editor).
  useFocusEffect(load);

  const remove = async (id: number) => {
    setDeleting(id);
    setFailed(false);
    try {
      await deleteDiscardedDilemma(getDatabase(), systemClock, id);
    } catch {
      // The error is not logged: the policy is to log nothing about Dilemmas.
      setFailed(true);
    }
    setDeleting(null);
    load();
  };

  const confirmDelete = (id: number) => {
    Alert.alert(t('intake.discarded.confirmTitle'), t('intake.discarded.confirmBody'), [
      { text: t('intake.discard.cancel'), style: 'cancel' },
      { text: t('intake.discarded.delete'), style: 'destructive', onPress: () => void remove(id) },
    ]);
  };

  if (discarded === null || (discarded.length === 0 && !failed)) return null;

  return (
    <View style={styles.container} testID="discarded-list">
      <Text style={styles.section} accessibilityRole="header">
        {t('intake.discarded.label')}
      </Text>
      {failed ? (
        <Text style={styles.error} accessibilityRole="alert" testID="discarded-error">
          {t('intake.discarded.failed')}
        </Text>
      ) : null}
      {discarded.map((dilemma) => (
        <View key={dilemma.id} style={styles.row} testID={`discarded-row-${dilemma.id}`}>
          <Text style={styles.text} numberOfLines={2}>
            {dilemma.text}
          </Text>
          <View style={styles.meta}>
            <Chip label={t('intake.discarded.chip')} tone="neutral" />
            <GhostButton
              label={t('intake.discarded.delete')}
              accessibilityLabel={t('intake.discarded.deleteLabel', { preview: preview(dilemma.text) })}
              onPress={() => confirmDelete(dilemma.id)}
              disabled={deleting !== null}
              testID={`discarded-delete-${dilemma.id}`}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: components.card.backgroundColor,
    borderColor: components.card.borderColor,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: components.card.borderRadius,
  },
  text: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
