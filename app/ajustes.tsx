import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { LanguageSelector } from '@/components/LanguageSelector';
import { SettingsLinkRow } from '@/components/SettingsLinkRow';
import { colors, spacing } from '@/theme';

export default function AjustesScreen() {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <LanguageSelector />
      <SettingsLinkRow
        label={t('settings.disclaimerLink')}
        onPress={() => router.push('/aviso')}
        testID="settings-disclaimer-link"
      />
      <SettingsLinkRow
        label={t('settings.deleteDataLink')}
        onPress={() => router.push('/borrar-datos')}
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
