import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Card, Chip, GhostButton, PrimaryButton, StepPager, TextField, type StepPage } from '@/components/ui';
import { getDatabase } from '@/db';
import { RUIN_DOMAIN_VALUES, type RuinDomain } from '@/engine';
import { systemClock } from '@/lib/clock';
import type { ExtractionResult } from '@/llm';
import { CrisisSignalError } from '@/safety';
import { trackBetaEvent } from '@/telemetry';
import { colors, radii, spacing, typography } from '@/theme';

import { DraftNotEditableError, FactsValidationError, type FactsValidationCode } from '../errors';
import { applicablePages, firstPendingPage, type FactPage } from '../factPages';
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
  type FactsFormOption,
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
  /** Opens with the status quo already in the comparison (from the Evaluation or the commitment). */
  compareStatusQuo?: boolean;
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

/** Without its own entry the status quo is not compared: only the included Options are confirmed. */
const isIncluded = ({ option }: FactsFormOption, withStatusQuo: boolean) => !option.isStatusQuo || withStatusQuo;

const pageKey = (optionId: number, page: string) => `${optionId}-${page}`;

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
 * Extracted Facts form of a `draft` or `evaluated` Dilemma, in steps (`guided-dilemma-flow`): the
 * questions the Engine reads, a few per screen and Option by Option, and a summary with a single
 * "Confirm Facts" button, which evaluates the Dilemma and opens its Evaluation. The status quo is
 * optional: it is only asked about if the user adds it to the comparison. A Draft with blank Options
 * is analyzed on opening (the editor says so before the user gets here). Works offline.
 */
