import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { type ColorValue, StyleSheet } from 'react-native';

import { SettingsHeaderButton } from '@/components/SettingsHeaderButton';
import { headerOptions } from '@/navigation/headerOptions';
import { TabLabel } from '@/navigation/TabLabel';
import { TAB_ORDER, TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors } from '@/theme';

// No tab icons (open design question): returning null avoids the fallback glyph ("⏷")
// that the bar draws and announces for accessibility when there is no icon.
const noIcon = () => null;
const settingsButton = () => <SettingsHeaderButton />;
// Own label renderer: Inter, scales with the system font and never ellipsized (accessibility-pass D2).
const tabLabel = ({ color, children }: { color: ColorValue; children: string }) => (
  <TabLabel color={color}>{children}</TabLabel>
);

export default function TabLayout() {
  const { t } = useTranslation();
  return (
    <Tabs
      screenOptions={{
        ...headerOptions,
        headerRight: settingsButton,
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: {
          backgroundColor: colors.surfaceContainerLow,
          borderTopColor: colors.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.onSurfaceVariant,
      }}
    >
      {TAB_ORDER.map((route, i) => {
        const title = t(TAB_TITLE_KEYS[route]);
        return (
          <Tabs.Screen
            key={route}
            name={route}
            options={{
              title,
              tabBarIcon: noIcon,
              tabBarLabel: tabLabel,
              // Localized "<Title>, N of M" (D1): Android adds the role ("Tab") and the selected state itself.
              tabBarAccessibilityLabel: t('tabs.a11yLabel', { title, position: i + 1, total: TAB_ORDER.length }),
            }}
          />
        );
      })}
    </Tabs>
  );
}
