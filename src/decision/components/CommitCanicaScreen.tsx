import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Chip, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase, type AssumptionWeight } from '@/db';
import { systemClock } from '@/lib/clock';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import {
  commitCanicaDecision,
  COMMIT_LIMITS,
  loadCommitForm,
  parseConfidence,
  REVIEW_HORIZON_DAYS,
  validateCommitInput,
  type CommitForm,
  type CommitInput,
} from '../commit';
import { CommitValidationError, DecisionNotCommittableError, type CommitValidationCode } from '../errors';

type Props = {
  /** `null` = id inválido (no disponible). */
  dilemmaId: number | null;
};

type AssumptionRow = { key: number; text: string; weight: AssumptionWeight };

const WEIGHTS: readonly AssumptionWeight[] = ['key', 'secondary'];

/**
 * Comprometer una Canica (`commit-canica-decision`): Opción elegida (incluido el statu quo), Criterio
 * de Éxito, Confianza Inicial (la teclea el usuario, sin valor por defecto) y 2–4 Supuestos con su
 * peso (Secundario por defecto, D7). "Sellar y comprometer" crea la Decisión en una transacción; el
 * estado "Decisión comprometida" no muestra nada de lo sellado (D8) y vuelve a Intake.
 */
export function CommitCanicaScreen({ dilemmaId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'committed'>(
    dilemmaId === null ? 'unavailable' : 'loading',
  );
  const [form, setForm] = useState<CommitForm | null>(null);
  const [chosenOptionId, setChosenOptionId] = useState<number | null>(null);
  const [criterion, setCriterion] = useState('');
  const [confidenceText, setConfidenceText] = useState('');
  const nextKey = useRef(2);
  const [assumptions, setAssumptions] = useState<AssumptionRow[]>([
    { key: 0, text: '', weight: 'secondary' },
    { key: 1, text: '', weight: 'secondary' },
  ]);
  const [error, setError] = useState<CommitValidationCode | 'generic' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (dilemmaId === null) return undefined;
    let active = true;
    loadCommitForm(getDatabase(), dilemmaId).then(
      (loaded) => {
        if (!active) return;
        setForm(loaded);
        setStatus(loaded ? 'ready' : 'unavailable');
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

  // Tras comprometer, "Atrás" también vuelve a Intake: la Evaluación de un comprometido no existe.
  // Se desactiva la prevención (`leaving`) y, ya en el siguiente render, se navega (efecto de abajo).
  usePreventRemove(status === 'committed' && !leaving, () => setLeaving(true));
  const goToIntake = () => setLeaving(true);
  useEffect(() => {
    if (leaving) router.dismissTo('/');
  }, [leaving, router]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const updateAssumption = (key: number, change: Partial<Omit<AssumptionRow, 'key'>>) =>
    setAssumptions((rows) => rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const addAssumption = () =>
    setAssumptions((rows) =>
      rows.length >= COMMIT_LIMITS.maxAssumptions ? rows : [...rows, { key: nextKey.current++, text: '', weight: 'secondary' }],
    );
  const removeAssumption = (key: number) =>
    setAssumptions((rows) => (rows.length <= COMMIT_LIMITS.minAssumptions ? rows : rows.filter((row) => row.key !== key)));

  const submit = async () => {
    if (submitting || !form || dilemmaId === null) return;
    const input: CommitInput = {
      chosenOptionId,
      successCriterion: criterion,
      initialConfidence: confidenceText.trim() === '' ? null : (parseConfidence(confidenceText) ?? Number.NaN),
      assumptions: assumptions.map(({ text, weight }) => ({ text, weight })),
    };
    const invalid = validateCommitInput(
      form.options.map((option) => option.id),
      input,
    );
    if (invalid) {
      setError(invalid.code);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await commitCanicaDecision(getDatabase(), systemClock, dilemmaId, input);
      setStatus('committed');
    } catch (caught) {
      // Sin registrar el error: no debe acabar contenido del usuario en los logs.
      if (caught instanceof DecisionNotCommittableError) setStatus('unavailable');
      else setError(caught instanceof CommitValidationError ? caught.code : 'generic');
    } finally {
      setSubmitting(false);
    }
  };

  if (status === 'loading') {
    return <View style={styles.screen} testID="commit-loading" />;
  }

  if (status === 'committed') {
    // Escudo anti-retrospectiva: nada de lo sellado (Criterio, Confianza, Supuestos, Evaluación).
    return (
      <View style={[styles.screen, styles.padded]} testID="commit-done">
        <Card style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {t('commit.done.title')}
          </Text>
          <Text style={styles.body}>{t('commit.done.body', { days: REVIEW_HORIZON_DAYS })}</Text>
          <PrimaryButton label={t('commit.done.back')} onPress={goToIntake} testID="commit-done-back" />
        </Card>
      </View>
    );
  }

  if (status === 'unavailable' || !form) {
    return (
      <View style={[styles.screen, styles.padded]} testID="commit-unavailable">
        <Card style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {t('commit.unavailable.title')}
          </Text>
          <PrimaryButton label={t('commit.unavailable.back')} onPress={goBack} testID="commit-unavailable-back" />
        </Card>
      </View>
    );
  }

  const canRemove = assumptions.length > COMMIT_LIMITS.minAssumptions;

  return (
    <View style={styles.screen} testID="commit-screen">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.chips}>
          <Chip label={t('evaluation.class.canica.chip')} tone="convex" />
        </View>
        {/* Texto del Dilema: contenido del usuario, no pasa por i18n. */}
        <Text style={styles.dilemma} testID="commit-dilemma">
          {form.dilemma.text}
        </Text>
        <Text style={styles.note}>{t('commit.intro')}</Text>

        <Card style={styles.card} testID="commit-option">
          <Text style={styles.cardTitle} accessibilityRole="header">
            {t('commit.option.label')}
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('commit.option.label')} style={styles.list}>
            {form.options.map((option) => {
              const checked = chosenOptionId === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  onPress={() => setChosenOptionId(option.id)}
                  style={({ pressed }) => [styles.optionRow, checked && styles.selected, pressed && styles.pressed]}
                  testID={`commit-option-${option.id}`}
                >
                  <View style={[styles.indicator, checked && styles.indicatorChecked]}>
                    {checked ? <View style={styles.indicatorDot} /> : null}
                  </View>
                  <View style={styles.optionText}>
                    {/* Descripción de la Opción: contenido del usuario, no pasa por i18n. */}
                    <Text style={styles.body}>{option.description}</Text>
                    {option.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <Card style={styles.card} testID="commit-criterion">
          <Text style={styles.cardTitle}>{t('commit.criterion.label')}</Text>
          <Text style={styles.note}>{t('commit.criterion.hint')}</Text>
          <TextField
            accessibilityLabel={t('commit.criterion.label')}
            placeholder={t('commit.criterion.placeholder')}
            value={criterion}
            onChangeText={setCriterion}
            maxLength={COMMIT_LIMITS.criterion}
            multiline
            testID="commit-criterion-input"
          />
        </Card>

        <Card style={styles.card} testID="commit-confidence">
          <Text style={styles.monoLabel}>{t('commit.confidence.label')}</Text>
          <Text style={styles.note}>{t('commit.confidence.hint')}</Text>
          <View style={styles.confidenceRow}>
            <View style={styles.confidenceField}>
              <TextField
                accessibilityLabel={t('commit.confidence.a11y')}
                value={confidenceText}
                onChangeText={setConfidenceText}
                keyboardType="number-pad"
                maxLength={3}
                testID="commit-confidence-input"
              />
            </View>
            <Text style={styles.monoValue}>{t('commit.confidence.suffix')}</Text>
          </View>
        </Card>

        <Card style={styles.card} testID="commit-assumptions">
          <Text style={styles.cardTitle} accessibilityRole="header">
            {t('commit.assumptions.label')}
          </Text>
          <Text style={styles.note}>{t('commit.assumptions.hint')}</Text>
          {assumptions.map((row, index) => {
            const n = index + 1;
            return (
              <View key={row.key} style={styles.assumption} testID={`commit-assumption-${index}`}>
                <TextField
                  accessibilityLabel={t('commit.assumptions.a11yText', { n })}
                  placeholder={t('commit.assumptions.placeholder', { n })}
                  value={row.text}
                  onChangeText={(text) => updateAssumption(row.key, { text })}
                  maxLength={COMMIT_LIMITS.assumption}
                  testID={`commit-assumption-${index}-text`}
                />
                <View
                  accessibilityRole="radiogroup"
                  accessibilityLabel={t('commit.assumptions.a11yWeight', { n })}
                  style={styles.segmented}
                >
                  {WEIGHTS.map((weight) => {
                    const checked = row.weight === weight;
                    return (
                      <Pressable
                        key={weight}
                        accessibilityRole="radio"
                        accessibilityState={{ checked }}
                        onPress={() => updateAssumption(row.key, { weight })}
                        style={({ pressed }) => [styles.segment, checked && styles.selected, pressed && styles.pressed]}
                        testID={`commit-assumption-${index}-${weight}`}
                      >
                        <Text style={checked ? styles.segmentLabelChecked : styles.segmentLabel}>
                          {weight === 'key' ? t('commit.assumptions.weightKey') : t('commit.assumptions.weightSecondary')}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <GhostButton
                  label={t('commit.assumptions.remove')}
                  accessibilityLabel={t('commit.assumptions.a11yRemove', { n })}
                  onPress={() => removeAssumption(row.key)}
                  disabled={!canRemove}
                  testID={`commit-assumption-${index}-remove`}
                />
              </View>
            );
          })}
          {assumptions.length < COMMIT_LIMITS.maxAssumptions ? (
            <GhostButton label={t('commit.assumptions.add')} onPress={addAssumption} testID="commit-assumption-add" />
          ) : null}
        </Card>

        <Card style={styles.card} testID="commit-horizon">
          <Text style={styles.monoLabel}>{t('commit.horizon.label')}</Text>
          <Text style={styles.monoValue}>{t('commit.horizon.value', { days: REVIEW_HORIZON_DAYS })}</Text>
          <Text style={styles.note}>{t('commit.horizon.note', { days: REVIEW_HORIZON_DAYS })}</Text>
        </Card>
      </ScrollView>
      {/* Acción fija abajo, por encima de la barra de gestos. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        {error ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="commit-error">
            {t(`commit.errors.${error}`)}
          </Text>
        ) : null}
        <PrimaryButton
          label={t('commit.submit')}
          accessibilityHint={t('commit.submitHint')}
          onPress={() => void submit()}
          disabled={submitting}
          testID="commit-submit"
        />
      </SafeAreaView>
    </View>
  );
}

const INDICATOR_SIZE = 14;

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
  chips: {
    flexDirection: 'row',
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
  cardTitle: {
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
  monoLabel: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  monoValue: {
    ...typography.labelLg,
    color: colors.onSurface,
  },
  list: {
    gap: spacing.sm,
  },
  optionRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md - spacing.xs,
    paddingHorizontal: spacing.md - spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radii.DEFAULT,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  // Selección en neutros (no esmeralda ni coral): el color codifica riesgo, no estado de UI.
  selected: {
    borderColor: colors.onSurface,
    backgroundColor: colors.surfaceContainerHighest,
  },
  pressed: {
    opacity: 0.6,
  },
  optionText: {
    flex: 1,
    gap: spacing.xs,
  },
  indicator: {
    width: INDICATOR_SIZE,
    height: INDICATOR_SIZE,
    borderRadius: INDICATOR_SIZE / 2,
    borderWidth: 2,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorChecked: {
    borderColor: colors.onSurface,
  },
  indicatorDot: {
    width: INDICATOR_SIZE / 2 - 1,
    height: INDICATOR_SIZE / 2 - 1,
    borderRadius: INDICATOR_SIZE / 2,
    backgroundColor: colors.onSurface,
  },
  confidenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  confidenceField: {
    width: MIN_TOUCH_TARGET * 2,
  },
  assumption: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  segmented: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  segment: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.DEFAULT,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  segmentLabel: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  segmentLabelChecked: {
    ...typography.bodyMd,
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