export function FactsForm({ dilemmaId, compareStatusQuo = false }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'needsOptions'>(
    dilemmaId === null ? 'unavailable' : 'loading',
  );
  const [form, setForm] = useState<LoadedFactsForm | null>(null);
  const [initial, setInitial] = useState<Answers>({});
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState(0);
  const [withStatusQuo, setWithStatusQuo] = useState(false);
  const [initialWithStatusQuo, setInitialWithStatusQuo] = useState(false);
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
  // The user prefers to answer while the analysis is still running.
  const [skippedWait, setSkippedWait] = useState(false);
  const mounted = useRef(true);
  // Latest answers, to apply the result on return (the user may have answered in the meantime).
  const answersRef = useRef(answers);

  const withStatusQuoRef = useRef(false);
  // The Draft just loaded has something to analyze: requested once, on opening (`guided-dilemma-flow`).
  const autoRequest = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
    withStatusQuoRef.current = withStatusQuo;
  }, [answers, withStatusQuo]);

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
        const statusQuoStored = loaded.options.some(({ option, stored }) => option.isStatusQuo && stored);
        // Asked for by the link that opened the form: not a change of the user in it.
        setInitialWithStatusQuo(statusQuoStored || compareStatusQuo);
        setWithStatusQuo(statusQuoStored || compareStatusQuo);
        const own = loaded.options.filter(({ option }) => !option.isStatusQuo);
        setStatus(own.length > 0 ? 'ready' : 'needsOptions');
        const somethingBlank = own.length === 0 || own.some((entry) => isBlankAnswers(entry.answers));
        if (loaded.dilemma.status === 'draft' && somethingBlank) {
          autoRequest.current = true;
          setAnalysis('running');
        } else if (compareStatusQuo && !statusQuoStored) {
          // Straight to the questions the user came to answer: those of the status quo.
          setStep(own.reduce((sum, entry) => sum + applicablePages(entry.answers).length, 0));
        }
      },
      () => {
        // The error is not logged: user content must never end up in the logs.
        if (active) setStatus('unavailable');
      },
    );
    return () => {
      active = false;
    };
  }, [dilemmaId, compareStatusQuo]);

  const options = (form?.options ?? []).filter((entry) => isIncluded(entry, withStatusQuo));
  const statusQuo = form?.options.find(({ option }) => option.isStatusQuo)?.option;

  // Answers of a status quo that is not compared are not part of the form.
  const included = (all: Answers): Answers =>
    Object.fromEntries(options.filter(({ option }) => all[option.id]).map(({ option }) => [option.id, all[option.id]]));
  const dirty =
    status === 'ready' &&
    (withStatusQuo !== initialWithStatusQuo || !sameAllAnswers(included(answers), included(initial)));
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

  const missingByOption = options.map(({ option }) => missingAnswers(answers[option.id] ?? emptyAnswers()));
  const missingCount = missingByOption.reduce((sum, missing) => sum + missing.length, 0);
  const totalCount = options.reduce(
    (sum, { option }) => sum + (answers[option.id] ? applicableFields(answers[option.id]).length : 0),
    0,
  );

  const pageCountOf = (optionId: number) => applicablePages(answers[optionId] ?? emptyAnswers()).length;
  const firstStep = analysis === 'idle' ? 0 : 1;

  /** Opens an Option at its first unanswered step (or at its first one if it is complete). */
  const goToOption = (optionId: number) => {
    let offset = firstStep;
    for (const { option } of options) {
      if (option.id === optionId) break;
      offset += pageCountOf(option.id);
    }
    const optionAnswers = answers[optionId] ?? emptyAnswers();
    const pending = firstPendingPage(optionAnswers);
    const within = applicablePages(optionAnswers).findIndex(({ key }) => key === pending);
    setStep(offset + Math.max(0, within));
  };

  /** Adds the status quo to the comparison and opens its questions, or takes it out. */
  const toggleStatusQuo = () => {
    if (!statusQuo) return;
    setError(null);
    const own = options.filter(({ option }) => !option.isStatusQuo);
    const ownPages = own.reduce((sum, { option }) => sum + pageCountOf(option.id), firstStep);
    setWithStatusQuo(!withStatusQuo);
    // Added: its first question. Removed: the summary, which now follows the user's Options.
    setStep(ownPages);
  };

  const showApplied = (loaded: LoadedFactsForm, applied: AppliedExtraction) => {
    const statusQuoId = loaded.options.find(({ option }) => option.isStatusQuo)?.option.id;
    const contributed = prefillCoverage(applied, withStatusQuoRef.current ? undefined : statusQuoId);
    setAnswers(applied.answers);
    // Suggestions alone are not unsaved work: leaving only asks if the user changed something.
    setInitial((current) => ({
      ...current,
      ...Object.fromEntries(applied.prefilledOptionIds.map((id) => [id, applied.answers[id]])),
    }));
    setPartial(applied.unmatchedOptionIds.some((id) => id !== statusQuoId));
    // No blank Option was left (the user answered in the meantime): there is nothing to report.
    setCoverage(contributed.total > 0 ? contributed : null);
    setAnalysis('done');
  };

  const retryAnalysis = (loaded: LoadedFactsForm) => {
    if (analysis === 'running' || adding) return;
    setAnalysis('running');
    setPrefillError(null);
    setPartial(false);
    setCoverage(null);
    setProposals(null);
    setSkippedWait(false);
    void runAnalysis(loaded);
  };

  const runAnalysis = async (loaded: LoadedFactsForm) => {
    if (dilemmaId === null) return;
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
    const applied = applyExtraction(loaded, answersRef.current, outcome.result);
    setError(null);
    showApplied(loaded, applied);
  };

  const runAnalysisRef = useRef(runAnalysis);
  useEffect(() => {
    runAnalysisRef.current = runAnalysis;
  });
  useEffect(() => {
    if (!form || !autoRequest.current) return;
    autoRequest.current = false;
    void runAnalysisRef.current(form);
  }, [form]);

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
      showApplied(loaded, applied);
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
    const confirmed = included(answers);
    const invalid = validateFactsInput(
      form.options.map(({ option }) => option),
      confirmed,
    );
    if (invalid) {
      setShowMissing(true);
      setError(invalid.code);
      if (invalid.code === 'answer_required' && invalid.optionId !== undefined) goToOption(invalid.optionId);
      return;
    }
    setSaving(true);
    try {
      await confirmFacts(getDatabase(), systemClock, dilemmaId, confirmed);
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
  const canRetry = analysis === 'error' && (prefillError !== 'addFailed' || proposals === null);
  const barShare = coverage && coverage.total > 0 ? coverage.answered / coverage.total : 0;

  // Progress of the analysis, or what it contributed. It is requested on its own; only a failed one is retried by hand.
  const prefillCard = (
    <Card style={styles.card} testID="prefill-card">
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {t('prefill.title')}
      </Text>
      {running ? (
        <View style={styles.running} accessibilityLiveRegion="polite" testID="prefill-running">
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.body}>{t('prefill.running')}</Text>
        </View>
      ) : null}
      {running ? <Text style={styles.note}>{t('prefill.runningBody')}</Text> : null}
      {analysis === 'done' && coverage ? (
        <>
          <View style={styles.bar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <View style={[styles.barFill, { flex: barShare }]} />
            <View style={{ flex: 1 - barShare }} />
          </View>
          <Text style={styles.note} accessibilityLiveRegion="polite" testID="prefill-applied">
            {t(`prefill.${prefillSummaryKey(coverage)}`, { answered: coverage.answered, total: coverage.total })}
          </Text>
        </>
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
      {canRetry && form ? (
        <GhostButton label={t('prefill.retry')} onPress={() => retryAnalysis(form)} disabled={adding} testID="prefill-retry" />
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
  );

  // The first analysis is shown alone: the questions appear with its suggestions already in place.
  if (status === 'ready' && running && !skippedWait) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="facts-analyzing">
        {prefillCard}
        <GhostButton label={t('prefill.skip')} onPress={() => setSkippedWait(true)} testID="prefill-skip" />
      </ScrollView>
    );
  }

  if (status === 'unavailable' || status === 'needsOptions') {
    const unavailable = status === 'unavailable';
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID={unavailable ? 'facts-unavailable' : 'facts-needs-options'}
      >
        {!unavailable && (analysis !== 'idle' || proposals !== null) ? prefillCard : null}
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

  const ownCount = options.filter(({ option }) => !option.isStatusQuo).length;

  const optionPage = ({ option }: FactsFormOption, index: number, page: FactPage): StepPage => {
    const optionAnswers = answers[option.id];
    const missing = missingByOption[index];
    const question = (field: FactField) =>
      page.fields.includes(field) ? (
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
    return {
      key: pageKey(option.id, page.key),
      title: t(`facts.pages.${page.key}`),
      content: (
        <>
          <Card style={styles.card} testID={`facts-option-${option.id}-${page.key}`}>
            <View style={styles.optionHeader}>
              {option.isStatusQuo ? (
                <Chip label={t('intake.statusQuoChip')} tone="neutral" />
              ) : ownCount > 1 ? (
                <Chip label={t('facts.optionOf', { n: index + 1, total: ownCount })} tone="neutral" />
              ) : null}
              {/* Option description: user content, not routed through i18n. */}
              <Text style={styles.note}>{option.description}</Text>
            </View>
            {page.key === 'loss' ? textField('lMaxText') : null}
            {page.key === 'gain' ? textField('upsideText') : null}
            {page.fields.map(question)}
            {page.key === 'ruin' && showsRuinDomains(optionAnswers) ? (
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
          </Card>
          {/* Once per Option, on its first step. */}
          {page.fields.includes('reversibility') ? <Text style={styles.note}>{t('facts.doubtNote')}</Text> : null}
        </>
      ),
    };
  };

  const pages: StepPage[] = options.flatMap((entry, index) =>
    answers[entry.option.id]
      ? applicablePages(answers[entry.option.id]).map((page) => optionPage(entry, index, page))
      : [],
  );
  if (analysis !== 'idle') pages.unshift({ key: 'start', title: t('facts.startTitle'), content: prefillCard });
  pages.push({
    key: 'summary',
    title: t('facts.summaryTitle'),
    content: (
      <>
        <Text style={styles.body}>{t('facts.summaryIntro')}</Text>
        {options.map(({ option }, index) => {
          const total = applicableFields(answers[option.id] ?? emptyAnswers()).length;
          const answered = total - missingByOption[index].length;
          const progress = t('facts.progress', { answered, total });
          return (
            <Pressable
              key={option.id}
              accessibilityRole="button"
              accessibilityLabel={t('facts.goToOption', { option: option.description, progress })}
              onPress={() => goToOption(option.id)}
              style={({ pressed }) => [styles.summaryRow, pressed && styles.pressed]}
              testID={`facts-summary-${option.id}`}
            >
              {/* Option description: user content, not routed through i18n. */}
              <Text style={styles.label}>{option.description}</Text>
              <View style={styles.bar}>
                <View style={[styles.barFill, { flex: answered }]} />
                <View style={{ flex: total - answered }} />
              </View>
              <Text style={styles.progress}>{progress}</Text>
            </Pressable>
          );
        })}
        {statusQuo ? (
          <Card style={styles.card} testID="facts-status-quo">
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {t('facts.statusQuo.title')}
            </Text>
            {withStatusQuo ? null : <Text style={styles.note}>{t('facts.statusQuo.body')}</Text>}
            <GhostButton
              label={withStatusQuo ? t('facts.statusQuo.remove') : t('facts.statusQuo.add')}
              onPress={toggleStatusQuo}
              disabled={saving}
              testID="facts-status-quo-toggle"
            />
          </Card>
        ) : null}
      </>
    ),
    action: (
      <PrimaryButton
        label={saving ? t('facts.confirming') : t('facts.confirm')}
        onPress={confirm}
        disabled={saving || running}
        testID="confirm-facts"
      />
    ),
  });

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="facts-form"
    >
      <StepPager
        testID="facts-steps"
        pages={pages}
        index={step}
        onIndexChange={setStep}
        footer={
          <>
            <Text style={styles.progress} testID="facts-progress">
              {t('facts.progress', { answered: totalCount - missingCount, total: totalCount })}
            </Text>
            {/* Nothing pending (or a single answer corrected): no need to go through the other steps. */}
            {missingCount === 0 && step < pages.length - 1 ? (
              <GhostButton label={t('facts.goToSummary')} onPress={() => setStep(pages.length - 1)} testID="facts-go-to-summary" />
            ) : null}
            {errorText ? (
              <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="facts-error">
                {errorText}
              </Text>
            ) : null}
          </>
        }
      />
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
  textField: {
    gap: spacing.sm,
  },
  label: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  running: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  bar: {
    flexDirection: 'row',
    height: spacing.sm,
    borderRadius: radii.full,
    overflow: 'hidden',
    backgroundColor: colors.surfaceContainerHighest,
  },
  barFill: {
    backgroundColor: colors.primary,
  },
  summaryRow: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainer,
  },
  pressed: {
    opacity: 0.6,
  },
  progress: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
