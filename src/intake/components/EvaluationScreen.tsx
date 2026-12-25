import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AsymmetryBars,
  Card,
  Chip,
  GhostButton,
  PrimaryButton,
  StepPager,
  type ChipTone,
  type StepPage,
} from '@/components/ui';
import { getDatabase } from '@/db';
import type { AsymmetryProfile, ReversibilityClass } from '@/engine';
import { systemClock } from '@/lib/clock';
import { colors, MIN_TOUCH_TARGET, radii, semantic, spacing, typography } from '@/theme';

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
// Decorative glyphs of the one-way / two-way door: the text next to them says the same.
const DOOR_GLYPH: Record<ReversibilityClass, string> = { ventana: '→', canica: '⇄' };
/** Signals per step: more would not fit without scrolling. */
const SIGNALS_PER_PAGE = 2;
const DOOR_SIZE = 56;
const PROFILE_TONE: Record<AsymmetryProfile, ChipTone> = { convex: 'convex', linear: 'neutral', concave: 'ruin' };

const DOOR_COLOR: Record<ReversibilityClass, string> = { ventana: semantic.ruin, canica: semantic.convex };

const optionPageKey = (optionId: number) => `option-${optionId}`;

const chunk = <T,>(items: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/**
 * Evaluation screen of an `evaluated` Dilemma, in steps (`guided-dilemma-flow`): the Ventana/Canica
 * class with every Option at a glance, the concave Warnings and, per Option, its class and Asymmetry
 * Profile and then its Heuristic Signals (D4), ending with what to do next. If the status quo was not
 * compared (its Facts are optional) the first step says so and offers it. All text is an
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
  const [step, setStep] = useState(0);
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

  const { dilemma, options, statusQuoCompared, view } = loaded;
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

  const curve = (profile: AsymmetryProfile, compact: boolean) => (
    <AsymmetryBars
      profile={profile}
      accessibilityLabel={t(`evaluation.curve.${profile}`)}
      lossLabel={compact ? undefined : t('evaluation.curve.loss')}
      gainLabel={compact ? undefined : t('evaluation.curve.gain')}
    />
  );

  const ownCount = view.options.filter((option) => !isStatusQuo(option.optionId)).length;

  const openFacts = (compare: boolean) =>
    router.push({ pathname: '/facts/[id]', params: { id: String(dilemma.id), ...(compare ? { compare: '1' } : {}) } });

  const optionPages = (option: EvaluationOptionView): StepPage[] => {
    const profilePage: StepPage = {
      key: optionPageKey(option.optionId),
      title: isStatusQuo(option.optionId)
        ? t('evaluation.doingNothing')
        : ownCount > 1
          ? t('facts.optionOf', { n: view.options.findIndex((o) => o.optionId === option.optionId) + 1, total: ownCount })
          : t('intake.guided.steps.options'),
      content: (
        <Card style={styles.card} testID={`evaluation-option-${option.optionId}`}>
          <View style={styles.optionHeader}>
            {/* Option description: user content, not routed through i18n. */}
            <Text style={styles.optionTitle} accessibilityRole="header">
              {description(option.optionId)}
            </Text>
            {isStatusQuo(option.optionId) ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
          </View>

          <View style={styles.block} testID={`evaluation-option-${option.optionId}-profile`}>
            <Text style={styles.label} accessibilityRole="header">{t('evaluation.profileLabel')}</Text>
            {curve(option.profile, false)}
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
        </Card>
      ),
    };
    const signalPages = chunk(option.signals, SIGNALS_PER_PAGE).map(
      (signals, index): StepPage => ({
        key: `option-${option.optionId}-signals-${index}`,
        title: t('evaluation.signalsLabel'),
        content: (
          <Card style={styles.card} testID={`evaluation-option-${option.optionId}-signals-${index}`}>
            {/* Option description: user content, not routed through i18n. */}
            <Text style={styles.note}>{description(option.optionId)}</Text>
            {signals.map((signal) => (
              <View
                key={signal.code}
                style={styles.block}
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
          </Card>
        ),
      }),
    );
    return [profilePage, ...signalPages];
  };

  const pages: StepPage[] = [
    {
      key: 'overview',
      title: t('evaluation.overviewTitle'),
      content: (
        <>
          {/* Dilemma text: user content, not routed through i18n. */}
          <Text style={styles.dilemma} numberOfLines={2} testID="evaluation-dilemma">
            {dilemma.text}
          </Text>
          <Card style={styles.card} testID="evaluation-class">
            <Text style={styles.label} accessibilityRole="header">{t('evaluation.classLabel')}</Text>
            <View style={styles.door}>
              <View style={[styles.doorMark, { borderColor: DOOR_COLOR[view.dilemmaClass] }]}>
                <Text
                  style={[styles.doorGlyph, { color: DOOR_COLOR[view.dilemmaClass] }]}
                  importantForAccessibility="no"
                  accessibilityElementsHidden
                >
                  {DOOR_GLYPH[view.dilemmaClass]}
                </Text>
              </View>
              <View style={styles.doorText}>
                <Text style={styles.optionTitle}>{t(`evaluation.door.${view.dilemmaClass}`)}</Text>
                <View style={styles.chips}>
                  <Chip
                    label={t(`evaluation.class.${view.dilemmaClass}.chip`)}
                    tone={CLASS_TONE[view.dilemmaClass]}
                    testID="evaluation-class-chip"
                  />
                  {view.dilemmaByDoubt ? doubtChip('evaluation-class-doubt') : null}
                </View>
              </View>
            </View>
            <Text style={styles.body}>{classText}</Text>
          </Card>
          {view.options.map((option) => (
            <Pressable
              key={option.optionId}
              accessibilityRole="button"
              accessibilityLabel={t('evaluation.openOption', {
                option: description(option.optionId),
                profile: t(`evaluation.profile.${option.profile}`),
              })}
              onPress={() => setStep(pages.findIndex((page) => page.key === optionPageKey(option.optionId)))}
              style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}
              testID={`evaluation-overview-${option.optionId}`}
            >
              {/* Option description: user content, not routed through i18n. */}
              <View style={styles.optionRowText}>
                <Text style={styles.body}>{description(option.optionId)}</Text>
                <View style={styles.chips}>
                  <Chip label={t(`evaluation.profile.${option.profile}`)} tone={PROFILE_TONE[option.profile]} />
                </View>
              </View>
              {curve(option.profile, true)}
            </Pressable>
          ))}
          {statusQuoCompared ? null : (
            <Card style={styles.card} testID="evaluation-not-compared">
              <Text style={styles.label} accessibilityRole="header">{t('evaluation.notCompared.title')}</Text>
              <Text style={styles.note}>{t('evaluation.notCompared.body')}</Text>
              <GhostButton
                label={t('evaluation.notCompared.action')}
                onPress={() => openFacts(true)}
                disabled={discarding}
                testID="evaluation-compare-status-quo"
              />
            </Card>
          )}
        </>
      ),
    },
  ];

  if (view.warnings.length > 0) {
    pages.push({
      key: 'warnings',
      title: t('evaluation.warningsLabel'),
      content: (
        <View style={styles.section} testID="evaluation-warnings">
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
      ),
    });
  }

  pages.push(...view.options.flatMap(optionPages), {
    key: 'next',
    title: t('evaluation.nextTitle'),
    content: (
      <>
        <Text style={styles.note}>{t('evaluation.intro')}</Text>
        <Card style={styles.actions}>
          <Text style={styles.note}>{t('evaluation.classNote')}</Text>
          <GhostButton
            label={t('evaluation.correctFacts')}
            accessibilityHint={t('evaluation.correctFactsHint')}
            onPress={() => openFacts(false)}
            disabled={discarding}
            testID="evaluation-correct-facts"
          />
          {/* Edit text/Options (`evaluated-dilemma-edit`, D7): neutral ghost; saving returns it to Draft. */}
          <GhostButton
            label={t('evaluation.editDilemma')}
            accessibilityHint={t('evaluation.editDilemmaHint')}
            onPress={() => router.push({ pathname: '/dilemma/[id]', params: { id: String(dilemma.id) } })}
            disabled={discarding}
            testID="evaluation-edit-dilemma"
          />
          {/* Discarding is not Ruin: GhostButton, not coral (decision from `dilemma-discard`). */}
          <GhostButton
            label={t('intake.discard.action')}
            onPress={confirmDiscard}
            disabled={discarding}
            testID="evaluation-discard-dilemma"
          />
        </Card>
      </>
    ),
  });

  return (
    <View style={styles.screen} testID="evaluation-screen">
      <StepPager
        testID="evaluation-steps"
        pages={pages}
        index={step}
        onIndexChange={setStep}
        nextIsPrimary={false}
        footer={
          <>
            {discardFailed ? (
              <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="evaluation-discard-error">
                {t('intake.discard.failed')}
              </Text>
            ) : null}
            {/* On every step: the AI may have written any of the explanations. */}
            {texts && texts.size > 0 ? (
              <Text style={styles.footnote} testID="evaluation-llm-note">
                {t('evaluation.explanations.llmNote')}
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
          </>
        }
      />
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
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
  door: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  doorMark: {
    width: DOOR_SIZE,
    height: DOOR_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderRadius: radii.md,
  },
  doorGlyph: {
    ...typography.headlineLg,
  },
  doorText: {
    flex: 1,
    gap: spacing.xs,
  },
  optionRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainer,
  },
  optionRowText: {
    flex: 1,
    gap: spacing.xs,
  },
  footnote: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  pressed: {
    opacity: 0.6,
  },
  actions: {
    gap: spacing.md,
  },
});
