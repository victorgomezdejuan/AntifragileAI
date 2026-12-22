import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Chip, GhostButton, PrimaryButton, type ChipTone } from '@/components/ui';
import { getDatabase } from '@/db';
import type { AsymmetryProfile, ReversibilityClass } from '@/engine';
import { systemClock } from '@/lib/clock';
import { colors, radii, semantic, spacing, typography } from '@/theme';

import { discardDilemma } from '../discard';
import { DilemmaNotDiscardableError } from '../errors';
import {
  ASYMMETRY_REASON_KEYS,
  loadEvaluation,
  REVERSIBILITY_REASON_KEYS,
  type EvaluationOptionView,
  type LoadedEvaluation,
} from '../evaluation';
import { loadExplanations, signalItemId, warningItemId, type ExplanationTexts } from '../explanations';

type Props = {
  /** `null` = invalid id (unavailable). */
  dilemmaId: number | null;
};

// Coral only for Ventana and the concave profile; emerald for Canica and convex (CONSTRAINTS).
const CLASS_TONE: Record<ReversibilityClass, ChipTone> = { ventana: 'ruin', canica: 'convex' };
const PROFILE_TONE: Record<AsymmetryProfile, ChipTone> = { convex: 'convex', linear: 'neutral', concave: 'ruin' };

/**
 * Evaluation screen of an `evaluated` Dilemma: Ventana/Canica class, concave Warnings and one card
 * per Option with its class, its Asymmetry Profile and its Heuristic Signals (D4). All text is an
 * i18n template built from the Engine codes; no figures. The class is not edited: the Facts are
 * corrected instead. Recomputed on focus (e.g. when returning from "Correct Facts").
 *
 * `llm-explanations`: the body of each concave Warning and each Signal may be replaced by the
 * validated LLM text (`loadExplanations`, without blocking the render: templates meanwhile).
 * Chips, class, profile and reasons remain templates. A note is shown when LLM text is used.
 * A Canica offers "Commit decision" (`/commit/[id]`); a Ventana, only a note.
 */
