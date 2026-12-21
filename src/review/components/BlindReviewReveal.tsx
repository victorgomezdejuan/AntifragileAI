import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, type ChipTone } from '@/components/ui';
import { colors, radii, spacing, typography } from '@/theme';

import type { DownsideCheck } from '../exposure';
import type { BlindReviewRevealView } from '../reveal';
import type { SealedEvaluationSummary } from '../sealedEvaluation';
import { REVIEW_CLASS_TONES } from './BlindReviewCard';

/** Coral only on the concave profile (as in Evaluation) and on the Ventana class chip. */
const PROFILE_TONES: Record<SealedEvaluationSummary['profile'], ChipTone> = { convex: 'convex', linear: 'neutral', concave: 'ruin' };

/**
 * Downside Check tones (`review-exposure-outcome`, D8): amber only when the loss exceeded the sealed
 * L_max (non-critical warning). Never coral, even for an unrecoverable loss: it is retrospective.
 */
const DOWNSIDE_TONES: Record<DownsideCheck, ChipTone> = { held: 'neutral', exceeded: 'heuristic', not_comparable: 'neutral' };

type Props = {
  view: BlindReviewRevealView;
  onBackToList: () => void;
  /** Optional block rendered before the back button (`decision-history`: archive action or chip). */
  footer?: ReactNode;
  /**
   * Optional Process Reflection block (`review-process-reflection`, D7), rendered after the outcome
   * card and before the locked note. Only revealed comparisons receive it.
   */
  reflection?: ReactNode;
};

function Field({ label, testID, children }: { label: string; testID: string; children: string }) {
  return (
    <View style={styles.field} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      {/* User content, not routed through i18n. */}
      <Text style={styles.body}>{children}</Text>
    </View>
  );
}

/** Sealed Evaluation (D5): template chips only, no reasons or text bodies. */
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

/** Recorded Actual Loss, unexpected benefit and Downside Check (D8); legacy Reviews show a note. */
function Exposure({ exposure }: { exposure: BlindReviewRevealView['outcome']['exposure'] }) {
  const { t } = useTranslation();
  if (exposure === null) {
    return (
      <View style={styles.field} testID="blind-review-reveal-exposure-missing">
        <Text style={styles.note}>{t('review.reveal.exposure.missing')}</Text>
      </View>
    );
  }
  return (
    <>
      <Field label={t('review.reveal.exposure.lossLabel')} testID="blind-review-reveal-loss">
        {t(`review.form.loss.${exposure.actualLoss}`)}
      </Field>
      <Field label={t('review.reveal.exposure.gainLabel')} testID="blind-review-reveal-gain">
        {t(exposure.unexpectedGain ? 'review.reveal.exposure.gain.yes' : 'review.reveal.exposure.gain.no')}
      </Field>
      <View style={styles.field} testID={`blind-review-reveal-downside-${exposure.downside}`}>
        <Text style={styles.label}>{t('review.reveal.exposure.downsideLabel')}</Text>
        <View style={styles.chips}>
          <Chip label={t(`review.reveal.exposure.downside.${exposure.downside}`)} tone={DOWNSIDE_TONES[exposure.downside]} />
        </View>
        <Text style={styles.note}>{t(`review.reveal.exposure.downsideBody.${exposure.downside}`)}</Text>
      </View>
    </>
  );
}

/**
 * Comparison of the revealed Review (`blind-review-reveal`, D7/D9): two stacked blocks, "What you
 * thought · Day 0" and "What happened · Day N", all read-only. Only shows what
 * `BlindReviewRevealView` provides: never Assumptions, Barbell, Facts (only the sealed L_max text and
 * size, `review-exposure-outcome`), or justification. The
 * Initial Confidence is the user's number ("N of 100", no `%`); the Fulfillment, only its label.
 */
export function BlindReviewReveal({ view, onBackToList, footer, reflection }: Props) {
  const { t } = useTranslation();
  const { original, outcome } = view;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="blind-review-reveal">
      <View style={styles.chips}>
        <Chip label={t(`evaluation.class.${view.reversibilityClass}.chip`)} tone={REVIEW_CLASS_TONES[view.reversibilityClass]} />
        {view.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
        {view.isReverted ? <Chip label={t('review.card.reverted')} tone="neutral" testID="blind-review-reveal-reverted" /> : null}
      </View>
      {/* Chosen Option and Dilemma: user content, not routed through i18n. */}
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
        <View style={styles.field} testID="blind-review-reveal-lmax">
          <Text style={styles.label}>{t('review.reveal.lMaxLabel')}</Text>
          {/* User content, not routed through i18n; empty text shows a template note. */}
          {original.lMax.text !== null ? (
            <Text style={styles.body}>{original.lMax.text}</Text>
          ) : (
            <Text style={styles.note}>{t('review.reveal.lMaxEmpty')}</Text>
          )}
        </View>
        <View style={styles.field} testID="blind-review-reveal-lmax-size">
          <Text style={styles.label}>{t('review.reveal.lMaxSizeLabel')}</Text>
          {original.lMax.magnitude !== null ? (
            <Text style={styles.body}>{t(`review.reveal.lMaxSize.${original.lMax.magnitude}`)}</Text>
          ) : (
            <Text style={styles.note}>{t('review.reveal.lMaxSizeUnknown')}</Text>
          )}
        </View>
        {original.experiment !== null ? (
          <View style={styles.experiment} testID="blind-review-reveal-experiment">
            <View style={styles.chips}>
              <Chip label={t('review.reveal.experiment.chip')} tone="convex" />
            </View>
            <Text style={styles.label}>{t('review.reveal.experiment.title')}</Text>
            <Field label={t('review.reveal.experiment.learningLabel')} testID="blind-review-reveal-experiment-learning">
              {original.experiment.learning}
            </Field>
            <Field label={t('review.reveal.experiment.costCapLabel')} testID="blind-review-reveal-experiment-cost-cap">
              {original.experiment.costCap}
            </Field>
            <Field label={t('review.reveal.experiment.stopRuleLabel')} testID="blind-review-reveal-experiment-stop-rule">
              {original.experiment.stopRule}
            </Field>
          </View>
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
        <Exposure exposure={outcome.exposure} />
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

      {reflection}
      <View style={styles.locked} testID="blind-review-reveal-locked">
        <Text style={styles.note}>{t('review.reveal.locked')}</Text>
      </View>
      {footer}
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
  experiment: {
    gap: spacing.sm,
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
