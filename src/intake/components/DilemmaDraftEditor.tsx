import { useFocusEffect, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase, type Language } from '@/db';
import { i18n } from '@/i18n';
import { systemClock } from '@/lib/clock';
import { hasCrisisSignal } from '@/safety';
import { colors, spacing, typography } from '@/theme';

import { isArchetype, type Archetype } from '../archetypes';
import { discardDilemma } from '../discard';
import { createDraft, DRAFT_LIMITS, loadDraft, saveDraft, validateDraftInput } from '../drafts';
import {
  DilemmaNotDiscardableError,
  DraftNotEditableError,
  DraftValidationError,
  type DraftValidationCode,
} from '../errors';
import { ArchetypeChips } from './ArchetypeChips';
import { OptionRow, StatusQuoRow } from './OptionRow';

type Props = {
  /** `undefined` = Dilema nuevo; `null` = id inválido (no disponible); número = editar ese Borrador. */
  dilemmaId?: number | null;
};

/** `optionId`: id de la Opción guardada (conserva sus Hechos al guardar); ausente = Opción nueva. */
type OptionField = { key: number; value: string; optionId?: number };
type FormState = { text: string; archetype: Archetype | null; options: OptionField[] };
type ErrorCode = DraftValidationCode | 'save_failed';

const NEW_FORM_EMPTY_OPTIONS = 2;

// Claves de las filas de Opción (solo para React; no se guardan): únicas dentro del formulario.
const toOptionFields = (values: readonly string[]): OptionField[] => values.map((value, key) => ({ key, value }));
const toSavedOptionFields = (options: readonly { id: number; description: string }[]): OptionField[] =>
  options.map((option, key) => ({ key, value: option.description, optionId: option.id }));
const withNewOption = (options: OptionField[]): OptionField[] => [
  ...options,
  { key: options.reduce((max, option) => Math.max(max, option.key), -1) + 1, value: '' },
];

const sameContent = (a: FormState, b: FormState) =>
  a.text === b.text &&
  a.archetype === b.archetype &&
  a.options.length === b.options.length &&
  a.options.every((option, i) => option.value === b.options[i].value && option.optionId === b.options[i].optionId);

const currentLanguage = (): Language => (i18n.resolvedLanguage === 'es' ? 'es' : 'en');

