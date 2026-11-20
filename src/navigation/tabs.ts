// Pestañas principales: orden y clave i18n del título de cada una.
export const TAB_TITLE_KEYS = {
  index: 'tabs.index',
  activas: 'tabs.activas',
  revision: 'tabs.revision',
  calibracion: 'tabs.calibracion',
} as const;

export type TabRoute = keyof typeof TAB_TITLE_KEYS;

/** Orden de las pestañas en la barra inferior (DESIGN.md, sección Layout). */
export const TAB_ORDER: readonly TabRoute[] = ['index', 'activas', 'revision', 'calibracion'];
