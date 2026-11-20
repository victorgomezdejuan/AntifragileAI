import { Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';

import { TAB_ORDER, TAB_TITLES } from '@/navigation/tabs';
import { colors, typography } from '@/theme';

// Sin iconos de pestaña (pregunta abierta de diseño): devolver null evita el glifo de
// reserva ("⏷") que la barra pinta y anuncia por accesibilidad cuando no hay icono.
const noIcon = () => null;

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: {
          backgroundColor: colors.surfaceContainerLow,
          borderTopColor: colors.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.onSurfaceVariant,
        tabBarLabelStyle: typography.labelLg,
        headerStyle: {
          backgroundColor: colors.surface,
          borderBottomColor: colors.hairline,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
        headerTintColor: colors.onSurface,
        headerTitleStyle: typography.headlineSm,
      }}
    >
      {TAB_ORDER.map((route) => (
        <Tabs.Screen
          key={route}
          name={route}
          options={{ title: TAB_TITLES[route], tabBarIcon: noIcon }}
        />
      ))}
    </Tabs>
  );
}
