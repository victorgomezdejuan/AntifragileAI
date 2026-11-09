import { Tabs } from 'expo-router';

import { TAB_ORDER, TAB_TITLES } from '@/navigation/tabs';

// Sin iconos hasta `design-theme-tokens`: devolver null evita el glifo de reserva
// ("⏷") que la barra pinta y anuncia por accesibilidad cuando no hay icono.
const noIcon = () => null;

export default function TabLayout() {
  return (
    <Tabs>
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
