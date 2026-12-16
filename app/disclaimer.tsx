import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DisclaimerContent } from '@/components/DisclaimerContent';
import { colors, spacing } from '@/theme';

/** Aviso y privacidad en modo lectura (desde Ajustes), sin botón de aceptar. */
export default function AvisoScreen() {
  // El header ya cubre el borde superior; abajo se respeta la barra de gestos.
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
