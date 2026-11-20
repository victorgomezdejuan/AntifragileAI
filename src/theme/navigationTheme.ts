import { DarkTheme, type Theme } from 'expo-router';

import { colors, fontFamilies } from './tokens';

// React Navigation exige `fontWeight` en cada fuente del tema. Se usa 'normal' (400)
// en todas: el peso real lo da la familia; un peso mayor provocaría negrita sintética.
const font = (fontFamily: string) => ({ fontFamily, fontWeight: 'normal' as const });

/** Tema oscuro de navegación (barra de pestañas, headers y fondo de escena). */
export const navigationTheme: Theme = {
  ...DarkTheme,
  dark: true,
  colors: {
    ...DarkTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.surfaceContainerLow,
    text: colors.onSurface,
    border: colors.hairline,
    // El coral queda reservado a Ventana/Ruina/Stale.
    notification: colors.secondary,
  },
  fonts: {
    regular: font(fontFamilies.inter.regular),
    medium: font(fontFamilies.inter.medium),
    bold: font(fontFamilies.inter.semiBold),
    heavy: font(fontFamilies.inter.bold),
  },
};
