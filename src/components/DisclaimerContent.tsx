import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { colors, spacing, typography } from '@/theme';

const SECTIONS = [
  { id: 'does', titleKey: 'disclaimer.does.title', bodyKeys: ['disclaimer.does.body'] },
  { id: 'doesNot', titleKey: 'disclaimer.doesNot.title', bodyKeys: ['disclaimer.doesNot.body'] },
  { id: 'data', titleKey: 'disclaimer.data.title', bodyKeys: ['disclaimer.data.body', 'disclaimer.data.loss'] },
  { id: 'crisis', titleKey: 'disclaimer.crisis.title', bodyKeys: ['disclaimer.crisis.body'] },
] as const;

/** Disclaimer text (what it does, what it does not do, data, crisis). Shared by onboarding and Settings. */
export function DisclaimerContent() {
  const { t } = useTranslation();
  return (
    <View style={styles.list} testID="disclaimer-content">
      {SECTIONS.map(({ id, titleKey, bodyKeys }) => (
        <Card key={id} style={styles.card} testID={`disclaimer-section-${id}`}>
          <Text style={styles.title} accessibilityRole="header">
            {t(titleKey)}
          </Text>
          {bodyKeys.map((bodyKey) => (
            <Text key={bodyKey} style={styles.body}>
              {t(bodyKey)}
            </Text>
          ))}
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.md,
  },
  card: {
    gap: spacing.sm,
  },
  title: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyLg,
    color: colors.onSurfaceVariant,
  },
});
