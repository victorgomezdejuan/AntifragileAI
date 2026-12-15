import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase, type Fulfillment } from '@/db';
import { systemClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';
import { trackBetaEvent } from '@/telemetry';
import { colors, radii, spacing, typography } from '@/theme';
import { syncCheckinReminders } from '@/tracking';

import {
  BLIND_REVIEW_LIMITS,
  blindReviewHasCrisisSignal,
  loadBlindReview,
  recordBlindReview,
  validateBlindReviewInput,
  type BlindReviewView,
} from '../blindReview';
import { BlindReviewError, type BlindReviewErrorCode } from '../errors';
import { syncReviewReminders } from '../reminders';
import { loadRevealedReview, revealBlindReview, type BlindReviewRevealView } from '../reveal';
import { REVIEW_CLASS_TONES } from './BlindReviewCard';
import { BlindReviewReveal } from './BlindReviewReveal';
import { FulfillmentSelector } from './FulfillmentSelector';

type Props = {
  /** `null` = id inválido (no disponible). */
  decisionId: number | null;
};

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'unavailable' }
  | { kind: 'scheduled'; days: number }
  | { kind: 'alreadyRecorded' }
  | { kind: 'recorded' }
  | { kind: 'revealed'; view: BlindReviewRevealView }
  | { kind: 'ready'; view: BlindReviewView };

const ERROR_PARAMS = {
  max: BLIND_REVIEW_LIMITS.outcomeMax,
  shocks: BLIND_REVIEW_LIMITS.shocksMax,
  shockMax: BLIND_REVIEW_LIMITS.shockMax,
};

/**
 * D1 de `blind-review-record` (excepción explícita del escudo, `CONSTRAINTS.md`): el Criterio de
 * Éxito sellado se muestra para juzgar el Cumplimiento contra él. Aislado aquí para poder retirarlo
 * (con `BlindReviewView.successCriterion`) si se rechaza en la PR.
 */
function SuccessCriterion({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <View style={styles.criterion} testID="blind-review-criterion">
      <Text style={styles.label}>{t('review.form.criterionLabel')}</Text>
      {/* Contenido del usuario, no pasa por i18n. */}
      <Text style={styles.body}>{text}</Text>
    </View>
  );
}

/** Carga la comparación revelada; cualquier estado no `ready` se trata como no disponible. */
async function loadRevealState(decisionId: number): Promise<LoadState> {
  const result = await loadRevealedReview(getDatabase(), decisionId);
  return result.status === 'ready' ? { kind: 'revealed', view: result.view } : { kind: 'unavailable' };
}

/**
 * Registro de la Revisión a Ciegas (D10). Muestra solo lo de `BlindReviewView` (cabecera, día y el
 * Criterio, D1) y nunca el Razonamiento Sellado. Gate de crisis y validación antes del diálogo de
 * confirmación; registrar es definitivo y después se sincronizan los recordatorios de Check-in.
 * Sin cifras ni `%`; sin coral salvo el chip de clase Ventana. Una Registrada ofrece revelar
 * (`blind-review-reveal`, D9, sin diálogo) y una Revelada abre directamente la comparación
 * (`BlindReviewReveal`); el Razonamiento Sellado solo llega por `loadRevealedReview`.
 */
