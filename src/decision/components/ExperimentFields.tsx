import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip, GhostButton, TextField } from '@/components/ui';
import { colors, spacing, typography } from '@/theme';

import { COMMIT_LIMITS } from '../commit';

type Props = {
  /** Expanded = the three fields are shown and their content is submitted (D6, D7). */
  expanded: boolean;
  onToggle: () => void;
  learning: string;
  onChangeLearning: (text: string) => void;
  costCap: string;
  onChangeCostCap: (text: string) => void;
  stopRule: string;
  onChangeStopRule: (text: string) => void;
};

type FieldProps = {
  part: 'learning' | 'costCap' | 'stopRule';
  testID: string;
  value: string;
  onChange: (text: string) => void;
  maxLength: number;
};

function ExperimentField({ part, testID, value, onChange, maxLength }: FieldProps) {
  const { t } = useTranslation();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{t(`commit.experiment.${part}.label`)}</Text>
      <Text style={styles.note}>{t(`commit.experiment.${part}.hint`)}</Text>
      <TextField
        accessibilityLabel={t(`commit.experiment.${part}.label`)}
        placeholder={t(`commit.experiment.${part}.placeholder`)}
        value={value}
        onChangeText={onChange}
        maxLength={maxLength}
        multiline
        testID={testID}
      />
    </View>
  );
}

/**
 * Optional "Experiment" section of a Canica (`canica-experiment-framing`, D6): only mounted on the
 * Canica path. Collapsed by default (keeps the Canica commit fast); the toggle expands the three free
 * texts (what the user wants to learn, cost cap and stop rule). Emerald `EXPERIMENT` chip. Collapsing
 * keeps the text in memory but the screen does not submit it.
 */
export function ExperimentFields({
  expanded,
  onToggle,
  learning,
  onChangeLearning,
  costCap,
  onChangeCostCap,
  stopRule,
  onChangeStopRule,
}: Props) {
  const { t } = useTranslation();
  return (
    <Card style={styles.card} testID="commit-experiment">
      <View style={styles.titleRow}>
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('commit.experiment.title')}
        </Text>
        <Chip label={t('commit.experiment.chip')} tone="convex" />
        <Text style={styles.optional}>{t('commit.experiment.optional')}</Text>
      </View>
      <Text style={styles.note}>{t('commit.experiment.intro')}</Text>
      <GhostButton
        label={expanded ? t('commit.experiment.close') : t('commit.experiment.open')}
        onPress={onToggle}
        testID="commit-experiment-toggle"
      />
      {expanded ? (
        <View style={styles.fields} testID="commit-experiment-fields">
          <ExperimentField
            part="learning"
            testID="commit-experiment-learning-input"
            value={learning}
            onChange={onChangeLearning}
            maxLength={COMMIT_LIMITS.experimentLearning}
          />
          <ExperimentField
            part="costCap"
            testID="commit-experiment-cost-cap-input"
            value={costCap}
            onChange={onChangeCostCap}
            maxLength={COMMIT_LIMITS.experimentCostCap}
          />
          <ExperimentField
            part="stopRule"
            testID="commit-experiment-stop-rule-input"
            value={stopRule}
            onChange={onChangeStopRule}
            maxLength={COMMIT_LIMITS.experimentStopRule}
          />
        </View>
      ) : null}
    </Card>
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
  label: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  note: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  optional: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  fields: {
    gap: spacing.md,
  },
  field: {
    gap: spacing.xs,
  },
});
