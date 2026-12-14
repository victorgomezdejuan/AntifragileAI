import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, type ChipTone } from '@/components/ui';
import { colors, radii, spacing, typography } from '@/theme';

import type { BlindReviewRevealView } from '../reveal';
import type { SealedEvaluationSummary } from '../sealedEvaluation';
import { REVIEW_CLASS_TONES } from './BlindReviewCard';

/** Coral solo en el perfil cóncavo (como en Evaluación) y en el chip de clase Ventana. */
const PROFILE_TONES: Record<SealedEvaluationSummary['profile'], ChipTone> = { convex: 'convex', linear: 'neutral', concave: 'ruin' };

type Props = {
  view: BlindReviewRevealView;
  onBackToList: () => void;
};

function Field({ label, testID, children }: { label: string; testID: string; children: string }) {
  return (
    <View style={styles.field} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      {/* Contenido del usuario, no pasa por i18n. */}
      <Text style={styles.body}>{children}</Text>
    </View>
  );
}

/** Evaluación sellada (D5): solo chips de plantilla, sin motivos ni cuerpos de texto. */
function SealedEvaluation({ evaluation }: { evaluation: SealedEvaluationSummary | null }) {
  const { t } = useTranslation();
  if (!evaluation) {
    return (
      <View style={styles.field} testID="blind-review-reveal-evaluation-unavailable">
        <Text style={styles.label}>{t('review.reveal.evaluationLabel')}</Text>
        <Text style={styles.note}>{t('review.reveal.evaluationUnavailable')}</Text>
      </View>
    );
  }
  const doubt = (testID: string) => <Chip label={t('evaluation.byDoubtChip')} tone="neutral" testID={testID} />;
  return (
    <View style={styles.field} testID="blind-review-reveal-evaluation">
      <Text style={styles.label}>{t('review.reveal.evaluationLabel')}</Text>
      <View style={styles.chips}>
        <Chip
          label={t(`evaluation.class.${evaluation.optionClass}.chip`)}
          tone={REVIEW_CLASS_TONES[evaluation.optionClass]}
          testID="blind-review-reveal-eval-class"
        />
        {evaluation.classByDoubt ? doubt('blind-review-reveal-eval-class-doubt') : null}
      </View>
      <View style={styles.chips}>
        <Chip
          label={t(`evaluation.profile.${evaluation.profile}`)}
          tone={PROFILE_TONES[evaluation.profile]}
          testID="blind-review-reveal-eval-profile"
        />
        {evaluation.profileByDoubt ? doubt('blind-review-reveal-eval-profile-doubt') : null}
      </View>
      {evaluation.concaveWarning ? (
        <View style={styles.chips} testID="blind-review-reveal-eval-warning">
          <Chip label={t('review.reveal.warningChip')} tone="neutral" />
          {evaluation.warningByDoubt ? doubt('blind-review-reveal-eval-warning-doubt') : null}
        </View>
      ) : null}
      {evaluation.signals.map((signal) => (
        <View
          key={signal.code}
          style={styles.chips}
          testID={`blind-review-reveal-eval-signal-${signal.code}${signal.byDoubt ? '-doubt' : ''}`}
        >
          <Chip label={t(`evaluation.signals.${signal.code}.title`)} tone="heuristic" />
          {signal.byDoubt ? doubt(`blind-review-reveal-eval-signal-${signal.code}-doubt-chip`) : null}
        </View>
      ))}
    </View>
  );
}

/**
 * Comparación de la Revisión revelada (`blind-review-reveal`, D7/D9): dos bloques apilados, "Lo que
 * pensabas · Día 0" y "Lo que ocurrió · Día N", todo de solo lectura. Solo muestra lo que trae
 * `BlindReviewRevealView`: nunca Supuestos, L_max, Barbell, Hechos ni justificación. La Confianza
 * Inicial es la cifra del usuario ("N de 100", sin `%`); el Cumplimiento, solo su etiqueta.
 */
export function BlindReviewReveal({ view, onBackToList }: Props) {
  const { t } = useTranslation();
  const { original, outcome } = view;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="blind-review-reveal">
      <View style={styles.chips}>
        <Chip label={t(`evaluation.class.${view.reversibilityClass}.chip`)} tone={REVIEW_CLASS_TONES[view.reversibilityClass]} />
        {view.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
        {view.isReverted ? <Chip label={t('review.card.reverted')} tone="neutral" testID="blind-review-reveal-reverted" /> : null}
      </View>
      {/* Opción elegida y Dilema: contenido del usuario, no pasa por i18n. */}
      <Text style={styles.option} accessibilityRole="header" testID="blind-review-reveal-option">
        {view.chosenOption.description}
      </Text>
      <Text style={styles.note} numberOfLines={2}>
        {view.dilemmaText}
      </Text>

      <Card style={styles.card} testID="blind-review-reveal-original">
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {t('review.reveal.originalTitle')}
        </Text>
        <Field label={t('review.reveal.criterionLabel')} testID="blind-review-reveal-criterion">
          {original.successCriterion}
        </Field>
        <Field label={t('review.reveal.confidenceLabel')} testID="blind-review-reveal-confidence">
          {t('review.reveal.confidenceValue', { value: original.initialConfidence })}
        </Field>
        {original.preMortem !== null ? (
          <Field label={t('review.reveal.preMortemLabel')} testID="blind-review-reveal-premortem">
            {original.preMortem}
          </Field>
        ) : null}
        {original.containmentPlan !== null ? (
          <Field label={t('review.reveal.containmentLabel')} testID="blind-review-reveal-containment">
            {original.containmentPlan}
          </Field>
        ) : null}
        <SealedEvaluation evaluation={original.evaluation} />
      </Card>

      <Card style={styles.card} testID="blind-review-reveal-outcome">
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {t('review.reveal.outcomeTitle', { day: view.recordedDayNumber })}
        </Text>
        <Field label={t('review.reveal.outcomeLabel')} testID="blind-review-reveal-outcome-text">
          {outcome.actualOutcome}
        </Field>
        <Field label={t('review.reveal.fulfillmentLabel')} testID="blind-review-reveal-fulfillment">
          {t(`review.form.fulfillment.${outcome.fulfillment}`)}
        </Field>
        <View style={styles.field} testID="blind-review-reveal-shocks">
          <Text style={styles.label}>{t('review.reveal.shocksLabel')}</Text>
          {outcome.unforeseenShocks.length === 0 ? (
            <Text style={styles.note}>{t('review.reveal.noShocks')}</Text>
          ) : (
            outcome.unforeseenShocks.map((shock, i) => (
              <Text key={i} style={styles.body} testID={`blind-review-reveal-shock-${i}`}>
                {shock}
              </Text>
            ))
          )}
        </View>
      </Card>

      <View style={styles.locked} testID="blind-review-reveal-locked">
        <Text style={styles.note}>{t('review.reveal.locked')}</Text>
      </View>
      <GhostButton label={t('review.form.backToList')} onPress={onBackToList} testID="blind-review-back-to-list" />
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
  card: {
    gap: spacing.md,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  field: {
    gap: spacing.xs,
  },
  option: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  sectionTitle: {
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
  locked: {
    padding: spacing.md,
    borderColor: colors.outlineVariant,
    borderWidth: 1,
    borderRadius: radii.DEFAULT,
    backgroundColor: colors.surfaceContainerLow,
  },
});
