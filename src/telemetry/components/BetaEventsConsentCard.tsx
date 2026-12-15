import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { systemClock } from '@/lib/clock';
import { colors, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

import { getBetaEventsEndpoint } from '../config';
import { grantBetaEventsConsent, loadBetaEventsConsent, revokeBetaEventsConsent } from '../consent';

/**
 * Tarjeta de Ajustes del consentimiento de eventos anónimos de la beta (`beta-anonymous-events`, D9).
 * Apagada por defecto; activar guarda el consentimiento y crea el identificador, desactivar borra
 * ambos. Si el guardado falla, el switch vuelve al valor anterior y se muestra el error. Sin endpoint
 * configurado, avisa de que no se envía nada.
 */
export function BetaEventsConsentCard() {
  const { t } = useTranslation();
  const [granted, setGranted] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const notConfigured = getBetaEventsEndpoint() === null;

  useEffect(() => {
    let alive = true;
    void loadBetaEventsConsent().then((value) => {
      if (!alive) return;
      setGranted(value);
      setBusy(false);
    });
    return () => {
      alive = false;
    };
  }, []);

  const change = async (next: boolean) => {
    if (busy) return;
    const previous = granted;
    setBusy(true);
    setFailed(false);
    setGranted(next);
    try {
      if (next) await grantBetaEventsConsent(systemClock);
      else await revokeBetaEventsConsent();
    } catch {
      // Solo el estado: sin registro en consola.
      setGranted(previous);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={styles.card} testID="beta-events-card">
      <View style={styles.row}>
        <Text style={styles.title} accessibilityRole="header">
          {t('settings.betaEvents.title')}
        </Text>
        <Switch
          value={granted}
          onValueChange={(next) => void change(next)}
          disabled={busy}
          accessibilityRole="switch"
          accessibilityLabel={t('settings.betaEvents.toggleLabel')}
          accessibilityState={{ checked: granted, disabled: busy }}
          trackColor={{ false: colors.surfaceContainerHighest, true: colors.primaryContainer }}
          thumbColor={granted ? colors.primary : colors.outline}
          testID="beta-events-switch"
        />
      </View>
      <Text style={styles.body}>{t('settings.betaEvents.body')}</Text>
      {notConfigured ? (
        <Text style={styles.note} testID="beta-events-not-configured">
          {t('settings.betaEvents.notConfigured')}
        </Text>
      ) : null}
      {failed ? (
        <Text style={styles.error} accessibilityRole="alert" testID="beta-events-error">
          {t('settings.betaEvents.error')}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  title: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
    flexShrink: 1,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  note: {
    ...typography.bodySm,
    color: colors.onSurfaceVariant,
  },
  error: {
    ...typography.bodySm,
    color: colors.error,
  },
});
