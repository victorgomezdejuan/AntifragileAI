import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Card, GhostButton, PrimaryButton, TextField } from '@/components/ui';
import { getDatabase, type Attribution } from '@/db';
import { systemClock } from '@/lib/clock';
import { CrisisSignalError } from '@/safety';
import { colors, spacing, typography } from '@/theme';

import { ProcessReflectionError, type ProcessReflectionErrorCode } from '../errors';
import {
  loadProcessReflection,
  processReflectionHasCrisisSignal,
  REFLECTION_LIMITS,
  saveProcessReflection,
  validateProcessReflectionInput,
  type ProcessReflectionView,
} from '../reflection';
import { AttributionSelector } from './AttributionSelector';

type Props = {
  decisionId: number;
};

type PanelState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'unavailable' }
  | { kind: 'open' }
  | { kind: 'saved'; reflection: ProcessReflectionView };

function Answer({ label, testID, children }: { label: string; testID: string; children: string }) {
  return (
    <View style={styles.field} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      {/* User content (or the attribution label), never a figure. */}
      <Text style={styles.body}>{children}</Text>
    </View>
  );
}

/**
 * Process Reflection (`review-process-reflection`, D7/D8): rendered only inside the revealed
 * comparison (`BlindReviewReveal` slot). Unavailable → nothing; open → collapsed card that expands
 * into the optional form; saved → read-only answers. Save order: crisis gate (→ `/help-resources`,
 * nothing written, no dialog) → validation → confirmation dialog → `saveProcessReflection` → reload.
 * Neutral tones only; no figures; no beta event, reminder sync or LLM.
 */
export function ProcessReflectionPanel({ decisionId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [expanded, setExpanded] = useState(false);
  const [alternatives, setAlternatives] = useState('');
  const [attribution, setAttribution] = useState<Attribution | null>(null);
  const [nextTime, setNextTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProcessReflectionErrorCode | null>(null);

  const load = useCallback(async (): Promise<PanelState> => {
    const result = await loadProcessReflection(getDatabase(), decisionId);
    if (result.status === 'saved') return { kind: 'saved', reflection: result.reflection };
    return { kind: result.status };
  }, [decisionId]);

  useEffect(() => {
    let active = true;
    load().then(
      (next) => {
        if (active) setState(next);
      },
      () => {
        // Do not log the error: it could contain user content.
        if (active) setState({ kind: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [load]);

  const edit = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setError(null);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await saveProcessReflection(getDatabase(), systemClock, decisionId, { alternatives, attribution, nextTime });
      setState(await load());
    } catch (caught) {
      if (caught instanceof CrisisSignalError) router.push('/help-resources');
      // Code only: never user content or console logging.
      else setError(caught instanceof ProcessReflectionError ? caught.code : 'state_conflict');
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    if (busy) return;
    setError(null);
    // Crisis gate before validation and the dialog (D8): navigates without saving anything.
    if (processReflectionHasCrisisSignal({ alternatives, nextTime })) {
      router.push('/help-resources');
      return;
    }
    const validation = validateProcessReflectionInput({ alternatives, attribution, nextTime });
    if (!validation.ok) {
      setError(validation.code);
      return;
    }
    Alert.alert(t('review.reflection.confirmTitle'), t('review.reflection.confirmBody'), [
      { text: t('review.reflection.confirmCancel'), style: 'cancel' },
      { text: t('review.reflection.confirmSave'), onPress: () => void save() },
    ]);
  };

  if (state.kind === 'loading' || state.kind === 'unavailable') return null;

  if (state.kind === 'error') {
    return (
      <Card style={styles.card} testID="process-reflection-load-error">
        <Text style={styles.error} accessibilityRole="alert">
          {t('review.reflection.loadError')}
        </Text>
      </Card>
    );
  }

  if (state.kind === 'saved') {
    const { reflection } = state;
    return (
      <Card style={styles.card} testID="process-reflection-saved">
        <Text style={styles.sectionTitle} accessibilityRole="header" accessibilityLiveRegion="polite">
          {t('review.reflection.savedTitle')}
        </Text>
        {reflection.alternatives !== null ? (
          <Answer label={t('review.reflection.alternativesLabel')} testID="process-reflection-saved-alternatives">
            {reflection.alternatives}
          </Answer>
        ) : null}
        {reflection.attribution !== null ? (
          <Answer label={t('review.reflection.attributionLabel')} testID="process-reflection-saved-attribution">
            {t(`review.reflection.attribution.${reflection.attribution}`)}
          </Answer>
        ) : null}
        {reflection.nextTime !== null ? (
          <Answer label={t('review.reflection.nextTimeLabel')} testID="process-reflection-saved-next-time">
            {reflection.nextTime}
          </Answer>
        ) : null}
        <Text style={styles.note}>{t('review.reflection.savedNote')}</Text>
      </Card>
    );
  }

  return (
    <Card style={styles.card} testID="process-reflection">
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {t('review.reflection.title')}
      </Text>
      <Text style={styles.note}>{t('review.reflection.intro')}</Text>
      {!expanded ? (
        <GhostButton
          label={t('review.reflection.start')}
          onPress={() => setExpanded(true)}
          testID="process-reflection-start"
        />
      ) : (
        <View style={styles.form} testID="process-reflection-form">
          <View style={styles.field}>
            <Text style={styles.label}>{t('review.reflection.alternativesLabel')}</Text>
            <Text style={styles.note}>{t('review.reflection.alternativesHint')}</Text>
            <TextField
              accessibilityLabel={t('review.reflection.alternativesLabel')}
              placeholder={t('review.reflection.alternativesPlaceholder')}
              value={alternatives}
              onChangeText={edit(setAlternatives)}
              maxLength={REFLECTION_LIMITS.alternativesMax}
              multiline
              editable={!busy}
              testID="process-reflection-alternatives"
            />
            <Text style={styles.counter} testID="process-reflection-alternatives-count">
              {t('review.reflection.charCount', { count: alternatives.length, max: REFLECTION_LIMITS.alternativesMax })}
            </Text>
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>{t('review.reflection.attributionLabel')}</Text>
            <AttributionSelector value={attribution} onChange={edit(setAttribution)} disabled={busy} />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>{t('review.reflection.nextTimeLabel')}</Text>
            <TextField
              accessibilityLabel={t('review.reflection.nextTimeLabel')}
              placeholder={t('review.reflection.nextTimePlaceholder')}
              value={nextTime}
              onChangeText={edit(setNextTime)}
              maxLength={REFLECTION_LIMITS.nextTimeMax}
              multiline
              editable={!busy}
              testID="process-reflection-next-time"
            />
            <Text style={styles.counter} testID="process-reflection-next-time-count">
              {t('review.reflection.charCount', { count: nextTime.length, max: REFLECTION_LIMITS.nextTimeMax })}
            </Text>
          </View>
          {error ? (
            <Text style={styles.error} accessibilityRole="alert" testID="process-reflection-error">
              {t(`review.reflection.errors.${error}`)}
            </Text>
          ) : null}
          <PrimaryButton
            label={t('review.reflection.save')}
            onPress={submit}
            disabled={busy}
            testID="process-reflection-save"
          />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  form: {
    gap: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
  sectionTitle: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  label: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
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
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
