// Pestañas principales: orden y clave i18n del título de cada una.
export const TAB_TITLE_KEYS = {
  index: 'tabs.index',
  active: 'tabs.active',
  review: 'tabs.review',
  calibration: 'tabs.calibration',
} as const;

export type TabRoute = keyof typeof TAB_TITLE_KEYS;

/** Orden de las pestañas en la barra inferior (DESIGN.md, sección Layout). */
export const TAB_ORDER: readonly TabRoute[] = ['index', 'active', 'review', 'calibration'];