/** Editor de Borradores: texto del Dilema, arquetipo, Opciones propias y statu quo fijo. */
export function DilemmaDraftEditor({ dilemmaId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const isNew = dilemmaId === undefined;
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>(
    isNew ? 'ready' : dilemmaId === null ? 'unavailable' : 'loading',
  );
  const [initial, setInitial] = useState<FormState>(() => ({
    text: '',
    archetype: null,
    options: isNew ? toOptionFields(Array.from({ length: NEW_FORM_EMPTY_OPTIONS }, () => '')) : [],
  }));
  const [form, setForm] = useState<FormState>(initial);
  // Statu quo de un Borrador existente: el texto guardado (no se re-traduce).
  const [savedStatusQuo, setSavedStatusQuo] = useState<string | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saving, setSaving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [discardFailed, setDiscardFailed] = useState(false);
  // Estado de los Hechos del Borrador guardado (se refresca al volver del formulario de Hechos).
  const [factsConfirmed, setFactsConfirmed] = useState(false);
  // Borrador que reabre una Decisión Stale (`stale-reevaluation`, D4): solo se muestra una nota.
  const [replacesDecision, setReplacesDecision] = useState(false);

  useEffect(() => {
    if (dilemmaId === undefined || dilemmaId === null) return;
    let active = true;
    loadDraft(getDatabase(), dilemmaId).then(
      (draft) => {
        if (!active) return;
        if (!draft) {
          setStatus('unavailable');
          return;
        }
        const loaded: FormState = {
          text: draft.dilemma.text,
          archetype: isArchetype(draft.dilemma.archetype) ? draft.dilemma.archetype : null,
          options: toSavedOptionFields(draft.options),
        };
        setInitial(loaded);
        setForm(loaded);
        setSavedStatusQuo(draft.statusQuo?.description ?? null);
        setFactsConfirmed(draft.dilemma.factsConfirmedAt !== null);
        setReplacesDecision(draft.dilemma.replacesDecisionId !== null);
        setStatus('ready');
      },
      () => {
        if (active) setStatus('unavailable');
      },
    );
    return () => {
      active = false;
    };
  }, [dilemmaId]);

  useFocusEffect(
    useCallback(() => {
      if (dilemmaId === undefined || dilemmaId === null) return;
      let active = true;
      loadDraft(getDatabase(), dilemmaId).then(
        (draft) => {
          if (active && draft) setFactsConfirmed(draft.dilemma.factsConfirmedAt !== null);
        },
        () => undefined,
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
    setForm((current) => ({ ...current, ...patch }));
  };

  const selectArchetype = (archetype: Archetype | null) => {
    // Con el texto vacío se inserta la plantilla del arquetipo; con texto escrito solo se etiqueta.
    if (archetype && form.text.trim() === '') {
      update({ archetype, text: t(`intake.archetypes.${archetype}.template`) });
    } else {
      update({ archetype });
    }
  };

  const statusQuoLabel = savedStatusQuo ?? t('intake.statusQuoOption');

  const save = async () => {
    if (saving) return;
    const input = {
      text: form.text,
      archetype: form.archetype,
      options: form.options.map((o) => (o.optionId === undefined ? o.value : { id: o.optionId, description: o.value })),
    };
    const language = currentLanguage();
    // Para un Dilema nuevo el statu quo se guarda en el idioma del Dilema.
    const label = isNew ? i18n.getFixedT(language)('intake.statusQuoOption') : statusQuoLabel;
    const code = validateDraftInput(input, label);
    if (code) {
      setError(code);
      return;
    }
    // Señal de crisis (`crisis-signal-interruption`, D2): el Borrador se guarda igual (solo en el
    // dispositivo) y después se muestran los Recursos de ayuda en lugar de volver.
    const crisis = hasCrisisSignal([form.text, ...form.options.map((option) => option.value)]);
    setSaving(true);
    try {
      const db = getDatabase();
      if (isNew) {
        await createDraft(db, systemClock, { ...input, language, statusQuoLabel: label });
      } else {
        await saveDraft(db, systemClock, dilemmaId as number, input);
      }
      setLeaving(true);
      disablePrevention();
      if (crisis) {
        router.dismissTo('/');
        router.push('/recursos-ayuda');
      } else {
        goBack();
      }
    } catch (caught) {
      setSaving(false);
      if (caught instanceof DraftNotEditableError) {
        setStatus('unavailable');
      } else if (caught instanceof DraftValidationError) {
        setError(caught.code);
      } else {
        setError('save_failed');
      }
    }
  };

  const discard = async () => {
    if (saving || discarding || dilemmaId === undefined || dilemmaId === null) return;
    setDiscarding(true);
    setDiscardFailed(false);
    try {
      await discardDilemma(getDatabase(), systemClock, dilemmaId);
      // Descartado: se sale sin el diálogo "¿Salir sin guardar?" (lo sin guardar se pierde a propósito).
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

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      testID="draft-editor"
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {replacesDecision ? (
          <Text style={styles.replacesNote} testID="draft-replaces-note">
            {t('intake.replacesNote')}
          </Text>
        ) : null}
        <Card style={styles.card}>
          <Text style={styles.section} accessibilityRole="header">
            {t('intake.dilemmaLabel')}
          </Text>
          <TextField
            accessibilityLabel={t('intake.dilemmaLabel')}
            placeholder={t('intake.dilemmaPlaceholder')}
            value={form.text}
            onChangeText={(text) => update({ text })}
            maxLength={DRAFT_LIMITS.textMax}
            multiline
            testID="dilemma-text-input"
          />
          <Text style={styles.counter} testID="dilemma-char-count">
            {t('intake.charCount', { count: form.text.length, max: DRAFT_LIMITS.textMax })}
          </Text>
          <ArchetypeChips value={form.archetype} onChange={selectArchetype} />
        </Card>

        <Card style={styles.card}>
          <Text style={styles.section} accessibilityRole="header">
            {t('intake.optionsLabel')}
          </Text>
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
          <StatusQuoRow description={statusQuoLabel} />
          <GhostButton
            label={t('intake.addOption')}
            onPress={() => update({ options: withNewOption(form.options) })}
            disabled={!canAddOption}
            testID="add-option"
          />
        </Card>

        {isNew ? null : (
          <Card style={styles.card} testID="draft-facts">
            <Text style={styles.section} accessibilityRole="header">
              {t('intake.facts.section')}
            </Text>
            <Text style={styles.factsStatus} testID="draft-facts-status">
              {factsConfirmed ? t('intake.facts.confirmed') : t('intake.facts.pending')}
            </Text>
            {dirty ? (
              <Text style={styles.counter} testID="draft-facts-save-first">
                {t('intake.facts.saveFirst')}
              </Text>
            ) : null}
            <GhostButton
              label={factsConfirmed ? t('intake.facts.review') : t('intake.facts.open')}
              onPress={() => router.push({ pathname: '/hechos/[id]', params: { id: String(dilemmaId) } })}
              disabled={dirty || saving}
              accessibilityHint={dirty ? t('intake.facts.saveFirst') : undefined}
              testID="open-facts"
            />
          </Card>
        )}

        {isNew ? null : (
          <Card style={styles.card} testID="draft-discard">
            <GhostButton
              label={t('intake.discard.action')}
              onPress={confirmDiscard}
              disabled={saving || discarding}
              testID="discard-dilemma"
            />
          </Card>
        )}
      </ScrollView>
      {/* Botón fijo abajo, por encima de la barra de gestos. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        {/* El error va junto al botón para que se vea sin desplazar el formulario. */}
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
        <PrimaryButton
          label={saving ? t('intake.saving') : t('intake.save')}
          onPress={save}
          disabled={saving || discarding}
          testID="save-draft"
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
  unavailable: {
    padding: spacing.screenMargin,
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
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  replacesNote: {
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
  footer: {
    gap: spacing.sm,
    padding: spacing.screenMargin,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.background,
  },
});
