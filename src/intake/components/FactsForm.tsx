import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Chip, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase } from '@/db';
import { RUIN_DOMAIN_VALUES, type RuinDomain } from '@/engine';
import { systemClock } from '@/lib/clock';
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
import { FactMultiQuestion, FactQuestion, type FactChoice } from './FactQuestion';

type Props = {
  /** `null` = id inválido (no disponible). */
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

/**
 * Formulario de Hechos Extraídos de un Dilema `draft` o `evaluated`: una tarjeta por Opción (statu
 * quo al final) con las preguntas que lee el Motor y un único botón "Confirmar Hechos", que evalúa
 * el Dilema y abre su Evaluación. Funciona sin conexión.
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
        // Sin registrar el error: no debe acabar contenido del usuario en los logs.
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

  const goBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (dilemmaId !== null && status !== 'unavailable') {
      router.replace({ pathname: '/dilema/[id]', params: { id: String(dilemmaId) } });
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

  const confirm = async () => {
    if (saving || !form || dilemmaId === null) return;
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
      setLeaving(true);
      disablePrevention();
      // Confirmar evalúa el Dilema (D1): el editor de Borrador ya no aplica, así que la pila queda
      // Intake -> Evaluación (D8), también al entrar desde "Corregir Hechos".
      router.dismissTo('/');
      router.push({ pathname: '/evaluacion/[id]', params: { id: String(dilemmaId) } });
    } catch (caught) {
      setSaving(false);
      if (caught instanceof DraftNotEditableError) {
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

  if (status === 'unavailable' || status === 'needsOptions') {
    const unavailable = status === 'unavailable';
    return (
      <View style={[styles.screen, styles.padded]} testID={unavailable ? 'facts-unavailable' : 'facts-needs-options'}>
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
      </View>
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

  // Etiquetas de los valores enumerados (claves tipadas por pregunta).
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
                {/* Descripción de la Opción: contenido del usuario, no pasa por i18n. */}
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
              {textField('upsideText')}
              {question('upsideShape')}
              {question('addsComplexity')}
              {question('subtractiveAlternativeExists')}
              {question('reliesOnUntestedNovelty')}
              {question('longStandingAlternativeExists')}
              {question('affectsOthers')}
              {question('reliesOnAdviceWithoutSkin')}
            </Card>
          );
        })}
      </ScrollView>
      {/* Botón fijo abajo, por encima de la barra de gestos. */}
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
          disabled={saving}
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
  padded: {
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
