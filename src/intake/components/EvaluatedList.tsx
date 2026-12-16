import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui';
import { getDatabase } from '@/db';
import { colors, components, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

import { listEvaluated, type EvaluatedSummary } from '../evaluation';

const PREVIEW_LENGTH = 80;

const preview = (text: string) => (text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text);

/**
 * Sección "Evaluados" de Intake (D7): Dilemas `evaluated` con su clase; pulsar abre la Evaluación.
 * Oculta si no hay ninguno. Se refresca cada vez que la pestaña recibe el foco.
 */
export function EvaluatedList() {
  const { t } = useTranslation();
  const router = useRouter();
  const [items, setItems] = useState<EvaluatedSummary[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      listEvaluated(getDatabase()).then(
        (result) => {
          if (active) setItems(result);
        },
        () => {
          // Sin registrar el error: podría contener contenido del usuario.
          if (active) setItems([]);
        },
      );
      return () => {
        active = false;
      };
    }, []),
  );

  if (items.length === 0) return null;

  return (
    <View style={styles.container} testID="evaluated-list">
      <Text style={styles.section} accessibilityRole="header">
        {t('evaluation.list.label')}
      </Text>
      {items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={t('evaluation.list.open', { preview: preview(item.text) })}
          onPress={() => router.push({ pathname: '/evaluation/[id]', params: { id: String(item.id) } })}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          testID={`evaluated-row-${item.id}`}
        >
          <Text style={styles.text} numberOfLines={2}>
            {item.text}
          </Text>
          <View style={styles.meta}>
            <Chip label={t('evaluation.list.chip')} tone="neutral" />
            {item.dilemmaClass ? (
              <Chip
                label={t(`evaluation.class.${item.dilemmaClass}.chip`)}
                tone={item.dilemmaClass === 'ventana' ? 'ruin' : 'convex'}
                testID={`evaluated-class-${item.id}`}
              />
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: components.card.backgroundColor,
    borderColor: components.card.borderColor,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: components.card.borderRadius,
  },
  pressed: {
    opacity: 0.6,
  },
  text: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
