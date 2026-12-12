import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BarbellBar, Chip, type ChipTone } from '@/components/ui';
import type { ReversibilityClass } from '@/db';
import { colors, components, semantic, spacing, typography } from '@/theme';

import type { ActiveDecisionSummary } from '../activeDecisions';
import type { Validity } from '../validity';

/** Banda y chip de clase (D10): esmeralda Canica, coral Ventana. */
export const CLASS_COLORS: Record<ReversibilityClass, string> = {
  canica: semantic.convex,
  ventana: semantic.ruin,
};
export const CLASS_TONES: Record<ReversibilityClass, ChipTone> = { canica: 'convex', ventana: 'ruin' };
/** Chip de Validez (D10): Fresh esmeralda, Aging ámbar, Stale coral; con texto, no solo color. */
export const VALIDITY_TONES: Record<Validity, ChipTone> = { fresh: 'convex', aging: 'heuristic', stale: 'ruin' };

type Props = { item: ActiveDecisionSummary };

/**
 * Tarjeta de Decisión (DESIGN.md) de la pestaña Activas. Solo muestra lo que trae el resumen
 * cerrado (D3): nunca Razonamiento Sellado; el Barbell solo como Barra de plantilla (D4).
 * Pulsarla solo navega al Check-in de Supuestos (`assumption-checkin`, D8): la Validez no se edita.
 */
export function ActiveDecisionCard({ item }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = item;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('activas.card.a11yCheckin', { option: item.chosenOption.description })}
      onPress={() => router.push({ pathname: '/checkin/[id]', params: { id: String(id) } })}
      style={({ pressed }) => pressed && styles.pressed}
      testID={`active-decision-${id}`}
    >
      {/* La banda lateral de 3px es el borde izquierdo de la propia tarjeta (DESIGN.md). */}
      <View
        style={[styles.card, { borderLeftColor: CLASS_COLORS[item.reversibilityClass] }]}
        testID={`active-decision-band-${id}`}
      >
        <View style={styles.chips}>
          <Chip
            label={t(`evaluation.class.${item.reversibilityClass}.chip`)}
            tone={CLASS_TONES[item.reversibilityClass]}
            testID={`active-decision-class-${id}`}
          />
          <Chip
            label={t(`activas.validity.${item.validity}`)}
            tone={VALIDITY_TONES[item.validity]}
            testID={`active-decision-validity-${id}`}
          />
          {item.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
          {/* Check-in pendiente (`checkin-reminders`, D9): ámbar de aviso no crítico, nunca coral. */}
          {item.checkinDue ? (
            <Chip label={t('activas.card.checkinDue')} tone="heuristic" testID={`active-decision-checkin-due-${id}`} />
          ) : null}
        </View>
        <Text style={styles.label}>{t('activas.card.chosenOption')}</Text>
        <Text style={styles.option} testID={`active-decision-option-${id}`}>
          {item.chosenOption.description}
        </Text>
        <Text style={styles.dilemma} numberOfLines={2} testID={`active-decision-dilemma-${id}`}>
          {item.dilemmaText}
        </Text>
        {item.hasBarbell ? (
          <View style={styles.barbell}>
            <BarbellBar
              accessibilityLabel={t('commit.barbell.bar.a11y')}
              safeLabel={t('commit.barbell.bar.safeLegend')}
              betLabel={t('commit.barbell.bar.betLegend')}
              testID={`active-decision-barbell-${id}`}
            />
            <Text style={styles.note}>{t('activas.card.barbell')}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const BAND_WIDTH = 3;

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: components.card.backgroundColor,
    borderColor: components.card.borderColor,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: BAND_WIDTH,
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
  barbell: {
    gap: spacing.sm,
  },
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  pressed: {
    opacity: 0.6,
  },
});
