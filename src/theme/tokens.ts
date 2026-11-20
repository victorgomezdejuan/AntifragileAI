// Tokens del tema oscuro. Réplica tipada del front matter de DESIGN.md (vinculante).
// `src/theme/__tests__/tokens.test.ts` los compara con DESIGN.md: si cambia un token,
// se cambia primero DESIGN.md y después este archivo.
// TypeScript puro: no importa React ni React Native.
import type { LoadedFontFamily } from './fonts';

export const colors = {
  background: '#10141a',
  surface: '#10141a',
  surfaceContainerLowest: '#0a0e14',
  surfaceContainerLow: '#181c22',
  surfaceContainer: '#1c2026',
  surfaceContainerHigh: '#262a31',
  surfaceContainerHighest: '#31353c',
  onSurface: '#dfe2eb',
  onSurfaceVariant: '#bbcabf',
  outline: '#86948a',
  outlineVariant: '#3c4a42',
  primary: '#4edea3',
  onPrimary: '#003824',
  primaryContainer: '#10b981',
  secondary: '#ffb95f',
  onSecondary: '#472a00',
  secondaryContainer: '#ee9800',
  tertiary: '#ffb3ad',
  onTertiary: '#68000a',
  tertiaryContainer: '#ff7a73',
  error: '#ffb4ab',
  errorContainer: '#93000a',
  hairline: 'rgba(255,255,255,0.08)',
  hairlineStrong: 'rgba(255,255,255,0.15)',
} as const;

/** Semántica del riesgo: el color codifica, no decora (DESIGN.md, Colors). */
export const semantic = {
  /** Canica, convexidad, Fresh, acción principal. */
  convex: colors.primary,
  /** Señales Heurísticas, Barbell, Aging. */
  heuristic: colors.secondary,
  /** Ventana, Ruina, concavidad, Stale. Reservado: no usar fuera de esos casos. */
  ruin: colors.tertiary,
} as const;

/** Familias cargadas (ver `fonts.ts`), por familia de DESIGN.md y peso. */
export const fontFamilies = {
  inter: {
    regular: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semiBold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
  },
  mono: {
    medium: 'JetBrainsMono_500Medium',
  },
} as const satisfies Record<string, Record<string, LoadedFontFamily>>;

const tabularNums: ['tabular-nums'] = ['tabular-nums'];

/**
 * Estilos tipográficos. `letterSpacing` en px (= em × fontSize).
 * Sin `fontWeight`: el peso va en la familia. Las etiquetas mono usan `tabular-nums`.
 */
export const typography = {
  display: { fontFamily: fontFamilies.inter.bold, fontSize: 34, lineHeight: 40, letterSpacing: -0.85 },
  headlineLg: { fontFamily: fontFamilies.inter.semiBold, fontSize: 22, lineHeight: 28, letterSpacing: -0.33 },
  headlineMd: { fontFamily: fontFamilies.inter.semiBold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  headlineSm: { fontFamily: fontFamilies.inter.semiBold, fontSize: 17, lineHeight: 22, letterSpacing: -0.17 },
  bodyLg: { fontFamily: fontFamilies.inter.regular, fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  bodyMd: { fontFamily: fontFamilies.inter.regular, fontSize: 14, lineHeight: 20, letterSpacing: 0 },
  bodySm: { fontFamily: fontFamilies.inter.regular, fontSize: 12, lineHeight: 16, letterSpacing: 0 },
  labelLg: {
    fontFamily: fontFamilies.mono.medium,
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: 0.26,
    fontVariant: tabularNums,
  },
  labelMd: {
    fontFamily: fontFamilies.mono.medium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.44,
    fontVariant: tabularNums,
  },
} as const;

export type TypographyStyle = keyof typeof typography;

export const radii = {
  sm: 4,
  DEFAULT: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  screenMargin: 16,
} as const;

/** Tamaño mínimo de objetivo táctil (accesibilidad). */
export const MIN_TOUCH_TARGET = 44;

export const components = {
  buttonPrimary: {
    backgroundColor: colors.primary,
    textColor: colors.onPrimary,
    borderRadius: radii.DEFAULT,
  },
  buttonVentana: {
    backgroundColor: colors.surface,
    borderColor: colors.tertiary,
    textColor: colors.tertiary,
    borderRadius: radii.DEFAULT,
    /** Confirmación por pulsación larga. */
    confirmMs: 1200,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    borderColor: colors.outlineVariant,
    textColor: colors.onSurface,
    borderRadius: radii.DEFAULT,
  },
  card: {
    backgroundColor: colors.surfaceContainer,
    borderColor: colors.hairline,
    borderRadius: radii.lg,
  },
  chip: {
    typography: typography.labelMd,
    borderRadius: radii.full,
    /** Relleno: color del tono al 12 %. */
    fillOpacity: 0.12,
    /** Borde: color del tono al 25 %. */
    strokeOpacity: 0.25,
  },
} as const;

/** Convierte `#rrggbb` (o `#rgb`) en `rgba(r,g,b,alpha)`. */
export function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace('#', '');
  const full = raw.length === 3 ? raw.replace(/./g, (c) => c + c) : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`withAlpha: color hex no válido "${hex}"`);
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
