import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DisclaimerContent } from '@/components/DisclaimerContent';
import { LanguageSelector } from '@/components/LanguageSelector';
import { PrimaryButton } from '@/components/ui';
import { systemClock } from '@/lib/clock';
import { acceptDisclaimer } from '@/onboarding';
import { colors, spacing, typography } from '@/theme';

/** First launch: disclaimer + language. Accepting opens the tabs (decided by the root layout guard). */
export default function OnboardingScreen() {
  const { t } = useTranslation();
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container} testID="onboarding-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title} accessibilityRole="header">
          {t('onboarding.title')}
        </Text>
        <Text style={styles.intro}>{t('onboarding.intro')}</Text>
        <LanguageSelector />
        <DisclaimerContent />
      </ScrollView>
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        <PrimaryButton
          label={t('onboarding.accept')}
          accessibilityHint={t('onboarding.acceptHint')}
          onPress={() => void acceptDisclaimer(systemClock)}
          testID="onboarding-accept"
        />
      </SafeAreaView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.screenMargin,
    gap: spacing.md,
  },
  title: {
    ...typography.headlineLg,
    color: colors.onSurface,
  },
  intro: {
    ...typography.bodyLg,
    color: colors.onSurfaceVariant,
  },
  footer: {
    padding: spacing.md,
    backgroundColor: colors.surfaceContainerLow,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
