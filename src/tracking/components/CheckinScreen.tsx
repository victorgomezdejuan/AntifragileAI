import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Chip, GhostButton, PrimaryButton } from '@/components/ui';
import { getDatabase, type AssumptionState } from '@/db';
import { systemClock } from '@/lib/clock';
import { trackBetaEvent } from '@/telemetry';
import { colors, MIN_TOUCH_TARGET, radii, semantic, spacing, typography } from '@/theme';

import {
  ASSUMPTION_STATES,
  isAllowedTransition,
  loadCheckin,
  recordUnchangedCheckin,
  saveCheckin,
  type CheckinAssumption,
  type CheckinView,
} from '../checkin';
import { CheckinError, type CheckinErrorCode } from '../errors';
import { syncCheckinReminders } from '../reminders';
import { deriveValidity } from '../validity';
import { CLASS_TONES, VALIDITY_TONES } from './ActiveDecisionCard';

type Props = {
  /** `null` = invalid id (not available). */
  decisionId: number | null;
};

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'unavailable' } | { kind: 'ready'; view: CheckinView };

/** Enabled selector option: the current one (except Broken, terminal) or an allowed transition (D1). */
const isSelectable = (assumption: CheckinAssumption, state: AssumptionState): boolean =>
  assumption.state !== 'broken' && (state === assumption.state || isAllowedTransition(assumption.state, state));

/**
 * Assumption Check-in (`assumption-checkin`, D7). Only shows the closed `CheckinView` data;
 * Validity is derived in memory with `deriveValidity` over the selected states and is not a
 * control. Saving writes in one transaction (`saveCheckin`) and reloads from the database. Without
 * changes, "Nothing has changed" records the Check-in (`recordUnchangedCheckin`, `checkin-reminders`
 * D8). After saving, with or without changes, the reminder is rescheduled (`syncCheckinReminders`).
 * If what was saved is Stale, it offers to open the Reevaluation (`checkin-reevaluate`,
 * `stale-reevaluation` D9).
 */
