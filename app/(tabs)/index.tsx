import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { Card, PrimaryButton } from '@/components/ui';
import { DiscardedList } from '@/intake/components/DiscardedList';
import { DraftList } from '@/intake/components/DraftList';
import { EvaluatedList } from '@/intake/components/EvaluatedList';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors, spacing, typography } from '@/theme';

export default function IntakeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="intake-screen">
      <Card testID="intake-card" style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">
          {t(TAB_TITLE_KEYS.index)}
        </Text>
        <Text style={styles.body}>{t('intake.intro')}</Text>
        <PrimaryButton
          label={t('intake.newDilemma')}
          onPress={() => router.push('/dilema/nuevo')}
          testID="new-dilemma"
        />
      </Card>
      <DraftList />
      <EvaluatedList />
      <DiscardedList />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.screenMargin,
    gap: spacing.lg,
  },
  card: {
    gap: spacing.md,
  },
  title: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
});
