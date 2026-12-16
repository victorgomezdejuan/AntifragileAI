import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, TextField, VentanaButton } from '@/components/ui';
import type { Boundedness } from '@/engine';
import { colors, semantic, spacing, typography } from '@/theme';

import { COMMIT_LIMITS } from '../commit';

type FieldsProps = {
  /** `undefined` = no chosen Option; `null` = "I don't know" in the Facts. */
  lMaxBoundedness: Boundedness | null | undefined;
  lMaxText: string;
  onChangeLMax: (text: string) => void;
  preMortem: string;
  onChangePreMortem: (text: string) => void;
  containmentPlan: string;
  onChangeContainmentPlan: (text: string) => void;
  onCorrectFacts: () => void;
};

/**
 * Ventana gate cards (`commit-ventana-gate`), after "Chosen option" and in validation order (D5):
 * L_max of the chosen Option (prefilled field, or a block with an explanation if it is not bounded
 * in the Facts, D2), Pre-mortem and Containment Plan (D4). Coral only on the `VENTANA` chip and on
 * the unbounded-L_max block.
 */
export function VentanaGateFields({
  lMaxBoundedness,
  lMaxText,
  onChangeLMax,
  preMortem,
  onChangePreMortem,
  containmentPlan,
  onChangeContainmentPlan,
  onCorrectFacts,
}: FieldsProps) {
  const { t } = useTranslation();
  const blocked = lMaxBoundedness === 'unbounded' || lMaxBoundedness === null;
  return (
    <>
      <Card style={styles.card} testID="commit-ventana-lmax">
        <View style={styles.titleRow}>
          <Text style={styles.cardTitle} accessibilityRole="header">
            {t('commit.ventana.lMax.label')}
          </Text>
          <Chip label={t('commit.ventana.chip')} tone="ruin" />
        </View>
        {lMaxBoundedness === undefined ? (
          <Text style={styles.note}>{t('commit.ventana.lMax.chooseFirst')}</Text>
        ) : blocked ? (
          <View style={styles.blocked} testID="commit-ventana-lmax-blocked">
            <Text style={styles.blockedTitle}>{t('commit.ventana.lMaxBlocked.title')}</Text>
            <Text style={styles.body}>
              {lMaxBoundedness === 'unbounded'
                ? t('commit.ventana.lMaxBlocked.unbounded')
                : t('commit.ventana.lMaxBlocked.unknown')}
            </Text>
            <GhostButton
              label={t('commit.ventana.lMaxBlocked.correctFacts')}
              onPress={onCorrectFacts}
              testID="commit-ventana-correct-facts"
            />
          </View>
        ) : (
          <>
            <Text style={styles.note}>{t('commit.ventana.lMax.hint')}</Text>
            <TextField
              accessibilityLabel={t('commit.ventana.lMax.a11y')}
              value={lMaxText}
              onChangeText={onChangeLMax}
              maxLength={COMMIT_LIMITS.lMax}
              testID="commit-ventana-lmax-input"
            />
          </>
        )}
      </Card>

      <Card style={styles.card} testID="commit-ventana-pre-mortem">
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('commit.ventana.preMortem.label')}
        </Text>
        <Text style={styles.note}>{t('commit.ventana.preMortem.hint')}</Text>
        <TextField
          accessibilityLabel={t('commit.ventana.preMortem.label')}
          placeholder={t('commit.ventana.preMortem.placeholder')}
          value={preMortem}
          onChangeText={onChangePreMortem}
          maxLength={COMMIT_LIMITS.preMortem}
          multiline
          testID="commit-ventana-pre-mortem-input"
        />
      </Card>

      <Card style={styles.card} testID="commit-ventana-containment">
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('commit.ventana.containment.label')}
        </Text>
        <Text style={styles.note}>{t('commit.ventana.containment.hint')}</Text>
        <TextField
          accessibilityLabel={t('commit.ventana.containment.label')}
          placeholder={t('commit.ventana.containment.placeholder')}
          value={containmentPlan}
          onChangeText={onChangeContainmentPlan}
          maxLength={COMMIT_LIMITS.containmentPlan}
          multiline
          testID="commit-ventana-containment-input"
        />
      </Card>
    </>
  );
}

type ActionsProps = {
  /** Buttons disabled (unbounded L_max or submitting). */
  disabled: boolean;
  showHoldHint: boolean;
  onConfirm: () => void;
  onShortPress: () => void;
  onAlternative: () => void;
};

/**
 * Ventana gate action (D8): Ventana Button (long press) with its short-press hint and the visible
 * alternative confirmation ("Confirm with a dialog"), which opens the same dialog as the button's
 * accessible `activate` action.
 */
export function VentanaCommitActions({ disabled, showHoldHint, onConfirm, onShortPress, onAlternative }: ActionsProps) {
  const { t } = useTranslation();
  return (
    <>
      <VentanaButton
        label={t('commit.ventana.submit')}
        accessibilityHint={t('commit.ventana.submitHint')}
        alternativeLabel={t('commit.ventana.a11yActivate')}
        onConfirm={onConfirm}
        onShortPress={onShortPress}
        onAlternative={onAlternative}
        disabled={disabled}
        testID="commit-ventana-submit"
      />
      {showHoldHint ? (
        <Text style={styles.note} accessibilityLiveRegion="polite" testID="commit-ventana-hold-hint">
          {t('commit.ventana.holdHint')}
        </Text>
      ) : null}
      <GhostButton
        label={t('commit.ventana.dialogAction')}
        accessibilityHint={t('commit.ventana.dialogActionHint')}
        onPress={onAlternative}
        disabled={disabled}
        testID="commit-ventana-dialog"
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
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
  blocked: {
    gap: spacing.sm,
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: semantic.ruin,
  },
  blockedTitle: {
    ...typography.bodyMd,
    color: semantic.ruin,
  },
});
