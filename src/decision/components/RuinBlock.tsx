import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card, GhostButton } from '@/components/ui';
import { colors, semantic, spacing, typography } from '@/theme';

type Props = {
  /** Ruin risk of the chosen Option in the confirmed Facts: `true` declared, `null` "I don't know". */
  ruinRisk: true | null;
  /** Every Option of the Dilemma, status quo included, carries Ruin (D5 of `commit-ruin-block`). */
  allOptions: boolean;
  onCorrectFacts: () => void;
};

/**
 * Ruin block of the commit screen (`commit-ruin-block`, D8), right after "Chosen option" in both
 * classes, when the chosen Option has `ruinRisk !== false` in the confirmed Facts. It explains why
 * the Option cannot be committed and offers "Correct Facts". Coral only because it is Ruin; no
 * probability or likelihood is shown.
 */
export function RuinBlock({ ruinRisk, allOptions, onCorrectFacts }: Props) {
  const { t } = useTranslation();
  return (
    <Card style={styles.card} testID="commit-ruin-blocked">
      <View style={styles.blocked}>
        <Text style={styles.title} accessibilityRole="header">
          {t('commit.ruinBlocked.title')}
        </Text>
        <Text style={styles.body}>
          {ruinRisk === true ? t('commit.ruinBlocked.declared') : t('commit.ruinBlocked.unknown')}
        </Text>
        {allOptions ? (
          <Text style={styles.body} testID="commit-ruin-all-options">
            {t('commit.ruinBlocked.allOptions')}
          </Text>
        ) : null}
        <GhostButton
          label={t('commit.ruinBlocked.correctFacts')}
          onPress={onCorrectFacts}
          testID="commit-ruin-correct-facts"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  blocked: {
    gap: spacing.sm,
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: semantic.ruin,
  },
  title: {
    ...typography.bodyMd,
    color: semantic.ruin,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
});
