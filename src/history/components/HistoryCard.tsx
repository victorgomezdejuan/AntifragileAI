import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui';
import { REVIEW_CLASS_TONES } from '@/review/components/BlindReviewCard';
import { colors, components, spacing, typography } from '@/theme';

import type { DecisionHistorySummary } from '../history';

type Props = { item: DecisionHistorySummary };

/** Chips shared by the history card and the unrevealed detail header (all neutral but the class). */
export function HistoryChips({ item, idPrefix }: { item: DecisionHistorySummary; idPrefix: string }) {
  const { t } = useTranslation();
  const id = item.decisionId;
  return (
    <View style={styles.chips}>
      {/* Coral only on the Ventana class chip. */}
      <Chip
        label={t(`evaluation.class.${item.reversibilityClass}.chip`)}
        tone={REVIEW_CLASS_TONES[item.reversibilityClass]}
        testID={`${idPrefix}-class-${id}`}
      />
      {item.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
      <Chip label={t(`history.lifecycle.${item.lifecycle}`)} tone="neutral" testID={`${idPrefix}-lifecycle-${id}`} />
      {item.isReverted ? <Chip label={t('history.revertedChip')} tone="neutral" testID={`${idPrefix}-reverted-${id}`} /> : null}
      {item.isArchived ? <Chip label={t('history.archivedChip')} tone="neutral" testID={`${idPrefix}-archived-${id}`} /> : null}
    </View>
  );
}

/**
 * History list card (`decision-history`, D10). Only shows what `DecisionHistorySummary` provides:
 * class, status quo, lifecycle, Reverted/Archived chips, chosen Option and Dilemma. Opens
 * `/history/[id]` (only the numeric id goes in the route).
 */
export function HistoryCard({ item }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const id = item.decisionId;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('history.item.a11yOpen', { option: item.chosenOption.description })}
      onPress={() => router.push({ pathname: '/history/[id]', params: { id: String(id) } })}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      testID={`history-item-${id}`}
    >
      <HistoryChips item={item} idPrefix="history-item" />
      <Text style={styles.label}>{t('review.card.chosenOption')}</Text>
      {/* Chosen Option and Dilemma: user content, not routed through i18n. */}
      <Text style={styles.option} testID={`history-item-option-${id}`}>
        {item.chosenOption.description}
      </Text>
      <Text style={styles.dilemma} numberOfLines={2}>
        {item.dilemmaText}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: components.card.backgroundColor,
    borderColor: components.card.borderColor,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: components.card.borderRadius,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  label: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  option: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  dilemma: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  pressed: {
    opacity: 0.6,
  },
});
