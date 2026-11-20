import { StyleSheet, View } from 'react-native';

import { LanguageSelector } from '@/components/LanguageSelector';
import { colors, spacing } from '@/theme';

export default function AjustesScreen() {
  return (
    <View style={styles.container}>
      <LanguageSelector />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.screenMargin,
  },
});
