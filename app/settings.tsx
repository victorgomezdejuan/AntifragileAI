import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { LanguageSelector } from '@/components/LanguageSelector';
import { SettingsLinkRow } from '@/components/SettingsLinkRow';
import { BetaEventsConsentCard } from '@/telemetry/components/BetaEventsConsentCard';
import { colors, spacing } from '@/theme';

export default function AjustesScreen() {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <LanguageSelector />
      <BetaEventsConsentCard />
      <SettingsLinkRow
        label={t('settings.disclaimerLink')}
        onPress={() => router.push('/disclaimer')}
        testID="settings-disclaimer-link"
      />
      <SettingsLinkRow
        label={t('settings.exportDataLink')}
        onPress={() => router.push('/export-data')}
        testID="settings-export-data-link"
      />
      <SettingsLinkRow
        label={t('settings.deleteDataLink')}
        onPress={() => router.push('/delete-data')}
        testID="settings-delete-data-link"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.screenMargin,
    gap: spacing.md,
  },
});
