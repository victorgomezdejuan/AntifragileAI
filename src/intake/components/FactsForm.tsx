import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Chip, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase } from '@/db';
import { RUIN_DOMAIN_VALUES, type RuinDomain } from '@/engine';
import { systemClock } from '@/lib/clock';
import type { ExtractionResult } from '@/llm';
import { CrisisSignalError } from '@/safety';
import { trackBetaEvent } from '@/telemetry';
import { colors, spacing, typography } from '@/theme';

import { DraftNotEditableError, FactsValidationError, type FactsValidationCode } from '../errors';
import {
  applicableFields,
  confirmFacts,
  emptyAnswers,
  FACT_FIELD_VALUES,
  FACT_FIELDS,
  FACTS_LIMITS,
  loadFactsForm,
  missingAnswers,
  showsRuinDomains,
  UNKNOWN,
  validateFactsInput,
  type FactField,
  type FactsForm as LoadedFactsForm,
  type OptionFactsAnswers,
} from '../facts';
import {
  addProposedOptions,
  applyExtraction,
  isBlankAnswers,
  isLowCoverage,
  prefillCoverage,
  proposedOptions,
  requestPrefill,
  type AppliedExtraction,
  type PrefillCoverage,
  type PrefillErrorCode,
} from '../prefill';
import { FactMultiQuestion, FactQuestion, type FactChoice } from './FactQuestion';

type Props = {
  /** `null` = invalid id (unavailable). */
  dilemmaId: number | null;
};

type Answers = Record<number, OptionFactsAnswers>;
type ErrorCode = FactsValidationCode | 'confirm_failed';
type AnswerValue = string | boolean;

const sameAnswers = (a: OptionFactsAnswers, b: OptionFactsAnswers) =>
  FACT_FIELDS.every((field) => a[field] === b[field]) &&
  a.lMaxText === b.lMaxText &&
  a.upsideText === b.upsideText &&
  [...a.ruinDomains].sort().join() === [...b.ruinDomains].sort().join();

const sameAllAnswers = (a: Answers, b: Answers) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => b[Number(key)] !== undefined && sameAnswers(a[Number(key)], b[Number(key)]));

const toAnswers = (form: LoadedFactsForm): Answers =>
  Object.fromEntries(form.options.map(({ option, answers }) => [option.id, answers]));

type PrefillNotice = PrefillErrorCode | 'noOptions' | 'addFailed';
type PrefillNoticeKey = 'offline' | 'rateLimited' | 'generic' | 'noOptions';

/** Prefill error notice (D6): no network, rate limit, no proposals or generic. */
const prefillNoticeKey = (code: PrefillNotice): PrefillNoticeKey => {
  switch (code) {
    case 'network':
    case 'timeout':
      return 'offline';
    case 'rate_limited':
      return 'rateLimited';
    case 'noOptions':
      return 'noOptions';
    default:
      return 'generic';
  }
};

type PrefillSummaryKey = 'applied' | 'textsOnly' | 'none';

/** What the analysis contributed: some answers, only optional texts or nothing. */
const prefillSummaryKey = ({ answered, hasTexts }: PrefillCoverage): PrefillSummaryKey => {
  if (answered > 0) return 'applied';
  return hasTexts ? 'textsOnly' : 'none';
};

type Proposals = {
  result: ExtractionResult;
  descriptions: string[];
  /** Selected indices in `descriptions`. */
  selected: number[];
};

/**
 * Extracted Facts form of a `draft` or `evaluated` Dilemma: one card per Option (status quo last)
 * with the questions the Engine reads and a single "Confirm Facts" button, which evaluates the
 * Dilemma and opens its Evaluation. Works offline.
 */
