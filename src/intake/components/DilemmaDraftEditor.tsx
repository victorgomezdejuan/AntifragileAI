import { Stack, useFocusEffect, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';

import { Card, GhostButton, PrimaryButton, StepPager, TextField, type StepPage } from '@/components/ui';
import { getDatabase, type Language } from '@/db';
import { i18n } from '@/i18n';
import { systemClock } from '@/lib/clock';
import { hasCrisisSignal } from '@/safety';
import { colors, spacing, typography } from '@/theme';

import { isArchetype, type Archetype } from '../archetypes';
import { discardDilemma } from '../discard';
import {
  createDraft,
  DRAFT_LIMITS,
  editEvaluatedDilemma,
  loadEditableDilemma,
  saveDraft,
  validateDraftInput,
} from '../drafts';
import {
  DilemmaNotDiscardableError,
  DraftNotEditableError,
  DraftValidationError,
  type DraftValidationCode,
} from '../errors';
import {
  composeGuidedText,
  emptyGuidedText,
  parseGuidedText,
  type GuidedHeadings,
  type GuidedSection,
  type GuidedText,
} from '../guidedText';
import { ArchetypeChips } from './ArchetypeChips';
import { OptionRow, StatusQuoRow } from './OptionRow';

type Props = {
  /**
   * `undefined` = new Dilemma; `null` = invalid id (unavailable); number = edit that Draft or
   * Evaluated Dilemma (`evaluated-dilemma-edit`).
   */
  dilemmaId?: number | null;
};

/** `optionId`: id of the saved Option (keeps its Facts on save); absent = new Option. */
type OptionField = { key: number; value: string; optionId?: number };
type FormState = { text: GuidedText; archetype: Archetype | null; options: OptionField[] };
type ErrorCode = DraftValidationCode | 'save_failed';

/** One alternative to the status quo is the usual case (`guided-dilemma-flow`); more can be added. */
const NEW_FORM_EMPTY_OPTIONS = 1;

const SITUATION_STEP = 0;
const OPTIONS_STEP = 1;

// Option row keys (React only; not stored): unique within the form.
const toOptionFields = (values: readonly string[]): OptionField[] => values.map((value, key) => ({ key, value }));
const toSavedOptionFields = (options: readonly { id: number; description: string }[]): OptionField[] =>
  options.map((option, key) => ({ key, value: option.description, optionId: option.id }));
const withNewOption = (options: OptionField[]): OptionField[] => [
  ...options,
  { key: options.reduce((max, option) => Math.max(max, option.key), -1) + 1, value: '' },
];

const sameText = (a: GuidedText, b: GuidedText) =>
  (Object.keys(a) as (keyof GuidedText)[]).every((key) => a[key] === b[key]);

const sameContent = (a: FormState, b: FormState) =>
  sameText(a.text, b.text) &&
  a.archetype === b.archetype &&
  a.options.length === b.options.length &&
  a.options.every((option, i) => option.value === b.options[i].value && option.optionId === b.options[i].optionId);

const currentLanguage = (): Language => (i18n.resolvedLanguage === 'es' ? 'es' : 'en');

/** Section headings in the Dilemma's language (stored as data inside its text). */
const headingsFor = (language: Language): GuidedHeadings => {
  const t = i18n.getFixedT(language);
  return {
    downside: t('intake.guided.sections.downside.heading'),
    upside: t('intake.guided.sections.upside.heading'),
    wayBack: t('intake.guided.sections.wayBack.heading'),
    others: t('intake.guided.sections.others.heading'),
  };
};

/**
 * Dilemma editor in steps (`guided-dilemma-flow`): the situation and archetype, the user Options with
 * the fixed status quo, and the optional guided sections that feed the Facts prefill (stored as one
 * text, `guidedText.ts`). "Complete Facts" saves and opens the Facts form. Edits a Draft or, opened
 * from the Evaluation, an Evaluated Dilemma (`evaluated` mode: saving a change returns it to Draft
 * and the Facts must be confirmed again; no Facts or Discard cards).
 */
export function DilemmaDraftEditor({ dilemmaId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const isNew = dilemmaId === undefined;
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>(
    isNew ? 'ready' : dilemmaId === null ? 'unavailable' : 'loading',
  );
  const [initial, setInitial] = useState<FormState>(() => ({
    text: emptyGuidedText(),
    archetype: null,
    options: isNew ? toOptionFields(Array.from({ length: NEW_FORM_EMPTY_OPTIONS }, () => '')) : [],
  }));
  const [form, setForm] = useState<FormState>(initial);
  const [step, setStep] = useState(SITUATION_STEP);
  // The language of the stored text: a new Dilemma takes the active one when it is saved.
  const [savedLanguage, setSavedLanguage] = useState<Language | null>(null);
  // Status quo of an existing Draft: the stored text (not re-translated).
  const [savedStatusQuo, setSavedStatusQuo] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [discardFailed, setDiscardFailed] = useState(false);
  // Facts state of the saved Draft (refreshed when returning from the Facts form).
  const [factsConfirmed, setFactsConfirmed] = useState(false);
  // Draft that reopens a Stale Decision (`stale-reevaluation`, D4): only a note is shown.
  const [replacesDecision, setReplacesDecision] = useState(false);
  // Status of the loaded Dilemma (`evaluated-dilemma-edit`, D5).
  const [mode, setMode] = useState<'draft' | 'evaluated'>('draft');

  // What is on screen, for callbacks that outlive a render.
  const current = useRef({ form, initial });
  useEffect(() => {
    current.current = { form, initial };
  }, [form, initial]);
  // One save or navigation at a time (state is too late for two quick taps); released on focus.
  const busy = useRef(false);

  // Loads on every focus, not only on mount: the Facts form opens over this screen and can add the
  // Options proposed by the AI to the Draft. Saving a stale form would delete them.
  useFocusEffect(
    useCallback(() => {
      busy.current = false;
      if (dilemmaId === undefined || dilemmaId === null) return;
      let active = true;
      loadEditableDilemma(getDatabase(), dilemmaId).then(
        (draft) => {
          if (!active) return;
          if (!draft) {
            setStatus('unavailable');
            return;
          }
          const loaded: FormState = {
            text: parseGuidedText(draft.dilemma.text, headingsFor(draft.dilemma.language)),
            archetype: isArchetype(draft.dilemma.archetype) ? draft.dilemma.archetype : null,
            options: toSavedOptionFields(draft.options),
          };
          setSavedLanguage(draft.dilemma.language);
          // Unsaved changes are never overwritten.
          if (sameContent(current.current.form, current.current.initial)) {
            setInitial(loaded);
            setForm(loaded);
          }
          setSavedStatusQuo(draft.statusQuo?.description ?? null);
          setFactsConfirmed(draft.dilemma.factsConfirmedAt !== null);
          setReplacesDecision(draft.dilemma.replacesDecisionId !== null);
          setMode(draft.dilemma.status === 'evaluated' ? 'evaluated' : 'draft');
          setStatus('ready');
        },
        () => {
          // A failed refresh keeps what is already on screen.
          if (active) setStatus((before) => (before === 'loading' ? 'unavailable' : before));
        },
      );
      return () => {
        active = false;
      };
    }, [dilemmaId]),
  );

  const dirty = status === 'ready' && !sameContent(form, initial);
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

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const update = (patch: Partial<FormState>) => {
    setError(null);
    setForm((before) => ({ ...before, ...patch }));
  };

  const updateText = (key: keyof GuidedText, value: string) => update({ text: { ...form.text, [key]: value } });

  const selectArchetype = (archetype: Archetype | null) => {
    // With empty text the archetype template is inserted; with text already written it is only tagged.
    if (archetype && form.text.situation.trim() === '') {
      update({ archetype, text: { ...form.text, situation: t(`intake.archetypes.${archetype}.template`) } });
    } else {
      update({ archetype });
    }
  };

  const statusQuoLabel = savedStatusQuo ?? t('intake.statusQuoOption');

  const isEvaluated = mode === 'evaluated';

  const composedText = composeGuidedText(form.text, headingsFor(savedLanguage ?? currentLanguage()));

  /** Shows the error next to the buttons and opens the step it belongs to. */
  const showError = (code: ErrorCode) => {
    setError(code);
    if (code === 'text_required' || code === 'text_too_long') setStep(SITUATION_STEP);
    else if (code !== 'save_failed' && code !== 'invalid_archetype') setStep(OPTIONS_STEP);
  };

  /** Validates and stores the form, then leaves through `next` (or to the help resources). */
  const persist = async (next: (id: number) => void) => {
    if (busy.current) return;
    busy.current = true;
    if (!(await store(next))) busy.current = false;
  };

  /** `true` if the form was stored and the screen is being left. */
  const store = async (next: (id: number) => void): Promise<boolean> => {
    // The situation is required: optional sections alone do not make a Dilemma.
    if (form.text.situation.trim() === '') {
      showError('text_required');
      return false;
    }
    const input = {
      text: composedText,
      archetype: form.archetype,
      options: form.options.map((o) => (o.optionId === undefined ? o.value : { id: o.optionId, description: o.value })),
    };
    const language = currentLanguage();
    // For a new Dilemma the status quo is stored in the Dilemma's language.
    const label = isNew ? i18n.getFixedT(language)('intake.statusQuoOption') : statusQuoLabel;
    const code = validateDraftInput(input, label);
    if (code) {
      showError(code);
      return false;
    }
    // Crisis signal (`crisis-signal-interruption`, D2): the Draft is saved anyway (on the device
    // only) and then the help resources are shown instead of going on. Same for an edited
    // Evaluated Dilemma (`evaluated-dilemma-edit`, D6c): it is now a Draft and `confirmFacts` scans again.
    const crisis = hasCrisisSignal([input.text, ...form.options.map((option) => option.value)]);
    setSaving(true);
    try {
      const db = getDatabase();
      let id = dilemmaId as number;
      if (isNew) {
        id = await createDraft(db, systemClock, { ...input, language, statusQuoLabel: label });
      } else if (isEvaluated) {
        await editEvaluatedDilemma(db, systemClock, id, input);
      } else {
        await saveDraft(db, systemClock, id, input);
      }
      setLeaving(true);
      disablePrevention();
      if (crisis) {
        router.dismissTo('/');
        router.push('/help-resources');
      } else {
        next(id);
      }
      return true;
    } catch (caught) {
      setSaving(false);
      if (caught instanceof DraftNotEditableError) {
        setStatus('unavailable');
      } else if (caught instanceof DraftValidationError) {
        showError(caught.code);
      } else {
        setError('save_failed');
      }
      return false;
    }
  };

  const openFacts = (id: number) => router.push({ pathname: '/facts/[id]', params: { id: String(id) } });

  const save = async () => {
    if (saving) return;
    // Evaluated without changes (D6a): nothing is written; back to the Evaluation.
    if (isEvaluated && !dirty) {
      goBack();
      return;
    }
    await persist((id) => {
      if (!isEvaluated) {
        goBack();
        return;
      }
      // Back to Draft (D6d): the user confirms the Facts again; the Facts form's back goes to Intake.
      router.dismissTo('/');
      openFacts(id);
    });
  };

  // Saves what is pending and goes straight to the Facts, with this Draft under them so that "back"
  // returns here to add detail (Intake -> Draft -> Facts).
  const continueToFacts = async () => {
    if (saving || discarding || busy.current) return;
    if (!isNew && !dirty) {
      busy.current = true;
      openFacts(dilemmaId as number);
      return;
    }
    await persist((id) => {
      router.dismissTo('/');
      router.push({ pathname: '/dilemma/[id]', params: { id: String(id) } });
      openFacts(id);
    });
  };

  const discard = async () => {
    if (saving || discarding || dilemmaId === undefined || dilemmaId === null) return;
    setDiscarding(true);
    setDiscardFailed(false);
    try {
      await discardDilemma(getDatabase(), systemClock, dilemmaId);
      // Discarded: leaves without the "Leave without saving?" dialog (unsaved changes are lost on purpose).
      setLeaving(true);
      disablePrevention();
      goBack();
    } catch (caught) {
      setDiscarding(false);
      if (caught instanceof DilemmaNotDiscardableError) {
        setStatus('unavailable');
      } else {
        setDiscardFailed(true);
      }
    }
  };

  const confirmDiscard = () => {
    if (saving || discarding) return;
    Alert.alert(t('intake.discard.confirmTitle'), t('intake.discard.confirmBody'), [
      { text: t('intake.discard.cancel'), style: 'cancel' },
      { text: t('intake.discard.confirm'), style: 'destructive', onPress: () => void discard() },
    ]);
  };

  if (status === 'loading') {
    return <View style={styles.screen} testID="draft-editor-loading" />;
  }

  if (status === 'unavailable') {
    return (
      <View style={[styles.screen, styles.unavailable]} testID="draft-unavailable">
        <Card style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {t('intake.unavailable.title')}
          </Text>
          <PrimaryButton label={t('intake.unavailable.back')} onPress={goBack} testID="draft-unavailable-back" />
        </Card>
      </View>
    );
  }

  const canAddOption = form.options.length < DRAFT_LIMITS.userOptionsMax;
  const errorMax =
    error === 'text_too_long'
      ? DRAFT_LIMITS.textMax
      : error === 'option_too_long'
        ? DRAFT_LIMITS.optionMax
        : DRAFT_LIMITS.userOptionsMax;
  /** The boxes share the limit of the stored text. */
  const maxLengthOf = (key: keyof GuidedText) =>
    Math.max(form.text[key].length, form.text[key].length + DRAFT_LIMITS.textMax - composedText.length);

  const counter = (
    <Text style={styles.counter} testID="dilemma-char-count">
      {t('intake.charCount', { count: composedText.length, max: DRAFT_LIMITS.textMax })}
    </Text>
  );

  const section = (key: GuidedSection) => (
    <Card key={key} style={styles.card}>
      <Text style={styles.section} accessibilityRole="header">
        {t(`intake.guided.sections.${key}.label`)}
      </Text>
      <Text style={styles.hint}>{t(`intake.guided.sections.${key}.hint`)}</Text>
      <TextField
        accessibilityLabel={t(`intake.guided.sections.${key}.label`)}
        placeholder={t(`intake.guided.sections.${key}.placeholder`)}
        value={form.text[key]}
        onChangeText={(value) => updateText(key, value)}
        maxLength={maxLengthOf(key)}
        multiline
        testID={`dilemma-${key}-input`}
      />
    </Card>
  );

  const pages: StepPage[] = [
    {
      key: 'situation',
      title: t('intake.guided.steps.situation'),
      content: (
        <>
          {isEvaluated ? (
            <Text style={styles.hint} testID="edit-evaluated-note">
              {t('intake.editEvaluated.note')}
            </Text>
          ) : null}
          {replacesDecision ? (
            <Text style={styles.hint} testID="draft-replaces-note">
              {t('intake.replacesNote')}
            </Text>
          ) : null}
          <Card style={styles.card}>
            <Text style={styles.section} accessibilityRole="header">
              {t('intake.dilemmaLabel')}
            </Text>
            <Text style={styles.hint}>{t('intake.guided.situationHint')}</Text>
            <TextField
              accessibilityLabel={t('intake.dilemmaLabel')}
              placeholder={t('intake.dilemmaPlaceholder')}
              value={form.text.situation}
              onChangeText={(value) => updateText('situation', value)}
              maxLength={maxLengthOf('situation')}
              multiline
              testID="dilemma-text-input"
            />
            {counter}
            <ArchetypeChips value={form.archetype} onChange={selectArchetype} />
          </Card>
          <Text style={styles.hint}>{t('intake.guided.optional')}</Text>
        </>
      ),
    },
    {
      key: 'options',
      title: t('intake.guided.steps.options'),
      content: (
        <>
          <Text style={styles.hint}>{t('intake.guided.optionsHint')}</Text>
          <Card style={styles.card}>
            {form.options.map((option, i) => (
              <OptionRow
                key={option.key}
                index={i + 1}
                value={option.value}
                onChangeText={(value) =>
                  update({ options: form.options.map((o) => (o.key === option.key ? { ...o, value } : o)) })
                }
                onRemove={() => update({ options: form.options.filter((o) => o.key !== option.key) })}
              />
            ))}
            <GhostButton
              label={t('intake.addOption')}
              onPress={() => update({ options: withNewOption(form.options) })}
              disabled={!canAddOption}
              testID="add-option"
            />
          </Card>
          <StatusQuoRow description={statusQuoLabel} />
          <Text style={styles.hint}>{t('intake.guided.statusQuoHint')}</Text>
        </>
      ),
    },
    {
      key: 'stakes',
      title: t('intake.guided.steps.stakes'),
      content: (
        <>
          {section('downside')}
          {section('upside')}
        </>
      ),
    },
    {
      key: 'ties',
      title: t('intake.guided.steps.ties'),
      content: (
        <>
          {section('wayBack')}
          {section('others')}
        </>
      ),
    },
  ];

  // Evaluated mode (D5): the Evaluation already offers "Correct Facts" and "Discard".
  if (!isNew && !isEvaluated) {
    pages.push({
      key: 'draft',
      title: t('intake.guided.steps.draft'),
      content: (
        <>
          <Card style={styles.card} testID="draft-facts">
            <Text style={styles.section} accessibilityRole="header">
              {t('intake.facts.section')}
            </Text>
            <Text style={styles.factsStatus} testID="draft-facts-status">
              {factsConfirmed ? t('intake.facts.confirmed') : t('intake.facts.pending')}
            </Text>
          </Card>
          <Card style={styles.card} testID="draft-discard">
            <GhostButton
              label={t('intake.discard.action')}
              onPress={confirmDiscard}
              disabled={saving || discarding}
              testID="discard-dilemma"
            />
          </Card>
        </>
      ),
    });
  }

  const lastStep = step >= pages.length - 1;
  const FactsButton = lastStep ? PrimaryButton : GhostButton;
  const SaveButton = isEvaluated && lastStep ? PrimaryButton : GhostButton;

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="draft-editor"
    >
      {isEvaluated ? <Stack.Screen options={{ title: t('intake.editEvaluated.title') }} /> : null}
      <StepPager
        testID="draft-steps"
        pages={pages}
        index={step}
        onIndexChange={setStep}
        footer={
          <>
            {/* The error sits next to the buttons so it is visible on every step. */}
            {error ? (
              <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="draft-error">
                {t(`intake.errors.${error}`, { max: errorMax })}
              </Text>
            ) : null}
            {discardFailed ? (
              <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="discard-error">
                {t('intake.discard.failed')}
              </Text>
            ) : null}
            {/* Going to the Facts sends the text to the analysis: said before the user taps (privacy). */}
            <Text style={styles.note} testID="draft-ai-note">
              {isEvaluated ? t('intake.guided.aiNoteEvaluated') : t('intake.guided.aiNote')}
            </Text>
            <View style={styles.actions}>
              <View style={styles.action}>
                <SaveButton
                  label={saving ? t('intake.saving') : t('intake.save')}
                  onPress={() => void save()}
                  disabled={saving || discarding}
                  testID="save-draft"
                />
              </View>
              {isEvaluated ? null : (
                <View style={styles.action}>
                  <FactsButton
                    label={factsConfirmed && !dirty ? t('intake.facts.review') : t('intake.facts.open')}
                    onPress={() => void continueToFacts()}
                    disabled={saving || discarding}
                    testID="open-facts"
                  />
                </View>
              )}
            </View>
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
  unavailable: {
    padding: spacing.screenMargin,
  },
  card: {
    gap: spacing.sm,
  },
  title: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  hint: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  counter: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
    alignSelf: 'flex-end',
  },
  factsStatus: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  action: {
    flex: 1,
  },
});
