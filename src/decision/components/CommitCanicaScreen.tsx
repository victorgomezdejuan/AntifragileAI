import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BarbellBar, Card, Chip, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase, type AssumptionWeight } from '@/db';
import { systemClock } from '@/lib/clock';
import { syncReviewReminders } from '@/review';
import { CrisisSignalError } from '@/safety';
import { trackBetaEvent } from '@/telemetry';
import { syncCheckinReminders } from '@/tracking';
import { colors, MIN_TOUCH_TARGET, radii, spacing, typography } from '@/theme';

import {
  commitCanicaDecision,
  COMMIT_LIMITS,
  commitTextsHaveCrisisSignal,
  commitVentanaDecision,
  loadCommitForm,
  parseConfidence,
  REVIEW_HORIZON_DAYS,
  validateBarbellInput,
  validateCommitInput,
  validateVentanaCommitInput,
  type CommitForm,
  type CommitInput,
  type VentanaCommitInput,
} from '../commit';
import { CommitValidationError, DecisionNotCommittableError, type CommitValidationCode } from '../errors';
import { BarbellFields } from './BarbellFields';
import { VentanaCommitActions, VentanaGateFields } from './VentanaGateFields';

type Props = {
  /** `null` = id inválido (no disponible). */
  dilemmaId: number | null;
};

type AssumptionRow = { key: number; text: string; weight: AssumptionWeight };

const WEIGHTS: readonly AssumptionWeight[] = ['key', 'secondary'];

