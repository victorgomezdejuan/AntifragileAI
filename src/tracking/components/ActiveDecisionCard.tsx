import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BarbellBar, Chip, GhostButton, PrimaryButton, type ChipTone } from '@/components/ui';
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
 * Pulsar su contenido solo navega al Check-in de Supuestos (`assumption-checkin`, D8): la Validez no
 * se edita. Con la Alerta de Reevaluación (`stale-reevaluation`, D9) muestra el bloque de la alerta
 * (coral si está pendiente, neutro atenuado si ya se respondió) y un botón **hermano** del contenido
 * pulsable (no anidado, por accesibilidad) que abre `/reevaluation/[id]`.
 */
export function ActiveDecisionCard({ item }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = item;
  const pendingAlert = item.reevaluation === 'pending';
  const openReevaluation = () => router.push({ pathname: '/reevaluation/[id]', params: { id: String(id) } });
  return (
    // La banda lateral de 3px es el borde izquierdo de la propia tarjeta (DESIGN.md).
    <View
      style={[styles.card, { borderLeftColor: CLASS_COLORS[item.reversibilityClass] }]}
      testID={`active-decision-band-${id}`}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('activeDecisions.card.a11yCheckin', { option: item.chosenOption.description })}
        onPress={() => router.push({ pathname: '/checkin/[id]', params: { id: String(id) } })}
        style={({ pressed }) => [styles.content, pressed && styles.pressed]}
        testID={`active-decision-${id}`}
      >
        <View style={styles.chips}>
          <Chip
            label={t(`evaluation.class.${item.reversibilityClass}.chip`)}
            tone={CLASS_TONES[item.reversibilityClass]}
            testID={`active-decision-class-${id}`}
          />
          <Chip
            label={t(`activeDecisions.validity.${item.validity}`)}
            tone={VALIDITY_TONES[item.validity]}
            testID={`active-decision-validity-${id}`}
          />
          {item.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
          {/* Check-in pendiente (`checkin-reminders`, D9): ámbar de aviso no crítico, nunca coral. */}
          {item.checkinDue ? (
            <Chip label={t('activeDecisions.card.checkinDue')} tone="heuristic" testID={`active-decision-checkin-due-${id}`} />
          ) : null}
        </View>
        <Text style={styles.label}>{t('activeDecisions.card.chosenOption')}</Text>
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
            <Text style={styles.note}>{t('activeDecisions.card.barbell')}</Text>
          </View>
        ) : null}
      </Pressable>
      {item.reevaluation !== 'none' ? (
        <View style={styles.reevaluation}>
          <View testID={`active-decision-reevaluation-${id}`}>
            {pendingAlert ? (
              <>
                {/* Coral permitido: Alerta de una Decisión Stale (CONSTRAINTS.md). */}
                <Text style={styles.alertTitle}>{t('activeDecisions.card.reevaluation.pendingTitle')}</Text>
                <Text style={styles.alertBody}>{t('activeDecisions.card.reevaluation.pending')}</Text>
              </>
            ) : (
              <Text style={styles.note}>{t(`activeDecisions.card.reevaluation.${item.reevaluation}`)}</Text>
            )}
          </View>
          {pendingAlert ? (
            <PrimaryButton
              label={t('activeDecisions.card.reevaluation.action')}
              accessibilityLabel={t('activeDecisions.card.reevaluation.a11yAction', { option: item.chosenOption.description })}
              onPress={openReevaluation}
              testID={`active-decision-reevaluate-${id}`}
            />
          ) : (
            <GhostButton
              label={t('activeDecisions.card.reevaluation.action')}
              accessibilityLabel={t('activeDecisions.card.reevaluation.a11yAction', { option: item.chosenOption.description })}
              onPress={openReevaluation}
              testID={`active-decision-reevaluate-${id}`}
            />
          )}
        </View>
      ) : null}
    </View>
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
  content: {
    gap: spacing.sm,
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
  reevaluation: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  alertTitle: {
    ...typography.labelMd,
    color: semantic.ruin,
  },
  alertBody: {
    ...typography.bodySm,
    color: semantic.ruin,
  },
  pressed: {
    opacity: 0.6,
  },
});
