import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { Card, PrimaryButton } from '@/components/ui';
import { getDatabase } from '@/db';
import { systemClock } from '@/lib/clock';
import type { NotificationPermission } from '@/notifications';
import { TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors, spacing, typography } from '@/theme';

import { countByValidity, listActiveDecisions, type ActiveDecisionSummary } from '../activeDecisions';
import { syncCheckinReminders } from '../reminders';
import { ActiveDecisionCard } from './ActiveDecisionCard';
import { ValidityFilter, type ValidityFilterValue } from './ValidityFilter';

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; items: ActiveDecisionSummary[] };

/**
 * Pestaña Activas: Decisiones en curso como Tarjetas de Decisión, con filtros por Validez (en
 * memoria) y estado vacío. Se recarga cada vez que la pestaña recibe el foco. Solo lectura. Al
 * enfocarse sincroniza los recordatorios de Check-in (`checkin-reminders`, D6/D9): las Tarjetas con
 * Check-in pendiente llevan su chip siempre y, con las notificaciones denegadas, un aviso lo explica.
 */
export function ActiveDecisionsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [filter, setFilter] = useState<ValidityFilterValue>('all');
  const [permission, setPermission] = useState<NotificationPermission | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      // Nunca lanza; `null` si falló (sin aviso de permisos).
      syncCheckinReminders(getDatabase(), systemClock).then((next) => {
        if (active) setPermission(next);
      });
      listActiveDecisions(getDatabase(), systemClock).then(
        (items) => {
          if (active) setState({ kind: 'ready', items });
        },
        () => {
          // Sin registrar el error: podría contener contenido del usuario.
          if (active) setState({ kind: 'error' });
        },
      );
      return () => {
        active = false;
      };
    }, []),
  );

  const items = useMemo(() => (state.kind === 'ready' ? state.items : []), [state]);
  const counts = useMemo(() => ({ all: items.length, ...countByValidity(items) }), [items]);
  const visible = filter === 'all' ? items : items.filter((item) => item.validity === filter);
  const dueCount = items.filter((item) => item.checkinDue).length;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} testID="active-decisions-screen">
      <Text style={styles.title} accessibilityRole="header">
        {t(TAB_TITLE_KEYS.active)}
      </Text>
      {state.kind === 'error' ? (
        <Text style={styles.error} accessibilityRole="alert" testID="active-decisions-load-error">
          {t('activeDecisions.loadError')}
        </Text>
      ) : null}
      {state.kind === 'ready' && items.length === 0 ? (
        <Card testID="active-decisions-empty" style={styles.card}>
          <Text style={styles.cardTitle}>{t('activeDecisions.empty.title')}</Text>
          <Text style={styles.body}>{t('activeDecisions.empty.body')}</Text>
          <PrimaryButton
            label={t('intake.newDilemma')}
            onPress={() => router.push('/dilemma/new')}
            testID="active-decisions-new-dilemma"
          />
        </Card>
      ) : null}
      {items.length > 0 ? (
        <>
          {permission === 'denied' && dueCount > 0 ? (
            <Card testID="active-decisions-reminders-off" style={styles.card}>
              <Text style={styles.cardTitle}>{t('activeDecisions.remindersOff.title')}</Text>
              <Text style={styles.body}>{t('activeDecisions.remindersOff.body', { count: dueCount })}</Text>
            </Card>
          ) : null}
          <ValidityFilter value={filter} counts={counts} onChange={setFilter} />
          {visible.length === 0 ? (
            <Text style={styles.body} testID="active-decisions-filter-empty">
              {t('activeDecisions.filterEmpty', { filter: t(`activeDecisions.filters.${filter}`) })}
            </Text>
          ) : (
            visible.map((item) => <ActiveDecisionCard key={item.id} item={item} />)
          )}
        </>
      ) : null}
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
  title: {
    ...typography.headlineMd,
    color: colors.onSurface,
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
