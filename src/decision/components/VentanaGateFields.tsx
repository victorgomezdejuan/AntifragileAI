import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, TextField, VentanaButton } from '@/components/ui';
import type { Boundedness } from '@/engine';
import { colors, semantic, spacing, typography } from '@/theme';

import { COMMIT_LIMITS } from '../commit';

type FieldsProps = {
  /** `undefined` = sin Opción elegida; `null` = "No lo sé" en los Hechos. */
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
 * Tarjetas del gate Ventana (`commit-ventana-gate`), tras "Opción elegida" y en el orden de la
 * validación (D5): L_max de la Opción elegida (campo prerrellenado o bloqueo con explicación si en
 * los Hechos no está acotada, D2), Pre-mortem y Plan de Contención (D4). Coral solo en el chip
 * `VENTANA` y en el bloqueo por L_max no acotada.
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
  /** Botones deshabilitados (L_max no acotada o enviando). */
  disabled: boolean;
  showHoldHint: boolean;
  onConfirm: () => void;
  onShortPress: () => void;
  onAlternative: () => void;
};

/**
 * Acción del gate Ventana (D8): Botón Ventana (pulsación larga) con su pista de pulsación corta y la
 * confirmación alternativa visible ("Confirmar con un diálogo"), que abre el mismo diálogo que la
 * acción accesible `activate` del botón.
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
