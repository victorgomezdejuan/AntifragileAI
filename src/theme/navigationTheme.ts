import { DarkTheme, type Theme } from 'expo-router';

import { colors, fontFamilies } from './tokens';

// React Navigation requires `fontWeight` on every theme font. 'normal' (400) is used
// for all of them: the real weight comes from the family; a higher weight would cause synthetic bold.
const font = (fontFamily: string) => ({ fontFamily, fontWeight: 'normal' as const });

/** Dark navigation theme (tab bar, headers and scene background). */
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
    // Coral is reserved for Ventana/Ruin/Stale.
    notification: colors.secondary,
  },
  fonts: {
    regular: font(fontFamilies.inter.regular),
    medium: font(fontFamilies.inter.medium),
    bold: font(fontFamilies.inter.semiBold),
    heavy: font(fontFamilies.inter.bold),
  },
};