export function FactsForm({ dilemmaId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'needsOptions'>(
    dilemmaId === null ? 'unavailable' : 'loading',
  );
  const [form, setForm] = useState<LoadedFactsForm | null>(null);
  const [initial, setInitial] = useState<Answers>({});
  const [answers, setAnswers] = useState<Answers>({});
  const [showMissing, setShowMissing] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Prefill from the LLM extraction: in memory only until "Confirm Facts" (D2).
  const [analysis, setAnalysis] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [prefillError, setPrefillError] = useState<PrefillNotice | null>(null);
  const [partial, setPartial] = useState(false);
  // Counted when the result is applied: later answers from the user do not change it.
  const [coverage, setCoverage] = useState<PrefillCoverage | null>(null);
  const [proposals, setProposals] = useState<Proposals | null>(null);
  const [adding, setAdding] = useState(false);
  const mounted = useRef(true);
  // Latest answers, to apply the result on return (the user may have answered in the meantime).
  const answersRef = useRef(answers);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (dilemmaId === null) return;
    let active = true;
    loadFactsForm(getDatabase(), dilemmaId).then(
      (loaded) => {
        if (!active) return;
        if (!loaded) {
          setStatus('unavailable');
          return;
        }
        const loadedAnswers = toAnswers(loaded);
        setForm(loaded);
        setInitial(loadedAnswers);
        setAnswers(loadedAnswers);
        setStatus(loaded.options.some(({ option }) => !option.isStatusQuo) ? 'ready' : 'needsOptions');
      },
      () => {
        // The error is not logged: user content must never end up in the logs.
        if (active) setStatus('unavailable');
      },
    );
    return () => {
      active = false;
    };
  }, [dilemmaId]);

  const dirty = status === 'ready' && !sameAllAnswers(answers, initial);
  const disablePrevention = usePreventRemove(dirty && !leaving, ({ repeat }) => {
    if (saving) return;
    Alert.alert(t('intake.leave.title'), t('intake.leave.body'), [
      { text: t('intake.leave.stay'), style: 'cancel' },
      {
        text: t('intake.leave.leave'),
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          repeat();
        },
      },
    ]);
  });

  // Crisis signal (`crisis-signal-interruption`, D5): no leave dialog (unconfirmed answers are lost
  // on purpose) and an Intake -> help resources stack.
  const showCrisisResources = () => {
    setLeaving(true);
    disablePrevention();
    router.dismissTo('/');
    router.push('/help-resources');
  };

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (dilemmaId !== null && status !== 'unavailable') {
      router.replace({ pathname: '/dilemma/[id]', params: { id: String(dilemmaId) } });
    } else {
      router.replace('/');
    }
  };

  const updateOption = (optionId: number, patch: Partial<OptionFactsAnswers>) => {
    setError(null);
    setAnswers((current) => ({ ...current, [optionId]: { ...current[optionId], ...patch } }));
  };

  const options = form?.options ?? [];
  const missingByOption = options.map(({ option }) => missingAnswers(answers[option.id] ?? emptyAnswers()));
  const missingCount = missingByOption.reduce((sum, missing) => sum + missing.length, 0);
  const totalCount = options.reduce(
    (sum, { option }) => sum + (answers[option.id] ? applicableFields(answers[option.id]).length : 0),
    0,
  );

  const showApplied = (applied: AppliedExtraction) => {
    const contributed = prefillCoverage(applied);
    setAnswers(applied.answers);
    setPartial(applied.unmatchedOptionIds.length > 0);
    // No blank Option was left (the user answered in the meantime): there is nothing to report.
    setCoverage(contributed.total > 0 ? contributed : null);
    setAnalysis('done');
  };

  const requestAnalysis = async () => {
    if (!form || dilemmaId === null || analysis === 'running' || adding) return;
    setAnalysis('running');
    setPrefillError(null);
    setPartial(false);
    setCoverage(null);
    setProposals(null);
    const outcome = await requestPrefill(getDatabase(), dilemmaId);
    // Nothing is logged: the result is user content.
    if (!mounted.current) return;
    if (!outcome.ok && outcome.code === 'crisis_signal') {
      // Nothing is applied or proposed: the flow is interrupted.
      setAnalysis('idle');
      showCrisisResources();
      return;
    }
    if (!outcome.ok) {
      setAnalysis('error');
      setPrefillError(outcome.code);
      return;
    }
    const hasOwnOptions = outcome.form.options.some(({ option }) => !option.isStatusQuo);
    if (!hasOwnOptions) {
      const statusQuo = outcome.form.options.find(({ option }) => option.isStatusQuo)?.option.description ?? '';
      const descriptions = proposedOptions(outcome.result, statusQuo);
      if (descriptions.length === 0) {
        setAnalysis('error');
        setPrefillError('noOptions');
        return;
      }
      setProposals({ result: outcome.result, descriptions, selected: descriptions.map((_, index) => index) });
      setAnalysis('idle');
      return;
    }
    // Only changes the form state (counts as an unconfirmed change); never evaluates here.
    const applied = applyExtraction(form, answersRef.current, outcome.result);
    setError(null);
    showApplied(applied);
  };

  const toggleProposal = (index: number) => {
    setProposals((current) =>
      current
        ? {
            ...current,
            selected: current.selected.includes(index)
              ? current.selected.filter((i) => i !== index)
              : [...current.selected, index].sort((a, b) => a - b),
          }
        : current,
    );
  };

  const addProposals = async () => {
    if (!proposals || proposals.selected.length === 0 || adding || dilemmaId === null) return;
    setAdding(true);
    setPrefillError(null);
    try {
      await addProposedOptions(
        getDatabase(),
        systemClock,
        dilemmaId,
        proposals.selected.map((index) => proposals.descriptions[index]),
      );
      const loaded = await loadFactsForm(getDatabase(), dilemmaId);
      if (!mounted.current) return;
      if (!loaded) {
        setStatus('unavailable');
        return;
      }
      const loadedAnswers = toAnswers(loaded);
      // Same result, without a second proxy call (D5).
      const applied = applyExtraction(loaded, loadedAnswers, proposals.result);
      setForm(loaded);
      setInitial(loadedAnswers);
      showApplied(applied);
      setProposals(null);
      setStatus('ready');
    } catch {
      if (mounted.current) {
        setAnalysis('error');
        setPrefillError('addFailed');
      }
    } finally {
      if (mounted.current) setAdding(false);
    }
  };

  const confirm = async () => {
    if (saving || analysis === 'running' || !form || dilemmaId === null) return;
    const invalid = validateFactsInput(
      form.options.map(({ option }) => option),
      answers,
    );
    if (invalid) {
      setShowMissing(true);
      setError(invalid.code);
      return;
    }
    setSaving(true);
    try {
      await confirmFacts(getDatabase(), systemClock, dilemmaId, answers);
      // Anonymous beta event (`beta-anonymous-events`, D6): not awaited, never throws.
      void trackBetaEvent({ name: 'dilema_evaluado' });
      setLeaving(true);
      disablePrevention();
      // Confirming evaluates the Dilemma (D1): the Draft editor no longer applies, so the stack is
      // Intake -> Evaluation (D8), also when entering from "Correct Facts".
      router.dismissTo('/');
      router.push({ pathname: '/evaluation/[id]', params: { id: String(dilemmaId) } });
    } catch (caught) {
      setSaving(false);
      if (caught instanceof CrisisSignalError) {
        showCrisisResources();
      } else if (caught instanceof DraftNotEditableError) {
        setStatus('unavailable');
      } else if (caught instanceof FactsValidationError) {
        setError(caught.code);
      } else {
        setError('confirm_failed');
      }
    }
  };

  if (status === 'loading') {
    return <View style={styles.screen} testID="facts-loading" />;
  }

  const running = analysis === 'running';
  const canPrefill = form?.dilemma.status === 'draft';
  const anyBlank = (form?.options ?? []).some(({ option }) => isBlankAnswers(answers[option.id]));
  const showRequest = canPrefill && proposals === null && (status === 'needsOptions' || anyBlank);
  const showPrefillCard = canPrefill && (showRequest || analysis !== 'idle' || proposals !== null);

  const prefillCard = showPrefillCard ? (
    <Card style={styles.card} testID="prefill-card">
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {t('prefill.title')}
      </Text>
      <Text style={styles.note}>{t('prefill.body')}</Text>
      {showRequest ? (
        <GhostButton
          label={running ? t('prefill.running') : t('prefill.request')}
          onPress={requestAnalysis}
          disabled={running || adding}
          testID="prefill-request"
        />
      ) : null}
      {analysis === 'done' && coverage ? (
        <Text style={styles.note} accessibilityLiveRegion="polite" testID="prefill-applied">
          {t(`prefill.${prefillSummaryKey(coverage)}`, { answered: coverage.answered, total: coverage.total })}
        </Text>
      ) : null}
      {analysis === 'done' && coverage && isLowCoverage(coverage) ? (
        <Text style={styles.note} accessibilityLiveRegion="polite" testID="prefill-tip">
          {t('prefill.tip')}
        </Text>
      ) : null}
      {analysis === 'done' && partial ? (
        <Text style={styles.note} accessibilityLiveRegion="polite" testID="prefill-partial">
          {t('prefill.partial')}
        </Text>
      ) : null}
      {prefillError ? (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="prefill-error">
          {t(`prefill.errors.${prefillNoticeKey(prefillError)}`)}
        </Text>
      ) : null}
      {proposals ? (
        <>
          {/* Proposed descriptions: LLM text about user content, not routed through i18n. */}
          <FactMultiQuestion<number>
            testID="prefill-proposals"
            label={t('prefill.proposals.title')}
            hint={t('prefill.proposals.hint')}
            choices={proposals.descriptions.map((description, index) => ({
              value: index,
              label: description,
              testKey: String(index),
            }))}
            values={proposals.selected}
            onToggle={toggleProposal}
          />
          <PrimaryButton
            label={t('prefill.proposals.add')}
            onPress={addProposals}
            disabled={adding || proposals.selected.length === 0}
            testID="prefill-add"
          />
        </>
      ) : null}
    </Card>
  ) : null;

  if (status === 'unavailable' || status === 'needsOptions') {
    const unavailable = status === 'unavailable';
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID={unavailable ? 'facts-unavailable' : 'facts-needs-options'}
      >
        <Card style={styles.card}>
          {unavailable ? (
            <Text style={styles.title} accessibilityRole="header">
              {t('facts.unavailable.title')}
            </Text>
          ) : (
            <Text style={styles.body}>{t('facts.needsOptions.body')}</Text>
          )}
          <PrimaryButton
            label={unavailable ? t('facts.unavailable.back') : t('facts.needsOptions.back')}
            onPress={goBack}
            testID={unavailable ? 'facts-unavailable-back' : 'facts-needs-options-back'}
          />
        </Card>
        {unavailable ? null : prefillCard}
      </ScrollView>
    );
  }

  const label = (field: FactField) => t(`facts.questions.${field}.label`);
  const hint = (field: FactField) => t(`facts.questions.${field}.hint`);

  const choicesFor = (field: FactField): FactChoice<AnswerValue>[] => {
    const values = FACT_FIELD_VALUES[field] as readonly AnswerValue[];
    const declared = values.map((value): FactChoice<AnswerValue> => {
      if (typeof value === 'boolean') {
        return { value, label: value ? t('facts.answers.yes') : t('facts.answers.no'), testKey: value ? 'yes' : 'no' };
      }
      return { value, label: enumLabel(field, value), testKey: value };
    });
    return [...declared, { value: UNKNOWN, label: t('facts.answers.unknown'), testKey: UNKNOWN }];
  };

  // Labels of the enumerated values (keys typed per question).
  const enumLabel = (field: FactField, value: string): string => {
    switch (field) {
      case 'reversibility':
        return t(`facts.questions.reversibility.${value as 'yes' | 'partial' | 'no'}`);
      case 'reversalCost':
        return t(`facts.questions.reversalCost.${value as 'low' | 'medium' | 'high'}`);
      case 'lMaxBoundedness':
        return t(`facts.questions.lMaxBoundedness.${value as 'bounded' | 'unbounded'}`);
      case 'lMaxMagnitude':
        return t(`facts.questions.lMaxMagnitude.${value as 'low' | 'medium' | 'high'}`);
      case 'upsideShape':
        return t(`facts.questions.upsideShape.${value as 'open' | 'bounded'}`);
      case 'upsideMagnitude':
        return t(`facts.questions.upsideMagnitude.${value as 'much_larger' | 'not_much_larger'}`);
      default:
        return value;
    }
  };

  const ruinChoices: FactChoice<RuinDomain>[] = RUIN_DOMAIN_VALUES.map((domain) => ({
    value: domain,
    label: t(`facts.questions.ruinDomains.${domain}`),
    testKey: domain,
  }));

  const errorText =
    error === 'answer_required'
      ? t('facts.missing', { count: missingCount })
      : error
        ? t(`facts.errors.${error}`, { max: FACTS_LIMITS.textMax })
        : null;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="facts-form"
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.body}>{t('facts.intro')}</Text>
        <Text style={styles.note}>{t('facts.doubtNote')}</Text>
        {prefillCard}
        {options.map(({ option }, index) => {
          const optionAnswers = answers[option.id];
          if (!optionAnswers) return null;
          const applicable = applicableFields(optionAnswers);
          const missing = missingByOption[index];
          const question = (field: FactField) =>
            applicable.includes(field) ? (
              <FactQuestion<AnswerValue>
                key={field}
                testID={`fact-${option.id}-${field}`}
                label={label(field)}
                hint={hint(field)}
                choices={choicesFor(field)}
                value={optionAnswers[field]}
                onChange={(value) => updateOption(option.id, { [field]: value })}
                missingText={showMissing && missing.includes(field) ? t('facts.questionMissing') : null}
              />
            ) : null;
          const textField = (field: 'lMaxText' | 'upsideText') => (
            <View style={styles.textField} key={field}>
              <Text style={styles.label}>{t(`facts.questions.${field}.label`)}</Text>
              <TextField
                accessibilityLabel={t(`facts.questions.${field}.label`)}
                placeholder={t(`facts.questions.${field}.placeholder`)}
                value={optionAnswers[field]}
                onChangeText={(text) => updateOption(option.id, { [field]: text })}
                maxLength={FACTS_LIMITS.textMax}
                testID={`fact-${option.id}-${field}`}
              />
            </View>
          );
          return (
            <Card key={option.id} style={styles.card} testID={`facts-option-${option.id}`}>
              <View style={styles.optionHeader}>
                {/* Option description: user content, not routed through i18n. */}
                <Text style={styles.optionTitle} accessibilityRole="header">
                  {option.description}
                </Text>
                {option.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
              </View>
              {question('reversibility')}
              {question('reversalCost')}
              {question('ruinRisk')}
              {showsRuinDomains(optionAnswers) ? (
                <FactMultiQuestion<RuinDomain>
                  testID={`fact-${option.id}-ruinDomains`}
                  label={t('facts.questions.ruinDomains.label')}
                  choices={ruinChoices}
                  values={optionAnswers.ruinDomains}
                  onToggle={(domain) =>
                    updateOption(option.id, {
                      ruinDomains: optionAnswers.ruinDomains.includes(domain)
                        ? optionAnswers.ruinDomains.filter((d) => d !== domain)
                        : [...optionAnswers.ruinDomains, domain],
                    })
                  }
                />
              ) : null}
              {textField('lMaxText')}
              {question('lMaxBoundedness')}
              {question('lMaxMagnitude')}
              {question('harmAccelerates')}
              {textField('upsideText')}
              {question('upsideShape')}
              {question('upsideMagnitude')}
              {question('gainsFromVariability')}
              {question('addsComplexity')}
              {question('subtractiveAlternativeExists')}
              {question('reliesOnUntestedNovelty')}
              {question('longStandingAlternativeExists')}
              {question('affectsOthers')}
              {question('reliesOnAdviceWithoutSkin')}
              {question('locksIn')}
              {question('opensOptions')}
            </Card>
          );
        })}
      </ScrollView>
      {/* Button pinned to the bottom, above the gesture bar. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        <Text style={styles.progress} testID="facts-progress">
          {t('facts.progress', { answered: totalCount - missingCount, total: totalCount })}
        </Text>
        {errorText ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="facts-error">
            {errorText}
          </Text>
        ) : null}
        <PrimaryButton
          label={saving ? t('facts.confirming') : t('facts.confirm')}
          onPress={confirm}
          disabled={saving || running}
          testID="confirm-facts"
        />
      </SafeAreaView>
    </KeyboardAvoidingView>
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
  title: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  sectionTitle: {
    ...typography.bodyLg,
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
  optionHeader: {
    gap: spacing.xs,
  },
  optionTitle: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  textField: {
    gap: spacing.sm,
  },
  label: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  progress: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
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
