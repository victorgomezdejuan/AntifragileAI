import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { getDatabase } from '@/db';
import { colors, spacing, typography } from '@/theme';

import { listDecisionHistory, type DecisionHistoryList } from '../history';
import { HistoryCard } from './HistoryCard';

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; list: DecisionHistoryList };

const SECTIONS = ['current', 'archived'] as const;

/**
 * Decision history (`decision-history`, D10): every committed Decision in "current" and, if any,
 * "archived". Read-only and reloaded on focus; only shows `DecisionHistorySummary` data.
 */
export function HistoryListScreen() {
  const { t } = useTranslation();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          const list = await listDecisionHistory(getDatabase());
          if (active) setState({ kind: 'ready', list });
        } catch {
          // Do not log the error: it could contain user content.
          if (active) setState({ kind: 'error' });
        }
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  const list = state.kind === 'ready' ? state.list : null;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="history-screen">
      <Text style={styles.body}>{t('history.intro')}</Text>
      {state.kind === 'error' ? (
        <Text style={styles.error} accessibilityRole="alert" testID="history-load-error">
          {t('history.loadError')}
        </Text>
      ) : null}
      {list && list.current.length === 0 && list.archived.length === 0 ? (
        <Card testID="history-empty" style={styles.card}>
          <Text style={styles.cardTitle}>{t('history.empty.title')}</Text>
          <Text style={styles.body}>{t('history.empty.body')}</Text>
        </Card>
      ) : null}
      {list
        ? SECTIONS.map((section) => {
            const items = list[section];
            if (items.length === 0) return null;
            return (
              <View key={section} style={styles.section} testID={`history-section-${section}`}>
                <Text style={styles.sectionTitle} accessibilityRole="header">
                  {t(`history.section.${section}`)}
                </Text>
                {items.map((item) => (
                  <HistoryCard key={item.decisionId} item={item} />
                ))}
              </View>
            );
          })
        : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.screenMargin,
    gap: spacing.md,
  },
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  card: {
    gap: spacing.md,
  },
  cardTitle: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
});
