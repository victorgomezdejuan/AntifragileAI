import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip, type ChipTone } from '@/components/ui';
import type { ReversibilityClass } from '@/db';
import { colors, components, spacing, typography } from '@/theme';

import type { BlindReviewSummary } from '../blindReview';

/** Chip de clase: esmeralda Canica, coral Ventana (único coral permitido en Revisión). */
export const REVIEW_CLASS_TONES: Record<ReversibilityClass, ChipTone> = { canica: 'convex', ventana: 'ruin' };

type Props = { item: BlindReviewSummary };

/**
 * Tarjeta de la lista de Revisión (D10). Solo muestra lo que trae `BlindReviewSummary` (clase,
 * statu quo, Opción elegida, Dilema y chip `REVERTIDA` neutro): nunca Razonamiento Sellado ni
 * Barra Barbell (D2). Disponible, Registrada y Revelada (`blind-review-reveal`) abren
 * `/blind-review/[id]`; Programada no es pulsable y muestra los días enteros que faltan.
 */
export function BlindReviewCard({ item }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const id = item.decisionId;
  const body = (
    <>
      <View style={styles.chips}>
        <Chip
          label={t(`evaluation.class.${item.reversibilityClass}.chip`)}
          tone={REVIEW_CLASS_TONES[item.reversibilityClass]}
          testID={`review-item-class-${id}`}
        />
        {item.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
        {item.isReverted ? <Chip label={t('review.card.reverted')} tone="neutral" testID={`review-item-reverted-${id}`} /> : null}
      </View>
      <Text style={styles.label}>{t('review.card.chosenOption')}</Text>
      {/* Opción elegida y Dilema: contenido del usuario, no pasa por i18n. */}
      <Text style={styles.option} testID={`review-item-option-${id}`}>
        {item.chosenOption.description}
      </Text>
      <Text style={styles.dilemma} numberOfLines={2}>
        {item.dilemmaText}
      </Text>
      {item.availability === 'scheduled' && item.daysUntilAvailable !== null ? (
        <Text style={styles.note} testID={`review-item-days-${id}`}>
          {t('review.list.availableIn', { count: item.daysUntilAvailable })}
        </Text>
      ) : null}
      {item.availability === 'recorded' ? (
        <Text style={styles.note}>{t('review.list.recordedNote')}</Text>
      ) : null}
      {item.availability === 'revealed' ? (
        <Text style={styles.note}>{t('review.list.revealedNote')}</Text>
      ) : null}
    </>
  );

  if (item.availability === 'scheduled') {
    return (
      <View style={styles.card} testID={`review-item-${id}`}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('review.list.a11yOpen', { option: item.chosenOption.description })}
      onPress={() => router.push({ pathname: '/blind-review/[id]', params: { id: String(id) } })}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      testID={`review-item-${id}`}
    >
      {body}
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
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  pressed: {
    opacity: 0.6,
  },
});
