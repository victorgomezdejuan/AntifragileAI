import { StyleSheet, Text, View } from 'react-native';

type Props = {
  title: string;
};

/** Pantalla vacía de marcador de posición: solo muestra el título de la pestaña. */
export function PlaceholderScreen({ title }: Props) {
  return (
    <View style={styles.container} testID="placeholder-screen">
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
  },
});
