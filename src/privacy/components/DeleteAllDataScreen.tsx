import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GhostButton } from '@/components/ui';
import { colors, components, fontFamilies, MIN_TOUCH_TARGET, spacing, typography } from '@/theme';

import { deleteAllData } from '../deleteAllData';

const ITEMS = ['content', 'preferences', 'reminders'] as const;

/**
 * Confirmación explícita del borrado de todos los datos (D5). Al terminar no navega: el aviso deja
 * de estar aceptado y el guard del layout raíz lleva a `/onboarding`.
 */
export function DeleteAllDataScreen() {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'deleting' | 'error'>('idle');
  const deleting = state === 'deleting';

  const confirm = async () => {
    setState('deleting');
    try {
      await deleteAllData();
    } catch {
      setState('error');
    }
  };

  return (
    <View style={styles.screen} testID="delete-data-screen">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.intro}>{t('deleteData.intro')}</Text>
        <View style={styles.list}>
          {ITEMS.map((item) => (
            <View key={item} style={styles.item}>
              <Text style={styles.bullet} importantForAccessibility="no" accessibilityElementsHidden>
                {'•'}
              </Text>
              <Text style={styles.itemText}>{t(`deleteData.items.${item}`)}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.irreversible}>{t('deleteData.irreversible')}</Text>
      </ScrollView>
      {/* Acciones fijas abajo, por encima de la barra de gestos. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        {state === 'error' ? (
          <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="delete-data-error">
            {t('deleteData.error')}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t('deleteData.confirmHint')}
          accessibilityState={{ disabled: deleting }}
          disabled={deleting}
          onPress={() => void confirm()}
          testID="delete-data-confirm"
          style={({ pressed }) => [styles.destructive, (pressed || deleting) && styles.dimmed]}
        >
          <Text style={styles.destructiveLabel}>{deleting ? t('deleteData.deleting') : t('deleteData.confirm')}</Text>
        </Pressable>
        <GhostButton
          label={t('deleteData.cancel')}
          onPress={() => router.back()}
          disabled={deleting}
          testID="delete-data-cancel"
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
  irreversible: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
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
  // Acción irreversible: borde y texto coral (DESIGN.md), pulsación simple.
  destructive: {
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: components.buttonVentana.backgroundColor,
    borderColor: components.buttonVentana.borderColor,
    borderWidth: 1,
    borderRadius: components.buttonVentana.borderRadius,
  },
  dimmed: {
    opacity: 0.6,
  },
  destructiveLabel: {
    ...typography.bodyMd,
    fontFamily: fontFamilies.inter.semiBold,
    color: components.buttonVentana.textColor,
  },
});