/**
 * Comprometer una Decisión, Canica o Ventana (`commit-canica-decision`, `commit-ventana-gate`; el
 * nombre se conserva para no chocar con ramas paralelas): Opción elegida (incluido el statu quo),
 * Criterio de Éxito, Confianza Inicial (la teclea el usuario, sin valor por defecto) y 2–4
 * Supuestos con su peso (Secundario por defecto). Canica: "Sellar y comprometer". Ventana: además
 * el gate (`VentanaGateFields`: L_max acotada, Pre-mortem, Plan de Contención) y el Botón Ventana
 * (pulsación larga) o la confirmación alternativa en diálogo. Con Señal de crisis en un texto se
 * muestran los Recursos de ayuda sin escribir nada. Si la Opción elegida tiene Señal Barbell, la
 * sección opcional "Estructura Barbell" (`BarbellFields`, `decision-barbell-structure`). El estado
 * "Decisión comprometida" no muestra nada de lo sellado (solo la Barra Barbell de plantilla si se
 * selló Barbell) y vuelve a Intake.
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
  // Gate Ventana: la L_max se prerrellena desde los Hechos de la Opción elegida hasta que el usuario la toca.
  const [lMaxText, setLMaxText] = useState('');
  const lMaxTouched = useRef(false);
  const [preMortem, setPreMortem] = useState('');
  const [containmentPlan, setContainmentPlan] = useState('');
  // Barbell opcional: el texto queda en memoria al cambiar de Opción, pero solo se envía con Señal (D7).
  const [barbellSafe, setBarbellSafe] = useState('');
  const [barbellBet, setBarbellBet] = useState('');
  const [sealedBarbell, setSealedBarbell] = useState(false);
  const [showHoldHint, setShowHoldHint] = useState(false);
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

  const isVentana = form?.dilemmaClass === 'ventana';
  const chosenBarbellSignal = chosenOptionId === null ? undefined : form?.barbellSignalByOption[chosenOptionId];

  const chooseOption = (id: number) => {
    setChosenOptionId(id);
    if (!lMaxTouched.current) setLMaxText(form?.lMaxByOption[id]?.text ?? '');
  };
  const changeLMax = (text: string) => {
    lMaxTouched.current = true;
    setLMaxText(text);
  };

  // Señal de crisis (D7): pila Compromiso -> Recursos de ayuda; lo escrito queda solo en memoria.
  const showCrisisResources = () => router.push('/recursos-ayuda');

  /** Crisis y validación antes de sellar o de abrir el diálogo; devuelve la entrada válida o `null`. */
  const prepare = (): CommitInput | VentanaCommitInput | null => {
    if (submitting || !form || dilemmaId === null) return null;
    const base: CommitInput = {
      chosenOptionId,
      successCriterion: criterion,
      initialConfidence: confidenceText.trim() === '' ? null : (parseConfidence(confidenceText) ?? Number.NaN),
      assumptions: assumptions.map(({ text, weight }) => ({ text, weight })),
      // Solo con Señal Barbell en la Opción elegida: lo oculto ni se escanea ni se valida ni se guarda.
      ...(chosenBarbellSignal ? { barbell: { safe: barbellSafe, bet: barbellBet } } : {}),
    };
    const input: CommitInput | VentanaCommitInput = isVentana
      ? { ...base, lMax: lMaxText, preMortem, containmentPlan }
      : base;
    if (commitTextsHaveCrisisSignal(input)) {
      showCrisisResources();
      return null;
    }
    const invalid = isVentana
      ? validateVentanaCommitInput(
          form.options.map((option) => ({
            id: option.id,
            lMaxBoundedness: form.lMaxByOption[option.id]?.boundedness ?? null,
          })),
          input as VentanaCommitInput,
        )
      : validateCommitInput(
          form.options.map((option) => option.id),
          input,
        );
    const invalidAny =
      invalid ?? validateBarbellInput(Object.keys(form.barbellSignalByOption).map(Number), input);
    if (invalidAny) {
      setError(invalidAny.code);
      return null;
    }
    setError(null);
    return input;
  };

  const seal = async (input: CommitInput | VentanaCommitInput) => {
    if (dilemmaId === null) return;
    setSubmitting(true);
    try {
      if (isVentana) await commitVentanaDecision(getDatabase(), systemClock, dilemmaId, input as VentanaCommitInput);
      else await commitCanicaDecision(getDatabase(), systemClock, dilemmaId, input);
      // Evento anónimo de la beta (`beta-anonymous-events`, D6): solo la clase de la vía.
      void trackBetaEvent({ name: 'decision_comprometida', decisionClass: isVentana ? 'ventana' : 'canica' });
      setSealedBarbell(Boolean(input.barbell?.safe.trim() && input.barbell.bet.trim()));
      setStatus('committed');
      // Programa el recordatorio de Check-in a 14 días (`checkin-reminders`, D6) y después el de la
      // Revisión a Ciegas a 30 días (`review-reminder`, D4): encadenados para no pedir el permiso dos
      // veces a la vez. Nunca lanzan.
      void syncCheckinReminders(getDatabase(), systemClock).then(() => syncReviewReminders(getDatabase(), systemClock));
    } catch (caught) {
      // Sin registrar el error: no debe acabar contenido del usuario en los logs.
      if (caught instanceof DecisionNotCommittableError) setStatus('unavailable');
      else if (caught instanceof CrisisSignalError) showCrisisResources();
      else setError(caught instanceof CommitValidationError ? caught.code : 'generic');
    } finally {
      setSubmitting(false);
    }
  };

  const submit = async () => {
    const input = prepare();
    if (input) await seal(input);
  };

  // Confirmación alternativa accesible (D8): el mismo diálogo desde el botón visible y la acción `activate`.
  const confirmWithDialog = () => {
    const input = prepare();
    if (!input) return;
    Alert.alert(t('commit.ventana.dialog.title'), t('commit.ventana.dialog.body'), [
      { text: t('commit.ventana.dialog.cancel'), style: 'cancel' },
      { text: t('commit.ventana.dialog.confirm'), style: 'destructive', onPress: () => void seal(input) },
    ]);
  };

  if (status === 'loading') {
    return <View style={styles.screen} testID="commit-loading" />;
  }

  if (status === 'committed') {
    // Escudo anti-retrospectiva: nada de lo sellado (Criterio, Confianza, Supuestos, Barbell,
    // Evaluación); con Barbell sellado, solo la Barra Barbell de plantilla (sin texto del usuario).
    return (
      <View style={[styles.screen, styles.padded]} testID="commit-done">
        <Card style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">
            {t('commit.done.title')}
          </Text>
          <Text style={styles.body}>{t('commit.done.body', { days: REVIEW_HORIZON_DAYS })}</Text>
          {sealedBarbell ? (
            <View style={styles.doneBarbell} testID="commit-done-barbell">
              <Text style={styles.note}>{t('commit.done.barbell')}</Text>
              <BarbellBar
                accessibilityLabel={t('commit.barbell.bar.a11y')}
                safeLabel={t('commit.barbell.bar.safeLegend')}
                betLabel={t('commit.barbell.bar.betLegend')}
              />
            </View>
          ) : null}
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
  const chosenLMax = chosenOptionId === null ? undefined : (form.lMaxByOption[chosenOptionId]?.boundedness ?? null);
  const lMaxBlocked = chosenLMax === 'unbounded' || chosenLMax === null;

  return (
    <View style={styles.screen} testID="commit-screen">
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.chips}>
          {isVentana ? (
            <Chip label={t('evaluation.class.ventana.chip')} tone="ruin" />
          ) : (
            <Chip label={t('evaluation.class.canica.chip')} tone="convex" />
          )}
        </View>
        {/* Texto del Dilema: contenido del usuario, no pasa por i18n. */}
        <Text style={styles.dilemma} testID="commit-dilemma">
          {form.dilemma.text}
        </Text>
        <Text style={styles.note}>{t('commit.intro')}</Text>
        {isVentana ? <Text style={styles.note}>{t('commit.ventana.intro')}</Text> : null}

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
                  onPress={() => chooseOption(option.id)}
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

        {isVentana ? (
          <VentanaGateFields
            lMaxBoundedness={chosenLMax}
            lMaxText={lMaxText}
            onChangeLMax={changeLMax}
            preMortem={preMortem}
            onChangePreMortem={setPreMortem}
            containmentPlan={containmentPlan}
            onChangeContainmentPlan={setContainmentPlan}
            onCorrectFacts={() => router.push({ pathname: '/hechos/[id]', params: { id: String(form.dilemma.id) } })}
          />
        ) : null}

        {chosenBarbellSignal ? (
          <BarbellFields
            byDoubt={chosenBarbellSignal.byDoubt}
            safe={barbellSafe}
            onChangeSafe={setBarbellSafe}
            bet={barbellBet}
            onChangeBet={setBarbellBet}
          />
        ) : null}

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
        {isVentana ? (
          <VentanaCommitActions
            disabled={submitting || lMaxBlocked}
            showHoldHint={showHoldHint}
            onConfirm={() => void submit()}
            onShortPress={() => setShowHoldHint(true)}
            onAlternative={confirmWithDialog}
          />
        ) : (
          <PrimaryButton
            label={t('commit.submit')}
            accessibilityHint={t('commit.submitHint')}
            onPress={() => void submit()}
            disabled={submitting}
            testID="commit-submit"
          />
        )}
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
  doneBarbell: {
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
