import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase } from '@/db';
import { systemClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';
import { colors, radii, semantic, spacing, typography } from '@/theme';

import { ReevaluationError, type ReevaluationErrorCode } from '../errors';
import {
  isValidJustification,
  justificationHasCrisisSignal,
  loadReevaluation,
  maintainDecision,
  REEVALUATION_LIMITS,
  reopenDecision,
  revertDecision,
  type ReevaluationView,
} from '../reevaluation';
import { syncCheckinReminders } from '../reminders';
import { CLASS_TONES, VALIDITY_TONES } from './ActiveDecisionCard';

type Props = {
  /** `null` = id inválido (no disponible). */
  decisionId: number | null;
};

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'unavailable' }
  | { kind: 'reverted' }
  | { kind: 'ready'; view: ReevaluationView };

/**
 * Reevaluación de una Decisión Stale (`stale-reevaluation`, D10). Muestra solo lo del
 * `ReevaluationView` cerrado (cabecera, Supuestos Clave Rotos, última respuesta y Dilema vinculado) y
 * tres respuestas: mantener (justificación con gate de crisis), reabrir (Dilema vinculado nuevo) y
 * revertir (con diálogo de confirmación; después se sincronizan los recordatorios de Check-in).
 * Nunca muestra Razonamiento Sellado ni la justificación guardada; sin cifras ni `%`.
 */
