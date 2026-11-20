import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { SettingsHeaderButton } from '@/components/SettingsHeaderButton';
import { headerOptions } from '@/navigation/headerOptions';
import { TAB_ORDER, TAB_TITLE_KEYS } from '@/navigation/tabs';
import { colors, typography } from '@/theme';

// Sin iconos de pestaña (pregunta abierta de diseño): devolver null evita el glifo de
// reserva ("⏷") que la barra pinta y anuncia por accesibilidad cuando no hay icono.
const noIcon = () => null;
const settingsButton = () => <SettingsHeaderButton />;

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
        tabBarLabelStyle: typography.labelLg,
      }}
    >
      {TAB_ORDER.map((route) => (
        <Tabs.Screen
          key={route}
          name={route}
          options={{ title: t(TAB_TITLE_KEYS[route]), tabBarIcon: noIcon }}
        />
      ))}
    </Tabs>
  );
}
