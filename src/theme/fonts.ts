// Fuentes que la app carga con `useFonts` en `app/_layout.tsx`.
// Cada peso es una familia distinta: nunca combinar estas familias con `fontWeight`
// (en Android provoca negrita sintética o vuelta a la fuente del sistema).
// Se importan por subruta para no empaquetar todos los pesos de cada familia.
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
