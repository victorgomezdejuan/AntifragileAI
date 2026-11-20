import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip, PrimaryButton } from '@/components/ui';
import { PLACEHOLDER_COPY } from '@/navigation/placeholderCopy';
import { colors, spacing, typography } from '@/theme';

type Props = {
  title: string;
  /** Acción principal opcional (solo Intake por ahora). */
  primaryAction?: { label: string; onPress: () => void };
};

/** Pantalla de marcador de posición: tarjeta con título, prosa, chip "próximamente" y acción opcional. */
export function PlaceholderScreen({ title, primaryAction }: Props) {
  return (
    <View style={styles.container} testID="placeholder-screen">
      <Card testID="placeholder-card" style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Text style={styles.body}>{PLACEHOLDER_COPY.body}</Text>
        <Chip label={PLACEHOLDER_COPY.comingSoon} tone="neutral" testID="placeholder-chip" />
        {primaryAction ? (
          <PrimaryButton
            label={primaryAction.label}
            onPress={primaryAction.onPress}
            testID="placeholder-primary-action"
          />
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.screenMargin,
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
