// Main tabs: order and i18n title key of each one.
export const TAB_TITLE_KEYS = {
  index: 'tabs.index',
  active: 'tabs.active',
  review: 'tabs.review',
  calibration: 'tabs.calibration',
} as const;

export type TabRoute = keyof typeof TAB_TITLE_KEYS;

/** Order of the tabs in the bottom bar (DESIGN.md, Layout section). */
export const TAB_ORDER: readonly TabRoute[] = ['index', 'active', 'review', 'calibration'];
