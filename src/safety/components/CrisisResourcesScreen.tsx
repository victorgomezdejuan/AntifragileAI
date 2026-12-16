import { getLocales } from 'expo-localization';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, GhostButton, PrimaryButton } from '@/components/ui';
import { colors, fontFamilies, spacing, typography } from '@/theme';

import { resourcesForRegion, type CrisisResource } from '../resources';

/** Device region (`ES`, `US`, `GB`…); `null` if unknown. */
const deviceRegion = (): string | null => {
  try {
    return getLocales()[0]?.regionCode ?? null;
  } catch {
    return null;
  }
};

// A failure opening the dialer or the browser is ignored: the number stays visible.
const open = (url: string) => {
  Linking.openURL(url).catch(() => undefined);
};

/**
 * Help resources (`crisis-signal-interruption`, D5–D6): a calm screen, without alarm colors
 * (neither coral nor amber), that interrupts the flow on a crisis signal. It takes no parameters: it
 * does not know the Dilemma or its content. Resources by device region and texts in the UI
 * language.
 */
export function CrisisResourcesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const resources = resourcesForRegion(deviceRegion());

  const renderResource = (resource: CrisisResource) => {
    const name = t(`crisis.resources.${resource.id}.name`);
    return (
      <Card key={resource.id} style={styles.card} testID={`crisis-resource-${resource.id}`}>
        <Text style={styles.resourceName} accessibilityRole="header">
          {name}
        </Text>
        {resource.displayNumber ? <Text style={styles.number}>{resource.displayNumber}</Text> : null}
        <Text style={styles.body}>{t(`crisis.resources.${resource.id}.description`)}</Text>
        {resource.phone ? (
          <PrimaryButton
            label={t('crisis.call', { number: resource.displayNumber ?? resource.phone })}
            accessibilityLabel={t('crisis.callLabel', { name, number: resource.displayNumber ?? resource.phone })}
            onPress={() => open(`tel:${resource.phone}`)}
            testID={`crisis-call-${resource.id}`}
          />
        ) : null}
        {resource.url ? (
          <GhostButton
            label={t('crisis.open')}
            accessibilityLabel={t('crisis.openLabel', { name })}
            onPress={() => open(resource.url as string)}
            testID={`crisis-open-${resource.id}`}
          />
        ) : null}
      </Card>
    );
  };

  return (
    <View style={styles.screen} testID="crisis-resources">
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <Text style={styles.heading} accessibilityRole="header">
            {t('crisis.heading')}
          </Text>
          <Text style={styles.bodyLg}>{t('crisis.body')}</Text>
          <Text style={styles.body}>{t('crisis.notEvaluated')}</Text>
        </Card>
        <Text style={styles.section} accessibilityRole="header">
          {t('crisis.resourcesTitle')}
        </Text>
        {resources.map(renderResource)}
      </ScrollView>
      {/* Action pinned to the bottom, above the gesture bar. */}
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
        <GhostButton label={t('crisis.backHome')} onPress={() => router.dismissTo('/')} testID="crisis-back-home" />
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
  card: {
    gap: spacing.sm,
  },
  heading: {
    ...typography.headlineMd,
    color: colors.onSurface,
  },
  bodyLg: {
    ...typography.bodyLg,
    color: colors.onSurface,
  },
  body: {
    ...typography.bodyMd,
    color: colors.onSurfaceVariant,
  },
  section: {
    ...typography.labelLg,
    color: colors.onSurfaceVariant,
  },
  resourceName: {
    ...typography.headlineSm,
    color: colors.onSurface,
  },
  number: {
    ...typography.headlineMd,
    fontFamily: fontFamilies.mono.medium,
    color: colors.onSurface,
  },
  footer: {
    gap: spacing.sm,
    padding: spacing.screenMargin,
    borderTopColor: colors.hairline,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.background,
  },
});