export function BlindReviewScreen({ decisionId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>(decisionId === null ? { kind: 'unavailable' } : { kind: 'loading' });
  const [outcome, setOutcome] = useState('');
  const [fulfillment, setFulfillment] = useState<Fulfillment | null>(null);
  const [shocks, setShocks] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<BlindReviewErrorCode | null>(null);

  useEffect(() => {
    if (decisionId === null) return;
    let active = true;
    loadBlindReview(getDatabase(), systemClock, decisionId)
      .then(async (result): Promise<LoadState> => {
        if (result.status === 'ready') return { kind: 'ready', view: result.view };
        if (result.status === 'scheduled') return { kind: 'scheduled', days: result.daysUntilAvailable };
        if (result.status === 'recorded') return { kind: 'alreadyRecorded' };
        if (result.status === 'revealed') return loadRevealState(decisionId);
        return { kind: 'unavailable' };
      })
      .then(
        (next) => {
          if (active) setState(next);
        },
        () => {
          // Sin registrar el error: podría contener contenido del usuario.
          if (active) setState({ kind: 'error' });
        },
      );
    return () => {
      active = false;
    };
  }, [decisionId]);

  const view = state.kind === 'ready' ? state.view : null;
  const backToList = () => router.dismissTo('/revision');

  const record = async () => {
    if (!view || busy) return;
    setBusy(true);
    try {
      await recordBlindReview(getDatabase(), systemClock, view.decisionId, { actualOutcome: outcome, fulfillment, shocks });
      // Nunca lanzan: cancelan `checkin-<id>` y `review-<id>` (una Revisión registrada no es elegible).
      await syncCheckinReminders(getDatabase(), systemClock);
      await syncReviewReminders(getDatabase(), systemClock);
      setState({ kind: 'recorded' });
    } catch (caught) {
      if (caught instanceof CrisisSignalError) router.push('/recursos-ayuda');
      // Solo el código: nunca contenido del usuario ni registro en consola.
      else setError(caught instanceof BlindReviewError ? caught.code : 'state_conflict');
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (!view || busy) return;
    setError(null);
    // Gate de crisis antes de validar y del diálogo (D6): navega sin guardar nada.
    if (blindReviewHasCrisisSignal({ actualOutcome: outcome, shocks })) {
      router.push('/recursos-ayuda');
      return;
    }
    const validation = validateBlindReviewInput({ actualOutcome: outcome, fulfillment, shocks });
    if (!validation.ok) {
      setError(validation.code);
      return;
    }
    Alert.alert(t('review.form.confirmTitle'), t('review.form.confirmBody'), [
      { text: t('review.form.confirmCancel'), style: 'cancel' },
      { text: t('review.form.confirmRecord'), onPress: () => void record() },
    ]);
  };

  // D9 (`blind-review-reveal`): sin diálogo; revelar no cambia lo registrado.
  const reveal = async () => {
    if (decisionId === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { revealed } = await revealBlindReview(getDatabase(), systemClock, decisionId);
      // Evento anónimo de la beta (`beta-anonymous-events`, D6/D8): solo si esta llamada reveló.
      if (revealed) void trackBetaEvent({ name: 'revision_revelada' });
      setState(await loadRevealState(decisionId));
    } catch (caught) {
      // Solo el código: nunca contenido del usuario ni registro en consola.
      setError(caught instanceof BlindReviewError ? caught.code : 'state_conflict');
    } finally {
      setBusy(false);
    }
  };

  const errorMessage = error ? (
    <Text style={styles.error} accessibilityRole="alert" testID="blind-review-error-message">
      {t(`review.errors.${error}`, ERROR_PARAMS)}
    </Text>
  ) : null;

  const revealPrompt = (
    <>
      <Text style={styles.note}>{t('review.form.revealNote')}</Text>
      {errorMessage}
      <PrimaryButton
        label={t('review.form.revealAction')}
        onPress={() => void reveal()}
        disabled={busy}
        testID="blind-review-reveal-button"
      />
    </>
  );

  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setError(null);
  };

  if (state.kind === 'loading') {
    return <View style={styles.screen} testID="blind-review-loading" />;
  }

  if (state.kind === 'recorded') {
    return (
      <View style={[styles.screen, styles.padded]} testID="blind-review-recorded">
        <Card style={styles.card}>
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t('review.form.recorded')}
          </Text>
          {revealPrompt}
          <GhostButton label={t('review.form.backToList')} onPress={backToList} testID="blind-review-back-to-list" />
        </Card>
      </View>
    );
  }

  if (state.kind === 'revealed') {
    return <BlindReviewReveal view={state.view} onBackToList={backToList} />;
  }

  if (state.kind === 'alreadyRecorded') {
    return (
      <View style={[styles.screen, styles.padded]} testID="blind-review-already-recorded">
        <Card style={styles.card}>
          <Text style={styles.body}>{t('review.form.alreadyRecorded')}</Text>
          {revealPrompt}
          <GhostButton label={t('review.form.back')} onPress={() => router.back()} testID="blind-review-back" />
        </Card>
      </View>
    );
  }

  if (state.kind !== 'ready' || !view) {
    const testID =
      state.kind === 'error'
        ? 'blind-review-error'
        : state.kind === 'scheduled'
          ? 'blind-review-scheduled'
          : 'blind-review-unavailable';
    const message =
      state.kind === 'error'
        ? t('review.form.loadError')
        : state.kind === 'scheduled'
          ? t('review.form.scheduled', { count: state.days })
          : t('review.form.unavailable');
    return (
      <View style={[styles.screen, styles.padded]} testID={testID}>
        <Card style={styles.card}>
          <Text
            style={state.kind === 'error' ? styles.error : styles.body}
            accessibilityRole={state.kind === 'error' ? 'alert' : undefined}
          >
            {message}
          </Text>
          <GhostButton label={t('review.form.back')} onPress={() => router.back()} testID="blind-review-back" />
        </Card>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      testID="blind-review-screen"
    >
      <View style={styles.chips}>
        <Chip label={t(`evaluation.class.${view.reversibilityClass}.chip`)} tone={REVIEW_CLASS_TONES[view.reversibilityClass]} />
        {view.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
        {view.isReverted ? <Chip label={t('review.card.reverted')} tone="neutral" testID="blind-review-reverted" /> : null}
        <Chip label={t('review.form.day', { day: view.dayNumber })} tone="neutral" testID="blind-review-day" />
      </View>
      {/* Opción elegida y Dilema: contenido del usuario, no pasa por i18n. */}
      <Text style={styles.option} accessibilityRole="header" testID="blind-review-option">
        {view.chosenOption.description}
      </Text>
      <Text style={styles.note} numberOfLines={2} testID="blind-review-dilemma">
        {view.dilemmaText}
      </Text>

      <View style={styles.shield} testID="blind-review-shield">
        <Text style={styles.label}>{t('review.form.shieldTitle')}</Text>
        <Text style={styles.body}>{t('review.form.shieldBody')}</Text>
      </View>

      <SuccessCriterion text={view.successCriterion} />

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{t('review.form.outcomeLabel')}</Text>
        <Text style={styles.note}>{t('review.form.outcomeHint')}</Text>
        <TextField
          accessibilityLabel={t('review.form.outcomeLabel')}
          placeholder={t('review.form.outcomePlaceholder')}
          value={outcome}
          onChangeText={edit(setOutcome)}
          maxLength={BLIND_REVIEW_LIMITS.outcomeMax}
          multiline
          testID="blind-review-outcome"
        />
        <Text style={styles.counter} testID="blind-review-outcome-count">
          {t('review.form.charCount', { count: outcome.length, max: BLIND_REVIEW_LIMITS.outcomeMax })}
        </Text>
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{t('review.form.fulfillmentLabel')}</Text>
        <FulfillmentSelector value={fulfillment} onChange={edit(setFulfillment)} disabled={busy} />
      </Card>

      <Card style={styles.card}>
        <Text style={styles.sectionTitle}>{t('review.form.shocksLabel')}</Text>
        <Text style={styles.note}>{t('review.form.shocksHint')}</Text>
        {shocks.map((shock, i) => (
          <View key={i} style={styles.shockRow}>
            <View style={styles.shockField}>
              <TextField
                accessibilityLabel={t('review.form.shockLabel', { n: i + 1 })}
                placeholder={t('review.form.shockPlaceholder')}
                value={shock}
                onChangeText={(text) => {
                  setShocks((current) => current.map((s, j) => (j === i ? text : s)));
                  setError(null);
                }}
                maxLength={BLIND_REVIEW_LIMITS.shockMax}
                testID={`blind-review-shock-${i}`}
              />
            </View>
            <GhostButton
              label={t('review.form.removeShock')}
              accessibilityLabel={t('review.form.removeShockA11y', { n: i + 1 })}
              onPress={() => setShocks((current) => current.filter((_, j) => j !== i))}
              testID={`blind-review-remove-shock-${i}`}
            />
          </View>
        ))}
        {shocks.length < BLIND_REVIEW_LIMITS.shocksMax ? (
          <GhostButton
            label={t('review.form.addShock')}
            onPress={() => setShocks((current) => [...current, ''])}
            testID="blind-review-add-shock"
          />
        ) : null}
      </Card>

      {errorMessage}
      <PrimaryButton label={t('review.form.submit')} onPress={submit} disabled={busy} testID="blind-review-submit" />
    </ScrollView>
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  option: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  label: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  sectionTitle: {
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
  counter: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  // Escudo anti-retrospectiva: neutro (sin hash ni cifras).
  shield: {
    gap: spacing.xs,
    padding: spacing.md,
    borderColor: colors.outlineVariant,
    borderWidth: 1,
    borderRadius: radii.DEFAULT,
    backgroundColor: colors.surfaceContainerLow,
  },
  criterion: {
    gap: spacing.xs,
  },
  shockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  shockField: {
    flex: 1,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
