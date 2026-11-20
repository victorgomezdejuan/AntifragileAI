import { StyleSheet } from 'react-native';

import { colors, typography } from '@/theme';

/** Estilo de header compartido por las pestañas y las pantallas del Stack raíz. */
export const headerOptions = {
  headerStyle: {
    backgroundColor: colors.surface,
    borderBottomColor: colors.hairline,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTintColor: colors.onSurface,
  headerTitleStyle: typography.headlineSm,
} as const;