export function ReevaluationScreen({ decisionId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>(decisionId === null ? { kind: 'unavailable' } : { kind: 'loading' });
  const [justification, setJustification] = useState('');
  const [busy, setBusy] = useState(false);
  const [maintained, setMaintained] = useState(false);
  const [error, setError] = useState<ReevaluationErrorCode | null>(null);

  const load = useCallback(async (): Promise<LoadState> => {
    if (decisionId === null) return { kind: 'unavailable' };
    try {
      const result = await loadReevaluation(getDatabase(), decisionId);
      return result.status === 'ready' ? { kind: 'ready', view: result.view } : { kind: 'unavailable' };
    } catch {
      // Sin registrar el error: podría contener contenido del usuario.
      return { kind: 'error' };
    }
  }, [decisionId]);

  useEffect(() => {
    let active = true;
    load().then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
  }, [load]);

  const view = state.kind === 'ready' ? state.view : null;
  const showCrisisResources = () => router.push('/help-resources');
  const fail = (caught: unknown) => {
    if (caught instanceof CrisisSignalError) showCrisisResources();
    // Solo el código: nunca contenido del usuario ni registro en consola.
    else setError(caught instanceof ReevaluationError ? caught.code : 'state_conflict');
  };

  const maintain = async () => {
    if (!view || busy) return;
    setError(null);
    setMaintained(false);
    // Gate de crisis antes de validar y de escribir (D5): navega sin guardar nada.
    if (justificationHasCrisisSignal(justification)) {
      showCrisisResources();
      return;
    }
    if (!isValidJustification(justification)) {
      setError('invalid_justification');
      return;
    }
    setBusy(true);
    try {
      await maintainDecision(getDatabase(), systemClock, view.decisionId, justification);
      setJustification('');
      setState(await load());
      setMaintained(true);
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  };

  const reopen = async () => {
    if (!view || busy) return;
    setError(null);
    setBusy(true);
    try {
      const { dilemmaId } = await reopenDecision(getDatabase(), systemClock, view.decisionId);
      router.replace({ pathname: '/dilemma/[id]', params: { id: String(dilemmaId) } });
    } catch (caught) {
      fail(caught);
      setState(await load());
    } finally {
      setBusy(false);
    }
  };

  const revert = async () => {
    if (!view || busy) return;
    setError(null);
    setBusy(true);
    try {
      await revertDecision(getDatabase(), systemClock, view.decisionId);
      // Nunca lanza: cancela `checkin-<id>` (una Revertida no es elegible).
      await syncCheckinReminders(getDatabase(), systemClock);
      setState({ kind: 'reverted' });
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(false);
    }
  };

  const confirmRevert = () => {
    if (!view || busy) return;
    Alert.alert(t('reevaluation.revert.dialogTitle'), t('reevaluation.revert.dialogBody'), [
      { text: t('reevaluation.revert.cancel'), style: 'cancel' },
      { text: t('reevaluation.revert.confirm'), style: 'destructive', onPress: () => void revert() },
    ]);
  };

  const openLinked = () => {
    const linked = view?.linkedDilemma;
    if (!linked) return;
    const pathname = linked.status === 'evaluated' ? '/evaluation/[id]' : '/dilemma/[id]';
    router.push({ pathname, params: { id: String(linked.id) } });
  };

  if (state.kind === 'loading') {
    return <View style={styles.screen} testID="reevaluation-loading" />;
  }

  if (state.kind === 'reverted') {
    return (
      <View style={[styles.screen, styles.padded]} testID="reevaluation-reverted">
        <Card style={styles.card}>
          <Text style={styles.cardTitle} accessibilityRole="header" accessibilityLiveRegion="polite">
            {t('reevaluation.reverted.title')}
          </Text>
          <Text style={styles.body}>{t('reevaluation.reverted.body')}</Text>
          <GhostButton
            label={t('reevaluation.reverted.back')}
            onPress={() => router.dismissTo('/active')}
            testID="reevaluation-reverted-back"
          />
        </Card>
      </View>
    );
  }

  if (state.kind === 'error' || state.kind === 'unavailable' || !view) {
    const loadError = state.kind === 'error';
    return (
      <View style={[styles.screen, styles.padded]} testID={loadError ? 'reevaluation-load-error' : 'reevaluation-unavailable'}>
        <Card style={styles.card}>
          <Text style={loadError ? styles.error : styles.body} accessibilityRole={loadError ? 'alert' : undefined}>
            {t(loadError ? 'reevaluation.loadError' : 'reevaluation.unavailable')}
          </Text>
          <GhostButton label={t('reevaluation.back')} onPress={() => router.back()} testID="reevaluation-back" />
        </Card>
      </View>
    );
  }

  const linked = view.linkedDilemma;
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      testID="reevaluation-screen"
    >
      <View style={styles.chips}>
        <Chip label={t(`evaluation.class.${view.reversibilityClass}.chip`)} tone={CLASS_TONES[view.reversibilityClass]} />
        {view.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
      </View>
      {/* Opción elegida y Dilema: contenido del usuario, no pasa por i18n. */}
      <Text style={styles.option} accessibilityRole="header" testID="reevaluation-option">
        {view.chosenOption.description}
      </Text>
      <Text style={styles.note} numberOfLines={2} testID="reevaluation-dilemma">
        {view.dilemmaText}
      </Text>
      <View style={styles.validityRow}>
        <Text style={styles.label}>{t('reevaluation.validityLabel')}</Text>
        <Chip label={t('activeDecisions.validity.stale')} tone={VALIDITY_TONES.stale} testID="reevaluation-validity" />
      </View>

      {/* Coral permitido: Alerta de una Decisión Stale (CONSTRAINTS.md). */}
      <View style={styles.alert} accessibilityRole="alert" testID="reevaluation-alert">
        <Text style={styles.alertTitle}>{t('reevaluation.alertTitle')}</Text>
        <Text style={styles.body}>{t('reevaluation.alertBody')}</Text>
        <Text style={styles.label}>{t('reevaluation.brokenLabel')}</Text>
        {view.brokenKeyAssumptions.map((assumption) => (
          // Texto del Supuesto: contenido del usuario (la causa de la Alerta), no pasa por i18n.
          <Text key={assumption.id} style={styles.body} testID={`reevaluation-broken-${assumption.id}`}>
            {assumption.text}
          </Text>
        ))}
      </View>
      {view.lastAction ? (
        <Text style={styles.note} testID={`reevaluation-last-${view.lastAction}`}>
          {t(`reevaluation.lastAction.${view.lastAction}`)}
        </Text>
      ) : null}

      <Card style={styles.card} testID="reevaluation-maintain-card">
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('reevaluation.maintain.title')}
        </Text>
        <Text style={styles.body}>{t('reevaluation.maintain.body')}</Text>
        <TextField
          accessibilityLabel={t('reevaluation.maintain.label')}
          placeholder={t('reevaluation.maintain.placeholder')}
          value={justification}
          onChangeText={(text) => {
            setJustification(text);
            setMaintained(false);
            setError(null);
          }}
          maxLength={REEVALUATION_LIMITS.justificationMax}
          multiline
          testID="reevaluation-justification"
        />
        <Text style={styles.counter} testID="reevaluation-justification-count">
          {t('reevaluation.maintain.charCount', {
            count: justification.length,
            max: REEVALUATION_LIMITS.justificationMax,
          })}
        </Text>
        <PrimaryButton
          label={t('reevaluation.maintain.action')}
          onPress={() => void maintain()}
          disabled={busy || justification.trim().length === 0}
          testID="reevaluation-maintain"
        />
        {maintained ? (
          <Text style={styles.body} accessibilityLiveRegion="polite" testID="reevaluation-maintained">
            {t('reevaluation.maintain.success')}
          </Text>
        ) : null}
      </Card>

      <Card style={styles.card} testID="reevaluation-reopen-card">
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('reevaluation.reopen.title')}
        </Text>
        <Text style={styles.body}>{t('reevaluation.reopen.body')}</Text>
        {linked === null ? (
          <GhostButton
            label={t('reevaluation.reopen.action')}
            onPress={() => void reopen()}
            disabled={busy}
            testID="reevaluation-reopen"
          />
        ) : linked.status === 'committed' ? (
          <Text style={styles.note} testID="reevaluation-linked-committed">
            {t('reevaluation.reopen.linkedCommitted')}
          </Text>
        ) : (
          <GhostButton
            label={t('reevaluation.reopen.openLinked')}
            onPress={openLinked}
            testID="reevaluation-open-linked"
          />
        )}
      </Card>

      <Card style={styles.card} testID="reevaluation-revert-card">
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('reevaluation.revert.title')}
        </Text>
        <Text style={styles.body}>{t('reevaluation.revert.body')}</Text>
        <GhostButton
          label={t('reevaluation.revert.action')}
          onPress={confirmRevert}
          disabled={busy}
          testID="reevaluation-revert"
        />
      </Card>

      {error ? (
        <Text style={styles.error} accessibilityRole="alert" testID="reevaluation-error">
          {t(`reevaluation.errors.${error}`, { max: REEVALUATION_LIMITS.justificationMax })}
        </Text>
      ) : null}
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
  validityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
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
  counter: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  // Coral permitido: Alerta de Reevaluación de una Decisión Stale (D9/D10).
  alert: {
    gap: spacing.sm,
    padding: spacing.md,
    borderColor: semantic.ruin,
    borderWidth: 1,
    borderRadius: radii.DEFAULT,
  },
  alertTitle: {
    ...typography.labelMd,
    color: semantic.ruin,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
