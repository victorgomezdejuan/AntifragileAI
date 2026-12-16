// Fonts the app loads with `useFonts` in `app/_layout.tsx`.
// Each weight is a separate family: never combine these families with `fontWeight`
// (on Android it causes synthetic bold or a fallback to the system font).
// They are imported by subpath so as not to bundle every weight of each family.
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium';

export const fontMap = {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  JetBrainsMono_500Medium,
} as const;

export type LoadedFontFamily = keyof typeof fontMap;