export function EvaluationScreen({ dilemmaId }: Props) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === 'es' ? 'es' : 'en';
  const router = useRouter();
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>(
    dilemmaId === null ? 'unavailable' : 'loading',
  );
  const [loaded, setLoaded] = useState<LoadedEvaluation | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [discardFailed, setDiscardFailed] = useState(false);
  const [explained, setExplained] = useState<{ language: string; texts: ExplanationTexts } | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (dilemmaId === null) return undefined;
      let active = true;
      loadEvaluation(getDatabase(), dilemmaId).then(
        (result) => {
          if (!active) return;
          setLoaded(result);
          setStatus(result ? 'ready' : 'unavailable');
          if (!result) return;
          // Never throws: on any failure, an empty map (templates).
          void loadExplanations(getDatabase(), systemClock, result, language).then((texts) => {
            if (active) setExplained({ language, texts });
          });
        },
        () => {
          // The error is not logged: user content must never end up in the logs.
          if (active) setStatus('unavailable');
        },
      );
      return () => {
        active = false;
      };
    }, [dilemmaId, language]),
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const discard = async () => {
    if (discarding || dilemmaId === null) return;
    setDiscarding(true);
    setDiscardFailed(false);
    try {
      await discardDilemma(getDatabase(), systemClock, dilemmaId);
      router.dismissTo('/');
    } catch (caught) {
      // The error is not logged: user content must never end up in the logs.
      setDiscarding(false);
      if (caught instanceof DilemmaNotDiscardableError) setStatus('unavailable');
      else setDiscardFailed(true);
    }
  };

  const confirmDiscard = () => {
    if (discarding) return;
    Alert.alert(t('intake.discard.confirmTitle'), t('evaluation.discardBody'), [
      { text: t('intake.discard.cancel'), style: 'cancel' },
      { text: t('intake.discard.confirm'), style: 'destructive', onPress: () => void discard() },
    ]);
  };

  if (status === 'loading') {
    return <View style={styles.screen} testID="evaluation-loading" />;
  }

  if (status === 'unavailable' || !loaded) {
    return (
      <View style={[styles.screen, styles.padded]} testID="evaluation-unavailable">
        <Card style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {t('evaluation.unavailable.title')}
          </Text>
          <PrimaryButton label={t('evaluation.unavailable.back')} onPress={goBack} testID="evaluation-unavailable-back" />
        </Card>
      </View>
    );
  }

  const { dilemma, options, view } = loaded;
  const description = (optionId: number) => options.find((o) => o.id === optionId)?.description ?? '';
  const isStatusQuo = (optionId: number) => options.find((o) => o.id === optionId)?.isStatusQuo ?? false;
  const doubtChip = (testID?: string) => <Chip label={t('evaluation.byDoubtChip')} tone="neutral" testID={testID} />;
  // LLM text (content, not routed through i18n) only if it is in the active language; otherwise the template.
  const texts = explained && explained.language === language ? explained.texts : null;
  const explanation = (id: string | null): string | undefined => (id === null ? undefined : texts?.get(id));

  const classText =
    view.dilemmaClass === 'canica'
      ? t('evaluation.class.canica.firm')
      : view.dilemmaByDoubt
        ? t('evaluation.class.ventana.doubt')
        : t('evaluation.class.ventana.firm');

  const renderOption = (option: EvaluationOptionView) => (
    <Card key={option.optionId} style={styles.card} testID={`evaluation-option-${option.optionId}`}>
      <View style={styles.optionHeader}>
        {/* Option description: user content, not routed through i18n. */}
        <Text style={styles.optionTitle} accessibilityRole="header">
          {description(option.optionId)}
        </Text>
        {isStatusQuo(option.optionId) ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
      </View>

      <View style={styles.block} testID={`evaluation-option-${option.optionId}-class`}>
        <Text style={styles.label} accessibilityRole="header">{t('evaluation.classLabel')}</Text>
        <View style={styles.chips}>
          <Chip label={t(`evaluation.class.${option.class}.chip`)} tone={CLASS_TONE[option.class]} />
          {option.classByDoubt ? doubtChip() : null}
        </View>
        {option.reversibilityReasons.map((reason) => (
          <Text key={reason} style={styles.reason}>
            {`• ${t(REVERSIBILITY_REASON_KEYS[reason])}`}
          </Text>
        ))}
      </View>

      <View style={styles.block} testID={`evaluation-option-${option.optionId}-profile`}>
        <Text style={styles.label} accessibilityRole="header">{t('evaluation.profileLabel')}</Text>
        <View style={styles.chips}>
          <Chip label={t(`evaluation.profile.${option.profile}`)} tone={PROFILE_TONE[option.profile]} />
          {option.profileByDoubt ? doubtChip() : null}
        </View>
        {option.asymmetryReasons.map((reason) => (
          <Text key={reason} style={styles.reason}>
            {`• ${t(ASYMMETRY_REASON_KEYS[reason])}`}
          </Text>
        ))}
      </View>

      {option.signals.length > 0 ? (
        <View style={styles.block} testID={`evaluation-option-${option.optionId}-signals`}>
          <Text style={styles.label} accessibilityRole="header">{t('evaluation.signalsLabel')}</Text>
          {option.signals.map((signal) => (
            <View
              key={signal.code}
              style={styles.signal}
              testID={`evaluation-signal-${option.optionId}-${signal.code}${signal.byDoubt ? '-doubt' : ''}`}
            >
              <View style={styles.chips}>
                <Chip label={t(`evaluation.signals.${signal.code}.title`)} tone="heuristic" />
                {signal.byDoubt ? doubtChip() : null}
              </View>
              <Text style={styles.body}>
                {explanation(signalItemId(view, option.optionId, signal.code)) ??
                  (signal.byDoubt
                    ? t(`evaluation.signals.${signal.code}.doubt`)
                    : t(`evaluation.signals.${signal.code}.firm`))}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );

  return (
    <View style={styles.screen} testID="evaluation-screen">
      <ScrollView contentContainerStyle={styles.content}>
        {/* Dilemma text: user content, not routed through i18n. */}
        <Text style={styles.dilemma} testID="evaluation-dilemma">
          {dilemma.text}
        </Text>
        <Text style={styles.note}>{t('evaluation.intro')}</Text>
        {texts && texts.size > 0 ? (
          <Text style={styles.note} testID="evaluation-llm-note">
            {t('evaluation.explanations.llmNote')}
          </Text>
        ) : null}

        <Card style={styles.card} testID="evaluation-class">
          <Text style={styles.label} accessibilityRole="header">{t('evaluation.classLabel')}</Text>
          <View style={styles.chips}>
            <Chip
              label={t(`evaluation.class.${view.dilemmaClass}.chip`)}
              tone={CLASS_TONE[view.dilemmaClass]}
              testID="evaluation-class-chip"
            />
            {view.dilemmaByDoubt ? doubtChip('evaluation-class-doubt') : null}
          </View>
          <Text style={styles.body}>{classText}</Text>
          <Text style={styles.note}>{t('evaluation.classNote')}</Text>
        </Card>

        {view.warnings.length > 0 ? (
          <View style={styles.section} testID="evaluation-warnings">
            <Text style={styles.sectionLabel} accessibilityRole="header">
              {t('evaluation.warningsLabel')}
            </Text>
            {view.warnings.map((warning) => (
              <View
                key={warning.optionId}
                style={styles.warning}
                testID={`evaluation-warning-${warning.optionId}${warning.byDoubt ? '-doubt' : ''}`}
              >
                <View style={styles.chips}>
                  <Chip label={t('evaluation.profile.concave')} tone="ruin" />
                  {warning.byDoubt ? doubtChip() : null}
                </View>
                <Text style={styles.body}>
                  {explanation(warningItemId(view, warning.optionId)) ??
                    (warning.byDoubt
                      ? t('evaluation.warnings.concave.doubt', { option: description(warning.optionId) })
                      : t('evaluation.warnings.concave.firm', { option: description(warning.optionId) }))}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {view.options.map(renderOption)}

        {/* Edit text/Options (`evaluated-dilemma-edit`, D7): neutral ghost; saving returns it to Draft. */}
        <Card style={styles.card} testID="evaluation-edit">
          <GhostButton
            label={t('evaluation.editDilemma')}
            accessibilityHint={t('evaluation.editDilemmaHint')}
            onPress={() => router.push({ pathname: '/dilemma/[id]', params: { id: String(dilemma.id) } })}
            disabled={discarding}
            testID="evaluation-edit-dilemma"
          />
        </Card>
        {/* Discarding is not Ruin: GhostButton, not coral (decision from `dilemma-discard`). */}
        <Card style={styles.card} testID="evaluation-discard">
          <GhostButton
            label={t('intake.discard.action')}
            onPress={confirmDiscard}
            disabled={discarding}
            testID="evaluation-discard-dilemma"
          />
        </Card>
      </ScrollView>
      {/* Action pinned to the bottom, above the gesture bar. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        {discardFailed ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="evaluation-discard-error">
            {t('intake.discard.failed')}
          </Text>
        ) : null}
        {/* Canica: "Commit decision". Ventana: entry to the gate (commit-ventana-gate, D9); no coral,
            which is reserved for the irreversible action (Ventana Button). */}
        {view.dilemmaClass === 'canica' ? (
          <PrimaryButton
            label={t('evaluation.commit.action')}
            accessibilityHint={t('evaluation.commit.hint')}
            onPress={() => router.push({ pathname: '/commit/[id]', params: { id: String(dilemma.id) } })}
            disabled={discarding}
            testID="evaluation-commit"
          />
        ) : (
          <GhostButton
            label={t('evaluation.commit.ventanaAction')}
            accessibilityHint={t('evaluation.commit.ventanaHint')}
            onPress={() => router.push({ pathname: '/commit/[id]', params: { id: String(dilemma.id) } })}
            disabled={discarding}
            testID="evaluation-commit-ventana"
          />
        )}
        <GhostButton
          label={t('evaluation.correctFacts')}
          accessibilityHint={t('evaluation.correctFactsHint')}
          onPress={() => router.push({ pathname: '/facts/[id]', params: { id: String(dilemma.id) } })}
          disabled={discarding}
          testID="evaluation-correct-facts"
        />
      </SafeAreaView>
    </View>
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
  title: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  dilemma: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  note: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  label: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  section: {
    gap: spacing.sm,
  },
  sectionLabel: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  warning: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: semantic.ruin,
    backgroundColor: colors.surfaceContainer,
  },
  optionHeader: {
    gap: spacing.xs,
  },
  optionTitle: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  block: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  reason: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  signal: {
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
  footer: {
    gap: spacing.sm,
    padding: spacing.screenMargin,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.background,
  },
});
