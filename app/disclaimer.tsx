import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DisclaimerContent } from '@/components/DisclaimerContent';
import { colors, spacing } from '@/theme';

/** Read-only disclaimer and privacy (from Settings), without an accept button. */
export default function DisclaimerScreen() {
  // The header already covers the top edge; at the bottom the gesture bar is respected.
  const { bottom } = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: spacing.screenMargin + bottom }]}
      testID="disclaimer-screen"
    >
      <DisclaimerContent />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.screenMargin,
  },
});
