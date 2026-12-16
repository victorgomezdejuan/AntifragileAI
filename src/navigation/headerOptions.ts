import { StyleSheet } from 'react-native';

import { colors, typography } from '@/theme';

/** Header style shared by the tabs and the root Stack screens. */
export const headerOptions = {
  headerStyle: {
    backgroundColor: colors.surface,
    borderBottomColor: colors.hairline,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTintColor: colors.onSurface,
  headerTitleStyle: typography.headlineSm,
} as const;
