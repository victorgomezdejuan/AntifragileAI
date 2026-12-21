import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getDatabase } from '@/db';
import { GhostButton, PrimaryButton } from '@/components/ui';
import { systemClock } from '@/lib/clock';
import { colors, spacing, typography } from '@/theme';

import { ExportDataError } from '../errors';
import { exportAllData, loadExportPreview } from '../exportData';

const ITEMS = ['content', 'logs', 'preferences'] as const;

type ScreenState = 'idle' | 'exporting' | 'done' | 'share_unavailable' | 'export_failed';

/**
 * Confirmation of the local export (`local-data-export`, D7): what the file contains, that it is
 * readable text the app never uploads and, when there are unrevealed Decisions, that their sealed
 * reasoning is withheld. Exporting is not irreversible: primary (not coral) button. After the share
 * sheet closes it shows a neutral status and stays (it cannot know whether the file was saved).
 */
export function ExportDataScreen() {
  const { t } = useTranslation();
  const [state, setState] = useState<ScreenState>('idle');
  const [withheld, setWithheld] = useState<number | null>(null);
  const exporting = state === 'exporting';

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const preview = await loadExportPreview(getDatabase());
        if (active) setWithheld(preview.withheldDecisionCount);
      } catch {
        // Do not log the error: it could contain user content. Without a preview there is no note.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const confirm = async () => {
    setState('exporting');
    try {
      const result = await exportAllData({ db: getDatabase(), clock: systemClock, dialogTitle: t('exportData.shareDialogTitle') });
      setWithheld(result.withheldDecisionCount);
      setState('done');
    } catch (error) {
      setState(error instanceof ExportDataError && error.code === 'share_unavailable' ? 'share_unavailable' : 'export_failed');
    }
  };

  return (
    <View style={styles.screen} testID="export-data-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.intro}>{t('exportData.intro')}</Text>
        <View style={styles.list}>
          {ITEMS.map((item) => (
            <View key={item} style={styles.item}>
              <Text style={styles.bullet} importantForAccessibility="no" accessibilityElementsHidden>
                {'•'}
              </Text>
              <Text style={styles.itemText}>{t(`exportData.items.${item}`)}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.note}>{t('exportData.plainText')}</Text>
        {withheld !== null && withheld > 0 ? (
          <Text style={styles.note} testID="export-data-withheld">
            {t('exportData.withheld', { count: withheld })}
          </Text>
        ) : null}
      </ScrollView>
      {/* Actions pinned to the bottom, above the gesture bar. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        {state === 'share_unavailable' || state === 'export_failed' ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="export-data-error">
            {state === 'share_unavailable' ? t('exportData.errorUnavailable') : t('exportData.error')}
          </Text>
        ) : null}
        {state === 'done' ? (
          <Text style={styles.status} accessibilityLiveRegion="polite" testID="export-data-done">
            {t('exportData.done')}
          </Text>
        ) : null}
        <PrimaryButton
          label={exporting ? t('exportData.exporting') : t('exportData.confirm')}
          accessibilityHint={t('exportData.confirmHint')}
          onPress={() => void confirm()}
          disabled={exporting}
          testID="export-data-confirm"
        />
        <GhostButton
          label={t('exportData.cancel')}
          onPress={() => router.back()}
          disabled={exporting}
          testID="export-data-cancel"
        />
      </SafeAreaView>
    </View>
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
  intro: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  list: {
    gap: spacing.sm,
  },
  item: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  bullet: {
    ...typography.bodyLg,
    color: colors.onSurfaceVariant,
  },
  itemText: {
    ...typography.bodyLg,
    color: colors.onSurface,
    flex: 1,
  },
  note: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  status: {
    ...typography.bodyMd,
    color: colors.onSurface,
  },
  error: {
    ...typography.bodyMd,
    color: colors.error,
  },
  footer: {
    gap: spacing.sm,
    padding: spacing.screenMargin,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.background,
  },
});
