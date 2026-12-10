import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

import { BarbellBar, Card, Chip, TextField } from '@/components/ui';
import { colors, spacing, typography } from '@/theme';

import { COMMIT_LIMITS } from '../commit';

type Props = {
  /** La Señal Barbell de la Opción elegida es por duda (cambia el texto introductorio). */
  byDoubt: boolean;
  safe: string;
  onChangeSafe: (text: string) => void;
  bet: string;
  onChangeBet: (text: string) => void;
};

/**
 * Sección opcional "Estructura Barbell" (`decision-barbell-structure`, D8): solo se monta si la
 * Opción elegida tiene Señal Barbell. Chip ámbar `BARBELL ~90/10`, introducción firme o por duda,
 * Barra Barbell de plantilla y dos textos libres (parte segura y apuesta convexa), ambos opcionales.
 */
export function BarbellFields({ byDoubt, safe, onChangeSafe, bet, onChangeBet }: Props) {
  const { t } = useTranslation();
  return (
    <Card style={styles.card} testID="commit-barbell">
      <View style={styles.titleRow}>
        <Text style={styles.cardTitle} accessibilityRole="header">
          {t('commit.barbell.title')}
        </Text>
        <Chip label={t('commit.barbell.chip')} tone="heuristic" />
      </View>
      <Text style={styles.note}>{byDoubt ? t('commit.barbell.introDoubt') : t('commit.barbell.introFirm')}</Text>
      <BarbellBar
        accessibilityLabel={t('commit.barbell.bar.a11y')}
        safeLabel={t('commit.barbell.bar.safeLegend')}
        betLabel={t('commit.barbell.bar.betLegend')}
        testID="commit-barbell-bar"
      />
      <View style={styles.field}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>{t('commit.barbell.safe.label')}</Text>
          <Text style={styles.optional}>{t('commit.barbell.optional')}</Text>
        </View>
        <Text style={styles.note}>{t('commit.barbell.safe.hint')}</Text>
        <TextField
          accessibilityLabel={t('commit.barbell.safe.label')}
          placeholder={t('commit.barbell.safe.placeholder')}
          value={safe}
          onChangeText={onChangeSafe}
          maxLength={COMMIT_LIMITS.barbellSafe}
          multiline
          testID="commit-barbell-safe-input"
        />
      </View>
      <View style={styles.field}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>{t('commit.barbell.bet.label')}</Text>
          <Text style={styles.optional}>{t('commit.barbell.optional')}</Text>
        </View>
        <Text style={styles.note}>{t('commit.barbell.bet.hint')}</Text>
        <TextField
          accessibilityLabel={t('commit.barbell.bet.label')}
          placeholder={t('commit.barbell.bet.placeholder')}
          value={bet}
          onChangeText={onChangeBet}
          maxLength={COMMIT_LIMITS.barbellBet}
          multiline
          testID="commit-barbell-bet-input"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cardTitle: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  label: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  note: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  optional: {
    ...typography.labelMd,
    color: colors.onSurfaceVariant,
  },
  labelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  field: {
    gap: spacing.xs,
  },
});
