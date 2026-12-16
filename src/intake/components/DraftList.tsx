import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/ui';
import { getDatabase } from '@/db';
import { colors, components, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

import { listDrafts, type DraftSummary } from '../drafts';

const PREVIEW_LENGTH = 80;

const preview = (text: string) => (text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text);

/** Lista de Borradores de Intake (se refresca cada vez que la pestaña recibe el foco). */
export function DraftList() {
  const { t } = useTranslation();
  const router = useRouter();
  const [drafts, setDrafts] = useState<DraftSummary[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      listDrafts(getDatabase()).then(
        (result) => {
          if (active) setDrafts(result);
        },
        () => {
          // Sin registrar el error: podría contener contenido del usuario en el futuro.
          if (active) setDrafts([]);
        },
      );
      return () => {
        active = false;
      };
    }, []),
  );

  return (
    <View style={styles.container} testID="draft-list">
      <Text style={styles.section} accessibilityRole="header">
        {t('intake.draftsLabel')}
      </Text>
      {drafts !== null && drafts.length === 0 ? (
        <Text style={styles.empty} testID="drafts-empty">
          {t('intake.emptyDrafts')}
        </Text>
      ) : null}
      {(drafts ?? []).map((draft) => (
        <Pressable
          key={draft.id}
          accessibilityRole="button"
          accessibilityLabel={t('intake.openDraft', { preview: preview(draft.text) })}
          onPress={() => router.push({ pathname: '/dilemma/[id]', params: { id: String(draft.id) } })}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          testID={`draft-row-${draft.id}`}
        >
          <Text style={styles.text} numberOfLines={2}>
            {draft.text}
          </Text>
          <View style={styles.meta}>
            <Chip label={t('intake.draftChip')} tone="neutral" />
            {draft.factsConfirmed ? (
              <Chip label={t('intake.factsConfirmedChip')} tone="neutral" testID={`draft-facts-confirmed-${draft.id}`} />
            ) : null}
            <Text style={styles.count}>{t('intake.optionCount', { count: draft.userOptionCount })}</Text>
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
  empty: {
    ...typography.bodyMd,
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
  count: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
});
