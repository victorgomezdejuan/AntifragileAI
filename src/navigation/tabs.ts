// Etiquetas provisionales de las pestañas principales.
// Centralizadas aquí para migrarlas a i18n en la feature `i18n-es-en`.
export const TAB_TITLES = {
  index: 'Intake',
  activas: 'Activas',
  revision: 'Revisión',
  calibracion: 'Calibración',
} as const;

export type TabRoute = keyof typeof TAB_TITLES;

/** Orden de las pestañas en la barra inferior (DESIGN.md, sección Layout). */
export const TAB_ORDER: readonly TabRoute[] = ['index', 'activas', 'revision', 'calibracion'];