export function CheckinScreen({ decisionId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>(decisionId === null ? { kind: 'unavailable' } : { kind: 'loading' });
  const [selection, setSelection] = useState<Record<number, AssumptionState>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savedUnchanged, setSavedUnchanged] = useState(false);
  const [saveError, setSaveError] = useState<CheckinErrorCode | null>(null);

  const load = useCallback(async (): Promise<LoadState> => {
    if (decisionId === null) return { kind: 'unavailable' };
    try {
      const result = await loadCheckin(getDatabase(), decisionId);
      return result.status === 'ready' ? { kind: 'ready', view: result.view } : { kind: 'unavailable' };
    } catch {
      // Do not log the error: it could contain user content.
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
  const selected = useCallback(
    (assumption: CheckinAssumption): AssumptionState => selection[assumption.id] ?? assumption.state,
    [selection],
  );
  const pending = useMemo(
    () =>
      (view?.assumptions ?? [])
        .filter((assumption) => selected(assumption) !== assumption.state)
        .map((assumption) => ({ assumptionId: assumption.id, state: selected(assumption) })),
    [view, selected],
  );
  // Validity always derived (never stored or editable): from the selection while marking.
  const validity = deriveValidity((view?.assumptions ?? []).map((a) => ({ weight: a.weight, state: selected(a) })));
  // Validity of what was saved (not of the selection): the Reevaluation Alert only with a saved Stale.
  const savedValidity = deriveValidity((view?.assumptions ?? []).map((a) => ({ weight: a.weight, state: a.state })));

  const choose = (assumption: CheckinAssumption, next: AssumptionState) => {
    if (!isSelectable(assumption, next)) return;
    setSelection((current) => ({ ...current, [assumption.id]: next }));
    setSaved(false);
    setSavedUnchanged(false);
    setSaveError(null);
  };

  const save = async () => {
    if (!view || pending.length === 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveCheckin(getDatabase(), systemClock, view.decisionId, pending);
      // Anonymous beta event (`beta-anonymous-events`, D6): no await, never throws.
      void trackBetaEvent({ name: 'checkin_completado' });
      // Never throws: a rescheduling failure does not invalidate the saved Check-in.
      await syncCheckinReminders(getDatabase(), systemClock);
      const next = await load();
      setState(next);
      setSelection({});
      setSaved(next.kind === 'ready');
    } catch (error) {
      // Code only: never user content or console logging.
      setSaveError(error instanceof CheckinError ? error.code : 'state_conflict');
    } finally {
      setSaving(false);
    }
  };

  const confirmUnchanged = async () => {
    if (!view || pending.length > 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await recordUnchangedCheckin(getDatabase(), systemClock, view.decisionId);
      void trackBetaEvent({ name: 'checkin_completado' });
      await syncCheckinReminders(getDatabase(), systemClock);
      setSaved(false);
      setSavedUnchanged(true);
    } catch (error) {
      // Code only: never user content or console logging.
      setSaveError(error instanceof CheckinError ? error.code : 'state_conflict');
    } finally {
      setSaving(false);
    }
  };

  const back = (
    <GhostButton label={t('checkin.back')} onPress={() => router.back()} testID="checkin-back" />
  );

  if (state.kind === 'loading') {
    return <View style={styles.screen} testID="checkin-loading" />;
  }

  if (state.kind === 'error' || state.kind === 'unavailable' || !view) {
    const error = state.kind === 'error';
    return (
      <View style={[styles.screen, styles.padded]} testID={error ? 'checkin-load-error' : 'checkin-unavailable'}>
        <Card style={styles.card}>
          <Text style={error ? styles.error : styles.body} accessibilityRole={error ? 'alert' : undefined}>
            {t(error ? 'checkin.loadError' : 'checkin.unavailable')}
          </Text>
          {back}
        </Card>
      </View>
    );
  }

  return (
    <View style={styles.screen} testID="checkin-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.chips}>
          <Chip label={t(`evaluation.class.${view.reversibilityClass}.chip`)} tone={CLASS_TONES[view.reversibilityClass]} />
          {view.chosenOption.isStatusQuo ? <Chip label={t('intake.statusQuoChip')} tone="neutral" /> : null}
        </View>
        {/* Chosen Option and Dilemma: user content, not routed through i18n. */}
        <Text style={styles.option} accessibilityRole="header" testID="checkin-option">
          {view.chosenOption.description}
        </Text>
        <Text style={styles.note} numberOfLines={2} testID="checkin-dilemma">
          {view.dilemmaText}
        </Text>

        <View style={styles.validityRow}>
          <Text style={styles.label}>{t('checkin.validityLabel')}</Text>
          {/* Read-only: Validity is not a control. */}
          <Chip label={t(`activeDecisions.validity.${validity}`)} tone={VALIDITY_TONES[validity]} testID="checkin-validity" />
        </View>
        <Text style={styles.note}>{t('checkin.intro')}</Text>

        <Text style={styles.sectionTitle}>{t('checkin.assumptionsLabel')}</Text>
        {view.assumptions.map((assumption) => {
          const current = selected(assumption);
          const locked = assumption.state === 'broken';
          return (
            <Card key={assumption.id} style={styles.card} testID={`checkin-assumption-${assumption.id}`}>
              <Chip
                label={assumption.weight === 'key' ? t('commit.assumptions.weightKey') : t('commit.assumptions.weightSecondary')}
                tone="neutral"
              />
              {/* Assumption text: user content, not routed through i18n or truncated. */}
              <Text style={styles.body}>{assumption.text}</Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('checkin.a11yState', { n: assumption.position + 1 })}
                style={styles.segmented}
                testID={`checkin-assumption-${assumption.id}-states`}
              >
                {ASSUMPTION_STATES.map((option) => {
                  const checked = current === option;
                  const disabled = !isSelectable(assumption, option);
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="radio"
                      accessibilityState={{ checked, disabled }}
                      disabled={disabled}
                      onPress={() => choose(assumption, option)}
                      style={({ pressed }) => [
                        styles.segment,
                        checked && styles.selected,
                        disabled && styles.disabled,
                        pressed && styles.pressed,
                      ]}
                      testID={`checkin-assumption-${assumption.id}-${option}`}
                    >
                      <Text style={checked ? styles.segmentLabelChecked : styles.segmentLabel}>
                        {t(`checkin.state.${option}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {locked ? (
                <Text style={styles.note} testID={`checkin-assumption-${assumption.id}-final`}>
                  {t('checkin.brokenFinal')}
                </Text>
              ) : null}
              {!locked && current === 'broken' ? (
                <Text style={styles.note} testID={`checkin-assumption-${assumption.id}-warning`}>
                  {t('checkin.brokenWarning')}
                </Text>
              ) : null}
            </Card>
          );
        })}

        {saved ? (
          <Text style={styles.body} accessibilityLiveRegion="polite" testID="checkin-saved">
            {t('checkin.saved')}
          </Text>
        ) : null}
        {savedUnchanged ? (
          <Text style={styles.body} accessibilityLiveRegion="polite" testID="checkin-saved-unchanged">
            {t('checkin.savedUnchanged')}
          </Text>
        ) : null}
        {saved && validity === 'stale' ? (
          <Text style={styles.stale} testID="checkin-stale-note">
            {t('checkin.staleNote')}
          </Text>
        ) : null}
        {/* Reevaluation Alert (`stale-reevaluation`, D9): only if what was saved is already Stale. */}
        {savedValidity === 'stale' ? (
          <PrimaryButton
            label={t('checkin.reevaluate')}
            onPress={() =>
              router.push({ pathname: '/reevaluation/[id]', params: { id: String(view.decisionId) } })
            }
            testID="checkin-reevaluate"
          />
        ) : null}
        {saveError ? (
          <Text style={styles.error} accessibilityRole="alert" testID="checkin-save-error">
            {t(`checkin.errors.${saveError}`)}
          </Text>
        ) : null}
      </ScrollView>
      <SafeAreaView edges={['bottom']} style={styles.footer}>
        {pending.length === 0 && !saved && !savedUnchanged ? (
          <Text style={styles.note} testID="checkin-no-changes">
            {t('checkin.noChanges')}
          </Text>
        ) : null}
        <PrimaryButton
          label={t('checkin.save')}
          onPress={() => void save()}
          disabled={pending.length === 0 || saving}
          accessibilityHint={pending.length === 0 ? t('checkin.noChanges') : undefined}
          testID="checkin-save"
        />
        {pending.length === 0 && !savedUnchanged ? (
          <GhostButton
            label={t('checkin.confirmUnchanged')}
            onPress={() => void confirmUnchanged()}
            disabled={saving}
            testID="checkin-confirm-unchanged"
          />
        ) : null}
        {back}
      </SafeAreaView>
    </View>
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
  // Coral allowed: Stale note (D9).
  stale: {
    ...typography.bodyMd,
    color: semantic.ruin,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
  segmented: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  segment: {
    flexGrow: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.DEFAULT,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  // Selection in neutrals (neither emerald nor coral): the risk color is carried by the Validity chip.
  selected: {
    borderColor: colors.onSurface,
    backgroundColor: colors.surfaceContainerHighest,
  },
  disabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.6,
  },
  segmentLabel: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  segmentLabelChecked: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  footer: {
    gap: spacing.sm,
    padding: spacing.screenMargin,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.background,
  },
});
